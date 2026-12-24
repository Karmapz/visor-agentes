"""Regresión de la interfaz real: navegador de prueba, servidor original y HOME efímero.

No se ejecutan tools de Claude. Solo se envían eventos sintéticos y se compara
lo que devolvería el programa a la terminal. Requiere Python, Playwright, Node
y CHROMIUM apuntando a un navegador local. Ejecutar desde la raíz del proyecto.
"""
import json, os, secrets, shutil, socket, tempfile, subprocess, time, unittest, urllib.request
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

def esperar_estado(p,expresion,arg=None):
    # Playwright evalúa wait_for_function mediante eval, incompatible con la CSP.
    limite=time.monotonic()+4
    while time.monotonic()<limite:
        if p.evaluate(expresion,arg):
            return
        p.wait_for_timeout(35)
    detalle=p.evaluate("""()=>{const el=document.getElementById("stage");
      return [innerWidth,innerHeight,el.clientWidth,el.clientHeight,el.className];}""")
    raise AssertionError((expresion,arg,detalle))

SERVER=Path('visor/servidor.mjs').resolve()
HTTP=urllib.request.build_opener(urllib.request.ProxyHandler({}))

@contextmanager
def prueba(navegador, *argumentos, proyecto=None, espera_hook=6, preparar=None, control=None):
    with socket.socket() as s:
        s.bind(('127.0.0.1',0)); puerto=s.getsockname()[1]
    with tempfile.TemporaryDirectory(prefix="visor-escenario-") as casa:
        clave=secrets.token_hex(24)
        env=dict(HOME=casa,USERPROFILE=casa,TMPDIR=casa,APPDATA=casa,LOCALAPPDATA=casa,VISOR_CLAVE=clave)
        if 'SystemRoot' in os.environ:env['SystemRoot']=os.environ['SystemRoot']
        url='http://127.0.0.1:'+str(puerto)
        proceso=None
        def detener():
            if proceso and proceso.poll() is None:
                proceso.terminate();proceso.wait(timeout=5);proceso.stdout.close()
        def iniciar(*opciones):
            nonlocal proceso
            proceso=subprocess.Popen([shutil.which("node"),str(SERVER),'--port',str(puerto),'--sin-grabar',*opciones],
                cwd=casa,env=env,stdout=subprocess.PIPE,text=True)
            for _ in range(150):
                try:
                    with HTTP.open(url+'/salud',timeout=1) as r:
                        if json.load(r)['ok']:
                            entrada=proceso.stdout.readline().split()[2]
                            assert entrada.startswith(url+'/')
                            return entrada
                except OSError:time.sleep(.02)
            raise AssertionError('No arrancó el servidor local')
        if control is not None:control.update(detener=detener,iniciar=iniciar)
        ctx=navegador.new_context(viewport={"width":860,"height":450},locale="es-PA",reduced_motion="reduce",service_workers="block")
        errores=[];ajenos=[]
        def filtrar(r):
            if r.request.url.startswith(url+'/'):return r.continue_()
            ajenos.append(r.request.resource_type);return r.abort()
        ctx.route("**/*",filtrar)
        if preparar:preparar(ctx)
        p=ctx.new_page()
        p.on("pageerror",lambda x:errores.append(str(x)))
        p.set_default_timeout(3000)
        pool=ThreadPoolExecutor(max_workers=2)
        def evento(nombre,**datos):
            cuerpo=dict(hook_event_name=nombre,session_id='control',cwd=proyecto or casa)
            cuerpo.update(datos)
            req=urllib.request.Request(url+'/hook?k='+clave,data=json.dumps(cuerpo).encode())
            with HTTP.open(req,timeout=espera_hook) as r:return r.read()
        try:
            entrada=iniciar(*argumentos)
            if '--demo' in argumentos or '--repetir' in argumentos:
                p.goto(entrada)
            else:
                with p.expect_response(lambda r:r.url.endswith('/presencia')):p.goto(entrada)
                evento("SessionStart",source="startup")
                evento("UserPromptSubmit",prompt="Elegir una etiqueta")
            expect(p.locator('.brand')).to_have_text("BLINKDECK")
            yield p,evento,pool
            assert not errores and not ajenos,(errores,ajenos)
            assert not list(Path(casa).rglob('*.jsonl'))
            assert not (Path(casa)/'.claude').exists()
        finally:
            ctx.close()
            detener()
            pool.shutdown(wait=True)
