#!/usr/bin/env node
// Conecta o desconecta una carpeta de Claude Code al Visor. Hace copia de seguridad antes de tocar nada.
// Lo mismo se puede hacer sin terminal desde MENÚ › CANALES.
//
//   node visor/conectar.mjs <carpeta>             conecta las sesiones que abras en esa carpeta
//   node visor/conectar.mjs <carpeta> --quitar    las desconecta y deja la configuración como estaba
//   node visor/conectar.mjs <carpeta> --estado    dice si está conectada y si el Visor responde
//   Opciones: --port 4747   --todas (en vez de una carpeta: todas tus sesiones, en ~/.claude/settings.json)
import fs from "node:fs";
import { leerClave } from "./clave.mjs";
import { ARCHIVO_TODAS, archivoDe, estado, conectar, quitar, AjustesRotos } from "./canales.mjs";

const args = process.argv.slice(2), tiene = (n) => args.includes("--" + n);
const valor = (n, d) => { const i = args.indexOf("--" + n); return i > -1 ? args[i + 1] : d; };
const PUERTO = Number(valor("port", 4747));
const salir = (m, cod = 1) => { console.log(m); process.exit(cod); };

const opciones = new Set(["--todas","--estado","--quitar","--port"]);
const vistas = new Set();
let rutas = 0;
for (let i=0;i<args.length;i++) {
  const a=args[i];
  if (!a.startsWith("--")) { rutas++; continue; }
  if (!opciones.has(a) || vistas.has(a)) salir("Opción desconocida o repetida. Revisa --estado, --quitar, --todas y --port.");
  vistas.add(a);
  if (a==="--port" && !/^\d+$/.test(args[++i]??"")) salir("Indica un puerto entre 1 y 65535.");
}
if (!Number.isInteger(PUERTO) || PUERTO<1 || PUERTO>65535) salir("Puerto no válido.");
if (tiene("estado") && tiene("quitar")) salir("Elige --estado o --quitar.");
if (rutas>1 || (tiene("todas") && rutas)) salir("Elige una sola carpeta o --todas.");
const carpeta = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--port");
if (!tiene("todas") && !carpeta) salir("Dime qué carpeta conectar. Ejemplo:  node visor/conectar.mjs C:\\Proyectos\\pruebas\nO usa --todas para todas tus sesiones.");
if (carpeta && !fs.statSync(carpeta,{throwIfNoEntry:false})?.isDirectory()) salir(`No encuentro la carpeta ${carpeta}.`);
const archivo = tiene("todas") ? ARCHIVO_TODAS : archivoDe(carpeta);
try {
  const CLAVE = leerClave({ crear: !tiene("estado") && !tiene("quitar") });
  if (tiene("estado")) {
    const e = estado(archivo, { puerto: PUERTO, clave: CLAVE });
    console.log(e.rota ? `${archivo} no es un JSON válido.` : e.conectada ? `Conectada${e.alDia ? "" : " (con una versión anterior: vuelve a conectar para ponerla al día)"}: ${archivo}` : `No conectada (${archivo}).`);
    try { const r = await fetch(`http://127.0.0.1:${PUERTO}/salud`, { redirect:"error", signal: AbortSignal.timeout(1500) }); const j = await r.json(); if (!r.ok || !j.ok || j.servicio !== "visor" || j.modo !== "en vivo") throw Error(); console.log(`El Visor responde en el puerto ${PUERTO}: ${j.sesiones} sesiones, ${j.avisos} avisos.`); }
    catch { console.log(`El Visor no responde en el puerto ${PUERTO}. Arráncalo con:  node visor/servidor.mjs`); }
    process.exit(0);
  }
  if (tiene("quitar")) {
    const r = quitar(archivo);
    salir(r.n ? `Desconectada. Quitadas ${r.n} entradas del Visor.${r.copia ? `\nCopia de seguridad: ${r.copia}` : ""}` : "No estaba conectada. No he tocado nada.", 0);
  }
  const r = conectar(archivo, { puerto: PUERTO, clave: CLAVE });
  console.log(`Conectada: ${archivo}\n${r.n} avisos apuntan al Visor en el puerto ${PUERTO}.${r.copia ? `\nCopia de seguridad: ${r.copia}` : ""}`);
  console.log("Las sesiones de Claude Code que abras " + (tiene("todas") ? "en cualquier carpeta" : "en esa carpeta") + " a partir de ahora aparecerán en el Visor.\nPara desconectar:  node visor/conectar.mjs " + (tiene("todas") ? "--todas" : JSON.stringify(carpeta)) + " --quitar");
} catch (e) { salir(e instanceof AjustesRotos ? e.message : "No se pudo: " + e.message); }
