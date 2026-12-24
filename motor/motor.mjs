// Motor de estados del Visor (fase 2).
// Convierte los avisos de Claude Code (los que guarda la grabadora) en el estado de cada agente.
// Es una función pura: mismo archivo de avisos, mismo resultado. Sin dependencias.
//
//   const E = nuevo({ raiz });                              // raiz(carpeta): la carpeta del proyecto (opcional)
//   for (const registro of avisos) aplicar(E, registro);   // registro = { ts, via, payload }
//   const pantalla = vista(E, ahoraEnMs);                   // lo que el Visor dibuja
//
// Nombres de estado (los mismos que usa la maqueta):
//   trabaja   think read find edit run say
//   te toca   perm ask halt
//   espera    wait (subagente) bg (segundo plano) nap (despertador) pack (compacta)
//   acabó     done turn idle
//   ánimo     sad angry happy        (se superponen un rato; los pone vista())
//   deducido  lost                   (sin noticias; lo pone vista())

export const SIN_NOTICIAS_MS = 90_000;
export const HORA_MS = 3_600_000;   // ventana del contador de fallos de arriba
const DURA = { sad: 6000, angry: 8000, happy: 2500 };

const MENOR = new Set(["TaskCreate", "TaskUpdate", "TaskGet", "TaskList", "TodoWrite", "ToolSearch", "ExitPlanMode", "EnterPlanMode"]);
const FALLO = {
  rate_limit: "límite de uso", overloaded: "servicio saturado", authentication_failed: "sesión caducada",
  oauth_org_not_allowed: "organización no permitida", account_on_hold: "cuenta en espera", verification_required: "verificación pendiente",
  billing_error: "facturación", invalid_request: "petición no válida", model_not_found: "modelo no encontrado",
  server_error: "error del servidor", max_output_tokens: "respuesta demasiado larga", cloud_credential_error: "credenciales de nube", unknown: "error desconocido",
};

const CONOCIDOS = new Set(["SessionStart", "UserPromptSubmit", "PreToolUse", "PermissionRequest", "CodexPermissionClosed", "PermissionDenied", "PostToolUse", "PostToolUseFailure",
  "PostToolBatch", "Notification", "MessageDisplay", "SubagentStart", "SubagentStop", "TaskCreated", "TaskCompleted", "Stop", "StopFailure", "TeammateIdle",
  "PreCompact", "PostCompact", "Elicitation", "ElicitationResult", "SessionEnd"]);
const ms = (t) => (typeof t === "number" ? t : Date.parse(t));
const linea = (s) => String(s ?? "").split("\n").map((x) => x.trim()).find(Boolean) ?? "";
const corta = (s, n = 80) => { s = linea(s); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const ENT = { quot: '"', apos: "'", lt: "<", gt: ">", amp: "&", nbsp: " " };
const desescapar = (x) => x.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, c) => c[0] === "#" ? String.fromCodePoint(c[1].toLowerCase() === "x" ? parseInt(c.slice(2), 16) : Number(c.slice(1))) : ENT[c.toLowerCase()] ?? m);
/** Lo que de verdad escribiste. Algunas herramientas (como los hilos de proyecto con Control remoto) envuelven tu mensaje en etiquetas:
 *  se toma el texto del mensaje que despertó la sesión, o la nota si es un encargo de otro Claude, y se quitan las etiquetas. */
export function limpiarPeticion(txt) {
  let s = String(txt ?? "");
  if (/^\s*</.test(s)) {
    const msgs = [...s.matchAll(/<message\b([^>]*)>([\s\S]*?)<\/message>/g)];
    const m = msgs.find((x) => /trigger="true"/.test(x[1])) ?? msgs[msgs.length - 1];
    if (m) s = m[2];
    else { const notas = [...s.matchAll(/<note>([\s\S]*?)<\/note>/g)]; if (notas.length) s = notas[notas.length - 1][1]; }
    s = s.replace(/<(system-note|system-reminder|untrusted-uploads)\b[\s\S]*?<\/\1>/g, "").replace(/<[^>]+>/g, " ");
    s = desescapar(s);
  }
  // Fuera las menciones de archivos adjuntos (@"C:\...\foto.png"): no dicen qué se pide
  s = s.replace(/@"[^"]*"|@\S*[\\/]\S*/g, " ");
  return s.replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
}
const archivo = (p) => String(p ?? "").split(/[\\/]/).filter(Boolean).pop() ?? "";
const sitio = (u) => { try { return new URL(u).host; } catch { return String(u ?? ""); } };

