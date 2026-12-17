#!/usr/bin/env node
// Sesión de demostración: genera una grabación inventada pero con la forma exacta de los avisos reales.
// Sirve para probar el diseño con muchos agentes y como canal de demostración para quien no tiene Claude Code a mano.
//
//   node visor/demo.mjs [--agentes 10] [--salida demo.jsonl]
//   node visor/servidor.mjs --repetir demo.jsonl --uso demo.uso.json --bucle
//
// Nada de esto ocurrió: los nombres, comandos y cifras son de ejemplo.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const arg = (n, d) => { const i = process.argv.indexOf("--" + n); return i > -1 ? process.argv[i + 1] : d; };
const N = Math.max(1, Math.min(14, Number(arg("agentes", 10))));
const SALIDA = path.resolve(arg("salida", path.join(AQUI, "../grabadora/ejemplo/demo-" + N + ".jsonl")));
const SID = "demo-" + N + "-agentes", CWD = "/proyectos/tienda", T0 = Date.UTC(2026, 10, 10, 9, 0, 0);
const regs = [], uso = { [SID]: {} };
let t = 0, tu = 0, ag = 0;
const id = () => "toolu_demo" + String(++tu).padStart(4, "0");
const av = (p, extra = {}) => regs.push({ ts: new Date(T0 + Math.round(t * 1000)).toISOString(), via: "demo", payload: { session_id: SID, cwd: CWD, ...p, ...extra } });
const de = (a) => (a ? { agent_id: a.id, agent_type: a.tipo } : {});
const espera = (s) => { t += s; };
function gasto(a, n) { const k = a ? a.id : "L"; (uso[SID][k] ??= []).push(...Array.from({ length: n }, (_, i) => ({ id: k + i, modelo: a ? a.modelo : "claude-opus-5-5", uso: { entrada: 6, cacheNueva: 900 + ((i * 377) % 2400), cacheLeida: 14000 + i * 2100, salida: 120 + ((i * 53) % 600) } }))); }

/** Una acción completa: empieza, tarda y acaba bien o mal. */
function hace(a, herr, ent, dura, r = {}) {
  const tuid = id(); av({ hook_event_name: "PreToolUse", tool_name: herr, tool_input: ent, tool_use_id: tuid }, de(a)); espera(dura);
  if (r.error) av({ hook_event_name: "PostToolUseFailure", tool_name: herr, tool_input: ent, tool_use_id: tuid, error: r.error }, de(a));
  else av({ hook_event_name: "PostToolUse", tool_name: herr, tool_input: ent, tool_use_id: tuid, tool_response: r.resp ?? { stdout: r.out ?? "" }, duration_ms: Math.round(dura * 1000) }, de(a));
}
/** Lanza un subagente. Devuelve el agente y la función que lo cierra. */
function lanza(padre, desc, tipo = "general-purpose", modelo = "claude-sonnet-5-5", fondo = false) {
  const tuid = id(), a = { id: "ademo" + String(++ag).padStart(3, "0") + "x", tipo, modelo, desc };
  av({ hook_event_name: "PreToolUse", tool_name: "Agent", tool_input: { description: desc, subagent_type: tipo, prompt: desc, ...(fondo ? { run_in_background: true } : {}) }, tool_use_id: tuid }, de(padre));
  espera(.02); av({ hook_event_name: "SubagentStart", agent_id: a.id, agent_type: tipo });
  if (fondo) av({ hook_event_name: "PostToolUse", tool_name: "Agent", tool_input: { description: desc }, tool_use_id: tuid, tool_response: { isAsync: true, agentId: a.id } }, de(padre));
  gasto(a, 3 + (ag % 4));
  a.fin = (msg) => { av({ hook_event_name: "SubagentStop", last_assistant_message: msg }, de(a));
    if (!fondo) av({ hook_event_name: "PostToolUse", tool_name: "Agent", tool_input: { description: desc }, tool_use_id: tuid, tool_response: { agentId: a.id, totalTokens: 30000 + ag * 1700, totalDurationMs: 9000, totalToolUseCount: 3, resolvedModel: modelo } }, de(padre)); };
  return a;
}

// ——— El guion ———
const tareas = ["Mapear el catálogo", "Exportar pedidos", "Pasar las pruebas", "Documentar"];
av({ hook_event_name: "SessionStart", source: "startup", model: "claude-opus-5-5" }); gasto(null, 9);
espera(.5); av({ hook_event_name: "UserPromptSubmit", prompt: "Añade exportar pedidos a CSV en la tienda, con pruebas y documentación." });
espera(1.2); tareas.forEach((s, i) => { av({ hook_event_name: "TaskCreated", task_id: "t" + i, task_subject: s }); espera(.15); });
hace(null, "Read", { file_path: CWD + "/src/pedidos/index.ts" }, 1.1, { resp: { file: { numLines: 214 } } });

