"""Varía la ventana con los mismos agentes y nombres largos.
python3 pruebas/ventanas.py --salida ../matriz
"""
from pathlib import Path
import argparse,json,os,time
from pantalla import prueba
from playwright.sync_api import sync_playwright,expect

def medir(p):
    return p.evaluate("""()=>{
      const escenario=document.getElementById('stage');
      const rect=escenario.getBoundingClientRect();
      const items=[...escenario.querySelectorAll('.m:not([hidden])')];
      const cajas=items.map(b=>b.getBoundingClientRect());
      const solapan=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1 &&
                         Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1;
      const sale=b=>b.top<rect.top-1||b.bottom>rect.bottom+1||b.left<rect.left-1||b.right>rect.right+1;
      return {n:items.length,modo:mode,ancho:innerWidth,alto:innerHeight,clases:escenario.className,
          cruces:cajas.reduce((s,b,i)=>s+cajas.slice(i+1).filter(z=>solapan(b,z)).length,0),
          fuera:cajas.filter(sale).length,
          scroll:escenario.scrollHeight-escenario.clientHeight,
          desborde:document.documentElement.scrollWidth-innerWidth,
          nombreLegible:items.every(b=>{
            const t=b.querySelector('.plate');
            return t && t.textContent.trim() && t.clientWidth>0 && t.clientHeight>0 &&
              t.scrollWidth<=t.clientWidth+1;
          }),
          anchoFicha:Math.round(cajas[1].width),altoFicha:Math.round(cajas[1].height)
      };
    }""")

def probar(br,salida):
    resultados=[]
    with prueba(br,proyecto='/ejemplo/taller') as (p,evento,pool):
        p.set_default_timeout(12000)
        for i in range(1,30):
            texto=f'Lote {i:02} de pedidos en la tienda de prueba con inventario'
            evento('PreToolUse',tool_name='Agent',tool_input={'description':texto,'subagent_type':'Explore'},tool_use_id='a'+str(i))
            evento('SubagentStart',agent_id='ag'+str(i),agent_type='Explore')
            n=i+1
            if n not in (7,15,30):continue
            expect(p.locator('#stage>.m:not([hidden])')).to_have_count(n,timeout=10000)
            p.evaluate('document.fonts.ready')
            for modo in ['orbit','tree']:
                p.locator('#menu').click()
                p.locator('#lay [data-v="'+modo+'"]').click()
                p.keyboard.press('Escape')
                p.mouse.move(2,2)
                for ancho,alto in [(1920,1080),(1366,768),(1024,576),(860,450),(760,410),(641,480),(640,480),(605,650),(390,844)]:
                    p.set_viewport_size({'width':ancho,'height':alto})
                    p.wait_for_timeout(410)
                    r=medir(p)
                    assert r['modo']==modo and r['n']==n,r
                    if r['scroll']>0 and ancho>560:
                        r['indicador']=p.locator('#stage').get_attribute('data-fichas')
                        assert r['indicador']==str(n),r
                        ultimo=p.locator('#stage>.m:not([hidden])').last
                        ultimo.focus()
                        r['ultimo_accesible']=p.evaluate("""()=>{
                            const c=document.activeElement.getBoundingClientRect();
                            const s=document.getElementById('stage').getBoundingClientRect();
                            return c.top>=s.top-1 && c.bottom<=s.bottom+1; }""")
                    if (ancho in (1366,760) and n==30) or (ancho==390 and n==7):
                        p.screenshot(path=salida/f'{n}-{modo}-{ancho}.png',animations='disabled')
                    print(n,modo,ancho,r['clases'],r['cruces'],r['fuera'],r['desborde'],r['anchoFicha'],r['altoFicha'],flush=True)
                    resultados.append(r)
                p.set_viewport_size({'width':860,'height':450})
                p.wait_for_timeout(420)
    return resultados

if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('--salida',required=True,type=Path)
    salida=ap.parse_args().salida
    salida.mkdir(parents=True,exist_ok=True)
    with sync_playwright() as pw:
        with pw.chromium.launch(executable_path=os.environ.get('CHROMIUM'),args=['--disable-background-networking']) as br:
            resultados=probar(br,salida)
    (salida/'matriz.json').write_text(json.dumps(resultados,indent=2,ensure_ascii=False))
    fallos=[r for r in resultados if r['cruces'] or r['desborde']>0 or not r['nombreLegible'] or
           (r['fuera'] and not r.get('ultimo_accesible'))]
    assert not fallos,(len(fallos),fallos[:2])
    print(len(resultados),'casos OK')