/** Qué estado y qué objeto corresponden a una herramienta. */
export function clasificar(herr, ent = {}) {
  switch (herr) {
    case "Read": return ["read", archivo(ent.file_path)];
    case "Edit": case "Write": case "MultiEdit": case "NotebookEdit": return ["edit", archivo(ent.file_path ?? ent.notebook_path)];
    case "Grep": case "Glob": return ["find", ent.pattern ?? ""];
    case "WebSearch": return ["find", ent.query ?? ""];
    case "WebFetch": return ["find", sitio(ent.url)];
    case "Bash": return ["run", corta(ent.command, 120)];
    case "Agent": case "Task": return ["wait", ent.description ?? ""];
    case "AskUserQuestion": return ["ask", corta(ent.questions?.[0]?.question, 120)];
    case "Skill": return ["run", ent.skill ?? ""];
  }
  if (MENOR.has(herr)) return ["think", ""];
  if (herr.startsWith("mcp__")) return ["run", herr.split("__").slice(1).join(" · ")];
  return ["run", herr];
}

/** La forma de comparar dos carpetas: barras «/», sin la barra del final y, en Windows, sin distinguir mayúsculas. */
export function claveCarpeta(c) {
  let k = String(c ?? "").trim().replace(/\\/g, "/");
  if (k.length > 1) k = k.replace(/\/+$/, "");
  if (/^[a-z]:(\/|$)/i.test(k) || k.startsWith("//")) k = k.toLowerCase();
  return k;
}
/** Un canal es un proyecto, no una sesión. raiz(carpeta) dice de qué proyecto es una carpeta (el servidor busca el repositorio);
 *  sin ella, cada carpeta es su propio proyecto. El motor sigue sin leer el disco. */
export function nuevo(opc = {}) {
  return { sesiones: {}, orden: [], n: 0, proyectos: {}, ordenProyectos: [], raiz: typeof opc.raiz === "function" ? opc.raiz : (c) => c, tocados: new Map(), interferencias: [] };
}
function proyectoDe(E, carpeta) {
  let raiz = carpeta; try { raiz = E.raiz(carpeta) || carpeta; } catch {}
  const k = claveCarpeta(raiz);
  let pr = E.proyectos[k];
  if (!pr) { pr = E.proyectos[k] = { clave: k, carpeta: raiz, canal: E.ordenProyectos.length + 1, sesiones: [] }; E.ordenProyectos.push(k); }
  return pr;
}

function crearAgente(s, id, padre, t, x = {}) {
  const p = padre ? s.agentes[padre] : null;
  const a = s.agentes[id] = {
    id, matricula: p || padre ? String(++s.matriculas).padStart(2, "0") : "", padre: p ? p.id : null, nivel: p ? p.nivel + 1 : 0,
    tipo: x.tipo ?? "", encargo: x.encargo ?? "", modelo: x.modelo ?? "", fondo: !!x.fondo,
    estado: "", texto: "", desde: t, nacio: t, termino: null, ultimo: t,
    abiertas: {}, hijos: [], acciones: 0, errores: 0, seguidos: 0, tarea: t, finTarea: null, erroresTarea: 0, fallos: [], animo: null, parado: p ? null : { st: "idle", texto: "" },
    hablando: false, dicho: "", dijo: "", tramos: [], eventos: [],
    uso: { escrito: 0, leido: 0, releido: 0, memoria: 0, respuestas: 0 },
  };
  if (p) p.hijos.push(id);
  s.orden.push(id);
  return a;
}
function sesionDe(E, p, t) {
  let s = E.sesiones[p.session_id];
  if (!s) {
    // El proyecto se fija con la carpeta del primer aviso: aunque la sesión cambie de carpeta, no salta de canal.
    const pr = proyectoDe(E, p.cwd ?? "");
    s = E.sesiones[p.session_id] = {
      id: p.session_id, canal: pr.canal, proyecto: pr.clave, carpeta: p.cwd ?? "", inicio: t, fin: null, motivoFin: null,
      encargo: "", titulo: "", plan: [], agentes: {}, orden: [], necesita: [], traza: [], lanzamientos: [], matriculas: 0,
    };
    E.orden.push(s.id); pr.sesiones.push(s.id);
    crearAgente(s, "L", null, t, { tipo: "principal" });
  }
  return s;
}
function agenteDe(s, p, t) {
  if (!p.agent_id) return s.agentes.L;
  // Si la grabadora arrancó tarde y no vimos nacer a este subagente, lo colgamos de quien dirige.
  return s.agentes[p.agent_id] ?? crearAgente(s, p.agent_id, "L", t, { tipo: p.agent_type, encargo: p.agent_type });
}

