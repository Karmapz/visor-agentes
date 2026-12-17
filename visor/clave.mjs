// La clave del Visor: un número al azar que solo conocen tu Claude Code y tu Visor.
// Se crea la primera vez en ~/.visor/clave y no sale de tu equipo. Sin ella el servidor no acepta avisos ni respuestas.
// Para pruebas se puede fijar con la variable VISOR_CLAVE.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

export const ARCHIVO_CLAVE = path.join(os.homedir(), ".visor", "clave");
export function leerClave() {
  if (process.env.VISOR_CLAVE) return process.env.VISOR_CLAVE;
  try { const k = fs.readFileSync(ARCHIVO_CLAVE, "utf8").trim(); if (/^[0-9a-f]{32,}$/.test(k)) return k; } catch {}
  const k = crypto.randomBytes(24).toString("hex");
  fs.mkdirSync(path.dirname(ARCHIVO_CLAVE), { recursive: true });
  fs.writeFileSync(ARCHIVO_CLAVE, k + "\n", { mode: 0o600 });
  return k;
}
/** Compara sin dar pistas por el tiempo que tarda. */
export function mismaClave(a, b) {
  const x = Buffer.from(String(a ?? "")), y = Buffer.from(String(b ?? ""));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
