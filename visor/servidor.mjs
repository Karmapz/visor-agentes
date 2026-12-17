#!/usr/bin/env node
// Servidor del Visor (paso E1). Tres trabajos: recibir los avisos de Claude Code, pasarlos por el motor
// y emitir el resultado a la página por una conexión que se queda abierta. Sin dependencias.
//
//   node servidor.mjs                         en vivo: escucha los avisos en http://127.0.0.1:4747/hook
//   node servidor.mjs --repetir archivo.jsonl repite una grabación como si ocurriera ahora
//       [--velocidad 2] [--bucle] [--uso uso.json]
//   Opciones: --port 4747   --dir grabaciones   --grabar (solo para pruebas: guarda cada aviso en un archivo por día)   --espera-permiso 60 (0: no responder permisos desde el Visor)   --abrir (abre la página como ventana propia; --pestana en el navegador de siempre)   --solo-con-pagina (se apaga al cerrar la ventana)
//
// A cada aviso responde 200 vacío, de inmediato. La única excepción es un permiso mientras miras el Visor:
// se sostiene hasta que pulses Permitir o Denegar, o hasta que pase la espera; entonces la terminal pregunta como siempre.
// Los avisos y las respuestas llevan la clave de ~/.visor/clave (ver clave.mjs); sin ella se rechazan.
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { nuevo as nuevoMotor, aplicar, vista, canales, interferencias, aplicarUso, leerLineas } from "../motor/motor.mjs";
import { raizProyecto } from "./proyecto.mjs";
import { ARCHIVO_TODAS, archivoDe, estado, conectar, quitar, carpetasConocidas, puertoDe } from "./canales.mjs";
import { exec } from "node:child_process";
import { SeguidorUso } from "../motor/uso.mjs";
import { leerClave, mismaClave } from "./clave.mjs";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const tiene = (n) => process.argv.includes("--" + n);
const arg = (n, d) => { const i = process.argv.indexOf("--" + n); return i > -1 ? process.argv[i + 1] : d; };
const PUERTO = Number(arg("port", process.env.VISOR_PORT || 4747));
const DIR = path.resolve(arg("dir", process.env.VISOR_DIR || path.join(AQUI, "..", "grabaciones")));
const REPETIR = arg("repetir", null), VEL = Number(arg("velocidad", 1)) || 1, GRABAR = tiene("grabar") && !tiene("sin-grabar") && !REPETIR;
let ESPERA_PERMISO = Math.max(0, Math.min(120, Number(arg("espera-permiso", 60)) || 0)) * 1000;   // MENÚ › AVISOS › ESPERA la cambia
const CLAVE = leerClave();
// Un canal por proyecto: el motor pregunta aquí de qué repositorio es cada carpeta.
const nuevo = () => nuevoMotor({ raiz: raizProyecto });
/** Lo que se manda a la página: las sesiones y, agrupadas, los canales. */
function foto(E, t, extra) { const sesiones = vista(E, t); return { ahora: t, ...extra, sesiones, canales: canales(sesiones), interferencias: interferencias(E, t) }; }

let E = nuevo(), avisos = 0, historial = [];

// ——— Historial para repetir arrastrando: los avisos del día, sin los textos largos que el motor no usa ———
const MAX_HISTORIAL = 60000;
function aligerar(v, d = 0) {
  if (typeof v === "string") return v.length > 1500 ? v.slice(0, 1500) : v;
  if (!v || typeof v !== "object" || d > 6) return v;
  if (Array.isArray(v)) return v.slice(0, 50).map((x) => aligerar(x, d + 1));
  const o = {}; for (const k in v) o[k] = aligerar(v[k], d + 1); return o;
}
function guardar(reg) {
  const p = reg.payload, ligero = { ...p };
  if (p.tool_input) ligero.tool_input = aligerar(p.tool_input);
  if (p.tool_response) ligero.tool_response = aligerar(p.tool_response);
  historial.push({ ts: reg.ts, payload: ligero });
  if (historial.length > MAX_HISTORIAL) historial.splice(0, historial.length - MAX_HISTORIAL);
}
/** La foto de un instante pasado: se repiten los avisos hasta ese momento. Los tokens son los de ahora. */
function fotoEn(t) {
  const E2 = nuevo();
  for (const r of historial) { if (Date.parse(r.ts) > t) break; try { aplicar(E2, r); } catch {} }
  for (const sid of E2.orden) for (const aid in E2.sesiones[sid].agentes) { const u = E.sesiones[sid]?.agentes[aid]?.uso; if (u) E2.sesiones[sid].agentes[aid].uso = u; }
  return foto(E2, t, { pasado: true });
}
// Con --solo-con-pagina (el arranque invisible de Visor.vbs) el Visor se apaga solo 20 s después de cerrar su ventana
let ultimaPagina = Date.now() + 40000;
if (tiene("solo-con-pagina")) setInterval(() => { if (!clientes.size && Date.now() - ultimaPagina > 20000) { console.log("Ventana cerrada: el Visor se apaga."); process.exit(0); } }, 5000).unref();
const clientes = new Set(), rutas = new Map();   // rutas: sesión → archivo de conversación (de ahí salen los tokens)