/** Estado de fondo de un agente, sin ánimo. Devuelve [estado, texto]. */
function base(a, s) {
  if (a.termino != null) return ["done", a.dijo];
  const n = s.necesita.find((x) => x.agente === a.id);
  if (n) return [n.tipo, n.texto];
  const ab = Object.values(a.abiertas);
  const esp = ab.filter((o) => o.st === "wait" && !o.fondo);
  if (esp.length) {
    const mats = esp.map((o) => s.agentes[s.lanzamientos.find((l) => l.tuid === o.tuid)?.agente]?.matricula).filter(Boolean);
    return ["wait", mats.length ? mats.join(" ") : esp[0].texto];
  }
  const vis = ab.filter((o) => o.st !== "think" && o.st !== "wait");
  if (vis.length) { const o = vis[vis.length - 1]; return [o.st, o.texto]; }
  if (a.parado) return [a.parado.st, a.parado.texto];
  if (a.hablando) return ["say", a.dicho];
  return ["think", ""];
}
function recalcular(s, t) {
  for (const id of s.orden) {
    const a = s.agentes[id], [st, texto] = base(a, s);
    if (st !== a.estado) { a.estado = st; a.desde = t; a.tramos.push([t, st]); }
    a.texto = texto;
  }
}
function anotar(a, t, signo, texto, malo, n) { a.eventos.push({ t, signo, texto, malo: !!malo, n }); }
function quitarNecesidad(s, f) { s.necesita = s.necesita.filter((x) => !f(x)); }
// ——— Posible interferencia: dos sesiones distintas editan el mismo archivo físico con menos de 3 minutos de diferencia.
// No prueba que se pisen (pueden estar coordinadas o tocar partes distintas): avisa para revisar. Una copia del proyecto
// en otra carpeta (worktree, segundo clon) es otro archivo físico, así que no cuenta.
export const INTERFERENCIA_MS = 180_000;
const EDITA = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
function rutaFisica(archivo, cwd) {
  const a = String(archivo ?? ""); if (!a) return "";
  return claveCarpeta(/^([a-z]:)?[\\/]/i.test(a) ? a : String(cwd ?? "").replace(/[\\/]+$/, "") + "/" + a);
}
function tocar(E, s, a, p, t) {
  const ruta = rutaFisica(p.tool_input?.file_path ?? p.tool_input?.notebook_path, p.cwd ?? s.carpeta); if (!ruta) return;
  const op = p.tool_name === "Write" ? "escribió" : "editó", lista = (E.tocados.get(ruta) ?? []).filter((x) => t - x.t < INTERFERENCIA_MS);
  const otro = [...lista].reverse().find((x) => x.sesion !== s.id);
  lista.push({ sesion: s.id, agente: a.id, t, op }); E.tocados.set(ruta, lista);
  if (!otro) return;
  const par = [otro.sesion, s.id].sort().join("|"), ya = E.interferencias.find((x) => x.ruta === ruta && x.par === par && t - x.b.t < INTERFERENCIA_MS);
  const b = { sesion: s.id, agente: a.id, t, op };
  if (ya) { if (ya.b.sesion === s.id) ya.b = b; else { ya.a = ya.b; ya.b = b; } return; }
  E.interferencias.push({ id: "i" + E.interferencias.length, ruta, par, archivo: String(p.tool_input?.file_path ?? p.tool_input?.notebook_path), a: { ...otro }, b });
}
/** Las interferencias de las últimas 2 horas, con el canal de cada sesión. */
export function interferencias(E, ahora) {
  return E.interferencias.filter((x) => ahora - x.b.t < 7_200_000).map((x) => ({ id: x.id, archivo: x.archivo, corto: archivo(x.archivo),
    canal: E.sesiones[x.b.sesion]?.canal ?? null, a: x.a, b: x.b }));
}

