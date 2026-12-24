"""Compartir pantalla en Chromium. Solo contenido ficticio; nunca se pide permiso al SO."""
import json, tempfile, unittest
from pathlib import Path
from playwright.sync_api import expect
from pantalla import esperar_estado, Navegador, prueba

def sin_datos(p):
    # Incluye texto oculto, tooltips, etiquetas accesibles y contenido del título.
    restos=p.evaluate("""()=>{
      const trabajo=document.body.cloneNode(true);
      trabajo.querySelectorAll('script').forEach(x=>x.remove());
      const texto=document.title+trabajo.outerHTML;
      return [...new Set((texto.toUpperCase().match(/MARCADOR[A-Z]+/g)||[]))];
    }""")
    assert not restos,restos

def sin_mensajes(p):
    # El doble solo observa Notification. Si se intentan avisos el equipo no los recibe.
    p.evaluate("""()=>{
        window.registro=[];
        window.Notification=class {
          static permission="granted";
          constructor(title,opts){this.title=title;this.opts=opts;registro.push(this)}
          close(){this.cerrada=true;this.onclose?.()}
        };
        Object.defineProperty(document,"hidden",{configurable:true,get:()=>true});
    }""")

class Compartir(Navegador):
    def test_confirma_en_privado_sin_filtrar_comando(self):
        with prueba(self.br,espera_hook=18) as (p,evento,pool):
            p.locator('#priv').click()
            x=dict(tool_name='Bash',tool_input={'command':'echo MARCADORCOMANDO'},tool_use_id='cmd')
            evento('PreToolUse',**x)
            f=pool.submit(evento,'PermissionRequest',**x)
            p.locator('#needs [data-r="revisar"]').click()
            sin_datos(p)
            self.assertFalse(f.done())
            p.keyboard.press('Enter')
            self.assertFalse(f.done())
            d=self.responder(p,f,p.locator('#needs .verificar').click,'allow')
            self.assertEqual(d['behavior'],'allow')
            sin_datos(p)

    def test_repeticion_requiere_descubrir_cada_ventana_sin_dejar_huella(self):
        peticiones=[]
        def preparar(ctx):
            ctx.on("request",lambda r:peticiones.append(r.method) if r.method!="GET" else None)
            ctx.add_init_script("""window.fuga=false;
                new MutationObserver(()=>{
                  if(document.body&&/MARCADOR/i.test(document.body.innerHTML))window.fuga=true;
                }).observe(document,{subtree:true,childList:true,characterData:true,attributes:true})""")
        def protegido(p):
            expect(p.locator('#stage .plate').first).to_be_visible()
            expect(p.locator('#priv')).to_have_attribute('aria-pressed','true',timeout=600)
            self.assertFalse(p.evaluate('window.fuga'))
            sin_datos(p)
        with tempfile.TemporaryDirectory(prefix='ejemplo-') as carpeta:
            ruta=Path(carpeta)/'ensayo.jsonl'
            datos=[dict(hook_event_name='SessionStart',source='startup'),
                   dict(hook_event_name='UserPromptSubmit',prompt='MARCADORTITULO')]
            ruta.write_text(''.join(json.dumps(dict(ts=f'2026-10-11T11:41:0{i}.000Z',via='demo',
                payload=dict(session_id='ejemplo',cwd='/ejemplos/MARCADORRUTA',**e)))+'\n' for i,e in enumerate(datos)))
            with prueba(self.br,'--repetir',str(ruta),preparar=preparar) as (p,_,__):
                protegido(p)
                p.locator('#menu').click()
                expect(p.locator('#privIni [data-v=si]')).to_be_disabled()
                expect(p.locator('#privIni [data-v=si]')).to_have_attribute('aria-checked','true')
                p.keyboard.press('Escape')
                p.locator('#priv').click()
                expect(p.locator('#chHud')).to_contain_text('MARCADORRUTA')
                otra=p.context.new_page()
                otra.goto(p.url);protegido(otra)
                expect(p.locator('#chHud')).to_contain_text('MARCADORRUTA')
                p.reload();protegido(p)
                for ventana in (p,otra):
                    self.assertEqual(ventana.evaluate('[localStorage.length,sessionStorage.length]'),[0,0])
                self.assertEqual(peticiones,[])
                otra.close()

    def test_suprime_detalle_menu_historial_y_nuevos_datos(self):
        with prueba(self.br,proyecto='/ejemplos/MARCADORRUTA',espera_hook=20) as (p,evento,pool):
            p.route('**/canales',lambda r:r.fulfill(json=dict(todas=False,carpetas=[
              dict(carpeta='/ejemplos/MARCADORRUTA',ver='MARCADORMENU',conectada=False)])))
            evento('UserPromptSubmit',prompt='Título: MARCADORTITULO')
            evento('TaskCreated',task_id='t',task_subject='MARCADORPLAN')
            evento('PreToolUse',tool_name='Agent',tool_input=dict(description='MARCADORHIJO',subagent_type='Explore'),tool_use_id='a')
            evento('SubagentStart',agent_id='a',agent_type='Explore')
            x=dict(tool_name='Read',tool_input=dict(file_path='/ejemplos/MARCADORARCHIVO.txt'),tool_use_id='lectura')
            evento('PreToolUse',**x)
            f=pool.submit(evento,'PermissionRequest',**x)
            negar=p.locator('#needs .nega[data-r="no"]')
            expect(negar).to_be_visible()
            p.locator('#menu').click()
            p.locator('.osd-tabs [data-p="canales"]').click()
            expect(p.locator('#carpetas')).to_contain_text('MARCADORMENU')
            p.keyboard.press('Escape')
            p.locator('#stage>.m.lead').click()
            expect(p.locator('.detail')).to_contain_text('MARCADORARCHIVO')
            p.locator('#priv').click()
            sin_datos(p)
            expect(p.locator('#needs')).to_contain_text('Solicitud oculta')
            expect(p.locator('#needs [data-r]')).to_have_count(2)
            p.locator('#menu').click()
            expect(p.locator('#avz')).to_be_disabled()
            expect(p.locator('#todo button').first).to_be_disabled()
            p.locator('#menu').click()
            expect(p.locator('#osd')).to_be_hidden()
            evento('TaskCreated',task_id='u',task_subject='MARCADORDESPUES')
            expect(p.locator('#planN')).to_have_text('0/2')
            sin_datos(p)
            self.assertFalse(f.done())
            p.locator('#priv').click()
            expect(p.locator('.detail')).to_contain_text('MARCADORARCHIVO')
            expect(p.locator('#plan')).to_contain_text('MARCADORDESPUES')
            d=self.responder(p,f,negar.click,'deny')
            self.assertEqual(d['behavior'],'deny')

    def test_todas_las_ventanas_ocultan_sin_revelar_las_demas(self):
        with prueba(self.br,proyecto='/ejemplos/MARCADORUNO') as (p,evento,_):
            expect(p.locator('#chHud')).to_contain_text('MARCADORUNO')
            evento('SessionStart',session_id='otro',cwd='/ejemplos/MARCADORDOS',source='startup')
            evento('UserPromptSubmit',session_id='otro',cwd='/ejemplos/MARCADORDOS',prompt='MARCADOROTRO')
            otra=p.context.new_page()
            otra.goto(p.url)
            expect(otra.locator('#stage>.m')).to_have_count(1)
            otra.locator('#pause').click()
            p.bring_to_front()
            p.locator('#knob').click()
            expect(p.locator('#chHud')).to_contain_text('MARCADORDOS')
            p.locator('#knob').click()
            expect(p.locator('#todas')).to_be_visible()
            expect(p.locator('#todas')).to_contain_text('MARCADOROTRO')
            p.locator('#priv').click()
            expect(otra.locator('#priv')).to_have_attribute('aria-pressed','true',timeout=1000)
            sin_datos(p);sin_datos(otra)
            p.locator('#knob').click()
            sin_datos(p)
            p.reload()
            expect(p.locator('#stage .plate').first).to_contain_text('Sesión')
            sin_datos(p)
            p.locator('#priv').click()
            expect(p.locator('#chHud')).to_contain_text('MARCADOR')
            sin_datos(otra)
            otra.reload()
            expect(otra.locator('#priv')).to_have_attribute('aria-pressed','true',timeout=1000)
            expect(otra.locator('#stage .plate').first).to_contain_text('Sesión')
            sin_datos(otra)
            otra.close()

    def test_cierra_y_no_crea_avisos_aun_oculto(self):
        with prueba(self.br) as (p,evento,_):
            expect(p.locator('#stage .plate')).to_have_text('Elegir una etiqueta')
            sin_mensajes(p)
            evento('Stop',last_assistant_message='MARCADORANTES',background_tasks=[])
            esperar_estado(p,'registro.length===1')
            p.locator('#priv').click()
            evento('UserPromptSubmit',prompt='Otro')
            evento('Notification',notification_type='permission_prompt',message='MARCADORDESPUES')
            expect(p.locator('#needs')).to_contain_text('Solicitud oculta')
            self.assertEqual(p.evaluate("registro.map(x=>x.cerrada)"),[True])
            sin_datos(p)
            self.assertTrue(p.locator('#notif').is_disabled())

    def test_privado_al_abrir_no_muestra_datos_en_el_primer_cuadro(self):
        with prueba(self.br,proyecto='/ejemplos/MARCADORINICIO') as (p,evento,_):
            evento('TaskCreated',task_id='t',task_subject='MARCADORPLAN')
            p.evaluate('localStorage.setItem("visor-priv-inicio","si")')
            p.add_init_script("""window.fuga=false;
              new MutationObserver(()=>{
                if(document.body&&/MARCADOR/i.test(document.body.innerHTML))window.fuga=true;
              }).observe(document,{subtree:true,childList:true,characterData:true,attributes:true})""")
            p.reload()
            expect(p.locator('#planN')).to_have_text('0/1')
            self.assertFalse(p.evaluate('window.fuga'))
            sin_datos(p)

if __name__=='__main__':unittest.main(verbosity=2)