// ——— Emisión: una foto completa cada vez que algo cambia ———
let pendiente = null;
function emitir() { if (pendiente) return; pendiente = setTimeout(() => { pendiente = null; ahora(); }, 40); }
function ahora() {
  if (!clientes.size) return;
  let dato; try { dato = JSON.stringify(foto(E, Date.now())); } catch (e) { return console.error("no se pudo armar la foto:", e.message); }
  for (const c of clientes) c.write(`data: ${dato}\n\n`);
}
// El ánimo caduca y «sin noticias» aparece con el tiempo: mientras haya sesiones abiertas, una foto por segundo.
setInterval(() => { if (clientes.size && E.orden.some((id) => E.sesiones[id].fin == null)) ahora(); }, 1000);

// ——— Tokens: se leen del archivo de conversación, nunca de los avisos. Solo lo nuevo de cada archivo ———
const usoPendiente = new Map(), seguidores = new Map();
function leerTokens(sid) {
  const ruta = rutas.get(sid); if (!ruta) return;
  let seg = seguidores.get(sid); if (!seg) seguidores.set(sid, seg = new SeguidorUso());
  try {
    const { cambio, uso, titulo } = seg.leer(ruta); if (!cambio && !seg.faltan?.size) return;
    if (titulo && E.sesiones[sid] && !E.sesiones[sid].tituloFijo) E.sesiones[sid].titulo = titulo;
    // Un subagente puede escribir su archivo antes de que llegue su aviso de nacimiento: se reintenta en la siguiente lectura.
    seg.faltan = new Set(); for (const aid in uso) if (!aplicarUso(E, sid, aid, uso[aid])) seg.faltan.add(aid);
    emitir();
  }
  catch (e) { /* si el archivo cambia de formato o no está, el Visor sigue y solo faltan las cifras */ }
}
function programarTokens(sid) { if (usoPendiente.has(sid)) return; usoPendiente.set(sid, setTimeout(() => { usoPendiente.delete(sid); leerTokens(sid); }, 500)); }
if (!REPETIR) setInterval(() => { for (const sid of E.orden) if (E.sesiones[sid].fin == null) leerTokens(sid); }, 3000);
// El nombre de cada sesión (p. ej. el título del hilo) está en ~/.claude/sessions/<pid>.json. Si Claude lo inventó
// a partir de la carpeta («carpeta-21»), no sirve y la tarjeta sigue usando tu petición.
// Títulos de los hilos tal como los muestra la app de Claude. La app guarda uno por hilo en
// %LOCALAPPDATA%\Claude-Data\<perfil>\claude-code-sessions\<org>\<cuenta>\local_*.json, enlazado por cliSessionId.
// Esos archivos tienen además datos sensibles: de cada uno solo se toman cliSessionId y title.
const titulosApp = new Map(), leidos = new Map(); // cliSessionId → título; archivo → mtime
function buscarLocales(dir, prof, out) {
  let es = []; try { es = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of es) {
    const p = path.join(dir, e.name);
    if (e.isDirectory() && prof < 4) buscarLocales(p, prof + 1, out);
    else if (e.isFile() && /^local_.*\.json$/.test(e.name)) out.push(p);
  }
}
function leerTitulosApp() {
  const base = process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "Claude-Data") : null;
  if (!base) return;
  let perfiles = []; try { perfiles = fs.readdirSync(base); } catch { return; }
  const archivos = [];
  for (const pf of perfiles) buscarLocales(path.join(base, pf, "claude-code-sessions"), 0, archivos);
  for (const f of archivos) {
    try {
      const m = fs.statSync(f).mtimeMs; if (leidos.get(f) === m) continue; leidos.set(f, m);
      const d = JSON.parse(fs.readFileSync(f, "utf8"));
      if (d.cliSessionId && d.title) titulosApp.set(String(d.cliSessionId), String(d.title).slice(0, 200));
    } catch {}
  }
}
function ponerTitulo(s, t) { if (!s || !t || s.titulo === t) return false; s.titulo = t; s.tituloFijo = true; return true; }
function leerNombres() {
  let cambio = false;
  leerTitulosApp();
  for (const [id, t] of titulosApp) if (ponerTitulo(E.sesiones[id], t)) cambio = true;
  const dir = path.join(os.homedir(), ".claude", "sessions"); let archivos = [];
  try { archivos = fs.readdirSync(dir).filter((f) => f.endsWith(".json")); } catch { archivos = []; }
  for (const f of archivos) {
    try {
      const d = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
      if (!d.name || d.nameSource === "derived" || titulosApp.has(d.sessionId)) continue;
      if (ponerTitulo(E.sesiones[d.sessionId], String(d.name).slice(0, 200))) cambio = true;
    } catch {}
  }
  if (cambio) emitir();
}
if (!REPETIR) setInterval(leerNombres, 5000);

