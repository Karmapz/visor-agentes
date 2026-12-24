from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import os,subprocess,tempfile

with tempfile.TemporaryDirectory() as carpeta, sync_playwright() as pw:
    ruta=Path(carpeta)/'demo.html'
    subprocess.run(['node','visor/demo-portatil.mjs',str(ruta)],check=True)
    with pw.chromium.launch(executable_path=os.environ.get('CHROMIUM')) as br:
        for w,h in [(1366,768),(390,844)]:
            p=br.new_page(viewport={'width':w,'height':h})
            errores=[]
            p.on('pageerror',lambda e:errores.append(str(e)))
            p.on('request',lambda r:errores.append(r.url[:80]) if r.url.startswith('http') else None)
            p.goto(ruta.as_uri())
            expect(p.locator('#needs .need').first).to_be_visible(timeout=3000)
            expect(p.locator('#needs')).to_contain_text('Solo lectura')
            expect(p.locator('#needs .acts button')).to_have_count(0)
            p.evaluate('document.fonts.ready')
            p.wait_for_timeout(600)
            p.screenshot(path=f'resultados/demo-{w}.png',animations='disabled')
            if w<640:
                assert p.locator('#needs').bounding_box()['y'] < p.locator('#stage').bounding_box()['y']
            p.locator('#priv').click()
            expect(p.locator('#chHud')).to_contain_text('PRIVADO')
            p.screenshot(path=f'resultados/demo-privado-{w}.png',animations='disabled')
            p.locator('#priv').click()
            p.locator('#planToggle').click()
            expect(p.locator('#plan')).to_be_hidden()
            assert not errores,errores
            p.close()
