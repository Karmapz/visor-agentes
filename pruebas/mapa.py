"""Regresión de mapamundi con los anidamientos reales de visor/demo.mjs.
Desde la raíz: CHROMIUM=/ruta/a/chromium python3 -B pruebas/mapa.py
Las capturas y medidas son opcionales (--salida fuera del repositorio).
"""
import argparse, json, os, subprocess, tempfile
from pathlib import Path
from pantalla import prueba
from playwright.sync_api import expect, sync_playwright

VENTANAS = [(1366,768),(1024,576),(860,450),(760,410),(641,480),(605,650),(390,844)]

def preparar(evento,pool,n):
    if n==1:
        datos=dict(tool_name='Read',tool_use_id='local',tool_input=dict(file_path='ficticio.csv'))
        evento('PreToolUse',**datos)
        return pool.submit(evento,'PermissionRequest',**datos)
    with tempfile.TemporaryDirectory(prefix='visor-mapa-') as carpeta:
        salida=Path(carpeta)/'muestra.jsonl'
        subprocess.run(['node','visor/demo.mjs','--agentes',str(n-1),'--salida',str(salida)],
                       stdout=subprocess.DEVNULL,check=True)
        for linea in salida.read_text('utf-8').splitlines():
            datos=json.loads(linea)['payload']
            nombre=datos.pop('hook_event_name')
            datos.pop('session_id')  # el servidor de ensayo ya abrió la sesión
            if nombre=='PermissionRequest':return pool.submit(evento,nombre,**datos)
            if nombre!='SessionStart':evento(nombre,**datos)
    raise AssertionError('La demo no emitió la solicitud esperada')

def medir(p):
    # Tras los observadores de tamaño, no durante la animación de entrada.
    return p.evaluate("""async()=>{
      for(let i=0;i<4;i++)await new Promise(requestAnimationFrame);
      const st=document.getElementById('stage'), zona=st.getBoundingClientRect();
      const items=[...st.querySelectorAll(':scope > .m:not([hidden])')];
      const cajas=items.map(i=>i.getBoundingClientRect());
      const visibles=items.filter(i=>i.checkVisibility({opacityProperty:true})).length;
      const fuera=cajas.filter(r=>r.left<zona.left-1||r.right>zona.right+1||r.top<zona.top-1||r.bottom>zona.bottom+1).length;
      const cruces=[];
      cajas.forEach((a,i)=>cajas.slice(i+1).forEach((b,j)=>{
        const x=Math.min(a.right,b.right)-Math.max(a.left,b.left),y=Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top);
        if(x>1&&y>1)cruces.push([i,i+j+1,+x.toFixed(1),+y.toFixed(1)]);
      }));
      return {n:items.length,visibles,modo:mode,ancho:innerWidth,alto:innerHeight,
        clases:st.className,scroll:st.scrollHeight-st.clientHeight,cruces,fuera,
        desborde:document.documentElement.scrollWidth-innerWidth,
        zona:[zona.width,zona.height],cajas:cajas.map(r=>[r.x-zona.x,r.y-zona.y,r.width,r.height].map(v=>+v.toFixed(1)))};
    }""")

def probar(br,n,breve,salida):
    with prueba(br,proyecto='/proyectos/tienda',espera_hook=50) as (p,evento,pool):
        p.set_default_timeout(5000)
        f=preparar(evento,pool,n)
        b=p.locator('#needs .nega[data-r="no"]')
        expect(b).to_be_visible()
        expect(p.locator('#stage>.m:not([hidden]):not(.new)')).to_have_count(n)
        p.evaluate('document.fonts.ready')
        for modo in (['tree'] if breve else ['orbit','tree']):
            p.locator('#menu').click()
            p.locator('#lay [data-v="'+modo+'"]').click()
            p.keyboard.press('Escape')
            p.mouse.move(2,2)
            for w,h in ([(860,450)] if breve else VENTANAS):
                p.set_viewport_size({'width':w,'height':h})
                if breve:p.wait_for_timeout(2650)
                r=medir(p)
                assert (r['modo'],r['n'],r['visibles'])==(modo,n,n),r
                if r['fuera'] and r['scroll']>0 and w>560:
                    ultimo=p.locator('#stage>.m:not([hidden])').last
                    ultimo.focus()
                    r['alcanzable']=ultimo.evaluate("""x=>{
                        const s=x.parentNode.getBoundingClientRect(),b=x.getBoundingClientRect();
                        return b.top>=s.top-1&&b.bottom<=s.bottom+1&&s.left<=b.left+1&&s.right>=b.right-1
                      }""")
                if salida and w==860 and n in (6,10):
                    p.screenshot(path=salida/f'{n}-{modo}-{w}.png',animations='disabled')
                r['ok']=not (r['cruces'] or r['desborde']>0 or (r['fuera'] and not r.get('alcanzable')))
                print(n,modo,w,r['clases'],r['cruces'],r['fuera'],r['desborde'],flush=True)
                yield r
            p.set_viewport_size({'width':860,'height':450})
        assert not f.done(), 'El cambio de vista no puede decidir ni agotar la solicitud'
        # El enrutador de Playwright debe procesar el POST antes de esperar el hook.
        with p.expect_response(lambda r:r.url.endswith('/responder')) as acuse:
            b.click()
        assert acuse.value.ok
        assert json.loads(f.result(timeout=3))['hookSpecificOutput']['decision']['behavior']=='deny'

if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('--salida',type=Path)
    ap.add_argument('--breve',action='store_true',help='Solo seis agentes en Horizontal 860×450')
    args=ap.parse_args()
    if args.salida:args.salida.mkdir(parents=True,exist_ok=True)
    with sync_playwright() as pw:
        with pw.chromium.launch(executable_path=os.environ.get('CHROMIUM'),args=['--disable-background-networking']) as br:
            casos=[r for n in ([6] if args.breve else range(1,11)) for r in probar(br,n,args.breve,args.salida)]
    if args.salida:(args.salida/'matriz.json').write_text(json.dumps(casos,indent=1,ensure_ascii=False))
    fallos=[r for r in casos if not r['ok']]
    assert not fallos,(len(fallos),fallos[:1])
    print(len(casos),'casos OK')
