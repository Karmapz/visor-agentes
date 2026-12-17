#!/usr/bin/env node
// Enseña en la consola lo que el motor entiende de una grabación, aviso por aviso.
//   node ver.mjs ../grabadora/ejemplo/conexiones-2026-11-09.jsonl
//   node ver.mjs grabacion.jsonl --uso uso.json      (añade los tokens guardados aparte)
import fs from "node:fs";
import { nuevo, aplicar, vista, aplicarUso, leerLineas } from "./motor.mjs";

const [ruta, ...resto] = process.argv.slice(2);
if (!ruta) { console.error("Uso: node ver.mjs <grabación.jsonl> [--uso <uso.json>]"); process.exit(1); }
const usoRuta = resto[resto.indexOf("--uso") + 1];
const E = nuevo(), antes = new Map(), k = (n) => (n < 1000 ? String(n) : (n / 1000).toFixed(1) + "k");
const hora = (t, t0) => { const s = (t - t0) / 1000; return String(Math.floor(s / 60)).padStart(2, "0") + ":" + (s % 60).toFixed(1).padStart(4, "0"); };

for (const reg of leerLineas(fs.readFileSync(ruta, "utf8"))) {
  aplicar(E, reg);
  const t = Date.parse(reg.ts);
  for (const s of vista(E, t)) for (const a of s.agentes) {
    const clave = s.id + a.id, linea = a.estado + "|" + a.texto;
    if (antes.get(clave) === linea) continue;
    antes.set(clave, linea);
    const quien = (a.matricula || "··").padEnd(3) + "  ".repeat(a.nivel);
    console.log(`CH${s.canal} ${hora(t, E.sesiones[s.id].inicio)}  ${quien}${a.estado.padEnd(6)} ${a.texto}`);
  }
}
if (usoRuta) { const uso = JSON.parse(fs.readFileSync(usoRuta, "utf8")); for (const sid in uso) for (const aid in uso[sid]) aplicarUso(E, sid, aid, uso[sid][aid]); }

console.log("\nResumen");
for (const s of vista(E, Infinity)) {
  console.log(`CH${s.canal}  ${s.encargo}`);
  for (const a of s.agentes) {
    const dura = ((a.termino ?? a.desde) - a.nacio) / 1000;
    console.log(`  ${(a.matricula || "··").padEnd(3)}${"  ".repeat(a.nivel)}${(a.encargo || "").slice(0, 34).padEnd(36 - a.nivel * 2)} ${String(a.acciones).padStart(2)} acciones  ${String(a.errores).padStart(1)} errores  ${dura.toFixed(0).padStart(3)} s` +
      (a.uso.respuestas ? `  gasto ${k(a.gasto).padStart(6)}  memoria ${k(a.uso.memoria).padStart(6)}  releído ${k(a.uso.releido).padStart(6)}` : ""));
  }
}