class Navegador(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pw=sync_playwright().start()
        cls.br=cls.pw.chromium.launch(executable_path=os.environ.get("CHROMIUM"),args=['--disable-background-networking'])
    @classmethod
    def tearDownClass(cls):
        cls.br.close();cls.pw.stop()
    def responder(self,p,f,accion,decision,opcion=None):
        # El filtro de red corre en el bucle de Playwright. No bloquearlo
        # esperando al hook antes de dejar pasar la solicitud del navegador.
        limite=time.monotonic()+2
        with p.expect_response(lambda r:r.url.endswith('/responder'),timeout=2000) as espera:
            accion()
        r=espera.value
        self.assertEqual(r.status,200)
        self.assertEqual(r.request.method,'POST')
        datos=r.request.post_data_json
        self.assertEqual(datos['decision'],decision)
        self.assertEqual(datos.get('opcion'),opcion)
        self.assertEqual(r.json(),{'ok':True,'id':datos['id']})
        resultado=f.result(timeout=max(0,limite-time.monotonic()))
        self.assertLessEqual(time.monotonic(),limite)
        return json.loads(resultado)['hookSpecificOutput']['decision']

class Escenarios(Navegador):
    def test_opciones(self):
        etiquetas=['no','si','sí','A < B & "C"']
        with prueba(self.br) as (p,evento,pool):
            for i,etiqueta in enumerate(etiquetas):
                with self.subTest(etiqueta=etiqueta):
                    texto='Campo '+str(i)
                    x=dict(tool_name="AskUserQuestion",tool_use_id='pregunta'+str(i),tool_input=dict(questions=[
                        dict(question=texto,header="Campo",options=[dict(label=o) for o in etiquetas],multiSelect=False)]))
                    evento('PreToolUse',**x)
                    f=pool.submit(evento,'PermissionRequest',**x)
                    b=p.locator('#needs .op[data-r]').nth(i)
                    expect(b).to_be_visible()
                    self.assertEqual(b.get_attribute('data-r'),etiqueta)
                    try:
                        d=self.responder(p,f,b.click,'answer',etiqueta)
                        self.assertEqual(d.get('updatedInput',{}).get('answers'),{texto:etiqueta})
                    finally:
                        evento('PostToolUse',**x,tool_response="Registrada")
                    expect(p.locator('#needs')).to_contain_text('Respondido: '+etiqueta,timeout=1200)
    def test_no_pierde_el_foco_al_llegar_otra_peticion(self):
        with prueba(self.br) as (p,evento,pool):
            def pregunta(sesion,frase):
                x=dict(session_id=sesion,tool_name='AskUserQuestion',tool_use_id='t-'+sesion,
                    tool_input=dict(questions=[dict(question=frase,header='Ejemplo',
                      options=[dict(label='sí'),dict(label='no')],multiSelect=False)]))
                evento('PreToolUse',**x)
                return pool.submit(evento,'PermissionRequest',**x)
            primero=pregunta('control','¿Cambiar el color?')
            no=p.locator('#needs .need').filter(has_text='¿Cambiar el color?').locator('.op[data-r="no"]')
            expect(no).to_be_visible()
            no.focus()
            evento('SessionStart',source='startup',session_id='segundo')
            evento('UserPromptSubmit',prompt='Elegir una forma',session_id='segundo')
            segundo=pregunta('segundo','¿Cambiar la forma?')
            si=p.locator('#needs .need').filter(has_text='¿Cambiar la forma?').locator('.op[data-r="sí"]')
            expect(si).to_be_visible()
            expect(no).to_be_focused(timeout=500)
            self.assertFalse(primero.done() or segundo.done())
            a=self.responder(p,primero,lambda:p.keyboard.press('Enter'),'answer','no')
            self.assertEqual(a['updatedInput']['answers'],{'¿Cambiar el color?':'no'})
            self.assertFalse(segundo.done())
            expect(si).not_to_be_focused()
            b=self.responder(p,segundo,si.click,'answer','sí')
            self.assertEqual(b['updatedInput']['answers'],{'¿Cambiar la forma?':'sí'})
    def test_lista_adaptativa_conserva_peticion_y_agente(self):
        with prueba(self.br,proyecto='/proyectos/taller') as (p,evento,pool):
            for i in range(1,30):
                evento('PreToolUse',tool_name='Agent',tool_use_id='h'+str(i),
                    tool_input=dict(description='Comprobar lote '+str(i),subagent_type='Explore'))
                evento('SubagentStart',agent_id='a'+str(i),agent_type='Explore')
            tarjetas=p.locator('#stage>.m:not([hidden])')
            expect(tarjetas).to_have_count(30)
            expect(tarjetas.last).to_be_visible()
            nodo=tarjetas.last.element_handle()
            nodo.focus()
            p.set_viewport_size({'width':760,'height':410})
            expect(p.locator('#stage')).to_have_attribute('data-fichas','30')
            self.assertTrue(nodo.evaluate("a=>a===document.activeElement"))
            expect(tarjetas.last).to_be_in_viewport(ratio=.95,timeout=1100)
            x=dict(tool_name='Read',tool_input=dict(file_path='muestra.txt'),tool_use_id='muestra')
            evento('PreToolUse',**x)
            f=pool.submit(evento,'PermissionRequest',**x)
            boton=p.locator('#needs .nega[data-r="no"]')
            expect(boton).to_be_visible()
            boton.focus()
            solicitud=boton.evaluate('b=>b.peticion')
            self.assertTrue(solicitud)
            for ancho,alto,modo in [(1366,768,False),(760,410,True),(860,450,False)]:
                p.set_viewport_size({'width':ancho,'height':alto})
                esperar_estado(p,"l=>document.getElementById('stage').classList.contains('lista')===l",arg=modo)
                expect(boton).to_be_focused()
                self.assertEqual(solicitud,boton.evaluate('b=>b.peticion'))
                self.assertTrue(nodo.evaluate("a=>a.isConnected && a.querySelector('.plate').textContent.endsWith('29')"))
                self.assertFalse(f.done())
            d=self.responder(p,f,lambda:p.keyboard.press('Enter'),'deny')
            self.assertEqual(d['behavior'],'deny')
    def test_privado_oculta_el_encargo_en_detalle_y_peticion(self):
        with prueba(self.br,proyecto='/proyectos/taller') as (p,evento,pool):
            x=dict(tool_name='Read',tool_input=dict(file_path='prueba.txt'),tool_use_id='lectura')
            evento('PreToolUse',**x)
            f=pool.submit(evento,'PermissionRequest',**x)
            boton=p.locator('#needs .nega[data-r="no"]')
            expect(boton).to_be_visible()
            p.locator('#stage>.m.lead').click()
            expect(p.locator('.detail .nom')).to_have_text('Elegir una etiqueta')
            p.emulate_media(reduced_motion='no-preference')
            p.locator('#priv').click()
            # Debe desaparecer el texto en el mismo clic, no solo su apariencia.
            self.assertNotIn('prueba.txt',p.locator('#side').inner_html())
            self.assertNotIn('Elegir una etiqueta',p.locator('#side').inner_html())
            self.assertNotIn('blur(',p.locator('.detail .now span').first.evaluate("x=>getComputedStyle(x).filter"))
            for selector in ('#stage .plate','.detail .nom','#needs .k span','#hilos .hn'):
                expect(p.locator(selector).first).to_have_text('Sesión 01')
            self.assertNotIn('Elegir una etiqueta',p.locator('#stage>.m.lead').get_attribute('data-tip'))
            expect(p.locator('#needs .acts button')).to_have_count(2,timeout=450)
            expect(p.locator('#needs')).to_contain_text('Solicitud oculta')
            self.assertNotIn('prueba.txt',p.locator('#needs').inner_html())
            self.assertFalse(f.done())
            p.locator('#priv').click()
            expect(p.locator('.detail .nom')).to_have_text('Elegir una etiqueta')
            d=self.responder(p,f,boton.click,'deny')
            self.assertEqual(d['behavior'],'deny')
    def test_privado_deriva_la_pregunta_a_terminal(self):
        with prueba(self.br) as (p,evento,pool):
            x=dict(tool_name='AskUserQuestion',tool_use_id='q',
                tool_input=dict(questions=[dict(question='¿Usar la etiqueta de ensayo?',header='Ensayo',
                  options=[dict(label='Etiqueta ficticia'),dict(label='no')],multiSelect=False)]))
            evento('PreToolUse',**x)
            f=pool.submit(evento,'PermissionRequest',**x)
            no=p.locator('#needs .op[data-r="no"]')
            expect(no).to_be_visible()
            pid=no.evaluate('b=>b.peticion')
            no.focus()
            p.locator('#priv').click()
            expect(p.locator('#needs .acts button')).to_have_count(0,timeout=500)
            self.assertNotIn('Etiqueta ficticia',p.locator('#needs').inner_text())
            self.assertNotIn('¿Usar la etiqueta',p.locator('#needs').inner_text())
            self.assertEqual(f.result(timeout=2),b'')
            p.locator('#priv').click()
            expect(p.locator('#needs')).to_contain_text('terminal')
            expect(no).to_have_count(0)
    def test_privado_no_amplia_el_plazo(self):
        with prueba(self.br,'--espera-permiso','1.4') as (p,evento,pool):
            x=dict(tool_name='Read',tool_input=dict(file_path='muestra.txt'),tool_use_id='vence')
            evento('PreToolUse',**x)
            f=pool.submit(evento,'PermissionRequest',**x)
            expect(p.locator('#needs .si')).to_be_visible()
            p.locator('#priv').click()
            expect(p.locator('#needs')).to_contain_text('Venció',timeout=2400)
            self.assertEqual(f.result(timeout=1),b'')
            p.locator('#priv').click()
            expect(p.locator('#needs .acts button')).to_have_count(0)
            expect(p.locator('#needs')).to_contain_text('Responde en la terminal')
            expect(p.locator('#needs')).not_to_contain_text('Permitido')
    def test_denegacion_explicita_y_no_automatica(self):
        self.denegar_con_teclado(False)
    def test_denegacion_con_peticion_diferida(self):
        self.denegar_con_teclado(True)
    def denegar_con_teclado(self,diferir):
        with prueba(self.br) as (p,evento,pool):
            if diferir:
                # Reproduce una petición que sale después de procesar Enter.
                # Solo introduce latencia; usa la misma URL y el servidor real.
                p.evaluate('''() => {
                  const real = window.fetch.bind(window);
                  window.fetch = async (...a)=>{
                    if(a[0] === "responder") await new Promise(f=>setTimeout(f,70));
                    return real(...a);
                  };
                }''')
            x=dict(tool_name='Read',tool_input=dict(file_path='fotograma.txt'),tool_use_id='leer')
            evento("PreToolUse",**x)
            f=pool.submit(evento,"PermissionRequest",**x)
            b=p.locator('#needs .nega[data-r="no"]')
            expect(b).to_be_visible()
            b.evaluate('e=>e.click()')
            p.wait_for_timeout(160)
            self.assertFalse(f.done(),'Un evento sintético no es una decisión humana')
            b.focus();expect(b).to_be_focused()
            d=self.responder(p,f,lambda:p.keyboard.press('Enter'),'deny')
            self.assertEqual(d['behavior'],'deny')
            self.assertNotIn('updatedInput',d)
    def test_permitir_solo_el_permiso_del_simulador(self):
        with prueba(self.br) as (p,evento,pool):
            x=dict(tool_name='Read',tool_input=dict(file_path='simulado.txt'),tool_use_id='s')
            evento("PreToolUse",**x)
            f=pool.submit(evento,"PermissionRequest",**x)
            b=p.locator('#needs .si[data-r="si"]')
            expect(b).to_be_visible()
            self.assertFalse(f.done())
            d=self.responder(p,f,b.click,'allow')
            self.assertEqual(d,{'behavior':'allow'})
            evento('PostToolUse',**x,tool_response='Solo datos de ensayo')
            expect(p.locator('#needs')).to_contain_text('Permitido',timeout=1500)
    def test_cierre_sin_confirmacion_no_es_permiso(self):
        with prueba(self.br,'--espera-permiso','2') as (p,evento,pool):
            x=dict(tool_name='Read',tool_input=dict(file_path='simulado.txt'),tool_use_id='vencido')
            evento("PreToolUse",**x)
            f=pool.submit(evento,"PermissionRequest",**x)
            # El cambio de estado observado por SSE llega antes que la respuesta HTTP.
            def cerrar(ruta):
                evento('SessionEnd',reason='exit')
                time.sleep(.2)
                ruta.fulfill(status=409,json={'ok':False})
            p.route('**/responder',cerrar)
            p.locator('#needs .si[data-r="si"]').click()
            expect(p.locator('#needs')).to_contain_text('Caducó',timeout=1250)
            expect(p.locator('#needs')).not_to_contain_text('Permitido')
            self.assertEqual(f.result(timeout=1),b'')
    def test_solo_terminal(self):
        with prueba(self.br,'--espera-permiso','0') as (p,evento,pool):
            x=dict(tool_name='Read',tool_input=dict(file_path='carta.txt'),tool_use_id='leer')
            p.wait_for_timeout(350)
            evento("PreToolUse",**x)
            f=pool.submit(evento,"PermissionRequest",**x)
            self.assertEqual(f.result(timeout=1),b'')
            expect(p.locator('#needs')).to_contain_text('Responde en la terminal')
            self.assertEqual(p.locator('#needs button[data-r]').count(),0)
if __name__=='__main__':unittest.main(verbosity=2)
