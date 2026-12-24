#!/usr/bin/env node
// Sesión de demostración: genera una grabación inventada pero con la forma exacta de los avisos reales.
// Sirve para probar el diseño con muchos agentes y como canal de demostración para quien no tiene Claude Code a mano.
//
//   node visor/demo.mjs [--agentes 10] [--salida demo.jsonl]
//   node visor/servidor.mjs --repetir demo.jsonl --uso demo.uso.json --bucle
//
// Nada de esto ocurrió: los nombres, comandos y cifras son de ejemplo.
import fs from "node:fs";
import { simular } from "./simulacion.mjs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const arg = (n, d) => { const i = process.argv.indexOf("--" + n); return i > -1 ? process.argv[i + 1] : d; };
const N = Number(arg("agentes", 10));
if (!Number.isInteger(N) || N < 1 || N > 14) {
  console.error("Elige entre 1 y 14 subagentes."); process.exit(2);
}
const destino = arg("salida", path.join(AQUI, "../grabadora/ejemplo/demo-" + N + ".jsonl"));
if (!destino?.endsWith(".jsonl")) {
  console.error("Usa --salida con una ruta terminada en .jsonl."); process.exit(2);
}
const SALIDA = path.resolve(destino);
const { regs, uso, duracion } = simular(N);
fs.mkdirSync(path.dirname(SALIDA), { recursive: true });
fs.writeFileSync(SALIDA, regs.map((r) => JSON.stringify(r)).join("\n") + "\n");
fs.writeFileSync(SALIDA.replace(/\.jsonl$/, ".uso.json"), JSON.stringify(uso));
console.log(`${regs.length} avisos, ${N} subagentes, ${Math.round(duracion)} s → ${SALIDA}`);
