#!/usr/bin/env node
// Para los avisos que no admiten envío directo por URL (SessionStart): lee el JSON por la entrada estándar y lo reenvía con la clave.
// Nunca falla ni escribe nada: si el Visor está apagado, Claude Code sigue igual.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const PORT = Number(process.env.VISOR_PORT || 4747);
let clave = process.env.VISOR_CLAVE || "";
try { if (!clave) clave = fs.readFileSync(path.join(os.homedir(), ".visor", "clave"), "utf8").trim(); } catch {}
if (!clave || !Number.isInteger(PORT) || PORT<1 || PORT>65535) process.exit(0);
let body = "";
process.stdin.on("data", (c) => (body += c));
process.stdin.on("end", async () => {
  try {
    await fetch(`http://127.0.0.1:${PORT}/hook?via=command&k=${encodeURIComponent(clave)}`, { method: "POST", redirect:"error", body, headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(2000) });
  } catch {}
  process.exit(0);
});
