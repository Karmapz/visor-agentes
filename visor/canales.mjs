// Conectar y desconectar Claude Code al Visor. Lo usan conectar.mjs (por comando) y el servidor (MENÚ › CANALES).
// Solo añade o quita las entradas del Visor; lo demás de cada archivo de ajustes no se toca, y antes de cambiarlo se guarda una copia.
//   Una carpeta:  <carpeta>/.claude/settings.local.json (tuyo, no se comparte con el equipo)
//   Todas:        ~/.claude/settings.json (cualquier carpeta donde abras Claude aparece sola)
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
export const ARCHIVO_TODAS = path.join(os.homedir(), ".claude", "settings.json");
export const archivoDe = (carpeta) => path.join(path.resolve(carpeta), ".claude", "settings.local.json");
const ENVIAR = path.resolve(AQUI, "../grabadora/enviar.mjs").replace(/\\/g, "/");
const PLANTILLA = path.join(AQUI, "../grabadora/hooks.plantilla.json");

// Ningún nombre de archivo ni URL parcial identifica por sí solo al Visor.
// Reconocemos el conjunto de eventos de la plantilla. La carpeta del programa
// puede haber cambiado; no se adopta una integración por una coincidencia.
const plantilla = JSON.parse(fs.readFileSync(PLANTILLA, "utf8")).hooks;
const pares = Object.entries(plantilla).flatMap(([ev, grupos]) => grupos.map(g => [ev, g]));
const esObjeto = x => x !== null && typeof x === "object" && !Array.isArray(x);
export class AjustesRotos extends Error {}

function comprobarRuta(archivo) {
  const carpeta = fs.lstatSync(path.dirname(archivo), { throwIfNoEntry: false });
  const entrada = fs.lstatSync(archivo, { throwIfNoEntry: false });
  if ((carpeta && !carpeta.isDirectory()) || (entrada && (!entrada.isFile() || entrada.nlink > 1))) {
    throw new AjustesRotos("No modifico enlaces ni archivos especiales: " + archivo);
  }
  return !!entrada;
}

function leerDocumento(archivo) {
  if (!comprobarRuta(archivo)) return { d: {}, antes: null };
  const antes = fs.readFileSync(archivo);
  const texto = antes.toString("utf8").trim();
  let d;
  try { d = texto ? JSON.parse(texto) : {}; } catch { /* mensaje único abajo */ }
  const estructuraValida = esObjeto(d)
    && (d.env === undefined || esObjeto(d.env))
    && (d.hooks === undefined || (esObjeto(d.hooks) && Object.values(d.hooks).every(
      grupos => Array.isArray(grupos) && grupos.every(g => esObjeto(g) && Array.isArray(g.hooks) && g.hooks.every(esObjeto))
    )));
  if (!estructuraValida) throw new AjustesRotos(archivo + " no tiene un formato de ajustes válido. No lo toco.");
  return { d, antes };
}
export function leer(archivo) { return leerDocumento(archivo).d; }