/** Un permiso que quedó sin cierre (por ejemplo, denegado en la terminal) se cierra cuando ese agente sigue con otra cosa. */
function cerrarPermisosSueltos(s, a, t, tuidNuevo) {
  // Un segundo aviso de herramienta no termina las solicitudes paralelas
  // que el servidor todavía sostiene. Al parar el agente sí se cierran.
  const suelto = x => x.agente === a.id && x.tipo === "perm" &&
    x.tuid !== tuidNuevo && (tuidNuevo === null || (!x.pid && !x.codex_observado));
  for (const n of s.necesita.filter(suelto)) {
    if (n.tuid && a.abiertas[n.tuid]) {
      const o = a.abiertas[n.tuid]; delete a.abiertas[n.tuid];
      const tr = s.traza.find((x) => x.tuid === n.tuid); if (tr) { tr.estado = "err"; tr.resultado = "sin permiso"; }
      anotar(a, t, "x", "sin permiso · " + o.texto, false);
    }
  }
  quitarNecesidad(s, suelto);
}
function resumen(herr, r) {
  if (r == null || typeof r !== "object") return "";
  if (herr === "Read" && r.file?.numLines != null) return r.file.numLines + " líneas";
  if (herr === "Agent" || herr === "Task") return r.isAsync ? "en segundo plano" : [r.totalToolUseCount != null ? r.totalToolUseCount + (r.totalToolUseCount === 1 ? " acción" : " acciones") : "", r.totalDurationMs != null ? Math.round(r.totalDurationMs / 1000) + " s" : ""].filter(Boolean).join(" · ");
  if (r.returnCodeInterpretation) return r.returnCodeInterpretation;
  if (typeof r.stdout === "string") return corta(r.stdout, 60);
  return "";
}