// Primera ola: tantos subagentes de primer nivel como haga falta para llegar a N en total
const n1 = Math.min(N, Math.max(1, Math.ceil(N * .5))), ola = [];
const nombres = ["Mapa del catálogo", "Exportar CSV", "Pruebas", "Fechas y zonas", "Traducciones", "Rendimiento", "Accesibilidad", "Seguridad", "Migraciones", "Estilos", "Registro", "Correo", "Pagos", "Imágenes"];
for (let i = 0; i < n1; i++) { ola.push(lanza(null, nombres[i], i % 3 === 0 ? "Explore" : "general-purpose", i % 3 === 0 ? "claude-haiku-5-5" : "claude-sonnet-5-5")); espera(.25); }
let resto = N - n1;
ola.forEach((a, i) => { hace(a, ["Grep", "Read", "Bash", "Glob"][i % 4], [{ pattern: "exportOrders" }, { file_path: CWD + "/src/" + a.desc.toLowerCase().replace(/ /g, "-") + ".ts" }, { command: "npm test -- " + i }, { pattern: "**/*.csv" }][i % 4], .6 + (i % 3) * .4, { out: "ok" }); });

// Segunda y tercera ola: algunos lanzan hijos, y uno de ellos un nieto
const hijos = [];
for (let i = 0; i < ola.length && resto > 0; i++) if (i % 2 === 1) { const h = lanza(ola[i], "Ayuda: " + nombres[(i + 6) % nombres.length].toLowerCase()); hijos.push([ola[i], h]); resto--; espera(.3); }
if (resto > 0 && hijos.length) { const [, h] = hijos[0]; const nieto = lanza(h, "Zonas horarias", "Explore", "claude-haiku-5-5"); resto--; hijos.push([h, nieto]); }
while (resto > 0 && ola[0]) { const h = lanza(ola[0], "Revisión extra " + resto); hijos.push([ola[0], h]); resto--; espera(.2); }

// Un fallo dos veces seguidas (enfado), luego sale bien
const pr = ola[2] ?? ola[0];
hace(pr, "Bash", { command: "npm test" }, 1.4, { error: "1 falló · export.spec.ts:42" }); espera(.6);
hace(pr, "Bash", { command: "npm test" }, 1.2, { error: "mismo fallo · falta date-fns-tz" });

// Un permiso que te espera
const quien = hijos.at(-1)?.[1] ?? ola[0];
const perm = { command: "npm install date-fns-tz" }, ptu = id();
av({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: perm, tool_use_id: ptu }, de(quien)); espera(.03);
av({ hook_event_name: "PermissionRequest", tool_name: "Bash", tool_input: perm }, de(quien));
av({ hook_event_name: "Notification", notification_type: "permission_prompt", message: "Claude needs your permission to use Bash" }, de(quien));
espera(7);
av({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: perm, tool_use_id: ptu, tool_response: { stdout: "added 1 package" }, duration_ms: 2100 }, de(quien));
hace(pr, "Bash", { command: "npm test" }, 1.5, { out: "24 de 24" });

// Cierre en orden inverso: los más profundos primero
for (const [, h] of [...hijos].reverse()) { hace(h, "Edit", { file_path: CWD + "/src/lib/" + h.desc.split(" ")[0].toLowerCase() + ".ts" }, .7); h.fin("Hecho: " + h.desc.toLowerCase()); espera(.35); }
ola.forEach((a, i) => { if (i === 2) av({ hook_event_name: "TaskCompleted", task_id: "t2" }); hace(a, "Edit", { file_path: CWD + "/src/" + a.desc.split(" ")[0].toLowerCase() + ".ts" }, .5); a.fin("Listo: " + a.desc.toLowerCase()); espera(.3); });
av({ hook_event_name: "TaskCompleted", task_id: "t0" }); av({ hook_event_name: "TaskCompleted", task_id: "t1" });

// Documentar en segundo plano, una pregunta y fin del turno
const doc = lanza(null, "Documentar", "general-purpose", "claude-haiku-5-5", true);
hace(doc, "Edit", { file_path: CWD + "/README.md" }, 2.2);
const q = { questions: [{ question: "¿Qué separador quieres en el CSV?", options: [{ label: "Punto y coma" }, { label: "Coma" }, { label: "Tabulador" }] }] }, qtu = id();
av({ hook_event_name: "PreToolUse", tool_name: "AskUserQuestion", tool_input: q, tool_use_id: qtu }); espera(6);
av({ hook_event_name: "PostToolUse", tool_name: "AskUserQuestion", tool_input: q, tool_use_id: qtu, tool_response: { answers: { 0: "Punto y coma" } } });
doc.fin("README actualizado"); av({ hook_event_name: "TaskCompleted", task_id: "t3" });
hace(null, "Bash", { command: "npm run build" }, 1.6, { out: "sin errores" });
espera(.4); av({ hook_event_name: "Stop", last_assistant_message: "Listo. Pedidos ya exporta a CSV con punto y coma; " + N + " agentes, pruebas en verde y README al día.", background_tasks: [] });
espera(4); av({ hook_event_name: "SessionEnd", reason: "other" });

fs.writeFileSync(SALIDA, regs.map((r) => JSON.stringify(r)).join("\n") + "\n");
fs.writeFileSync(SALIDA.replace(/\.jsonl$/, ".uso.json"), JSON.stringify(uso));
console.log(`${regs.length} avisos, ${N} subagentes, ${Math.round(t)} s → ${SALIDA}`);
