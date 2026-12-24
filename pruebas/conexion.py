"""Señal incompleta, pérdida de conexión y reinicio del servidor local."""
import unittest
from pantalla import Navegador, prueba
from playwright.sync_api import expect
from acuse import preparar

def instrumentar(ctx):
    # Conserva EventSource y servidor originales. Permite retener temporalmente
    # sus fotos para separar «abrió la conexión» de «recibió datos válidos».
    ctx.add_init_script("""window.EventSource=class extends EventSource {
        constructor(url){
            super(url); window.fuente=this; window.retiene=false;
            this.addEventListener('message',e=>{
              if(retiene&&e.isTrusted)e.stopImmediatePropagation();
            },{capture:true});
        }
    }""")

class Conexion(Navegador):
    def test_no_reactivar_hasta_una_foto_valida(self):
        with prueba(self.br,preparar=instrumentar,espera_hook=12) as (p,evento,pool):
            x,f=preparar(evento,pool)
            si=p.locator('#needs .si')
            expect(si).to_be_visible()
            si.focus()
            p.evaluate("""retiene=true;fuente.dispatchEvent(new Event('error'))""")
            expect(p.locator('#srv')).to_contain_text('SIN CONEXIÓN')
            self.assertTrue(p.locator('#screen .content').evaluate('c=>c.inert'))
            expect(p.locator('#needs [data-r]')).to_have_count(0,timeout=800)
            p.keyboard.press('Enter')
            p.evaluate("""fuente.dispatchEvent(new Event('open'));
              fuente.dispatchEvent(new MessageEvent('message',{data:'{}'}))""")
            expect(p.locator('#srv')).not_to_contain_text('EN MARCHA',timeout=600)
            self.assertFalse(f.done())
            reloj=p.locator('#sTime').inner_text()
            p.wait_for_timeout(1100)
            self.assertEqual(p.locator('#sTime').inner_text(),reloj)
            p.evaluate('retiene=false')
            evento('TaskCreated',task_id='s',task_subject='Recuperar')
            expect(p.locator('#srv')).to_contain_text('EN MARCHA')
            expect(p.locator('#plan')).to_contain_text('Recuperar')
            expect(si).to_be_visible()
            p.keyboard.press('Enter')
            self.assertFalse(f.done())
            self.responder(p,f,p.locator('#needs .nega').click,'deny')

    def test_reinicio_no_adopta_otro_proceso_ni_le_envia_ajustes(self):
        ctl={}
        with prueba(self.br,control=ctl) as (p,evento,pool):
            expect(p.locator('#stage .plate')).to_have_text('Elegir una etiqueta')
            ctl['detener']()
            expect(p.locator('#srv')).to_contain_text('SIN CONEXIÓN')
            expect(p.locator('#responder button').first).to_be_disabled(timeout=700)
            escritos=[]
            p.on('request',lambda r:escritos.append(r.url) if r.method=='POST' else None)
            ctl['iniciar']('--demo','--velocidad','3')
            expect(p.locator('#snow p')).to_contain_text('RECARGA',timeout=5000)
            expect(p.locator('#snow')).to_be_visible()
            p.locator('#menu').click()
            expect(p.locator('#todo button').first).to_be_disabled()
            p.locator('#menu').click()
            self.assertEqual(escritos,[])
            p.reload()
            expect(p.locator('#chHud')).to_contain_text('DEMO')
            expect(p.locator('#stage .plate').first).to_be_visible(timeout=3500)
            self.assertEqual(escritos,[])

    def test_reinicio_en_vivo_exige_vincular_de_nuevo(self):
        ctl={}
        with prueba(self.br,control=ctl) as (p,evento,pool):
            expect(p.locator('#stage .plate')).to_have_text('Elegir una etiqueta')
            self.assertNotIn('/abrir/',p.url)
            ctl['detener']()
            expect(p.locator('#srv')).to_contain_text('SIN CONEXIÓN')
            nueva=ctl['iniciar']()
            evento("SessionStart",source="startup")
            evento("UserPromptSubmit",prompt="Sesión nueva")
            expect(p.locator('#snow p')).to_contain_text('ABRE EL VISOR',timeout=5500)
            expect(p.locator('body')).not_to_contain_text('Sesión nueva')
            p.goto(nueva)
            expect(p.locator('#stage .plate')).to_have_text('Sesión nueva')

if __name__=='__main__':unittest.main(verbosity=2)
