// Conectar y desconectar Claude Code al Visor. Lo usan conectar.mjs (por comando) y el servidor (MENÚ › CANALES).
// Solo añade o quita las entradas del Visor; lo demás de cada archivo de ajustes no se toca, y antes de cambiarlo se guarda una copia.
//   Una carpeta:  <carpeta>/.claude/settings.local.json (tuyo, no se comparte con el equipo)
//   Todas:        ~/.claude/settings.json (cualquier carpeta donde abras Claude aparece sola)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
export const ARCHIVO_TODAS = path.join(os.homedir(), ".claude", "settings.json");
export const archivoDe = (carpeta) => path.join(path.resolve(carpeta), ".claude", "settings.local.json");
const ENVIAR = path.resolve(AQUI, "../grabadora/enviar.mjs").replace(/\\/g, "/");
const PLANTILLA = path.join(AQUI, "../grabadora/hooks.plantilla.json");

// Las entradas del Visor se reconocen por su dirección o por el programa que reenvía el inicio y el fin de sesión.
const esNuestro = (h) => (h?.type === "http" && /^http:\/\/127\.0\.0\.1:\d+\/hook/.test(h.url ?? "")) || (h?.type === "command" && /enviar\.mjs/.test(h.command ?? "") && /grabadora/.test(h.command ?? ""));
const nuestros = (d) => Object.entries(d.hooks ?? {}).flatMap(([ev, gs]) => (Array.isArray(gs) ? gs : []).flatMap((g) => (g.hooks ?? []).filter(esNuestro).map((h) => [ev, h])));

export class AjustesRotos extends Error {}
export function leer(archivo) {
  if (!fs.existsSync(archivo)) return {};
  const txt = fs.readFileSync(archivo, "utf8");
  if (!txt.trim()) return {};
  try { const d = JSON.parse(txt); if (d && typeof d === "object" && !Array.isArray(d)) return d; } catch {}
  throw new AjustesRotos(`${archivo} no es un JSON válido. No lo toco: arréglalo o muévelo y vuelve a intentarlo.`);
}
function copia(archivo) {
  if (!fs.existsSync(archivo)) return null;
  const sello = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  const dst = `${archivo}.visor-${sello}.bak`; fs.copyFileSync(archivo, dst); return dst;
}
function escribir(archivo, d) { fs.mkdirSync(path.dirname(archivo), { recursive: true }); fs.writeFileSync(archivo, JSON.stringify(d, null, 2) + "\n"); }
function quitarNuestros(d) {
  let n = 0;
  for (const ev of Object.keys(d.hooks ?? {})) {
    const grupos = Array.isArray(d.hooks[ev]) ? d.hooks[ev] : [];
    const resto = grupos.map((g) => { const hs = (g.hooks ?? []).filter((h) => { const m = esNuestro(h); if (m) n++; return !m; }); return { ...g, hooks: hs }; }).filter((g) => g.hooks.length);
    if (resto.length) d.hooks[ev] = resto; else delete d.hooks[ev];
  }
  if (d.hooks && !Object.keys(d.hooks).length) delete d.hooks;
  return n;
}

/** El puerto al que apuntan las entradas del Visor de ese archivo (null si no hay). */
export function puertoDe(archivo) {
  let d; try { d = leer(archivo); } catch { return null; }
  const h = nuestros(d).find(([, x]) => x.type === "http"); const m = h && /:(\d+)\/hook/.exec(h[1].url); return m ? Number(m[1]) : null;
}

/** conectada: tiene entradas del Visor. alDia: son las de esta versión, con esta clave, este puerto y esta carpeta del Visor (si la mueves, se rehacen solas al arrancar). */
export function estado(archivo, { puerto = 4747, clave = "" } = {}) {
  let d; try { d = leer(archivo); } catch (e) { return { conectada: false, alDia: false, rota: true }; }
  const hs = nuestros(d); if (!hs.length) return { conectada: false, alDia: false };
  const plantilla = JSON.parse(fs.readFileSync(PLANTILLA, "utf8")).hooks, url = `http://127.0.0.1:${puerto}/hook?k=${clave}`;
  const alDia = Object.entries(plantilla).every(([ev, gs]) => gs.every((g) => g.hooks.every((p) => hs.some(([e, h]) => e === ev && h.type === p.type && (p.type === "http" ? h.url === url : h.command === `node "${ENVIAR}"`)))))
    && hs.length === Object.values(plantilla).reduce((t, gs) => t + gs.reduce((u, g) => u + g.hooks.length, 0), 0);
  return { conectada: true, alDia };
}

/** Pone las entradas del Visor (si ya estaban, las sustituye). La clave va en la dirección: sin ella el Visor no acepta los avisos. */
export function conectar(archivo, { puerto = 4747, clave }) {
  const plantilla = JSON.parse(fs.readFileSync(PLANTILLA, "utf8")).hooks, d = leer(archivo), bak = copia(archivo);
  quitarNuestros(d); d.hooks ??= {};
  let n = 0;
  for (const [ev, grupos] of Object.entries(plantilla)) {
    const nuevos = grupos.map((g) => ({ ...g, hooks: g.hooks.map((h) => { n++; return h.type === "http" ? { ...h, url: `http://127.0.0.1:${puerto}/hook?k=${clave}` } : { ...h, command: `node "${ENVIAR}"` }; }) }));
    d.hooks[ev] = [...(Array.isArray(d.hooks[ev]) ? d.hooks[ev] : []), ...nuevos];
  }
  if (puerto !== 4747) { d.env ??= {}; d.env.VISOR_PORT = String(puerto); } else if (d.env?.VISOR_PORT) { delete d.env.VISOR_PORT; if (!Object.keys(d.env).length) delete d.env; }
  escribir(archivo, d);
  return { n, copia: bak };
}

/** Quita solo lo del Visor. Si el archivo de una carpeta se queda vacío, se borra, como antes de conectar. */
export function quitar(archivo) {
  const d = leer(archivo);
  if (!nuestros(d).length) return { n: 0, copia: null };
  const bak = copia(archivo), n = quitarNuestros(d);
  if (d.env?.VISOR_PORT) { delete d.env.VISOR_PORT; if (!Object.keys(d.env).length) delete d.env; }
  if (!Object.keys(d).length && archivo !== ARCHIVO_TODAS) fs.rmSync(archivo); else escribir(archivo, d);
  return { n, copia: bak };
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
