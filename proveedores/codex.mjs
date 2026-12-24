// Experimental: observa un único hilo autorizado. No escribe al proveedor.
const permisos = new Map([
  ["item/commandExecution/requestApproval", "Solicitud de comando en Codex"],
  ["item/fileChange/requestApproval", "Solicitud de edición en Codex"],
]);
const id = v => typeof v === "string" && /^[A-Za-z0-9_:-]{1,160}$/.test(v);
const clave = v => Number.isSafeInteger(v) || id(v) ? JSON.stringify(v) : null;
export function crearObservadorCodex({ hilo, origen, carpeta, emitir, ahora = Date.now }) {
  if (!id(hilo) || !id(origen) || typeof carpeta !== "string" || !carpeta ||
      typeof emitir !== "function") throw new TypeError("Faltan ámbito o destino válidos");
  const session_id = "codex:" + JSON.stringify([origen, hilo]);
  let abierto = false, terminado = false, turno = null, ordinal = 0;
  const pendientes = new Map(), vistos = new Set(), turnosVistos = new Set();
  function evento(hook_event_name, extra = {}) {
    emitir({ ts: ahora(), via: "codex-app-server", payload: {
      hook_event_name, session_id, cwd: carpeta, ...extra,
    }});
  }
  function cerrarPermiso(k) {
    const p = pendientes.get(k);
    if (!p) return;
    pendientes.delete(k);
    evento("CodexPermissionClosed", { tool_use_id: p.tuid });
  }
  function terminarTurno() {
    for (const k of pendientes.keys()) cerrarPermiso(k);
    turno = null;
  }
  function cerrar() {
    if (terminado) return;
    terminado = true;
    terminarTurno();
    if (abierto) evento("SessionEnd", { reason: "observación de Codex terminada" });
  }
  function ingerir(m) {
    if (terminado || !m || typeof m !== "object") return;
    const p = m.params;
    if (!p || typeof p !== "object") return;
    if (m.method === "thread/started" && m.id === undefined && p.thread?.id === hilo) {
      if (!abierto) {
        abierto = true;
        evento("SessionStart", { model: "Codex", source: "startup" });
      }
      return;
    }
    if (!abierto || p.threadId !== hilo) return;
    if (m.method === "thread/closed" && m.id === undefined) return cerrar();
    if (m.method === "turn/started" && m.id === undefined && turno === null && id(p.turn?.id) &&
        !turnosVistos.has(p.turn.id) && turnosVistos.size < 1024) {
      turno = p.turn.id;
      turnosVistos.add(turno);
      evento("UserPromptSubmit", { prompt: "Turno de Codex" });
      return;
    }
    if (!turno) return;
    if (m.method === "turn/completed" && m.id === undefined && p.turn?.id === turno) {
      if (!["completed", "interrupted", "failed"].includes(p.turn.status)) return;
      terminarTurno();
      if (p.turn.status === "failed") evento("StopFailure", { error: "unknown" });
      else evento("Stop");
      return;
    }
    if (m.method === "serverRequest/resolved" && m.id === undefined) {
      const k = clave(p.requestId);
      if (k !== null) cerrarPermiso(k);
      return;
    }
    if (p.turnId !== turno) return;
    if (m.method === "item/completed" && m.id === undefined && id(p.item?.id)) {
      for (const [k, value] of pendientes) if (value.itemId === p.item.id) cerrarPermiso(k);
      return;
    }
    const tool_name = permisos.get(m.method), k = clave(m.id);
    if (!tool_name || k === null || !id(p.itemId) || vistos.has(k) ||
        pendientes.size >= 32 || vistos.size >= 4096) return;
    const tuid = "codex-permiso-" + ++ordinal;
    vistos.add(k);
    pendientes.set(k, { tuid, itemId: p.itemId });
    evento("PermissionRequest", { tool_name, tool_use_id: tuid, codex_observado: true });
  }
  return { ingerir, cerrar };
}