// ——— Permisos que se pueden responder desde el Visor ———
// Solo se sostienen si alguna página del Visor está a la vista (la página lo dice cada 20 s y al cambiar de pestaña).
const permisos = new Map(), presencia = new Map();
// Con RESPONDER: NO en el menú, la página solo mira: no cuenta para sostener permisos.
const hayQuienMire = () => { const t = Date.now(); for (const [k, v] of presencia) { if (t - v.t > 45000) presencia.delete(k); else if (v.visible && v.responder) return true; } return false; };
function sostener(reg, res) {
  const p = reg.payload, id = Math.random().toString(36).slice(2, 10), s = E.sesiones[p.session_id];
  const preg = p.tool_name === "AskUserQuestion";
  const n = s && [...s.necesita].reverse().find((x) => !x.pid && (preg ? x.tipo === "ask" && x.unica : x.tipo === "perm")); if (!n) return false;
  n.pid = id;
  const per = { id, res, sid: p.session_id, n, payload: p, timer: setTimeout(() => soltar(id, null), ESPERA_PERMISO) };
  permisos.set(id, per); res.on("close", () => { if (permisos.has(id)) soltar(id, null, true); });
  emitir(); return true;
}
/** decision: "allow", "deny", "answer" (con la opción elegida) o null (sin respuesta: la terminal pregunta como siempre). */
function soltar(id, decision, cerrada, opcion) {
  const per = permisos.get(id); if (!per) return false;
  permisos.delete(id); clearTimeout(per.timer); delete per.n.pid;
  if (!cerrada) {
    if (!decision) { per.res.writeHead(200); per.res.end(); }
    else { per.res.writeHead(200, { "content-type": "application/json" });
      // Una pregunta se contesta dejando pasar la herramienta con la respuesta ya puesta: { questions, answers: { pregunta: opción } }
      const dec = decision === "answer" ? { behavior: "allow", updatedInput: { ...per.payload.tool_input, answers: { [per.n.pregunta]: opcion } } }
        : decision === "allow" ? { behavior: "allow" } : { behavior: "deny", message: "Denegado desde el Visor" };
      per.res.end(JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: dec } })); }
  }
  // Un permiso denegado no trae aviso de cierre: se anota aquí para que el agente salga de la espera.
  if (decision === "deny") { const p = per.payload;
    recibir({ ts: new Date().toISOString(), via: "visor", payload: { session_id: p.session_id, cwd: p.cwd, hook_event_name: "PermissionDenied", tool_name: p.tool_name, tool_input: p.tool_input, tool_use_id: per.n.tuid, reason: "desde el Visor", ...(p.agent_id ? { agent_id: p.agent_id, agent_type: p.agent_type } : {}) } }); }
  emitir(); return true;
}

