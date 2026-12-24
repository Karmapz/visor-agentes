"""Controles del equipo: nunca escribir configuración al recorrer el menú."""
import unittest
from playwright.sync_api import expect
from pantalla import Navegador, prueba

def abrir(p,panel):
    p.locator('#menu').click()
    p.locator('.osd-tabs [data-p="'+panel+'"]').click()
    expect(p.locator('.osd-pane[data-p="'+panel+'"]')).to_be_visible()

def canal_simulado(p,todas=False):
    # No se llama a la instalación de Claude. Interceptar también los GET
    # para presentar exactamente una carpeta ficticia en la pantalla.
    escrituras=[]
    def ruta(r):
        nonlocal todas
        if r.request.method=='POST':
            escrituras.append(r.request.post_data_json)
            todas=escrituras[-1]['accion']=='conectar'
        r.fulfill(json=dict(todas=todas,carpetas=[dict(carpeta='/taller/ejemplo',ver='Proyecto de ensayo',conectada=False)]))
    p.route('**/canales',ruta)
    return escrituras

class Controles(Navegador):
    def test_el_foco_del_menu_no_se_filtra_al_permiso_detras_al_usar_privado(self):
        from acuse import preparar
        with prueba(self.br,espera_hook=16) as (p,evento,pool):
            x,f=preparar(evento,pool)
            expect(p.locator('#needs .si')).to_be_visible()
            abrir(p,'canales')
            for activo in ['true','false']:
                p.locator('#priv').click()
                expect(p.locator('#priv')).to_have_attribute('aria-pressed',activo)
                expect(p.locator('#osd')).to_be_visible()
                p.keyboard.press('Tab')
                self.assertTrue(p.evaluate('document.querySelector("#osd").contains(document.activeElement)'))
                self.assertFalse(f.done())
            # Incluso un clic en una zona del panel sin control debe aceptar Escape.
            p.locator('#osdT').click()
            p.keyboard.press('Escape')
            expect(p.locator('#osd')).to_be_hidden(timeout=700)
            expect(p.locator('#menu')).to_be_focused()
            self.responder(p,f,p.locator('#needs .nega').click,'deny')

    def test_sistema_no_promete_cambiar_eventos_ni_una_clave_en_disco_durante_la_demo(self):
        with prueba(self.br,'--demo') as (p,evento,pool):
            abrir(p,'sistema')
            expect(p.locator('#lb-vel')).to_have_text('Ritmo CRT',timeout=700)
            expect(p.locator('.osd-pane[data-p="sistema"]')).not_to_contain_text('~/.visor/clave')
            expect(p.locator('.osd-pane[data-p="sistema"]')).to_contain_text('Temporal')
            p.locator('#vel [data-v="2"]').click()
            self.assertEqual(p.evaluate('speed'),2)

    def test_en_movil_abrir_un_panel_revela_su_inicio_y_cerrar_recupera_el_origen(self):
        from mapa import preparar
        with prueba(self.br,espera_hook=25) as (p,evento,pool):
            f=preparar(evento,pool,10)
            expect(p.locator('#needs .nega')).to_be_visible()
            expect(p.locator('#stage>.m:not([hidden]):not(.new)')).to_have_count(10)
            for w,h in [(390,844),(320,600),(605,650)]:
                p.set_viewport_size(dict(width=w,height=h))
                agente=p.locator('#stage>.m.lead').first
                agente.click()
                expect(p.locator('.detail header')).to_be_in_viewport(ratio=.97,timeout=800)
                p.locator('.detail .cerrar').click()
                expect(agente).to_be_focused()
                expect(agente).to_be_in_viewport(ratio=.97,timeout=800)
                p.locator('#legend').click()
                expect(p.locator('#sheet .leyenda')).to_be_in_viewport(ratio=.97,timeout=800)
                if w==390:
                    p.locator('#sheet button[aria-label="Cerrar estados"]').click()
                else:
                    p.keyboard.press('Escape')
                expect(p.locator('#legend')).to_be_focused()
                expect(p.locator('#legend')).to_be_in_viewport(ratio=.97,timeout=800)
                self.assertFalse(f.done())
            self.responder(p,f,p.locator('#needs .nega').click,'deny')

    def test_menu_arrastrado_sigue_visible_al_reducir_y_al_reabrir(self):
        with prueba(self.br,'--demo') as (p,_,__):
            p.wait_for_selector('#stage>.m')
            p.set_viewport_size(dict(width=1366,height=768))
            p.locator('#menu').click()
            caja=p.locator('.osd-box')
            cerrar=p.locator('#osdX')
            def mover(x,y):
                r=p.locator('.osd-h').bounding_box()
                p.mouse.move(r['x']+90,r['y']+12)
                p.mouse.down();p.mouse.move(x,y,steps=6);p.mouse.up()
            mover(1345,690)
            self.assertGreater(caja.bounding_box()['x'],600)
            for w,h in [(820,450),(390,844),(320,600)]:
                p.set_viewport_size(dict(width=w,height=h))
                expect(cerrar).to_be_in_viewport(ratio=.99,timeout=800)
                expect(caja).to_be_in_viewport(ratio=.99,timeout=800)
                mover(w-1,h-1)
                expect(caja).to_be_in_viewport(ratio=.99,timeout=500)
                p.keyboard.press('Escape')
                p.locator('#menu').click()
                expect(cerrar).to_be_in_viewport(ratio=.99,timeout=500)
                expect(caja).to_be_in_viewport(ratio=.99,timeout=500)
            p.set_viewport_size(dict(width=1366,height=768))
            mover(1345,690)
            cerrar.click()
            p.locator('#menu').click()
            r=caja.bounding_box()
            self.assertLess(abs(r['x']+r['width']/2-683),3)
            cerrar.click()
            expect(p.locator('#menu')).to_be_focused()

    def test_globos_de_nombre_y_ruta_muestran_texto_literal(self):
        with prueba(self.br) as (p,evento,_):
            titulo='Equipo A | B & diseño'
            ruta='/ejemplo/Equipo <QA> & A | B'
            p.route('**/canales',lambda r:r.fulfill(json=dict(todas=False,carpetas=[
                dict(carpeta=ruta,ver='Proyecto de ensayo',conectada=False)])))
            evento('UserPromptSubmit',prompt='Título: '+titulo)
            placa=p.locator('#stage .plate').first
            expect(placa).to_have_text(titulo)
            placa.hover()
            expect(p.locator('.tip.on b')).to_have_text(titulo,timeout=1200)
            abrir(p,'canales')
            p.locator('#carpetas [data-tip]').first.hover()
            expect(p.locator('.tip.on')).to_have_text(ruta,timeout=1200)
            p.keyboard.press('Escape')
            p.locator('#priv').click()
            expect(p.locator('.tip')).not_to_contain_text('Equipo')

    def test_escape_y_foco_inmediato(self):
        with prueba(self.br) as (p,_,__):
            # El primer fotograma ya debe saber a dónde irá Escape.
            tiene_foco=p.evaluate("""()=>{
                document.getElementById('menu').click();
                return document.activeElement.matches('.osd-tabs [aria-selected=true]');
            }""")
            self.assertTrue(tiene_foco)
            p.keyboard.press('Escape')
            expect(p.locator('#osd')).to_be_hidden()
            expect(p.locator('#menu')).to_be_focused()
            p.keyboard.press('Enter')
            p.keyboard.press('Escape')
            expect(p.locator('#osd')).to_be_hidden()
            expect(p.locator('#menu')).to_be_focused()

    def test_flechas_exploran_no_cambian_todos_los_proyectos(self):
        with prueba(self.br) as (p,_,__):
            escritos=canal_simulado(p)
            abrir(p,'canales')
            expect(p.locator('#carpetas')).to_contain_text('Proyecto de ensayo')
            no=p.locator('#todo button[data-v="no"]')
            si=p.locator('#todo button[data-v="si"]')
            no.focus()
            p.keyboard.press('ArrowRight')
            expect(si).to_be_focused()
            expect(no).to_have_attribute('aria-checked','true')
            si.evaluate('b=>b.click()')
            p.wait_for_timeout(100)
            self.assertEqual(escritos,[])
            self.assertFalse(p.locator('#carpetas button').is_disabled())
            with p.expect_response(lambda r:r.url.endswith('/canales') and r.request.method=='POST'):
                p.keyboard.press('Enter')
            expect(si).to_have_attribute('aria-checked','true')
            self.assertEqual(escritos,[{'todas':True,'accion':'conectar'}])
            expect(p.locator('#carpetas button')).to_be_disabled()

    def test_conexion_automatica_no_modifica_la_carpeta_detras(self):
        with prueba(self.br) as (p,_,__):
            escritos=canal_simulado(p,todas=True)
            abrir(p,'canales')
            b=p.locator('#carpetas button')
            expect(b).to_have_text('AUTOMÁTICA')
            expect(b).to_be_disabled(timeout=600)
            b.evaluate('b=>b.click()')
            self.assertEqual(escritos,[])

    def test_cambio_fallido_no_figura_como_conectado(self):
        with prueba(self.br) as (p,_,__):
            def canal(r):
                if r.request.method=='POST':
                    return r.fulfill(status=409,json={'error':'No se pudo escribir'})
                r.fulfill(json=dict(todas=False,carpetas=[]))
            p.route('**/canales',canal)
            abrir(p,'canales')
            si=p.locator('#todo [data-v="si"]')
            si.click()
            expect(p.locator('#carpetas')).to_contain_text('Sin confirmar')
            expect(si).to_be_disabled()
            expect(si).to_have_attribute('aria-checked','false')
            p.locator('.osd-tabs [data-p="canales"]').click()
            expect(si).to_be_enabled()
            expect(p.locator('#todo [data-v="no"]')).to_have_attribute('aria-checked','true')

    def test_espera_fijada_no_miente(self):
        for segundos in ('0','30','1.5'):
            with self.subTest(segundos=segundos),prueba(self.br,'--espera-permiso',segundos) as (p,_,__):
                abrir(p,'avisos')
                expect(p.locator('#espera button').first).to_be_disabled(timeout=800)
                expect(p.locator('#lb-espera')).to_contain_text(segundos.replace('.',',')+' s')
                if segundos=='0':
                    expect(p.locator('#responder button').first).to_be_disabled()
                    expect(p.locator('#lb-responder')).to_contain_text('terminal')
                    expect(p.locator('#responder [data-v="no"]')).to_have_attribute('aria-checked','true')
                else:
                    expect(p.locator('#responder button').first).to_be_enabled()

    def test_espera_la_decide_el_usuario_no_la_ultima_pestana(self):
        with prueba(self.br) as (p,_,__):
            abrir(p,'avisos')
            with p.expect_response(lambda r:r.url.endswith('/ajustes')):
                p.locator('#espera button[data-v="120"]').click()
            expect(p.locator('#espera [data-v="120"]')).to_have_attribute('aria-checked','true')
            # Una pestaña con preferencias desactualizadas no cambia una decisión viva.
            otra=p.context.new_page()
            otra.add_init_script("localStorage.setItem('visor-espera','30')")
            with otra.expect_response(lambda r:r.url.endswith('/presencia')):
                otra.goto(p.url)
            abrir(otra,'avisos')
            expect(otra.locator('#espera [data-v="120"]')).to_have_attribute('aria-checked','true',timeout=1200)
            with otra.expect_response(lambda r:r.url.endswith('/ajustes')):
                otra.locator('#espera button[data-v="30"]').click()
            expect(p.locator('#espera [data-v="30"]')).to_have_attribute('aria-checked','true',timeout=1200)
            otra.close()

if __name__=='__main__':unittest.main(verbosity=2)
