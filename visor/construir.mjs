#!/usr/bin/env node
// Construye la página en vivo (pagina.html) a partir de la maqueta: node visor/construir.mjs
// La maqueta es la fuente del diseño. Aquí solo se le quita la sesión de demostración y se le pone vivo.js,
// que la alimenta con las fotos del servidor. Si cambia la maqueta, se vuelve a ejecutar.
import fs from "node:fs";
import { VERSION, ROTULO } from "./version.mjs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
let h = fs.readFileSync(path.join(AQUI, "..", "maqueta_visor.html"), "utf8");
const cambios = [];
function cambiar(nombre, de, a) {
  const n = typeof de === "string" ? h.split(de).length - 1 : (h.match(new RegExp(de.source, de.flags.includes("g") ? de.flags : de.flags + "g")) || []).length;
  if (n !== 1) throw new Error(`«${nombre}»: esperaba 1 coincidencia en la maqueta y hay ${n}. ¿Cambió la maqueta?`);
  h = h.replace(de, a); cambios.push(nombre);
}
// La maqueta es un fragmento (sin <html> ni <head>): se completa como documento. La clave la pone el servidor al servir la página
cambiar("título", /<title>[^<]*<\/title>\n/, "");
h = '<!doctype html>\n<html lang="es" data-modo="">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1">\n<meta name="visor-clave" content="">\n<meta name="application-version" content="' + VERSION + '">\n<title>BlinkDeck</title>\n' + h;
cambiar("cuerpo", "</style>\n", "</style>\n</head>\n<body>\n");
cambiar("ventana", /<meta name="claude:viewport-fit-sides"[^>]*>\n/, "");
// Letras locales (visor/fuentes, licencia OFL): la página no pide nada a internet
const letra = (fam, arch, peso) => `@font-face{font-family:"${fam}";font-weight:${peso};font-style:normal;font-display:swap;src:url(fuentes/${arch}-latin-${peso}-normal.woff2) format("woff2")}`;
cambiar("letras", /<link rel="preconnect" href="https:\/\/fonts\.googleapis\.com">\n<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com[^>]*>\n/,
  "<style>" + [letra("Big Shoulders Stencil Display", "big-shoulders-stencil-display", 600), letra("Big Shoulders Stencil Display", "big-shoulders-stencil-display", 800), letra("IBM Plex Mono", "ibm-plex-mono", 400), letra("IBM Plex Mono", "ibm-plex-mono", 500)].join("\n") + "</style>\n");
cambiar("acabado", '<link rel="stylesheet" href="visor/tubo.css">', () => "<style>\n" + fs.readFileSync(path.join(AQUI, "tubo.css"), "utf8") + "</style>");
// Sin envoltorio: vivo.js usa las funciones de dibujo de la maqueta
cambiar("abre", "<script>\n(function(){", "<script>");
cambiar("cierra", "run();requestAnimationFrame(frame);\n})();\n</script>", 'requestAnimationFrame(frame);\n</script>\n<script src="vivo.js"></script>');
// Fuera la demostración y su reloj: el tiempo lo da el servidor
cambiar("demo", /\/\/ ——— Sesión de demostración[\s\S]*?(?=\/\/ ——— Hoja de estados)/, "");
cambiar("reloj", /setInterval\(\(\)=>\{if\(paused\|\|channel!==1\)return;elapsed\+=[^\n]*\n/, "");
// Datos que llegan en vivo
cambiar("cabecera", '<div class="ch">CH 01<small>~/APP</small></div>', '<div class="ch" id="chHud">CH —<small></small></div>');
cambiar("carpetas", /<ul class="carpetas" id="carpetas">[\s\S]*?<\/ul>/, '<ul class="carpetas" id="carpetas"></ul>');
cambiar("servidor", '<span class="val ok">MAQUETA · SIN CONEXIÓN</span>', '<span class="val ok" id="srv">● EN MARCHA</span>');
cambiar("canal del menú", '$("osdCh").textContent="CH 0"+channel;', '$("osdCh").textContent=$("chOut").textContent;');
// Sin el servidor sosteniendo la petición (pid), se responde en la terminal
cambiar("terminal", 'n.estado==="pend"?(!responderAqui?', 'n.estado==="pend"?(!responderAqui||n.terminal?');
cambiar("versión", "<span>Maqueta sin conexión</span>", `<span>${ROTULO}</span>`);
h = h.replace(/\s*$/, "\n</body>\n</html>\n");
fs.writeFileSync(path.join(AQUI, "pagina.html"), h);
console.log(`pagina.html lista (${cambios.length} cambios sobre la maqueta, ${Math.round(h.length / 1024)} KB)`);