// ——— Entrada de un aviso ———
function archivoDeHoy() { return path.join(DIR, `eventos-${new Date().toISOString().slice(0, 10)}.jsonl`); }
function recibir(reg) {
  avisos++;
  if (GRABAR) { try { fs.appendFileSync(archivoDeHoy(), JSON.stringify(reg) + "\n"); } catch (e) { console.error("no se pudo grabar:", e.message); } }
  const p = reg.payload;
  guardar(reg);
  try { aplicar(E, reg); } catch (e) { console.error("el motor no entendió un aviso:", p?.hook_event_name, e.message); }
  if (p?.session_id && typeof p.transcript_path === "string" && p.transcript_path.endsWith(".jsonl") && !REPETIR) { rutas.set(p.session_id, p.transcript_path); programarTokens(p.session_id); }
  emitir();
}

// ——— Canales: qué está conectado. Las conexiones de una versión anterior se ponen al día al arrancar ———
function listaCanales() {
  const o = { puerto: PUERTO, clave: CLAVE }, todas = estado(ARCHIVO_TODAS, o);
  return { todas: todas.conectada, carpetas: carpetasConocidas().map((x) => ({ carpeta: x.carpeta, ver: corta(x.carpeta), conectada: estado(archivoDe(x.carpeta), o).conectada })) };
}
// Tu carpeta personal se escribe «~» para que se lea el final de la ruta, que es lo que distingue cada proyecto
const CASA = os.homedir();
const corta = (c) => (c.toLowerCase().startsWith(CASA.toLowerCase()) ? "~" + c.slice(CASA.length) : c);
function ponerAlDia() {
  if (REPETIR) return;
  const o = { puerto: PUERTO, clave: CLAVE };
  for (const archivo of [ARCHIVO_TODAS, ...carpetasConocidas(200).map((x) => archivoDe(x.carpeta))]) {
    // Solo las conexiones de este mismo puerto: un Visor de prueba en otro puerto no se queda con las tuyas
    try { if (puertoDe(archivo) !== PUERTO) continue; const e = estado(archivo, o); if (e.conectada && !e.alDia) { conectar(archivo, o); console.log("Puesta al día la conexión de " + archivo); } } catch {}
  }
}
// En Windows se abre como ventana propia, sin pestañas ni barra de direcciones (Edge en modo aplicación, 860×450).
// Con --pestana, o si no hay Edge, se abre en el navegador de siempre.
function abrirPagina(listo = () => {}) {
  const u = `http://127.0.0.1:${PUERTO}/`, normal = process.platform === "win32" ? `start "" "${u}"` : process.platform === "darwin" ? `open "${u}"` : `xdg-open "${u}"`;
  const abrir = (c) => exec(c, (e) => { if (e) console.log("Abre en el navegador: " + u); listo(); });
  if (process.platform !== "win32" || tiene("pestana")) return abrir(normal);
  exec('reg query "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\msedge.exe" /ve', (e) =>
    abrir(e ? normal : `start "" msedge --app="${u}" --window-size=860,450`));
}

// ——— Servidor ———
const TIPOS = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".woff2": "font/woff2" };
function servir(res, nombre, cambiar) {
  fs.readFile(path.join(AQUI, nombre), (err, buf) => {
    if (err) { res.writeHead(404); return res.end("no encontrado"); }
    res.writeHead(200, { "content-type": TIPOS[path.extname(nombre)] ?? "application/octet-stream", "cache-control": "no-store" }); res.end(cambiar ? cambiar(buf.toString("utf8")) : buf);
  });
}
let sinClaveDicho = 0;
function avisarSinClave() { if (Date.now() - sinClaveDicho < 60000) return; sinClaveDicho = Date.now();
  console.error("Llegan avisos sin la clave del Visor y no se muestran. Vuelve a conectar la carpeta:  node visor/conectar.mjs <carpeta>"); }
