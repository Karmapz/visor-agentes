"""La demo es un visor de señales ficticias, no una simulación para conceder permisos."""
import unittest
from playwright.sync_api import expect
from pantalla import Navegador, prueba

class Demo(Navegador):
    def test_demo_sin_permisos_avisos_ni_preferencias_persistentes(self):
        solicitudes=[]
        def preparar(ctx):
            ctx.on('request',lambda r:solicitudes.append(r.url) if r.method=='POST' else None)
            ctx.add_init_script("""localStorage.setItem('visor-ch-carpeta','ENTORNO-VIVO');
                localStorage.setItem('visor-robot','e2');
                localStorage.setItem('visor-sonido','1');
                sessionStorage.setItem('visor-proteger','1');""")
        with prueba(self.br,'--demo','--velocidad','4',preparar=preparar) as (p,_,__):
            expect(p.locator('#srv')).to_contain_text('SOLO LECTURA',timeout=1200)
            expect(p.locator('#chHud')).to_contain_text('DEMO')
            expect(p.locator('#sound')).to_have_attribute('aria-pressed','false')
            expect(p.locator('#priv')).to_have_attribute('aria-pressed','false')
            p.locator('#menu').click()
            for sel in ['#responder button','#espera button','#todo button','#privIni button','#chIni button','#avz','#notif']:
                expect(p.locator(sel).first).to_be_disabled()
            p.locator('#menu').click()
            expect(p.locator('#needs .need').first).to_be_visible(timeout=12000)
            expect(p.locator('#needs')).to_contain_text('Solo lectura')
            expect(p.locator('#needs')).not_to_contain_text('terminal')
            expect(p.locator('#needs [data-r]')).to_have_count(0)
            p.locator('#priv').click()
            p.locator('#priv').click()
            self.assertEqual(p.evaluate('Object.fromEntries(Object.entries(localStorage))'),{
                'visor-ch-carpeta':'ENTORNO-VIVO','visor-robot':'e2','visor-sonido':'1'})
            self.assertEqual(p.evaluate("sessionStorage.getItem('visor-proteger')"),'1')
            self.assertEqual(solicitudes,[])

if __name__=='__main__':unittest.main(verbosity=2)
