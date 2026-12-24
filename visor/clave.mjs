// La clave del Visor: un número al azar que solo conocen tu Claude Code y tu Visor.
// Se crea la primera vez en ~/.visor/clave y no sale de tu equipo. Sin ella el servidor no acepta avisos ni respuestas.
// Para pruebas se puede fijar con la variable VISOR_CLAVE.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

export const ARCHIVO_CLAVE = path.join(os.homedir(), ".visor", "clave");
export function leerClave({ crear = true } = {}) {
  if (process.env.VISOR_CLAVE) return process.env.VISOR_CLAVE;
  const dir = path.dirname(ARCHIVO_CLAVE);
  const carpeta = fs.lstatSync(dir, { throwIfNoEntry: false });
  const archivo = fs.lstatSync(ARCHIVO_CLAVE, { throwIfNoEntry: false });
  if (carpeta && !carpeta.isDirectory()) throw new Error("La carpeta local del Visor no es un directorio normal.");
  if (archivo) {
    if (archivo.isFile() && archivo.nlink === 1) {
      const k = fs.readFileSync(ARCHIVO_CLAVE, "utf8").trim();
      if (/^[0-9a-f]{32,}$/.test(k)) return k;
    }
    if (!crear) return "";
    throw new Error("Clave local no válida. Se conserva el archivo: revisa ~/.visor/clave antes de continuar.");
  }
  if (!crear) return "";
  const k = crypto.randomBytes(24).toString("hex");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(ARCHIVO_CLAVE, k + "\n", { mode: 0o600, flag: "wx" });
  return k;
}
/** Compara sin dar pistas por el tiempo que tarda. */
export function mismaClave(a, b) {
  const x = Buffer.from(String(a ?? "")), y = Buffer.from(String(b ?? ""));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
