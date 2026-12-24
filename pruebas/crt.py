"""Regresión del tubo y de sus mandos: CHROMIUM=/ruta/a/chromium python3 -B pruebas/crt.py.
Solo eventos de la demo en HOME efímero. No se usan cuentas ni herramientas reales.
"""
import json, os
from playwright.sync_api import expect, sync_playwright
from mapa import preparar
from pantalla import esperar_estado, prueba

TONOS=('#f1bd7a','#f2a48a','#c9b6f2','#efe6d2','#000000','#ffffff','#0000ff','#660033',
       '#004b24','#777777','#120623','#ff0000','#00ff00','#00040a','#5961a3','#8080ff')

def movilidad(p,quieto):
    # No basta con la clase CSS: comprueba que la fase del canvas también se detenga.
    def estado():
        return p.evaluate("""()=>[getComputedStyle(document.querySelector('#stage>.m')).animationName,
                 document.getElementById('hum').style.transform, ph, reduce]""")
    antes=estado()
    p.evaluate('''async()=>{for(let i=0;i<8;i++)await new Promise(requestAnimationFrame)}''')
    despues=estado()
    assert despues[3] == quieto and (despues[0]=='none') == quieto,(antes,despues)
    assert (antes[2]==despues[2]) == quieto,(antes,despues)

def movimiento(br):
    with prueba(br) as (p,evento,_):
        evento('PreToolUse',tool_name='Read',tool_input={'file_path':'prueba.csv'})
        expect(p.locator('#stage>.m:not(.new)')).to_have_count(1)
        movilidad(p,True)
        p.emulate_media(reduced_motion='no-preference')
        esperar_estado(p,'!reduce')
        movilidad(p,False)
        p.emulate_media(reduced_motion='reduce')
        esperar_estado(p,'reduce')
        movilidad(p,True)
        p.locator('#menu').click()
        p.locator('#mov [data-v=menos]').click()
        p.keyboard.press('Escape')
        p.emulate_media(reduced_motion='no-preference')
        movilidad(p,True)
        assert p.locator('#mov [aria-checked=true]').get_attribute('data-v')=='menos'
        p.reload()
        expect(p.locator('#stage>.m:not(.new)')).to_have_count(1)
        movilidad(p,True)
        p.locator('#menu').click()
        p.locator('#mov [data-v=normal]').click()
        p.keyboard.press('Escape')
        movilidad(p,False)

def contraste(p):
    # Verifica estilos resueltos, no una lista de hexadecimales. El patrón de referencia
    # es más claro que el vidrio. Esta muestra no sustituye una auditoría de accesibilidad.
    filas=p.evaluate("""tonos=>{
      const $=s=>document.querySelector(s), css=(s,k='color')=>getComputedStyle($(s))[k];
      const c=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
      function lum(color){
        c.fillStyle=color;c.fillRect(0,0,1,1);
        return [...c.getImageData(0,0,1,1).data].slice(0,3).map(n=>n/255)
          .map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
          .reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);
      }
      function relacion(a,b){
        const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
      }
      const permiso=()=>[css('.need .k'),css('.need .si','backgroundColor'),css('.need .nega'),css('#sWaitBox')].join('/');
      const fijo=permiso(), r=[],el=$('#mainColor'), op='#sig [aria-checked=true]';
      for(const tono of tonos){
        el.value=tono;el.dispatchEvent(new Event('input',{bubbles:true}));
        for(const [i,b] of document.querySelectorAll('#brillo button').entries()){
          b.click();
          const elegido=getComputedStyle(document.documentElement).getPropertyValue('--main').trim();
          r.push({tono,brillo:i+1,colorExacto:i!==2||tono===elegido,
            intacto:permiso()===fijo,guardado:localStorage.getItem('visor-main')===tono&&el.value===tono,
            minimo:Math.min(relacion(css('.m.lead .plate'),'#1a211c'),relacion(css('#chHud'),'#151917'),
              relacion(css('.osd-tabs button[aria-selected=true]'),'#1a211c'),relacion(css(op),css(op,'backgroundColor')),
              relacion(css('#chOut'),css('#chOut','backgroundColor')))});
        }
      }
      return r;
    }""",TONOS)
    assert len(filas)==5*len(TONOS)
    for f in filas:
        assert f['colorExacto'] and f['intacto'] and f['guardado'] and f['minimo']>=4.5,f
    print(len(filas),'pares color/brillo, contraste mínimo de texto: %.2f'%min(r['minimo'] for r in filas),flush=True)