/** Aplica un aviso grabado al estado. Devuelve el mismo objeto E, ya cambiado. */
export function aplicar(E, reg) {
  const p = reg.payload ?? reg, ev = p.hook_event_name;
  // Un aviso que el motor no conoce no abre canal: así un tipo nuevo de Claude Code no crea sesiones fantasma.
  if (!ev || typeof p.session_id !== "string" || !p.session_id || !CONOCIDOS.has(ev)) return E;
  const t = ms(reg.ts ?? Date.now()), n = E.n++, s = sesionDe(E, p, t), ent = p.tool_input ?? {};
  // Al compactar, Claude Code lanza un ayudante que no avisa al nacer: no es trabajo tuyo, no se dibuja (grabado el 2026-11-10).
  if (p.agent_id && !s.agentes[p.agent_id] && ev !== "SubagentStart" && s.agentes.L.parado?.st === "pack") return E;
  // Al final de cada turno, otro ayudante oculto (sin tipo y sin aviso de nacimiento) adivina tu siguiente mensaje. Tampoco es trabajo tuyo
  // (grabado en Windows el 2026-11-11). Un subagente de verdad que no vimos nacer sí trae su tipo.
  if (ev === "SubagentStop" && p.agent_id && !s.agentes[p.agent_id] && !p.agent_type) return E;
  // El nacimiento de un subagente se trata aparte: hay que colgarlo de quien lo lanzó, no de quien dirige.
  const a = ev === "SubagentStart" ? s.agentes.L : agenteDe(s, p, t);
  if (ev !== "SubagentStart") a.ultimo = t;

  switch (ev) {
    case "SessionStart":
      if (p.model) a.modelo = p.model;
      // Reanudar conserva el mismo identificador de sesión (grabado el 2026-11-10): el canal se reabre en vez de crear otro.
      if (s.fin != null && p.source !== "startup") {
        s.fin = null; s.motivoFin = null; a.termino = null; a.abiertas = {}; a.parado = { st: "idle", texto: "" };
        anotar(a, t, "caret", p.source === "resume" ? "sesión reanudada" : "sesión reabierta", false, n);
        s.traza.push({ t, agente: "L", tipo: "aviso", texto: p.source === "resume" ? "sesión reanudada" : "sesión reabierta", estado: "ok" });
      }
      if (p.source === "fork") s.bifurcada = true;
      break;

    case "UserPromptSubmit": {
      const deSistema = (p.source && p.source !== "user" && p.source !== "sdk") || /^\s*(<task-notification>|<agent-message\b|\[Subagent hand-back\])/.test(p.prompt ?? "");
      quitarNecesidad(s, (x) => x.agente === "L" && x.tipo !== "perm");
      a.parado = null; a.hablando = false; a.finTarea = null;
      // Cada petición tuya es una tarea nueva: su reloj y sus fallos empiezan de cero
      if (!deSistema) { a.tarea = t; a.erroresTarea = 0; }
      if (deSistema) { anotar(a, t, "caret", "lo despierta un trabajo en segundo plano", false, n); s.traza.push({ t, agente: "L", tipo: "aviso", texto: "despertado por un trabajo en segundo plano", estado: "ok" }); }
      else { const pet = limpiarPeticion(p.prompt); /* el nombre es el de la primera petición: no cambia con cada mensaje */ const tit = /^\s*t[ií]tulo:\s*(.+)$/im.exec(pet); if (tit) s.encargo = a.encargo = corta(tit[1].trim(), 60); else if (!s.encargo && pet) s.encargo = a.encargo = corta(pet, 60); anotar(a, t, "caret", "recibe tu petición", false, n); s.traza.push({ t, agente: "L", tipo: "tu", texto: pet, estado: "ok" }); }
      break;
    }

    case "PreToolUse": {
      cerrarPermisosSueltos(s, a, t, p.tool_use_id);
      const [st, texto] = clasificar(p.tool_name, ent), menor = MENOR.has(p.tool_name);
      a.abiertas[p.tool_use_id] = { tuid: p.tool_use_id, herr: p.tool_name, st, texto, desde: t, fondo: !!ent.run_in_background, firma: JSON.stringify(ent), n };
      a.parado = null; a.hablando = false; a.animo = null;
      if (!menor) a.acciones++;
      if (st === "wait") s.lanzamientos.push({ tuid: p.tool_use_id, lanzador: a.id, descripcion: ent.description ?? "", tipo: ent.subagent_type ?? "", fondo: !!ent.run_in_background, agente: null });
      if (st === "ask") {
        const preguntas = ent.questions, q = preguntas?.[0];
        s.necesita.push({ agente: a.id, tipo: "ask", texto, desde: t, tuid: p.tool_use_id,
          opciones: Array.isArray(q?.options) ? q.options.map(o => o?.label ?? o) : [],
          unica: Array.isArray(preguntas) && preguntas.length === 1 && !q?.multiSelect,
          pregunta: q?.question ?? "" });
      }
      if (EDITA.has(p.tool_name)) tocar(E, s, a, p, t);
      if (!menor) { anotar(a, t, st === "wait" ? "fork" : st === "ask" ? "q" : st, texto, false, n); s.traza.push({ t, agente: a.id, tipo: "herramienta", herr: p.tool_name, texto, estado: st === "ask" ? "wait" : "run", resultado: "", tuid: p.tool_use_id }); }
      break;
    }

    case "PermissionRequest": {
      // Esta rama solo se usó con fixtures locales; no la expongas a /hook.
      if (reg.via === "codex-app-server" && p.codex_observado === true && typeof p.tool_use_id === "string" && p.tool_use_id.startsWith("codex-permiso-")) {
        if (!s.necesita.some(x => x.agente === a.id && x.tuid === p.tool_use_id)) {
          const texto = corta(p.tool_name, 120);
          s.necesita.push({ agente: a.id, tipo: "perm", texto, desde: t, tuid: p.tool_use_id, codex_observado: true });
          anotar(a, t, "lock", texto, false, n);
        }
        break;
      }
      // Una pregunta también pasa por aquí (grabado el 2026-11-11), pero ya está en la cola como pregunta: no se duplica como permiso.
      if (p.tool_name === "AskUserQuestion" && s.necesita.some((x) => x.agente === a.id && x.tipo === "ask")) break;
      const firma = JSON.stringify(ent), ab = Object.values(a.abiertas).filter((o) => o.herr === p.tool_name);
      const o = p.tool_use_id ? ab.find((x) => x.tuid === p.tool_use_id) :
        (ab.find((x) => x.firma === firma) ?? ab[ab.length - 1]);
      if (o && s.necesita.some((x) => x.agente === a.id && x.tipo === "perm" && x.tuid === o.tuid)) break;
      const texto = clasificar(p.tool_name, ent)[1] || p.tool_name;
      s.necesita.push({ agente: a.id, tipo: "perm", texto, desde: t, tuid: o?.tuid ?? null });
      const tr = o && s.traza.find((x) => x.tuid === o.tuid); if (tr) { tr.estado = "wait"; tr.resultado = "espera tu permiso"; }
      anotar(a, t, "lock", texto, false, n);
      break;
    }

    case "CodexPermissionClosed": {
      if (reg.via !== "codex-app-server") break;
      const visto = s.necesita.some(x => x.codex_observado && x.agente === a.id && x.tuid === p.tool_use_id);
      if (!visto) break;
      quitarNecesidad(s, x => x.codex_observado && x.agente === a.id && x.tuid === p.tool_use_id);
      anotar(a, t, "caret", "fin de espera; resultado no observado", false, n);
      break;
    }

    case "PermissionDenied": {
      const o = a.abiertas[p.tool_use_id]; delete a.abiertas[p.tool_use_id];
      quitarNecesidad(s, (x) => x.agente === a.id && x.tipo === "perm" && (!x.tuid || x.tuid === p.tool_use_id));
      const tr = s.traza.find((x) => x.tuid === p.tool_use_id); if (tr) { tr.estado = "err"; tr.resultado = "denegado · " + corta(p.reason, 60); }
      anotar(a, t, "x", "denegado · " + (o?.texto ?? p.tool_name), false, n);
      break;
    }

    case "PostToolUse": {
      const o = a.abiertas[p.tool_use_id]; delete a.abiertas[p.tool_use_id];
      quitarNecesidad(s, (x) => x.agente === a.id && x.tuid === p.tool_use_id);
      const r = p.tool_response, tr = s.traza.find((x) => x.tuid === p.tool_use_id);
      if (tr) { tr.estado = "ok"; tr.resultado = resumen(p.tool_name, r); tr.duraMs = p.duration_ms ?? null; }
      if ((p.tool_name === "Agent" || p.tool_name === "Task") && r && typeof r === "object") {
        const l = s.lanzamientos.find((x) => x.tuid === p.tool_use_id), h = s.agentes[r.agentId ?? l?.agente];
        if (l && r.agentId) l.agente = r.agentId;
        if (h) {
          if (r.resolvedModel) h.modelo = r.resolvedModel;
          if (r.isAsync) h.fondo = true;
          else { if (h.termino == null) h.termino = t; h.informe = { memoriaFinal: r.totalTokens ?? null, duraMs: r.totalDurationMs ?? null, acciones: r.totalToolUseCount ?? null, herramientas: r.toolStats ?? null }; if (!h.uso.respuestas && r.totalTokens) h.uso.memoria = r.totalTokens; }
        }
      }
      if (o && !MENOR.has(p.tool_name) && a.seguidos > 0) { a.animo = { tipo: "happy", desde: t, texto: o.texto, causa: [n] }; anotar(a, t, "ok", "salió bien · " + o.texto, false, n); }
      if (!MENOR.has(p.tool_name)) a.seguidos = 0;
      break;
    }

    case "PostToolUseFailure": {
      const o = a.abiertas[p.tool_use_id]; delete a.abiertas[p.tool_use_id];
      quitarNecesidad(s, (x) => x.agente === a.id && x.tuid === p.tool_use_id);
      const obj = o?.texto ?? p.tool_name, tr = s.traza.find((x) => x.tuid === p.tool_use_id);
      if (p.is_interrupt) { if (tr) { tr.estado = "err"; tr.resultado = "lo interrumpiste"; } anotar(a, t, "x", "interrumpido · " + obj, false, n); break; }
      a.errores++; a.erroresTarea++; a.seguidos++;
      a.fallos.push(t); while (a.fallos.length && t - a.fallos[0] > HORA_MS) a.fallos.shift();
      const causa = [...(a.animo && a.animo.tipo !== "happy" ? a.animo.causa : []), n];
      a.animo = { tipo: a.seguidos >= 2 ? "angry" : "sad", desde: t, texto: obj, causa };
      if (tr) { tr.estado = "err"; tr.resultado = corta(p.error, 80); }
      anotar(a, t, "x", obj + " · " + corta(p.error, 60), true, n);
      break;
    }

    case "SubagentStart": {
      const l = s.lanzamientos.find((x) => !x.agente);
      if (!s.agentes[p.agent_id]) crearAgente(s, p.agent_id, l?.lanzador ?? "L", t, { tipo: p.agent_type, encargo: l?.descripcion || p.agent_type, fondo: l?.fondo });
      if (l) l.agente = p.agent_id;
      break;
    }

    case "SubagentStop":
      cerrarPermisosSueltos(s, a, t, null);
      a.termino = t; a.finTarea = t; a.dijo = corta(p.last_assistant_message); a.abiertas = {}; a.hablando = false;
      quitarNecesidad(s, (x) => x.agente === a.id);
      anotar(a, t, "ok", a.dijo || "terminó", false, n);
      break;

    case "Stop": {
      cerrarPermisosSueltos(s, a, t, null);
      a.dijo = corta(p.last_assistant_message); a.hablando = false; a.finTarea = t;
      const bg = p.background_tasks ?? [], cron = p.session_crons ?? [];
      if (bg.length) a.parado = { st: "bg", texto: bg.map((b) => s.agentes[b.id]?.matricula || corta(b.description, 30)).join(" ") };
      else if (cron.length) a.parado = { st: "nap", texto: cron.map((c) => c.schedule).join(" ") };
      else a.parado = { st: "turn", texto: a.dijo };
      if (p.last_assistant_message) s.traza.push({ t, agente: a.id, tipo: "respuesta", texto: p.last_assistant_message, estado: "ok" });
      anotar(a, t, bg.length ? "fork" : cron.length ? "clock" : "caret", bg.length ? "termina su turno; espera a " + a.parado.texto : "termina su turno", false, n);
      break;
    }

    case "StopFailure": {
      const motivo = FALLO[p.error] ?? String(p.error ?? "error");
      a.parado = { st: "halt", texto: motivo }; a.hablando = false;
      s.necesita.push({ agente: a.id, tipo: "halt", texto: motivo, detalle: corta(p.error_details, 120), desde: t, tuid: null });
      anotar(a, t, "bang", motivo, true, n);
      break;
    }

    case "Notification": {
      const k = p.notification_type;
      if ((k === "elicitation_dialog" || k === "elicitation_url_dialog" || k === "agent_needs_input") && !s.necesita.some((x) => x.agente === a.id && x.tipo === "ask"))
        s.necesita.push({ agente: a.id, tipo: "ask", texto: corta(p.message, 120), desde: t, tuid: null });
      if ((k === "permission_prompt" || k === "worker_permission_prompt") && !s.necesita.some((x) => x.agente === a.id && (x.tipo === "perm" || x.tipo === "ask")))
        s.necesita.push({ agente: a.id, tipo: "perm", texto: corta(p.message, 120), desde: t, tuid: null });
      if (k === "idle_prompt") a.inactivo = true;
      break;
    }

    case "Elicitation":
      s.necesita.push({ agente: a.id, tipo: "ask", texto: corta(p.message, 120), de: p.mcp_server_name, desde: t, tuid: p.elicitation_id ?? null, elic: true });
      anotar(a, t, "q", corta(p.message, 60), false, n);
      break;
    case "ElicitationResult":
      quitarNecesidad(s, (x) => x.agente === a.id && x.elic);
      break;

    case "PreCompact": a.parado = { st: "pack", texto: "compactando" }; break;
    // Compactar a mano (/compact) deja a Claude esperándote; la automática ocurre en mitad del trabajo y sigue.
    case "PostCompact": a.parado = p.trigger === "manual" ? { st: "turn", texto: "" } : null; break;

    case "TaskCreated": s.plan.push({ id: p.task_id, texto: p.task_subject ?? "", hecha: false }); break;
    case "TaskCompleted": { const k = s.plan.find((x) => x.id === p.task_id); if (k) k.hecha = true; break; }

    case "MessageDisplay": {
      a.hablando = true; a.dicho = corta(p.delta, 80) || a.dicho;
      let tr = s.traza.find((x) => x.mensaje === p.message_id);
      if (!tr) s.traza.push(tr = { t, agente: a.id, tipo: "texto", texto: "", estado: "run", mensaje: p.message_id });
      tr.texto += p.delta ?? ""; if (p.final) tr.estado = "ok";
      break;
    }

    case "SessionEnd":
      s.fin = t; s.motivoFin = p.reason ?? "other"; s.necesita = [];
      for (const id of s.orden) { const x = s.agentes[id]; if (x.termino == null) { x.termino = t; x.abiertas = {}; } }
      break;
  }
  recalcular(s, t);
  return E;
}

