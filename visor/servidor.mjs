#!/usr/bin/env node
// Servidor del Visor (paso E1). Tres trabajos: recibir los avisos de Claude Code, pasarlos por el motor
// y emitir el resultado a la página por una conexión que se queda abierta. Sin dependencias.
//
//   node servidor.mjs                         en vivo: escucha los avisos en http://127.0.0.1:4747/hook
//   node servidor.mjs --demo                  seis agentes ficticios · puerto 4876 · solo lectura
//   node servidor.mjs --repetir archivo.jsonl repite una grabación como si ocurriera ahora
//       [--velocidad 2] [--bucle] [--uso uso.json]
//   Opciones: --port 4747   --dir grabaciones   --grabar (solo para pruebas: guarda cada aviso en un archivo por día)   --espera-permiso 60 (0: no responder permisos desde el Visor)   --abrir (abre la página como ventana propia; --pestana en el navegador de siempre)   --solo-con-pagina (se apaga al cerrar la ventana)
//
// A cada aviso responde 200 vacío, de inmediato. La única excepción es un permiso mientras miras el Visor:
// se sostiene hasta que pulses Permitir o Denegar, o hasta que pase la espera; entonces la terminal pregunta como siempre.
// Los avisos y las respuestas usan credenciales separadas.
import http from "node:http";
import { accesoLocal, credencial } from "./acceso.mjs";
import { proteger, politicaPagina } from "./proteccion.mjs";
import { publicar } from "./flujo.mjs";
import { randomUUID, randomBytes } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import fs from "node:fs";
import { VERSION } from "./version.mjs";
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
// Un error como --repetir sin archivo no puede arrancar el modo en vivo.
function errorInicio(mensaje) { console.error(mensaje); process.exit(2); }
const conValor = new Set(["dir", "port", "repetir", "uso", "velocidad", "espera-permiso"]);
const opciones = new Set(["demo", "bucle", "grabar", "sin-grabar", "actualizar-conexiones", "abrir", "pestana", "solo-con-pagina"]);
const argumentos = new Map();
for (let i = 2; i < process.argv.length; i++) {
  const nombre = process.argv[i].match(/^--(.+)$/)?.[1];
  if (!opciones.has(nombre) && !conValor.has(nombre)) errorInicio("Opción desconocida. Para una demostración usa --demo.");
  if (argumentos.has(nombre)) errorInicio("Opción repetida: --" + nombre + ".");
  const valor = conValor.has(nombre) ? process.argv[++i] : "1";
  if (!valor || valor.startsWith("--")) errorInicio("Falta el valor de --" + nombre + ".");
  argumentos.set(nombre, valor);
}
const tiene = n => argumentos.has(n);
const arg = (n, d) => argumentos.get(n) ?? d;
const DEMO = tiene("demo"), REPETIR = DEMO || tiene("repetir");
const MODO = DEMO ? "demo" : REPETIR ? "repetición" : "en vivo";
const INSTANCIA = randomUUID(); // identidad de la señal, no es una credencial
if (DEMO && (tiene("repetir") || tiene("uso"))) errorInicio("Usa --demo o --repetir, no ambas.");
if (REPETIR && (tiene("grabar") || tiene("actualizar-conexiones") || tiene("espera-permiso"))) {
  errorInicio("La demo y la repetición son de solo lectura. Quita las opciones de uso en vivo.");
}
if (!REPETIR && (tiene("uso") || tiene("velocidad") || tiene("bucle"))) errorInicio("Falta --repetir o --demo.");
const PUERTO = Number(arg("port", DEMO ? 4876 : process.env.VISOR_PORT || 4747));
const DIR = path.resolve(arg("dir", process.env.VISOR_DIR || path.join(AQUI, "..", "grabaciones")));
const VEL = Number(arg("velocidad", 1)), GRABAR = tiene("grabar") && !tiene("sin-grabar") && !REPETIR;
if (!Number.isInteger(PUERTO) || PUERTO < 1 || PUERTO > 65535) errorInicio("Puerto no válido.");
if (!Number.isFinite(VEL) || VEL <= 0) errorInicio("Usa una velocidad positiva.");
// No anunciar que se está repitiendo ni abrir una ventana si no hay datos legibles.
async function prepararRepeticion() {
  if (DEMO) return (await import("./simulacion.mjs")).simular();
  const fuente=path.resolve(arg("repetir"));
  const texto=fs.readFileSync(fuente,"utf8");
  const formatoV1=fuente.endsWith(".blink.ndjson");
  const regs=formatoV1 ? (await import("../proveedores/ndjson.mjs")).importar(texto) : leerLineas(texto);
  const incompleto=!formatoV1 && regs.length !== texto.split("\n").filter(l=>l.trim()).length;
  if (!regs.length || incompleto ||
      regs.some(r => !Number.isFinite(Date.parse(r.ts)) || !avisoValido(r.payload))) throw Error("Archivo incompleto");
  const uso = tiene("uso") ? JSON.parse(fs.readFileSync(path.resolve(arg("uso")), "utf8")) : null;
  return { regs, uso };
}
const muestra = REPETIR ? await prepararRepeticion().catch(() => errorInicio("No se pudo leer la demostración o su archivo de uso.")) : null;
// Una opción explícita de arranque tiene prioridad sobre los ajustes
// recordados por cualquier ventana, incluso tras una reconexión.
const ESPERA_FIJA = tiene("espera-permiso");
let ESPERA_PERMISO = Number(arg("espera-permiso", 60)) * 1000;
if (!Number.isFinite(ESPERA_PERMISO) || ESPERA_PERMISO < 0 || ESPERA_PERMISO > 120000) errorInicio("La espera debe estar entre 0 y 120 segundos.");
let esperaAjustada = false;
// No crear una identidad local ni grabaciones si no hemos obtenido el puerto.
let CLAVE, acceso;
const CLAVE_PANTALLA = randomBytes(24).toString("hex");
// Un canal por proyecto: el motor pregunta aquí de qué repositorio es cada carpeta.
const nuevo = () => REPETIR ? nuevoMotor() : nuevoMotor({ raiz: raizProyecto });
/** Lo que se manda a la página: las sesiones y, agrupadas, los canales. */
function foto(E, t, extra) {
  const sesiones = vista(E, t);
  const espera = REPETIR ? null : { segundos: ESPERA_PERMISO / 1000, fija: ESPERA_FIJA, ajustada: esperaAjustada };
  return { ahora: t, modo: MODO, instancia: INSTANCIA, espera, ...extra, sesiones, canales: canales(sesiones), interferencias: interferencias(E, t) };
}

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
function ahora(reloj = false) {
  if (!clientes.size) return;
  try { publicar(clientes, foto(E, Date.now()), reloj); }
  catch (e) { console.error("no se pudo armar la foto:", e.message); }
}
// El ánimo caduca y «sin noticias» aparece con el tiempo: mientras haya sesiones abiertas, revisar una vez por segundo.
setInterval(() => { if (clientes.size && E.orden.some((id) => E.sesiones[id].fin == null)) ahora(true); }, 1000);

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
const permisos = new Map(), presencia = new Map(), ventanas = new Map();
// Con RESPONDER: NO en el menú, la página solo mira: no cuenta para sostener permisos.
function hayQuienMire(pagina, tipo) {
  const t = Date.now();
  for (const [k, v] of presencia) {
    if (t - v.t > 45000) presencia.delete(k);
    else if ((pagina === undefined || k === pagina) && v.visible && v.responder && (tipo !== "ask" || !v.privado)) return true;
  }
  return false;
}
function soltarSiAusente() {
  for (const [id, per] of permisos) if (!hayQuienMire(undefined, per.n.tipo)) soltar(id, null);
}
setInterval(soltarSiAusente, 1000).unref();