function grupoCon(g, url, puente) {
  return { ...g, hooks: g.hooks.map(h => h.type === "http" ? { ...h, url } : { ...h, command: puente }) };
}
function deVisor(d) {
  const grupos = new Map();
  const urls = new Map(), puentes = new Map();
  for (const [ev, g] of pares) {
    for (const candidato of d.hooks?.[ev] ?? []) {
      const h = candidato.hooks[0];
      if (!h || !isDeepStrictEqual(candidato, grupoCon(g, h.url, h.command))) continue;
      if (h.type === "command" && /^node "[^"\r\n]+[\\/]grabadora[\\/]enviar\.mjs"$/.test(h.command)) {
        if (!puentes.has(h.command)) puentes.set(h.command, new Map());
        puentes.get(h.command).set(ev, candidato);
      } else if (h.type === "http" && /^http:\/\/127\.0\.0\.1:\d+\/hook(?:\?k=[^&#\s]+)?$/.test(h.url)) {
        if (!urls.has(h.url)) urls.set(h.url, new Map());
        urls.get(h.url).set(ev, candidato);
      }
    }
  }
  const puente = [...puentes.values()].filter(m => m.has("SessionStart") && m.has("SessionEnd"));
  const destinos = [...urls.entries()].filter(([,m]) => m.has("PreToolUse") && m.has("PostToolUse") && m.has("PermissionRequest"));
  if (puente.length > 1 || destinos.length > 1 || (puente.length === 1) !== (destinos.length === 1)) {
    throw new AjustesRotos("Conexión incompleta o ambigua. Revisa la configuración antes de continuar.");
  }
  if (!puente.length) return { grupos, puerto: null };
  const [url, http] = destinos[0];
  for (const [ev,g] of [...puente[0], ...http]) grupos.set(ev,g);
  return { grupos, puerto: Number(/:(\d+)\/hook/.exec(url)[1]) };
}
function alDia({ grupos }, puerto, clave) {
  if (grupos.size !== pares.length) return false;
  const url="http://127.0.0.1:"+puerto+"/hook?k="+encodeURIComponent(clave);
  return pares.every(([ev,g])=> isDeepStrictEqual(grupos.get(ev), grupoCon(g,url,'node "' + ENVIAR + '"')));
}
export function puertoDe(archivo) {
  try { return deVisor(leer(archivo)).puerto; } catch { return null; }
}
export function estado(archivo, { puerto = 4747, clave = "" } = {}) {
  try {
    const v = deVisor(leer(archivo));
    return { conectada: !!v.grupos.size, alDia: alDia(v,puerto,clave) };
  } catch { return { conectada:false, alDia:false, rota:true }; }
}

// Un archivo temporal en el mismo directorio evita dejar JSON a medio escribir.
// Se conserva una copia privada e irrepetible de cada versión antes de cambiarla.
function guardar(archivo, antes, d, retirar=false) {
  fs.mkdirSync(path.dirname(archivo), { recursive: true });
  const mismaVersion = () => {
    const existe = comprobarRuta(archivo);
    if (antes === null ? existe : !existe || !fs.readFileSync(archivo).equals(antes))
      throw new AjustesRotos("Los ajustes cambiaron mientras se preparaba la copia. No se sobrescribieron.");
  };
  const sello = new Date().toISOString().replace(/\D/g, "");
  const prefijo = archivo+".visor-"+sello+"-"+randomUUID();
  const bak = antes === null ? null : prefijo+".bak";
  const temporal = prefijo+".tmp";
  const bloqueo = archivo+".visor.lock";
  const fd = fs.openSync(bloqueo, "wx", 0o600);
  let propio = false;
  try {
    mismaVersion();
    if (bak) fs.writeFileSync(bak, antes, { flag:"wx", mode:0o600, flush:true });
    if (!retirar) {
      const f = fs.openSync(temporal,"wx",0o600);
      propio = true;
      try { fs.writeFileSync(f,JSON.stringify(d,null,2)+"\n"); fs.fsyncSync(f); }
      finally { fs.closeSync(f); }
    }
    mismaVersion();
    if (retirar) fs.unlinkSync(archivo);
    else { fs.renameSync(temporal,archivo); propio=false; }
    return bak;
  } finally {
    fs.closeSync(fd);
    fs.rmSync(bloqueo,{force:true});
    if (propio) fs.rmSync(temporal,{force:true});
  }
}
function retirarGrupos(d, v) {
  for (const [ev, g] of v.grupos) {
    d.hooks[ev] = d.hooks[ev].filter(x => x !== g);
    if (!d.hooks[ev].length) delete d.hooks[ev];
  }
  if (d.hooks && !Object.keys(d.hooks).length) delete d.hooks;
  if (v.puerto && d.env?.VISOR_PORT === String(v.puerto)) {
    delete d.env.VISOR_PORT;
    if (!Object.keys(d.env).length) delete d.env;
  }
}
export function conectar(archivo, { puerto = 4747, clave }) {
  if (!Number.isInteger(puerto) || puerto<1 || puerto>65535 || typeof clave !== "string" || !clave) throw new AjustesRotos("Puerto o clave no válidos.");
  const {d, antes}=leerDocumento(archivo),v=deVisor(d);
  if (d.env?.VISOR_PORT !== undefined && (!v.puerto || String(v.puerto) !== d.env.VISOR_PORT))
    throw new AjustesRotos("VISOR_PORT ya pertenece a otra configuración. No se cambió.");
  if (alDia(v,puerto,clave)) return { n:pares.length, copia:null, sinCambios:true };
  retirarGrupos(d,v);
  d.hooks ??= {};
  const url="http://127.0.0.1:"+puerto+"/hook?k="+encodeURIComponent(clave);
  for(const [ev,g] of pares) {
    d.hooks[ev] ??= [];
    d.hooks[ev].push(grupoCon(g,url,'node "' + ENVIAR + '"'));
  }
  if(puerto!==4747){d.env ??= {};d.env.VISOR_PORT=String(puerto);}
  return {n:pares.length,copia:guardar(archivo,antes,d)};
}
export function quitar(archivo) {
  const {d,antes}=leerDocumento(archivo),v=deVisor(d);
  if (!v.grupos.size) return { n:0, copia:null };
  retirarGrupos(d,v);
  const retirar=!Object.keys(d).length && archivo!==ARCHIVO_TODAS;
  return {n:v.grupos.size,copia:guardar(archivo,antes,d,retirar)};
}


/** Las carpetas donde has usado Claude Code, de la más reciente a la más antigua. Salen de ~/.claude/projects:
 *  la carpeta exacta se lee del archivo de conversación más nuevo de cada una (el nombre de la carpeta no basta: cambia las barras por guiones). */
let cache = null;
export function carpetasConocidas(max = 40) {
  if (cache && Date.now() - cache.t < 10000) return cache.lista.slice(0, max);
  const base = path.join(os.homedir(), ".claude", "projects"), vistas = new Map();
  let dirs = []; try { dirs = fs.readdirSync(base, { withFileTypes: true }).filter((x) => x.isDirectory()); } catch { return []; }
  for (const d of dirs) {
    try {
      const p = path.join(base, d.name), arch = fs.readdirSync(p).filter((f) => f.endsWith(".jsonl")).map((f) => ({ f, t: fs.statSync(path.join(p, f)).mtimeMs })).sort((a, b) => b.t - a.t)[0];
      if (!arch) continue;
      const fd = fs.openSync(path.join(p, arch.f), "r"), buf = Buffer.alloc(131072), n = fs.readSync(fd, buf, 0, buf.length, 0); fs.closeSync(fd);
      const m = /"cwd":"((?:[^"\\]|\\.)*)"/.exec(buf.toString("utf8", 0, n)); if (!m) continue;
      const carpeta = JSON.parse(`"${m[1]}"`);
      if (!fs.existsSync(carpeta) || (vistas.get(carpeta) ?? 0) > arch.t) continue;
      vistas.set(carpeta, arch.t);
    } catch {}
  }
  cache = { t: Date.now(), lista: [...vistas.entries()].sort((a, b) => b[1] - a[1]).slice(0, 200).map(([carpeta, t]) => ({ carpeta, usada: t })) };
  return cache.lista.slice(0, max);
}