// Solo se atiende a quien llama por el nombre de este equipo. Así una página web cualquiera no puede leer
// lo que hacen tus agentes con el truco de cambiar su dirección por la tuya («DNS rebinding»).
const ANFITRIONES = new Set([`127.0.0.1:${PUERTO}`, `localhost:${PUERTO}`, `[::1]:${PUERTO}`]);
const servidor = http.createServer((req, res) => {
  if (!ANFITRIONES.has(String(req.headers.host).toLowerCase())) { res.writeHead(403); return res.end(); }
  const url = new URL(req.url, "http://x");
  if (req.method === "POST" && url.pathname === "/hook") {
    if (!mismaClave(url.searchParams.get("k"), CLAVE)) { avisarSinClave(); res.writeHead(403); return res.end(); }
    let cuerpo = "", demasiado = false;
    req.on("data", (c) => { cuerpo += c; if (cuerpo.length > 8e6) { demasiado = true; req.destroy(); } });
    req.on("end", () => {
      let payload; try { payload = JSON.parse(cuerpo); } catch {}
      const reg = !demasiado && payload && typeof payload === "object" && !Array.isArray(payload) ? { ts: new Date().toISOString(), via: url.searchParams.get("via") || "http", payload } : null;
      const sostenible = reg && !REPETIR && ESPERA_PERMISO > 0 && payload.hook_event_name === "PermissionRequest" && hayQuienMire();
      if (!sostenible) { res.writeHead(200); res.end(); }   // primero se responde; Claude Code no espera al Visor
      if (!reg) return;
      recibir(reg);
      if (sostenible && !sostener(reg, res)) { res.writeHead(200); res.end(); }
    });
    req.on("error", () => {});
    return;
  }
  // Respuestas de la página: Permitir o Denegar un permiso, y si la página está a la vista. Siempre con la clave.
  // MENÚ › CANALES y ajustes que la página manda al servidor. Siempre con la clave
  if (url.pathname === "/canales" || url.pathname === "/ajustes") {
    if (!mismaClave(req.headers["x-visor-clave"], CLAVE)) { res.writeHead(403); return res.end(); }
    const json = (cod, o) => { res.writeHead(cod, { "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(o)); };
    if (req.method === "GET" && url.pathname === "/canales") return json(200, listaCanales());
    if (req.method !== "POST") { res.writeHead(405); return res.end(); }
    let cuerpo = ""; req.on("data", (c) => { cuerpo += c; if (cuerpo.length > 8192) req.destroy(); });
    req.on("end", () => {
      let d = {}; try { d = JSON.parse(cuerpo) || {}; } catch {}
      if (url.pathname === "/ajustes") {
        if (d.espera != null && !REPETIR) ESPERA_PERMISO = Math.max(0, Math.min(120, Number(d.espera) || 0)) * 1000;
        return json(200, { espera: ESPERA_PERMISO / 1000 });
      }
      // Solo se tocan los ajustes generales o los de una carpeta donde ya has usado Claude Code: nunca una ruta cualquiera
      const archivo = d.todas ? ARCHIVO_TODAS : carpetasConocidas(200).some((x) => x.carpeta === d.carpeta) ? archivoDe(d.carpeta) : null;
      if (!archivo) return json(400, { error: "carpeta desconocida" });
      try { if (d.accion === "quitar") quitar(archivo); else conectar(archivo, { puerto: PUERTO, clave: CLAVE }); }
      catch (e) { return json(409, { error: e.message }); }
      console.log(`${d.accion === "quitar" ? "Desconectado" : "Conectado"} desde el Visor: ${archivo}`);
      json(200, listaCanales());
    });
    req.on("error", () => {});
    return;
  }
  if (req.method === "POST" && (url.pathname === "/responder" || url.pathname === "/presencia")) {
    if (!mismaClave(req.headers["x-visor-clave"], CLAVE)) { res.writeHead(403); return res.end(); }
    let cuerpo = ""; req.on("data", (c) => { cuerpo += c; if (cuerpo.length > 4096) req.destroy(); });
    req.on("end", () => {
      let d = {}; try { d = JSON.parse(cuerpo) || {}; } catch {}
      if (url.pathname === "/presencia") { presencia.set(String(d.pagina || "?").slice(0, 40), { visible: !!d.visible, responder: d.responder !== false, t: Date.now() }); res.writeHead(204); return res.end(); }
      const per = permisos.get(String(d.id || "")), opcion = String(d.opcion ?? "");
      const valida = d.decision === "allow" || d.decision === "deny" || (d.decision === "answer" && per?.n.tipo === "ask" && per.n.opciones.includes(opcion));
      const hecho = valida && soltar(String(d.id || ""), d.decision, false, opcion);
      res.writeHead(hecho ? 200 : 409, { "content-type": "application/json" }); res.end(JSON.stringify({ ok: !!hecho }));
    });
    req.on("error", () => {});
    return;
  }
  if (req.method === "GET" && url.pathname === "/eventos") {
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
    res.write("retry: 1500\n\n"); clientes.add(res); ultimaPagina = Date.now(); req.on("close", () => { clientes.delete(res); ultimaPagina = Date.now(); });
    res.write(`data: ${JSON.stringify(foto(E, Date.now()))}\n\n`);
    return;
  }
  if (req.method === "GET" && url.pathname === "/foto") {
    const t = url.searchParams.has("t") ? Number(url.searchParams.get("t")) : NaN;   // sin t: la foto de ahora
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
    return res.end(JSON.stringify(Number.isFinite(t) ? fotoEn(t) : foto(E, Date.now())));
  }
  if (req.method === "GET" && url.pathname === "/salud") { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify({ ok: true, avisos, sesiones: E.orden.length, canales: E.ordenProyectos.length, permisos: permisos.size, modo: REPETIR ? "repetición" : "en vivo" })); }
  if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/pagina.html")) return servir(res, "pagina.html", (t) => t.replace('<meta name="visor-clave" content="">', `<meta name="visor-clave" content="${CLAVE}">`));
  if (req.method === "GET" && url.pathname === "/vivo.js") return servir(res, "vivo.js");
  if (req.method === "GET" && /^\/fuentes\/[a-z0-9-]+\.woff2$/.test(url.pathname)) return servir(res, url.pathname.slice(1));
  res.writeHead(404); res.end();
});
servidor.on("error", async (e) => {
  if (e.code === "EADDRINUSE") {
    // Si ya hay un Visor en ese puerto, se abre su página en vez de fallar
    try { const r = await fetch(`http://127.0.0.1:${PUERTO}/salud`, { signal: AbortSignal.timeout(1500) }); if (r.ok) { console.log(`El Visor ya está en marcha en http://127.0.0.1:${PUERTO}`); if (tiene("abrir")) abrirPagina(() => process.exit(0)); else process.exit(0); return; } } catch {}
    console.error(`El puerto ${PUERTO} está ocupado por otro programa. Prueba con --port 4750.`);
  } else console.error(e.message);
  process.exit(1);
});

// ——— Repetición: una grabación emitida con sus pausas, como si pasara ahora ———
async function repetir() {
  const regs = leerLineas(fs.readFileSync(path.resolve(REPETIR), "utf8")), usoRuta = arg("uso", null);
  const uso = usoRuta ? JSON.parse(fs.readFileSync(path.resolve(usoRuta), "utf8")) : null, espera = (ms) => new Promise((r) => setTimeout(r, ms));
  do {
    E = nuevo(); historial = []; emitir(); await espera(1200);
    let antes = null;
    for (const r of regs) {
      const t = Date.parse(r.ts);
      if (antes != null) await espera(Math.min(2500, Math.max(0, t - antes)) / VEL);
      antes = t;
      recibir({ ...r, ts: new Date().toISOString() });
      if (uso) { const sid = r.payload?.session_id; for (const aid in uso[sid] ?? {}) aplicarUso(E, sid, aid, uso[sid][aid]); }
    }
    console.log("Repetición terminada.");
    if (tiene("bucle")) await espera(8000);
  } while (tiene("bucle"));
}

if (GRABAR) fs.mkdirSync(DIR, { recursive: true });
servidor.listen(PUERTO, "127.0.0.1", () => {
  console.log(`Visor en http://127.0.0.1:${PUERTO}   (${REPETIR ? "repitiendo " + path.basename(REPETIR) : (GRABAR ? "en vivo; graba en " + DIR : "en vivo, sin grabar")})`);
  if (REPETIR) repetir().catch((e) => console.error("no se pudo repetir:", e.message));
  ponerAlDia();
  const c = listaCanales(); if (!REPETIR && !c.todas && !c.carpetas.some((x) => x.conectada)) console.log("Aún no hay nada conectado: en la página, MENÚ › CANALES › CONECTAR TODO.");
  if (tiene("abrir")) abrirPagina();
});