/** Lo que se dibuja en un instante: el estado de fondo, más el ánimo si sigue vigente, más «sin noticias». */
export function vista(E, ahora) {
  return E.orden.map((sid) => {
    const s = E.sesiones[sid], camino = new Set();
    for (const n of s.necesita) { let a = s.agentes[n.agente]; while (a) { camino.add(a.id); a = a.padre ? s.agentes[a.padre] : null; } }
    const agentes = s.orden.map((id) => {
      const a = s.agentes[id]; let estado = a.estado, texto = a.texto, causa = null;
      if (a.animo && ahora - a.animo.desde < DURA[a.animo.tipo] && !["perm", "ask", "halt", "done"].includes(estado)) { estado = a.animo.tipo; texto = a.animo.texto; causa = a.animo.causa; }
      else if ((estado === "think" || estado === "say") && ahora - a.ultimo > SIN_NOTICIAS_MS) { estado = "lost"; texto = ""; }
      return {
        id: a.id, matricula: a.matricula, padre: a.padre, nivel: a.nivel, tipo: a.tipo, encargo: a.encargo, modelo: a.modelo, fondo: a.fondo,
        tramos: a.tramos, eventos: a.eventos, ultimo: a.ultimo,
        estado, texto, causa, desde: a.desde, nacio: a.nacio, termino: a.termino, acciones: a.acciones, errores: a.errores,
        tarea: a.tarea, finTarea: a.finTarea, erroresTarea: a.erroresTarea, fallosHora: a.fallos.filter((x) => ahora - x <= HORA_MS).length,
        enCamino: camino.has(a.id) && !s.necesita.some((n) => n.agente === a.id), gasto: a.uso.escrito + a.uso.leido, uso: a.uso,
      };
    });
    return { id: s.id, canal: s.canal, proyecto: E.proyectos[s.proyecto]?.carpeta ?? s.carpeta, carpeta: s.carpeta, encargo: s.encargo, titulo: s.titulo, inicio: s.inicio, fin: s.fin, traza: s.traza, cerrada: s.fin != null, motivoFin: s.motivoFin, bifurcada: !!s.bifurcada, calma: s.necesita.length > 0,
      necesita: s.necesita.map((n) => ({ ...n, matricula: s.agentes[n.agente]?.matricula ?? "", espera: ahora - n.desde })), plan: s.plan, agentes };
  });
}