def bordes(p):
    for w,h in [(320,568),(375,667),(480,320),(560,600),(640,360),(641,480),(860,450),(1024,576),(1366,768),(1920,1080)]:
        p.set_viewport_size(dict(width=w,height=h))
        p.evaluate('scrollTo(0,0)')
        fallos=p.evaluate("""async()=>{
          for(let i=0;i<5;i++)await new Promise(requestAnimationFrame);
          const $=s=>document.querySelector(s),tubo=$('#screen'),b=tubo.getBoundingClientRect();
          const [rx,ry]=getComputedStyle(tubo).borderTopLeftRadius.split(' ').map(parseFloat);
          const dentro=(x,y)=>(Math.max(b.left+rx-x,x-b.right+rx,0)/rx)**2+(Math.max(b.top+ry-y,y-b.bottom+ry,0)/ry)**2<=1;
          const canal=new Range();canal.selectNodeContents($('#chHud').firstChild);
          const partes=[canal,$('.stats>div:last-child'),$('#sWaitBox'),$('.need .si'),$('.need .nega')];
          return partes.map(el=>el.getBoundingClientRect()).filter(r=>![r.left+1,r.right-1].every(x=>
                 [r.top+1,r.bottom-1].every(y=>dentro(x,y)))).length;
        }""")
        assert not fallos,(w,h,fallos)
        p.locator('#menu').click()
        expect(p.locator('#osdX')).to_be_in_viewport(ratio=1)
        expect(p.locator('.osd-tabs [aria-selected=true]')).to_be_in_viewport(ratio=1)
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
        p.keyboard.press('Escape')

def detalle_espera(p):
    # En la foto inicial los padres pueden llegar antes que sus hijos. La ficha y
    # el historial deben explicar la misma espera, sin g2,g3 ni matrículas crudas.
    lider=p.locator('#stage>.m.lead')
    lider.click()
    expect(p.locator('.detail .now>span')).to_have_text('Espera a 3 agentes',timeout=1200)
    hijos=lider.locator('.doing .kf')
    expect(hijos).to_have_attribute('aria-label','Espera a 3 agentes')
    expect(hijos.locator('.face')).to_have_count(3)
    p.locator('.detail .cerrar').click()

def superficie(p,selector,n):
    # No basta con 24 px declarados si otro control recibe el clic en su borde.
    r=p.locator(selector).evaluate_all('''elementos=>elementos.map(el=>{
      const {width,height,x,y}=el.getBoundingClientRect();
      const recibe=(a,b)=>el.contains(document.elementFromPoint(a,b));
      return width>=24 && height>=24 && recibe(x+1,y+height/2) && recibe(x+width-1,y+height/2);
    })''')
    assert len(r)==n and all(r),(selector,r)

def objetivo_fijo(p):
    # Mientras la petición se pinta o se recupera de la pausa no se desplaza el blanco.
    p.emulate_media(reduced_motion='no-preference')
    esperar_estado(p,'!reduce')
    # Una pausa real entrega el permiso a la terminal. Medimos el repintado.
    muestras=p.evaluate("""async()=>{
      paintNeeds();
      const sal=[];
      for(let i=0;i<24;i++){
        await new Promise(requestAnimationFrame);
        sal.push([...document.querySelectorAll('.need .acts button')].map(el=>{
          const {x,y,width,height}=el.getBoundingClientRect();
          return [x,y,width,height].map(n=>Math.round(n*10)/10);
        }));
      }
      return sal;
    }""")
    assert all(len(m)==2 for m in muestras),muestras
    assert all(m==muestras[0] for m in muestras[1:]),(muestras[0],muestras[-1])

def probar(br):
    movimiento(br)
    with prueba(br,proyecto='/proyectos/tienda',espera_hook=50) as (p,evento,pool):
        futuro=preparar(evento,pool,6)
        expect(p.locator('#needs .nega')).to_be_visible()
        expect(p.locator('#stage>.m:not(.new)')).to_have_count(6)
        p.evaluate('document.fonts.ready')
        detalle_espera(p)
        superficie(p,'#plegar',1)
        p.locator('#menu').click()
        superficie(p,'.opts .sw, .pick',5)
        contraste(p)
        p.keyboard.press('Escape')
        bordes(p)
        p.set_viewport_size(dict(width=860,height=450))
        p.mouse.move(1,1)
        objetivo_fijo(p)
        assert not futuro.done(),'Los cambios visuales no deben decidir un permiso'
        with p.expect_response(lambda r:r.url.endswith('/responder')) as acuse:
            p.locator('#needs .nega').click()
        assert acuse.value.ok
        assert json.loads(futuro.result(timeout=3))['hookSpecificOutput']['decision']['behavior']=='deny'
    print('OK: movimiento, tema, bordes, objetivos estables y denegación de prueba')

if __name__=='__main__':
    with sync_playwright() as pw:
        with pw.chromium.launch(executable_path=os.environ.get('CHROMIUM'),args=['--disable-background-networking']) as br:
            probar(br)
