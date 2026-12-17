// Lectura de tokens por agente (fase 2).
// Los avisos no traen tokens. Están en el archivo de la conversación que Claude Code escribe por su cuenta:
// cada respuesta del modelo lleva su modelo y su consumo. Este módulo los lee y quita los repetidos.
//
// Dos trampas comprobadas con sesiones reales:
//   1. Una misma respuesta aparece en varias líneas (hasta 3). Se cuenta una vez, por su identificador.
//   2. El «total» que Claude entrega al terminar un subagente es la memoria final, no lo gastado.
import fs from "node:fs";
import path from "node:path";

/** Devuelve las respuestas de un archivo de conversación, sin repetidos y en orden. */
export function leerUso(ruta) {
  const vistas = new Map();
  let lineas = 0;
  for (const l of fs.readFileSync(ruta, "utf8").split("\n")) {
    if (!l.trim()) continue;
    let e; try { e = JSON.parse(l); } catch { continue; }
    const m = e.message, u = m?.usage;
    if (e.type !== "assistant" || !u || !m.id) continue;
    lineas++;
    vistas.set(m.id, { id: m.id, modelo: m.model ?? "", uso: { entrada: u.input_tokens ?? 0, cacheNueva: u.cache_creation_input_tokens ?? 0, cacheLeida: u.cache_read_input_tokens ?? 0, salida: u.output_tokens ?? 0 } });
  }
  const respuestas = [...vistas.values()];
  respuestas.lineas = lineas;
  return respuestas;
}

/** Consumo de una sesión entera: quien dirige (L) y cada subagente, a partir de la ruta que traen los avisos. */
export function usoDeSesion(rutaConversacion) {
  const out = {};
  if (fs.existsSync(rutaConversacion)) out.L = leerUso(rutaConversacion);
  const dir = path.join(rutaConversacion.replace(/\.jsonl$/, ""), "subagents");
  if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) {
    const m = /^agent-(.+)\.jsonl$/.exec(f);
    if (m) out[m[1]] = leerUso(path.join(dir, f));
  }
  return out;
}

/**
 * Lectura en vivo (paso E3). Recuerda hasta dónde leyó cada archivo y solo lee lo nuevo.
 * Si el archivo se acorta (se reescribió), empieza de cero. Una línea a medio escribir espera a la siguiente lectura.
 */
export class SeguidorUso {
  constructor() { this.archivos = new Map(); }
  /** Devuelve { cambio, uso: { L: [...], [agente]: [...] }, titulo }. */
  leer(rutaConversacion) {
    const uso = {}, base = rutaConversacion.replace(/\.jsonl$/, ""), dir = path.join(base, "subagents");
    let cambio = this.#archivo(rutaConversacion, "L", uso);
    const prin = this.archivos.get(rutaConversacion), titulo = prin?.titulo || prin?.tituloIA || "";
    if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) {
      const m = /^agent-(.+)\.jsonl$/.exec(f);
      if (m) cambio = this.#archivo(path.join(dir, f), m[1], uso) || cambio;
    }
    return { cambio, uso, titulo };
  }
  #archivo(ruta, clave, uso) {
    let st; try { st = fs.statSync(ruta); } catch { return false; }
    let a = this.archivos.get(ruta);
    if (!a || st.size < a.pos) { a = { pos: 0, resto: "", vistas: new Map() }; this.archivos.set(ruta, a); }
    let cambio = false;
    if (st.size > a.pos) {
      const fd = fs.openSync(ruta, "r");
      try {
        const buf = Buffer.alloc(st.size - a.pos); fs.readSync(fd, buf, 0, buf.length, a.pos); a.pos = st.size;
        const partes = (a.resto + buf.toString("utf8")).split("\n"); a.resto = partes.pop();
        for (const l of partes) {
          if (!l.trim()) continue;
          let e; try { e = JSON.parse(l); } catch { continue; }
          // El título de la sesión: el que le pusieron (p. ej. el del hilo) o, si no, el que Claude resume de la petición
          if (e.type === "custom-title" && e.customTitle) { a.titulo = e.customTitle; cambio = true; continue; }
          if (e.type === "ai-title" && e.aiTitle) { if (a.tituloIA !== e.aiTitle) cambio = true; a.tituloIA = e.aiTitle; continue; }
          const m = e.message, u = m?.usage;
          if (e.type !== "assistant" || !u || !m.id) continue;
          a.vistas.set(m.id, { id: m.id, modelo: m.model ?? "", uso: { entrada: u.input_tokens ?? 0, cacheNueva: u.cache_creation_input_tokens ?? 0, cacheLeida: u.cache_read_input_tokens ?? 0, salida: u.output_tokens ?? 0 } });
          cambio = true;
        }
      } finally { fs.closeSync(fd); }
    }
    uso[clave] = [...a.vistas.values()];
    return cambio;
  }
}
