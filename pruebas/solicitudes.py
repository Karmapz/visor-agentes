"""Solicitudes de muestra: nunca se ejecuta la herramienta ni se lee su ruta."""
import json,unittest
from playwright.sync_api import expect
from pantalla import Navegador,prueba

def pedir(evento,pool,nombre,entrada,numero='a'):
    datos=dict(tool_name=nombre, tool_input=entrada, tool_use_id=numero)
    evento('PreToolUse',**datos)
    return pool.submit(evento,'PermissionRequest',**datos)

class Solicitudes(Navegador):
    def test_se_ve_la_herramienta_y_la_ruta_completa_no_solo_el_nombre(self):
        with prueba(self.br,espera_hook=12) as (p,evento,pool):
            ruta='/ejemplo/fuente/datos.csv'
            f=pedir(evento,pool,'Read',dict(file_path=ruta))
            expect(p.locator('#needs .si')).to_be_visible()
            expect(p.locator('#needs .q')).to_contain_text(ruta,timeout=800)
            expect(p.locator('#needs .q')).to_contain_text('Read')
            self.responder(p,f,p.locator('#needs .nega').click,'deny')

    def test_una_peticion_larga_se_puede_leer_hasta_el_final_y_contestar(self):
        with prueba(self.br,espera_hook=12) as (p,evento,pool):
            texto=('TEXTO DE PRUEBA '+('muestra de ejemplo '*16)+'FIN DE MUESTRA')
            f=pedir(evento,pool,'Bash',dict(command=texto))
            no=p.locator('#needs .nega')
            expect(no).to_be_visible()
            expect(p.locator('#needs .q')).to_contain_text(texto,timeout=800)
            for w,h in [(860,450),(320,640),(650,460)]:
                p.set_viewport_size(dict(width=w,height=h))
                p.wait_for_timeout(100)
                self.assertTrue(p.locator('#needs').evaluate("""el=>{
                  const css=getComputedStyle(el);
                  return (el.scrollHeight<=el.clientHeight+1 || ['auto','scroll'].includes(css.overflowY))
                     && el.scrollWidth<=el.clientWidth+1
                }"""),'El panel debe admitir desplazamiento vertical real, no recortar.')
                no.scroll_into_view_if_needed()
                expect(no).to_be_in_viewport(ratio=.95)
            self.responder(p,f,no.click,'deny')

    def test_etiquetas_y_descripciones_distintas_incluso_si_solo_cambia_una_mayuscula(self):
        with prueba(self.br,espera_hook=12) as (p,evento,pool):
            opciones=[dict(label='azul',description='Grupo del lunes'),
                      dict(label='Azul',description='Grupo del jueves')]
            texto='¿Cuál grupo para el ejercicio? '+('Ejemplo '*15)+'Prueba final'
            f=pedir(evento,pool,'AskUserQuestion',dict(questions=[
                dict(question=texto,options=opciones,multiSelect=False)]))
            botones=p.locator('#needs .acts .op')
            expect(botones).to_have_count(2)
            self.assertNotEqual(botones.nth(0).inner_text(),botones.nth(1).inner_text())
            expect(p.locator('#needs .q')).to_contain_text(texto,timeout=700)
            expect(p.locator('#needs')).to_contain_text('Grupo del jueves')
            botones.nth(1).click()
            dec=json.loads(f.result(timeout=2))['hookSpecificOutput']['decision']
            self.assertEqual(dec['updatedInput']['answers'],{texto:'Azul'})

if __name__=='__main__':unittest.main(verbosity=2)
