"""Decisiones de ensayo contra un servidor local. Nunca se ejecutan las acciones."""
import json,unittest
from playwright.sync_api import expect
from pantalla import Navegador, prueba

def preparar(evento,pool,identidad='unica'):
    x=dict(tool_name='Read',tool_input=dict(file_path='tarjeta-ensayo.txt'),tool_use_id=identidad)
    evento('PreToolUse',**x)
    pendiente=pool.submit(evento,'PermissionRequest',**x)
    return x,pendiente

class Acuses(Navegador):
    def test_un_acuse_ajeno_no_revive_el_boton_ni_afirma_que_caduco(self):
        with prueba(self.br,espera_hook=12) as (p,evento,pool):
            x,f=preparar(evento,pool)
            envios=[]
            def respuesta_incorrecta(r):
                envios.append(r.request.post_data_json['decision'])
                r.fulfill(status=200,json={'ok':True,'id':'otro-pedido'})
            p.route('**/responder',respuesta_incorrecta)
            p.locator('#needs .si').click()
            expect(p.locator('#needs')).to_contain_text('Sin confirmar',timeout=900)
            expect(p.locator('#needs')).not_to_contain_text('Permitido')
            self.assertFalse(f.done())
            # Cambiar de canal y volver no recupera un botón sobre el que ya se actuó.
            evento('SessionStart',session_id='otro',cwd='/ejemplo/dos',source='startup')
            p.wait_for_timeout(180)
            p.locator('#knob').click()
            expect(p.locator('#chHud')).to_contain_text('CH 02')
            p.wait_for_timeout(2800)
            expect(p.locator('#needs')).to_contain_text('Sin confirmar',timeout=800)
            expect(p.locator('#needs button[data-r]')).to_have_count(0)
            self.assertEqual(envios,['allow'])
            evento('SessionEnd',reason='exit')
            self.assertEqual(f.result(timeout=1),b'')

    def test_perder_el_acuse_despues_del_envio_no_repite_la_decision(self):
        with prueba(self.br) as (p,evento,pool):
            x,f=preparar(evento,pool)
            envios=[]
            def perder(r):
                envio=r.fetch()
                envios.append(envio.status)
                r.abort('failed')
            p.route('**/responder',perder)
            p.locator('#needs .nega').click()
            expect(p.locator('#needs')).to_contain_text('Sin confirmar',timeout=1200)
            expect(p.locator('#needs')).not_to_contain_text('Caducó')
            expect(p.locator('#needs')).not_to_contain_text('Denegado')
            self.assertEqual(envios,[200])
            self.assertEqual(json.loads(f.result(timeout=1))['hookSpecificOutput']['decision']['behavior'],'deny')

    def test_no_decidir_con_la_imagen_en_pausa(self):
        with prueba(self.br) as (p,evento,pool):
            x,f=preparar(evento,pool)
            si=p.locator('#needs .si')
            si.focus()
            p.keyboard.press('p')
            expect(p.locator('#needs button[data-r]')).to_have_count(0,timeout=600)
            expect(p.locator('#needs')).to_contain_text('En pausa')
            p.keyboard.press('Enter')
            self.assertEqual(f.result(timeout=2),b'')
            p.keyboard.press('p')
            expect(p.locator('#needs')).to_contain_text('terminal')
            expect(si).to_have_count(0)

    def test_no_revivir_un_permiso_que_vencio_en_pausa(self):
        with prueba(self.br,'--espera-permiso','1.4') as (p,evento,pool):
            x,f=preparar(evento,pool)
            expect(p.locator('#needs .si')).to_be_visible()
            p.locator('#pause').click()
            self.assertEqual(f.result(timeout=2),b'')
            p.wait_for_timeout(170)
            p.locator('#pause').click()
            expect(p.locator('#needs button[data-r]')).to_have_count(0)
            expect(p.locator('#needs')).to_contain_text('terminal')

if __name__=='__main__':unittest.main(verbosity=2)
