"""Varios hilos del mismo canal: comparar ramas y sesiones principales."""
from pathlib import Path
import os,json,argparse
from pantalla import prueba
from mapa import medir,VENTANAS
from playwright.sync_api import expect,sync_playwright

def escenarios(br,escenario,salida):
    with prueba(br,proyecto='/equipos/ensayo') as (p,evento,pool):
        for i,numero in enumerate(escenario):
            s='s'+str(i) if i else 'control'
            if i:
                evento('SessionStart',source='startup',session_id=s)
                evento('UserPromptSubmit',prompt='Preparar entrega de prueba '+str(i),session_id=s)
            for j in range(numero-1):
                tid='t'+str(i)+'-'+str(j)
                evento('PreToolUse',session_id=s,tool_name='Agent',tool_input=dict(description='Verificar fuentes '+str(j),subagent_type='Explore'),tool_use_id=tid)
                evento('SubagentStart',session_id=s,agent_id=tid,agent_type='Explore')
        n=sum(escenario)
        expect(p.locator('#stage>.m:not([hidden]):not(.new)')).to_have_count(n)
        p.evaluate('document.fonts.ready')
        for modo in ['orbit','tree']:
            p.locator('#menu').click()
            p.locator('#lay [data-v="'+modo+'"]').click()
            p.keyboard.press('Escape');p.mouse.move(2,2)
            for w,h in VENTANAS:
                p.set_viewport_size(dict(width=w,height=h))
                r=medir(p);r['equipo']=escenario
                assert r['modo']==modo,r
                if r['fuera'] and r['scroll']>0:
                    if w>640:assert p.locator('#stage').get_attribute('data-fichas')==str(n),r
                    ultimo=p.locator('#stage>.m:not([hidden])').last
                    ultimo.focus()
                    r['alcanzable']=ultimo.evaluate("""x=>{
                        const s=x.parentNode.getBoundingClientRect(),b=x.getBoundingClientRect();
                        return b.top>=s.top-1&&b.bottom<=s.bottom+1&&s.left<=b.left+1&&s.right>=b.right-1
                      }""")
                r['ok']=r['n']==r['visibles']==n and not (r['cruces'] or r['desborde']>0 or (r['fuera'] and not r.get('alcanzable')))
                if not r['ok']:print(escenario,modo,w,h,len(r['cruces']),r['fuera'],flush=True)
                if salida and w==860 and modo=='tree':
                    p.screenshot(path=salida/('equipo-'+''.join(map(str,escenario))+'.png'),animations='disabled')
                yield r
            p.set_viewport_size(dict(width=860,height=450))

if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('--salida',type=Path)
    salida=ap.parse_args().salida
    if salida:salida.mkdir(parents=True,exist_ok=True)
    with sync_playwright() as pw:
        with pw.chromium.launch(executable_path=os.environ.get('CHROMIUM'),args=['--disable-background-networking']) as br:
            casos=[r for equipo in [[1,1],[3,3],[1]*6,[8,2],[3,3,4],[1]*10] for r in escenarios(br,equipo,salida)]
    if salida:(salida/'matriz.json').write_text(json.dumps(casos,ensure_ascii=False,indent=2))
    fallos=[c for c in casos if not c['ok']]
    assert not fallos,(len(fallos),len(casos))
    print(len(casos),'casos OK')