/** Los canales de una vista, en orden de aparición: un proyecto con sus sesiones (de la más antigua a la más nueva).
 *  te: cuántas necesidades esperan; activas: sesiones sin cerrar. */
export function canales(sesiones) {
  const m = new Map();
  for (const s of sesiones) {
    let c = m.get(s.canal);
    if (!c) m.set(s.canal, c = { canal: s.canal, carpeta: s.proyecto, sesiones: [], activas: 0, te: 0, calma: false });
    c.sesiones.push(s.id); if (!s.cerrada) c.activas++; c.te += s.necesita.length; c.calma = c.te > 0;
  }
  return [...m.values()].sort((a, b) => a.canal - b.canal);
}

/** Suma las respuestas de un agente (ya sin repetidos) a su consumo. Se puede llamar las veces que haga falta. */
export function aplicarUso(E, sesionId, agenteId, respuestas) {
  const a = E.sesiones[sesionId]?.agentes[agenteId]; if (!a) return false;
  const u = { escrito: 0, leido: 0, releido: 0, memoria: 0, respuestas: respuestas.length };
  for (const r of respuestas) {
    const x = r.uso; u.escrito += x.salida; u.leido += x.entrada + x.cacheNueva; u.releido += x.cacheLeida;
    u.memoria = x.entrada + x.cacheNueva + x.cacheLeida + x.salida; if (r.modelo) a.modelo = a.modelo || r.modelo;
  }
  a.uso = u; return true;
}

/** Lee un archivo de grabación (una línea JSON por aviso) y devuelve los registros. */
export function leerLineas(texto) {
  return texto.split("\n").filter((l) => l.trim()).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}