// Cada preaviso real del turno admite a lo sumo una solicitud de permiso.
// La referencia vive tanto como su operación; un PID no se reutiliza.
const disponibles = new WeakSet();
const cambioDeTurno = new Set(["UserPromptSubmit", "SessionStart", "SessionEnd", "Stop", "StopFailure"]);
function tomarLlamada(p) {
  const s = E.sesiones[p.session_id], agente = p.agent_id || "L";
  if (!s || s.fin != null || !Object.hasOwn(s.agentes, agente)) return null;
  const coincide = Object.values(s.agentes[agente].abiertas).filter((op) =>
    op.tuid && (!p.tool_use_id || op.tuid === p.tool_use_id) &&
    op.herr === p.tool_name && op.firma && isDeepStrictEqual(JSON.parse(op.firma), p.tool_input ?? {}));
  if (coincide.length !== 1 || !disponibles.delete(coincide[0])) return null;
  return coincide[0];
}
// Si no hay correlación inequívoca con una herramienta abierta, conserva
// el control la terminal. No basta con escoger la última petición del hilo.
function necesidadDe(p, op) {
  const s = E.sesiones[p.session_id], agente = p.agent_id || "L";
  if (!s || s.fin != null || !s.agentes[agente]) return null;
  const esPregunta = p.tool_name === "AskUserQuestion";
  const candidatas = s.necesita.filter((n) => {
    if (n.pid || n.agente !== agente || n.tuid !== op.tuid) return false;
    if (esPregunta ? n.tipo !== "ask" || !n.unica || !n.opciones?.length : n.tipo !== "perm") return false;
    if (esPregunta && (!n.pregunta || n.opciones.some((o) => typeof o !== "string" || !o.trim()) ||
        new Set(n.opciones).size !== n.opciones.length)) return false;
    return s.agentes[agente].abiertas[n.tuid] === op;
  });
  return candidatas.length === 1 ? candidatas[0] : null;
}
// La tarjeta de trabajo es un resumen; una decisión exige ver la entrada
// completa. No ofrecer botones si el contenido es excesivo o ambiguo.
function paraDecidir(p, n) {
  const entrada = p.tool_input, nombre = p.tool_name;
  if (!entrada || typeof entrada !== "object" || Array.isArray(entrada)) return null;
  if (typeof nombre !== "string" || !nombre.trim()) return null;
  const campos = Object.keys(entrada);
  if (campos.length === 0 || JSON.stringify(entrada).length > 2048) return null;
  const mensaje = texto => typeof texto === "string" && texto.trim();
  if (n.tipo === "ask") {
    if (!mensaje(n.pregunta) || n.opciones.some(o => o.trim() !== o || /[\r\n\t]/.test(o))) return null;
    const opciones = entrada.questions[0].options;
    if (opciones.some(o => o.description != null && typeof o.description !== "string")) return null;
    const detalles = opciones.map((o, i) => o.description ? n.opciones[i] + ": " + o.description : "");
    return [n.pregunta, ...detalles].filter(Boolean).join("\n");
  }
  // Si hay parámetros adicionales, no ocultarlos detrás de un comando
  // o nombre de archivo. Mostrar el objeto completo en ese caso.
  const campo = nombre === "Read" ? "file_path" : nombre === "Bash" ? "command" : null;
  if (campo && !mensaje(entrada[campo])) return null;
  return nombre + " · " + (campo && campos.length === 1 ? entrada[campo] : JSON.stringify(entrada));
}
function sostener(reg, res, op) {
  const p = reg.payload, id = randomUUID(), n = necesidadDe(p, op);
  const detalle = n && paraDecidir(p, n);
  if (!detalle || !hayQuienMire(undefined, n.tipo)) return false;
  n.pid = id; n.detalle = detalle;
  n.operacion = ({Read:"Lectura", Edit:"Edición", Write:"Escritura", Bash:"Comando"})[p.tool_name] || "Herramienta";
  const per = { id, res, sid: p.session_id, n, op, payload: p, vence: Date.now() + ESPERA_PERMISO,
    timer: setTimeout(() => { n.vencida = true; soltar(id, null); }, ESPERA_PERMISO) };
  permisos.set(id, per); res.on("close", () => { if (permisos.has(id)) soltar(id, null, true); });
  emitir(); return true;
}
function sigueAbierta(per) {
  const s = E.sesiones[per.sid];
  return per.n.pid === per.id && s?.necesita.includes(per.n) &&
    s.agentes[per.n.agente]?.abiertas[per.n.tuid] === per.op;
}
function decisionValida(per, d) {
  if (!per || !sigueAbierta(per) || Date.now() >= per.vence || per.res.destroyed) return false;
  if (per.n.tipo === "ask") {
    return d.decision === "answer" && typeof d.opcion === "string" && per.n.opciones.includes(d.opcion);
  }
  return per.n.tipo === "perm" && d.opcion === undefined && (d.decision === "allow" || d.decision === "deny");
}
/** decision: "allow", "deny", "answer" (con la opción elegida) o null (sin respuesta: la terminal pregunta como siempre). */
function soltar(id, decision, cerrada, opcion) {
  const per = permisos.get(id); if (!per) return false;
  permisos.delete(id); clearTimeout(per.timer); delete per.n.pid; delete per.n.detalle;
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
function avisoValido(p) {
  const id = x => typeof x === "string" && x.length > 0 && x.length <= 512 && !Object.hasOwn(Object.prototype,x);
  return p && id(p.session_id) && id(p.hook_event_name) &&
    [p.agent_id,p.tool_use_id].every(x => x == null || id(x)) &&
    (p.cwd == null || typeof p.cwd === "string");
}
function archivoDeHoy() { return path.join(DIR, `eventos-${new Date().toISOString().slice(0, 10)}.jsonl`); }
function recibir(reg) {
  avisos++;
  if (GRABAR) { try { fs.appendFileSync(archivoDeHoy(), JSON.stringify(reg) + "\n", { mode:0o600 }); } catch (e) { console.error("no se pudo grabar:", e.message); } }
  const p = reg.payload;
  guardar(reg);
  try { aplicar(E, reg); } catch (e) { console.error("el motor no entendió un aviso:", p?.hook_event_name, e.message); }
  const sesion = E.sesiones[p?.session_id], cambio = cambioDeTurno.has(p?.hook_event_name);
  if (sesion && cambio) {
    for (const a of Object.values(sesion.agentes)) for (const op of Object.values(a.abiertas)) disponibles.delete(op);
  }
  if (!REPETIR && p?.hook_event_name === "PreToolUse" && p.tool_use_id) {
    const op = sesion?.agentes[p.agent_id || "L"]?.abiertas?.[p.tool_use_id];
    if (op?.tuid === p.tool_use_id) disponibles.add(op);
  }
  // Un cierre, una cancelación o un resultado de la terminal invalida la
  // decisión que estuviera en pantalla. Liberar la petición, no contestarla.
  for (const per of permisos.values()) {
    if (per.sid === p?.session_id && (cambio || !sigueAbierta(per))) soltar(per.id, null);
  }
  if (p?.session_id && typeof p.transcript_path === "string" && p.transcript_path.endsWith(".jsonl") && !REPETIR) { rutas.set(p.session_id, p.transcript_path); programarTokens(p.session_id); }
  emitir();
}

// ——— Canales de ESTA copia. Actualizar instalaciones anteriores exige una acción explícita. ———
function listaCanales() {
  if (REPETIR) return { todas: false, carpetas: [] };
  const o = { puerto: PUERTO, clave: CLAVE }, todas = estado(ARCHIVO_TODAS, o);
  return { todas: todas.alDia, carpetas: carpetasConocidas().map((x) => ({ carpeta: x.carpeta, ver: corta(x.carpeta), conectada: estado(archivoDe(x.carpeta), o).alDia })) };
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
const enlace = () => "http://127.0.0.1:"+PUERTO+(acceso?.entrada || "/");
function abrirPagina(listo = () => {}) {
  const u = enlace(), normal = process.platform === "win32" ? `start "" "${u}"` : process.platform === "darwin" ? `open "${u}"` : `xdg-open "${u}"`;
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
  const url = proteger(req, res, ANFITRIONES);
  if (!url) return;
  const publica = (req.method === "GET" && url.pathname === "/salud") ||
    (req.method === "POST" && url.pathname === "/hook");
  if (!DEMO && !publica && !acceso.autorizar(req,res,url)) return;
  // Una pestaña anterior puede detectar el cambio a demo sin adoptar una señal real.
  if (DEMO) url.pathname = url.pathname.replace(/^\/panel-[a-f0-9-]{36}\//, "/");
  // Ni siquiera una pestaña antigua en el mismo puerto puede actuar en modo de lectura.
  if (REPETIR && req.method === "POST") {
    res.writeHead(409, { "content-type": "application/json" });
    return res.end(JSON.stringify({ error: "Solo lectura." }));
  }
  if (req.method === "POST" && url.pathname === "/hook") {
    if (!mismaClave(url.searchParams.get("k"), CLAVE)) { avisarSinClave(); res.writeHead(403); return res.end(); }
    req.setEncoding("utf8");
    let cuerpo = "", demasiado = false;
    req.on("data", (c) => { cuerpo += c; if (cuerpo.length > 8e6) { demasiado = true; req.destroy(); } });
    req.on("end", () => {
      let payload; try { payload = JSON.parse(cuerpo); } catch {}
      const reg = !demasiado && payload && typeof payload === "object" && !Array.isArray(payload) ? { ts: new Date().toISOString(), via: "http", payload } : null;
      if (!reg || !avisoValido(payload) || payload.codex_observado || payload.hook_event_name === "CodexPermissionClosed") {
        res.writeHead(400); res.end(); return;
      }
      const op = reg && payload.hook_event_name === "PermissionRequest" && tomarLlamada(payload);
      const sostenible = op && ESPERA_PERMISO > 0 && hayQuienMire();
      if (!sostenible) { res.writeHead(200); res.end(); }   // primero se responde; Claude Code no espera al Visor

      recibir(reg);
      if (sostenible && !sostener(reg, res, op)) { res.writeHead(200); res.end(); }
    });
    req.on("error", () => {});
    return;
  }
  // Respuestas de la página: Permitir o Denegar un permiso, y si la página está a la vista. Siempre con la clave.
  // MENÚ › CANALES y ajustes que la página manda al servidor. Siempre con la clave
  if (url.pathname === "/canales" || url.pathname === "/ajustes") {
    if (!mismaClave(req.headers["x-visor-clave"], CLAVE_PANTALLA)) { res.writeHead(403); return res.end(); }
    const json = (cod, o) => { res.writeHead(cod, { "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(o)); };
    if (req.method === "GET" && url.pathname === "/canales") return json(200, listaCanales());
    if (req.method !== "POST") { res.writeHead(405); return res.end(); }
    req.setEncoding("utf8");
    let cuerpo = ""; req.on("data", (c) => { cuerpo += c; if (cuerpo.length > 8192) req.destroy(); });
    req.on("end", () => {
      let d = {}; try { d = JSON.parse(cuerpo) || {}; } catch {}
      if (url.pathname === "/ajustes") {
        if (!Number.isFinite(d.espera) || d.espera < 0 || d.espera > 120) {
          return json(400, { error: "La espera debe estar entre 0 y 120 segundos." });
        }
        // La primera preferencia guardada puede inicializar el servidor.
        // Abrir o reconectar otra ventana no debe pisar un ajuste vigente.
        if (!ESPERA_FIJA && !(d.inicial === true && esperaAjustada)) {
          ESPERA_PERMISO = d.espera * 1000;
          esperaAjustada = true;
          if (ESPERA_PERMISO === 0) for (const id of permisos.keys()) soltar(id, null);
          emitir();
        }
        return json(200, { espera: ESPERA_PERMISO / 1000 });
      }
      if (d.accion !== "conectar" && d.accion !== "quitar") return json(400, { error: "Acción no válida." });
      // Nunca interpretar una petición incompleta como consentimiento
      // global. Se exige un único ámbito y una carpeta ya conocida.
      const global = d.todas === true && d.carpeta === undefined;
      const proyecto = d.todas === undefined && typeof d.carpeta === "string" &&
        carpetasConocidas(200).some((x) => x.carpeta === d.carpeta);
      const archivo = global ? ARCHIVO_TODAS : proyecto ? archivoDe(d.carpeta) : null;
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
    if (!mismaClave(req.headers["x-visor-clave"], CLAVE_PANTALLA)) { res.writeHead(403); return res.end(); }
    req.setEncoding("utf8");
    let cuerpo = ""; req.on("data", (c) => { cuerpo += c; if (cuerpo.length > 4096) req.destroy(); });
    req.on("end", () => {
      let d = {}; try { d = JSON.parse(cuerpo) || {}; } catch {}
      if (url.pathname === "/presencia") {
        if (typeof d.pagina !== "string" || !d.pagina || d.pagina.length > 40) { res.writeHead(400); return res.end(); }
        // Un latido tardío no debe revivir una pestaña que perdió su señal.
        if (!ventanas.has(d.pagina)) { res.writeHead(409); return res.end(); }
        presencia.set(d.pagina, { visible: d.visible === true, responder: d.responder === true, privado: d.privado === true, t: Date.now() });
        soltarSiAusente();
        res.writeHead(204); return res.end();
      }
      const per = permisos.get(d.id);
      // La presencia visible de otra ventana no autoriza esta respuesta.
      const hecho = typeof d.pagina === "string" && hayQuienMire(d.pagina, per?.n.tipo) &&
        decisionValida(per, d) && soltar(d.id, d.decision, false, d.opcion);
      res.writeHead(hecho ? 200 : 409, { "content-type": "application/json" }); res.end(JSON.stringify({ ok: !!hecho, id: hecho ? d.id : undefined }));
    });
    req.on("error", () => {});
    return;
  }
  if (req.method === "GET" && url.pathname === "/eventos") {
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
    res.write("retry: 1500\n\n");
    clientes.add(res); ultimaPagina = Date.now();
    const pagina = url.searchParams.get("pagina");
    if (!REPETIR && pagina && pagina.length <= 40) ventanas.set(pagina, res);
    res.on("close", () => {
      clientes.delete(res); ultimaPagina = Date.now();
      // Si ya reconectó, el cierre de la conexión vieja no invalida la nueva.
      if (ventanas.get(pagina) !== res) return;
      ventanas.delete(pagina); presencia.delete(pagina);
      soltarSiAusente();
    });
    res.reanudar = () => publicar([res], foto(E, Date.now()));
    res.reanudar();
    return;
  }
  if (req.method === "GET" && url.pathname === "/foto") {
    const t = url.searchParams.has("t") ? Number(url.searchParams.get("t")) : NaN;   // sin t: la foto de ahora
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
    return res.end(JSON.stringify(Number.isFinite(t) ? fotoEn(t) : foto(E, Date.now())));
  }
  if (req.method === "GET" && url.pathname === "/salud") {
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
    return res.end(JSON.stringify({
      instancia: INSTANCIA, servicio: "visor", version: VERSION, ok: true, avisos, sesiones: E.orden.length,
      canales: E.ordenProyectos.length, permisos: permisos.size,
      modo: MODO, grabando: GRABAR, prueba: REPETIR ? undefined : credencial(CLAVE,INSTANCIA,"servidor"),
    }));
  }
  if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/pagina.html")) {
    const nonce = politicaPagina(res);
    return servir(res, "pagina.html", (t) =>
    t.replace('data-modo=""', `data-modo="${MODO}" data-instancia="${INSTANCIA}"`).replace('<meta name="visor-clave" content="">', `<meta name="visor-clave" content="${CLAVE_PANTALLA}">`).replace("<script>", `<script nonce="${nonce}">`));
  }
  if (req.method === "GET" && url.pathname === "/vivo.js") return servir(res, "vivo.js");
  if (req.method === "GET" && /^\/fuentes\/[a-z0-9-]+\.woff2$/.test(url.pathname)) return servir(res, url.pathname.slice(1));
  res.writeHead(404); res.end();
});
// Es una comprobación de compatibilidad, no autenticación. Un HTTP 200
// por sí solo no identifica la aplicación ni su modo de uso.
async function sePuedeReutilizar() {
  if (REPETIR || GRABAR || ESPERA_FIJA || tiene("actualizar-conexiones")) return false;
  try {
    const r = await fetch("http://127.0.0.1:" + PUERTO + "/salud", {
      redirect: "error", signal: AbortSignal.timeout(1500),
    });
    if (!r.ok || !r.headers.get("content-type")?.startsWith("application/json")) return false;
    const d = await r.json();
    if (tiene("abrir")) {
      const k = leerClave({crear:false});
      if (!k || !/^[a-f0-9-]{36}$/.test(d?.instancia) || !mismaClave(d.prueba, credencial(k,d.instancia,"servidor"))) return false;
      acceso = accesoLocal(k,d.instancia);
    }
    return d?.servicio === "visor" && d.version === VERSION && d.ok === true && d.modo === "en vivo" && d.grabando === false;
  } catch { return false; }
}
servidor.on("error", async (e) => {
  if (e.code === "EADDRINUSE") {
    if (await sePuedeReutilizar()) {
      console.log(`El Visor ya está en marcha en http://127.0.0.1:${PUERTO}`);
      if (tiene("abrir")) abrirPagina(() => process.exit(0));
      else process.exit(0);
      return;
    }
    console.error(`El puerto ${PUERTO} está ocupado. No se abrió otra aplicación o modo del Visor. Prueba con --port ${PUERTO === 4750 ? 4751 : 4750}.`);
  } else console.error(e.message);
  process.exit(1);
});

// ——— Repetición: una grabación emitida con sus pausas, como si pasara ahora ———
async function repetir() {
  const { regs, uso } = muestra;
  const espera = (ms) => new Promise(r => setTimeout(r, ms));
  const bucle = DEMO || tiene("bucle");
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
    if (bucle) await espera(8000 / VEL);
  } while (bucle);
}

servidor.listen(PUERTO, "127.0.0.1", () => {
  // Se ejecuta antes de atender la primera solicitud. Una repetición solo
  // utiliza una clave efímera y nunca lee la instalación en vivo.
  try { CLAVE = REPETIR ? randomBytes(24).toString("hex") : leerClave(); } catch { errorInicio("No se pudo abrir la clave local. Revisa ~/.visor/clave y sus permisos. Se conserva el original."); }
  if (!DEMO) acceso = accesoLocal(CLAVE, INSTANCIA);
  if (GRABAR) fs.mkdirSync(DIR, { recursive: true, mode:0o700 });
  console.log(`Visor en ${tiene("abrir") && !DEMO ? "puerto "+PUERTO : enlace()}   (${DEMO ? "demo de solo lectura" : REPETIR ? "repitiendo " + path.basename(arg("repetir")) : (GRABAR ? "en vivo; graba en " + DIR : "en vivo, sin grabar")})`);
  if (REPETIR) repetir().catch((e) => console.error("no se pudo repetir:", e.message));
  if (tiene("actualizar-conexiones")) ponerAlDia();
  const c = listaCanales(); if (!REPETIR && !c.todas && !c.carpetas.some((x) => x.conectada)) console.log("Aún no hay nada conectado: en la página, MENÚ › CANALES › CONECTAR TODO.");
  if (tiene("abrir")) abrirPagina();
});
