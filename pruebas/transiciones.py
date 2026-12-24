"""Prueba en movimiento: CHROMIUM=/ruta/a/chromium python3 -B pruebas/transiciones.py.
Mide geometría por cuadro en el navegador; no confundir con inspección de píxeles.
"""
import json
import os
from playwright.sync_api import expect, sync_playwright

from mapa import preparar
from pantalla import prueba

# No congelar las animaciones para probar una transición. Solo se excluyen
# elementos ocultos, retirados o con menos del 3 % de opacidad (entrada).
MEDIR = """()=>{
  const mapa=document.getElementById('stage'), errores=[], botones=new Set();
  let cuadros=0, activo=true;
  function medir(){
    if(!activo)return;
    cuadros++;
    const zona=mapa.getBoundingClientRect();
    const cajas=[...mapa.querySelectorAll(':scope>.m:not([hidden]):not(.fold)')]
      .filter(t=>Number(getComputedStyle(t).opacity)>.03).map(t=>t.getBoundingClientRect());
    cajas.forEach((a,i)=>{
      if(!mapa.classList.contains('lista') && (a.left<zona.left-2||a.right>zona.right+2||
          a.top<zona.top-2||a.bottom>zona.bottom+2))errores.push([cuadros,'fuera',i]);
      cajas.slice(i+1).forEach((b,j)=>{
        const ancho=Math.min(a.right,b.right)-Math.max(a.left,b.left);
        const alto=Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top);
        if(ancho>1 && alto>1)errores.push([cuadros,'cruce',i,i+j+1]);
      });
    });
    const b=document.querySelector('#needs .si');
    if(b?.getClientRects().length){
      const {x,y,width,height}=b.getBoundingClientRect();
      botones.add([x,y,width,height].map(v=>v.toFixed(1)).join('/'));
    }
    requestAnimationFrame(medir);
  }
  medir();
  window.terminarMuestra=()=>{activo=false;return {cuadros,errores:errores.slice(0,3),destinos:botones.size,rectangulos:[...botones].slice(0,4)}};
}"""

def medir(p, nombre, accion, con_permiso=True):
    p.evaluate(MEDIR)
    accion()
    # Incluye el final de la transición y varios cuadros después.
    p.evaluate("""async()=>{
      const t=performance.now();
      for(let n=0;n<6 || performance.now()-t<960;n++)await new Promise(requestAnimationFrame);
    }""")
    r=p.evaluate('terminarMuestra()')
    assert r['cuadros']>=6 and not r['errores'] and r['destinos']==int(con_permiso),(nombre,r)
    print(nombre,r['cuadros'],'cuadros, destinos distintos del permiso:',r['destinos'],flush=True)

def probar(br,n,ancho,alto):
    with prueba(br,proyecto='/proyectos/tienda',espera_hook=45) as (p,evento,pool):
        p.set_viewport_size(dict(width=ancho,height=alto))
        p.emulate_media(reduced_motion='no-preference')
        p.evaluate('document.fonts.ready')
        p.mouse.move(1,1)
        futuro=None
        def inicio():
            nonlocal futuro
            futuro=preparar(evento,pool,n)
            expect(p.locator('#needs .nega')).to_be_visible()
        def vista(modo):
            p.locator('#menu').click()
            p.locator(f'#lay [data-v="{modo}"]').click()
            p.keyboard.press('Escape')
            expect(p.locator('#menu')).to_be_focused()
        print(n,'agentes',ancho,alto,flush=True)
        medir(p,'llegada',inicio)
        expect(p.locator('#stage>.m:not([hidden]):not(.new)')).to_have_count(n)
        p.evaluate("window.fichasIniciales=[...document.querySelectorAll('#stage>.m')]")
        for nombre,modo in [('horizontal','tree'),('órbita','orbit')]:
            medir(p,nombre,lambda:vista(modo))
        for accion in ['plegar','abrir']:
            medir(p,accion,p.locator('#plegar').click)
        for accion in ['privado','mostrar']:
            medir(p,accion,p.locator('#priv').click)
        expect(p.locator('#needs .q')).to_be_focused()
        assert p.evaluate("fichasIniciales.every(t=>t.isConnected)")
        assert not futuro.done(),'Ni cambiar el mapa ni recuperar el foco equivale a responder'
        with p.expect_response(lambda r:r.url.endswith('/responder')) as acuse:
            p.locator('#needs .nega').click()
        assert acuse.value.ok
        assert json.loads(futuro.result(timeout=3))['hookSpecificOutput']['decision']['behavior']=='deny'
        # Al no haber botones de decisión, el mapa tampoco puede invadir el panel.
        for accion in ['plegar sin solicitud','abrir sin solicitud']:
            medir(p,accion,p.locator('#plegar').click,con_permiso=False)

if __name__=='__main__':
    with sync_playwright() as pw:
        with pw.chromium.launch(executable_path=os.environ.get('CHROMIUM'),args=['--disable-background-networking']) as br:
            probar(br,6,641,480)  # Horizontal elige lista; vuelve a Órbita con Esc.
            probar(br,6,860,450)
            probar(br,6,1366,768)
            probar(br,10,860,450)
