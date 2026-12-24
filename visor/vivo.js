// Visor en vivo: alimenta el diseño de la maqueta con las fotos del servidor (ver contrato/CONTRATO.md).
// pagina.html es la maqueta sin su demostración (la construye construir.mjs) y dibuja; este archivo solo traduce
// cada foto a sus funciones (mk, set, paintNeeds…). No calcula estados: eso lo hace el motor.
(() => {
"use strict";
const CLAVE = soloLectura ? "" : (document.querySelector('meta[name="visor-clave"]') || {}).content || "", PAGINA = crypto.randomUUID();
document.querySelector('meta[name="visor-clave"]')?.remove();
const INSTANCIA = document.documentElement.dataset.instancia;
const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ESC[c]);   // todo lo que llega de fuera se escapa antes de dibujarlo
const pad = (n) => String(n).padStart(2, "0");
const linea = (s, n) => { s = String(s ?? "").split("\n").map((x) => x.trim()).filter(Boolean).join(" "); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
function resumir(titulo) {
  const texto=linea(titulo,120);
  if(texto.length<=28)return texto;
  const frase=texto.replace(/^(?:por favor,? |necesito que |quiero que |please )/i,"").split(/[,;]|\s+(?:para|porque|con el fin de|because)\s+/i)[0];
  if(frase.length>=8&&frase.length<=28)return frase;
  const corte=frase.slice(0,27).lastIndexOf(" ");
  return texto.slice(0,corte>=13?corte:26)+"…";
}
const carpetaCorta = (c) => (String(c || "").split(/[\\/]/).filter(Boolean).pop() || "").toUpperCase();
const modeloCorto = (m) => { const x = /(opus|sonnet|haiku|fable)/i.exec(m || ""); return x ? x[1].toLowerCase() : String(m || "").slice(0, 10); };
const rol = (d) => (d.id === "L" ? "lead" : /^(explore|plan)$/i.test(d.tipo || "") ? "scout" : "work");
const privado = () => screen.classList.contains("privado");
screen.classList.add("en-vivo");
function nombreDe(s, d) {
  if (!d) return "";
  const lider = d.id === "L";
  // Los nombres de tareas pueden contener la petición completa. Solo mostrar
  // un identificador de esta pestaña mientras la pantalla se comparte.
  if (privado()) {
    return (lider ? "Sesión " : "Agente ") + idDe(s.id, d.id).slice(1).padStart(2, "0");
  }
  return lider ? linea(s.titulo, 60) || linea(s.encargo, 60) || carpetaCorta(s.carpeta) || "Sesión" : d.encargo || d.tipo || "Subagente";
}
const hora = (t) => { const d = new Date(t); return pad(d.getHours()) + ":" + pad(d.getMinutes()); };
const INACTIVA_MS = 7 * 60 * 1000;   // una sesión que lleva 7 minutos en tu turno sale del escenario y queda en «Inactivos»

let vacio = false; // canal vacío tras el único proyecto
let todas = false, foto = null, original = null, ultima = null, off = 0, T0 = null, canal = null, enLinea = false, primera = true;
const IDS = new Map(); let nId = 0;
const idDe = (sid, aid) => { const k = sid + "|" + aid; if (!IDS.has(k)) IDS.set(k, "g" + (++nId)); return IDS.get(k); };
const seg = (t) => (t - T0) / 1000;           // milisegundos del servidor → segundos del reloj de la maqueta
const ahoraMs = () => Date.now() + off;

// ——— Agentes: se crean al aparecer y se ponen al día con cada foto ———
const memo = new WeakMap();
function textoDe(s, d) {
  // «Espera a 02 03»: la maqueta dibuja las caras de esos agentes
  if ((d.estado === "wait" || d.estado === "bg") && d.texto) {
    // Resolver contra la foto completa. En la primera pintura el hijo aún
    // puede no tener nodo; set() dibuja su cara al montarlo.
    const ms = d.texto.split(" ");
    const ids = ms.map(m => s.agentes.find(x => x.matricula === m)).filter(Boolean).map(x => idDe(s.id, x.id));
    if (ids.length && ids.length === ms.length) return ids;
  }
  return esc(linea(d.texto, 120));
}
function poner(s, d, nuevoCanal, exenta) {
  const id = idDe(s.id, d.id), par = d.padre ? idDe(s.id, d.padre) : null, titulo = nombreDe(s,d), nombre = esc(resumir(titulo)), modelo = esc(modeloCorto(d.modelo));
  if (!A[id]) {
    if (par && !A[par]) return;
    mk(id, par, rol(d), nombre, modelo, d.fondo);
    const a = A[id]; a.born = seg(d.nacio); a.seg = [[seg(d.nacio), "idle"]];
    // Al entrar en un canal, lo que ya acabó no se anima: aparece ya recogido
    if (par && d.termino != null && (nuevoCanal || ahoraMs() - d.termino > 4000)) { a.folded = true; a.el.hidden = true; }
  }
  const a = A[id], m = memo.get(a) || {}, st = ST[d.estado] ? d.estado : "think", texto = textoDe(s, d);
  a.completo = esc(linea(titulo,120));
  if (a.name !== nombre) { a.name = nombre; a.el.querySelector(".plate").innerHTML = nombre; a.hl.querySelector(".hn").innerHTML = nombre; }
  if (a.model !== modelo) { a.model = modelo; a.el.querySelector(".mdl").textContent = modelo; a.hl.querySelector(".hm").textContent = modelo; }
  const clave = st + "|" + JSON.stringify(texto);
  if (m.clave !== clave) {
    if (!nuevoCanal && !primera) {
      if (st === "turn" && !par && m.st && m.st !== "turn") { suena("turn", 740); avisar(`CH ${pad(s.canal)} · tu turno`, d.texto, s.id + "|turno"); }
      if (st === "happy" && m.st !== "happy") suena("ok", 880);
    }
    set(id, st, texto); m.clave = clave; m.st = st;
  }
  if (!nuevoCanal && !primera && d.errores > (m.errores ?? d.errores)) suena("fail", 300);
  m.errores = d.errores;
  // El reloj de la tarjeta es el de la tarea en curso; al terminar la tarea se queda quieto
  a.tarea = seg(d.tarea ?? d.nacio); a.pausa = d.finTarea != null ? seg(d.finTarea) : null;
  a.since = seg(d.desde); a.born = seg(d.nacio); a.end = d.termino != null ? seg(d.termino) : null;
  if (d.tramos.length) a.seg = d.tramos.map(([t, x]) => [seg(t), ST[x] ? x : "think"]);
  if (m.nev !== d.eventos.length) { a.events = d.eventos.map((e) => [hora(e.t), e.signo, esc(linea(e.texto, 120)), e.malo]); m.nev = d.eventos.length; if (detailId === id) renderDetail(); }
  a.ctx = /\[1m\]|-1m\b/i.test(d.modelo || "") ? 1e6 : 2e5;   // contexto de 200k, o de 1M si el modelo lo dice
  a.fresh = d.uso.leido; a.out = d.uso.escrito; a.reread = d.uso.releido; a.mem = d.uso.memoria; a.calls = d.acciones; a.errs = d.erroresTarea ?? d.errores; paintMeta(a);
  // Un subagente que acabó se recoge en su padre a los pocos segundos
  if (par && d.termino != null && !a.folded && !a.el.classList.contains("fold") && ahoraMs() - d.termino > 4000) fold(id);
  // Las sesiones cerradas, o que llevan mucho en tu turno, salen del escenario y quedan en «Inactivos»
  // La más reciente del canal se queda siempre, aparcada, para que el escenario no quede vacío
  if (!par) {
    const inactiva = s.id !== exenta && (s.cerrada || ((st === "turn" || st === "idle" || st === "done") && ahoraMs() - d.desde > INACTIVA_MS && !s.necesita.length));
    if (inactiva !== !!a.inactivo) {
      a.inactivo = inactiva; a.folded = inactiva; a.el.hidden = inactiva;
      // Con ella se van sus subagentes; al volver, solo vuelven los que siguen trabajando
      for (const k of todos(a)) { const x = s.agentes.find((y) => idDe(s.id, y.id) === k.id); if (inactiva || (x && x.termino == null)) { k.folded = inactiva; k.el.hidden = inactiva; k.el.classList.remove("fold"); } }
      ordenar(); layout();
    }
  }
  memo.set(a, m);
}

// Lo que se ve en cada hilo: la acción en curso y su resultado, y tu última petición o su última respuesta
function hilos(s) {
  for (const d of s.agentes) {
    const a = A[idDe(s.id, d.id)]; if (!a) continue;
    let h = null, u = null;
    for (let i = s.traza.length - 1; i >= 0 && (!h || !u); i--) {
      const x = s.traza[i]; if (x.agente !== d.id) continue;
      if (!h && x.tipo === "herramienta") h = x;
      if (!u && (x.tipo === "tu" || x.tipo === "respuesta" || (x.tipo === "texto" && x.estado === "ok"))) u = x;
    }
    const m = memo.get(a) || {}, kh = h ? h.herr + h.texto + h.estado + h.resultado + a.st : "", ku = u ? u.tipo + u.texto : "";
    if (m.kh !== kh) {
      m.kh = kh; const r = a.hl.querySelector(".hr");
      a.hl.querySelector(".ha").innerHTML = h ? ico(ST[a.st].i || "caret") + `<span>${esc(h.herr)}(${esc(linea(h.texto, 90))})</span>` : "";
      r.textContent = h && h.resultado && h.estado !== "run" ? linea(h.resultado, 90) : ""; r.className = "hr " + (h && h.estado === "err" ? "err" : h && h.estado === "ok" ? "ok" : "");
    }
    if (m.ku !== ku) { m.ku = ku; a.hl.querySelector(".hs").innerHTML = !u ? "" : u.tipo === "tu" ? `<span class="prompt">${esc(linea(u.texto, 160))}</span>` : `<span class="answer">${esc(linea(u.texto, 160))}</span>`; }
    memo.set(a, m);
  }
}

// ——— Plan: el de la sesión del canal que lo tenga y se haya movido por última vez ———
let planClave = null;
function pintarPlan(S) {
  const s = S.filter((x) => x.plan.length).sort((x, y) => (x.cerrada ? 1 : 0) - (y.cerrada ? 1 : 0) || y.agentes[0].ultimo - x.agentes[0].ultimo)[0];
  const k = s ? s.id + JSON.stringify(s.plan) : "";
  const h3 = $("plan").previousElementSibling; h3.hidden = $("plan").hidden = !s;
  if (k === planClave) return; planClave = k;
  if (!s) { $("plan").innerHTML = ""; $("planN").textContent = ""; $("planDe").innerHTML = ""; return; }
  const i = s.plan.findIndex((p) => !p.hecha);
  $("plan").innerHTML = s.plan.map((p, j) => `<li class="${p.hecha ? "ok" : j === i && !s.cerrada ? "now" : ""}">${esc(linea(p.texto, 80))}</li>`).join("");
  $("planN").textContent = s.plan.filter((p) => p.hecha).length + "/" + s.plan.length;
  const L = A[idDe(s.id, "L")]; $("planDe").innerHTML = L ? caraFija(L, "idle") : "";
}

// ——— Te necesita: de todos los canales, primero quien más lleva esperando ———
const vistas = new Set(), recordados = new Set();
// Cambiar de canal reconstruye las fichas, no el estado de un envío. La misma
// solicitud no vuelve a ser accionable si se pierde o retrasa su acuse.
const enviadas = new Map();
let needsClave = "";
function necesidades(f) {
  const nuevas = [];
  for (const s of f.sesiones) for (const n of s.necesita) {
    const k = JSON.stringify([s.id, n.agente, n.tipo, n.tuid, n.desde]), id = idDe(s.id, n.agente), d = s.agentes.find((x) => x.id === n.agente), otro = s.canal !== canal;
    if (otro || !A[id]) OTROS[id] = { id, name: esc(nombreDe(s, d)), role: d ? rol(d) : "lead", t: trait(id + (d ? d.id : "")), st: n.tipo };
    nuevas.push({ k, id, s, n, otro });
  }
  nuevas.sort((x, y) => x.n.desde - y.n.desde);
  const antes = new Map(needs.map((x) => [x.k, x])), ahora = new Set(nuevas.map((x) => x.k)), lista = [];
  for (const x of nuevas) {
    let n = antes.get(x.k) || enviadas.get(x.k);
    if (!n) {
      n = { k: x.k, estado: "pend" };
      n.fin = (r) => responder(n, r);
      if (!primera && !vistas.has(x.k)) { suena("need"); avisar(`CH ${pad(x.s.canal)} te necesita`, x.n.texto, x.k); }
      vistas.add(x.k);
    }
    Object.assign(n, { id: x.id, st: ST[x.n.tipo] ? x.n.tipo : "ask", text: esc(x.n.detalle || linea(x.n.texto, 160)), canal: x.otro ? "CH " + pad(x.s.canal) : null, t0: seg(x.n.desde),
      opts: x.n.tipo === "ask" && x.n.unica && x.n.opciones && x.n.opciones.length ? x.n.opciones.map((o) => esc(o)) : null, pid: x.n.pid, operacion: esc(x.n.operacion || "Permiso"), terminal: !x.n.pid });
    n.vencida = x.n.vencida === true;
    lista.push(n); recordar(x, n);
  }
  // Quitar una solicitud de la señal NO equivale a confirmar un envío: puede
  // haber caducado, haberse cancelado o contestado en otra ventana.
  for (const n of needs) if (!ahora.has(n.k)) {
    if (n.estado === "env" || (n.sale && Date.now() < n.sale)) lista.push(n);
  }
  for (const [k, n] of enviadas) {
    if (!ahora.has(k) && n.estado !== "env" && Date.now() >= n.sale) enviadas.delete(k);
  }
  needs.length = 0; needs.push(...lista);
  interferencias(f);
  const clave = needs.map((n) => n.k + n.estado + (n.pid || "") + n.canal + n.text).join("|") + responderAqui + choques.map((c) => c.id + c.visto + c.tb + c.b).join("|");
  if (clave !== needsClave) { needsClave = clave; paintNeeds(); } else pintarTiempos();
  if (needs.some((n) => n.sale && !ahora.has(n.k))) setTimeout(() => foto && !paused && necesidades(foto), 1400);
}
// Posible interferencia: la calcula el motor; aquí solo se recuerda cuáles marcaste como vistas o resueltas
const resueltas = new Set(), avisadas = new Set();
function interferencias(f) {
  const antes = new Map(choques.map((c) => [c.id, c])), lista = [];
  for (const x of f.interferencias || []) {
    const a = idDe(x.a.sesion, x.a.agente), b = idDe(x.b.sesion, x.b.agente), id = x.id;
    if (resueltas.has(id) || !A[a] || !A[b]) continue;
    const c = antes.get(id) || { id, visto: false };
    Object.assign(c, { a, b, file: esc(x.corto), ta: seg(x.a.t), tb: seg(x.b.t), opa: x.a.op, opb: x.b.op });
    if (!avisadas.has(id)) { avisadas.add(id); if (!primera) suena("need", 520); }
    lista.push(c);
  }
  choques.length = 0; choques.push(...lista);
}
needsEl.addEventListener("click", (e) => { const b = e.target.closest("[data-cr]"); if (b) { const c = choques[+b.dataset.cr]; if (c) resueltas.add(c.id); } }, true);
// Una notificación o un clic programático no constituyen una decisión.
// Los botones existentes funcionan igual con puntero, teclado y tacto.
needsEl.addEventListener("click", (e) => {
  if (!e.isTrusted && e.target.closest(".acts button[data-n]")) e.stopImmediatePropagation();
}, true);
function responder(n, r) {
  if (privado() && (n.st !== "perm" || (r === "si" && n.revisada !== n.pid))) return;
  if (soloLectura || !enLinea || paused || vacio || !osd.hidden ||
      n.estado !== "pend" || !n.pid || !responderAqui || n.terminal || document.hidden) return;
  // dataset ya entrega texto, no HTML. En preguntas «si» y «no» son
  // etiquetas literales. Solo un permiso real admite permitir o denegar.
  const pregunta = n.st === "ask" && n.opts?.includes(esc(r));
  const decision = pregunta ? "answer" : n.st !== "perm" ? null :
    r === "si" ? "allow" : r === "no" ? "deny" : null;
  if (!decision) return;
  const opcion = pregunta ? r : undefined;
  const id = n.pid;
  enviadas.set(n.k, n);
  n.estado = "env"; n.r = esc(r); needsClave = ""; paintNeeds();
  const control = new AbortController(), fin = setTimeout(() => control.abort(), 6000);
  fetch("responder", { method: "POST", headers: { "content-type": "application/json", "x-visor-clave": CLAVE },
    body: JSON.stringify({ id, decision, opcion, pagina: PAGINA }), redirect: "error", signal: control.signal })
    .then(async x => {
      if (x.status === 409) return resultadoEnvio(n, "cad");
      const acuse = x.status === 200 && await x.json();
      if (!acuse || acuse.ok !== true || acuse.id !== id) return resultadoEnvio(n, "duda");
      // Confirma la entrega de una decisión, no la ejecución de la herramienta.
      resultadoEnvio(n, decision === "deny" ? "no" : "ok");
    }).catch(() => resultadoEnvio(n, "duda")).finally(() => clearTimeout(fin));
}
function resultadoEnvio(n, estado) {
  if (n.estado !== "env") return;
  n.estado = estado;
  n.sale = Date.now() + (estado === "ok" || estado === "no" ? 1300 : 3000);
  needsClave = ""; paintNeeds();
  setTimeout(() => foto && !paused && necesidades(foto), n.sale - Date.now() + 50);
}
// Si alguien lleva un rato esperándote, vuelve a sonar (MENÚ › AVISOS › RECORDAR)
function recordar(x, n) {
  const min = +load("visor-recordar", "2"); if (!min || n.estado !== "pend") return;
  const r = x.k + "|" + min;
  if (ahoraMs() - x.n.desde >= min * 60000 && !recordados.has(r)) { recordados.add(r); if (!primera) { suena("need"); avisar(`CH ${pad(x.s.canal)} sigue esperándote`, x.n.texto, x.k); } }
}
// En privado ni siquiera crear el aviso: un título o una etiqueta bastan
// para delatar actividad. Cerrar también los avisos vivos de esta pestaña.
const avisosActivos = new Set();
function cerrarAvisos() {
  for (const aviso of avisosActivos) { try { aviso.close(); } catch {} }
  avisosActivos.clear();
}
window.addEventListener("pagehide", cerrarAvisos);
function avisar(titulo, cuerpo, tag) {
  if (soloLectura || privado() || !document.hidden || !("Notification" in window) || Notification.permission !== "granted") return;
  try {
    const aviso = new Notification(titulo, { body: linea(cuerpo, 140), tag, silent: true });
    avisosActivos.add(aviso);
    aviso.onclose = () => avisosActivos.delete(aviso);
  } catch {}
}

// ——— Canal: un proyecto. Nunca cambia solo; solo elige uno al abrir o si el tuyo desaparece ———
function elegir(f) {
  const cs = f.canales; if (!cs.length) return null;
  if (cs.some((c) => c.canal === canal)) return canal;
  const guardada = load("visor-ch-carpeta", ""), ini = load("visor-ch-inicio", "ultimo");
  let c = ini === "ultimo" ? cs.find((x) => x.carpeta === guardada) : null;
  if (!c && ini === "1") c = cs[0];
  if (!c) { const act = (x) => Math.max(...f.sesiones.filter((s) => s.canal === x.canal).map((s) => s.agentes[0].ultimo)); c = cs.slice().sort((x, y) => act(y) - act(x))[0]; }
  return c.canal;
}
function cambiar(n) {
  canal = n; reset(); planClave = null; needsClave = ""; carpetasClave = "";
  const c = foto && foto.canales.find((x) => x.canal === n); if (c && !privado()) save("visor-ch-carpeta", c.carpeta);
}
let carpetasClave = "";
function pintarCanal(f, S) {
  const c = f.canales.find((x) => x.canal === canal);
  const marcaCanal = todas ? "TODAS" : c ? "CH " + pad(c.canal) : "CH —";
  const texto = privado() ? "PRIVADO" : !todas && c ? esc(carpetaCorta(c.carpeta)) : "";
  $("chHud").innerHTML = (soloLectura ? modoVisor.toUpperCase() : marcaCanal) + `<small>${texto}</small>`;
  $("chOut").textContent = vacio && c ? "CH " + pad(c.canal + 1) : todas ? "TODAS" : c ? "CH " + pad(c.canal) : "CH —";
  $("knob").querySelector("svg").style.transform = `rotate(${(todas ? f.canales.length : (c ? c.canal : 1) - 1) * 45}deg)`;
  calls = S.reduce((t, s) => t + s.agentes.reduce((u, d) => u + d.acciones, 0), 0);
  errs = S.reduce((t, s) => t + s.agentes.reduce((u, d) => u + (d.fallosHora ?? d.errores), 0), 0);   // fallos de la última hora
  counts();
  const k = f.canales.map((x) => x.canal + x.carpeta + x.te).join("|");
  if (k !== carpetasClave) { carpetasClave = k; pintarCarpetas(); }
}

// ——— MENÚ › CANALES: conectar todo, o carpeta por carpeta, sin terminal. El servidor cambia los ajustes de Claude y guarda copia ———
let conexiones = null, guardandoCanales = false, revisionCanales = 0;
const pide = async (ruta, cuerpo) => {
  const r = await fetch(ruta, {
    method: cuerpo ? "POST" : "GET", headers: { "content-type": "application/json", "x-visor-clave": CLAVE },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined, redirect: "error", signal: AbortSignal.timeout(5000),
  });
  if (!r.ok) throw new Error("No se pudo confirmar el cambio");
  return r.json();
};
const canalesActivos = () => CLAVE && enLinea && !privado() && !guardandoCanales;
function controlesCanales() {
  const bloquear = !canalesActivos() || !conexiones;
  $("todo").querySelectorAll("button").forEach(b => b.disabled = bloquear);
  $("carpetas").querySelectorAll("button").forEach(b => b.disabled = bloquear || conexiones.todas);
}
async function canales(cuerpo) {
  if (!canalesActivos()) return;
  const revision = ++revisionCanales;
  guardandoCanales = !!cuerpo;
  controlesCanales();
  try {
    const c = await pide("canales", cuerpo);
    if (revision !== revisionCanales) return;
    if (typeof c.todas !== "boolean" || !Array.isArray(c.carpetas)) throw new Error("Canales incompletos");
    conexiones = c;
    pintarCarpetas();
  } catch {
    if (revision !== revisionCanales) return;
    conexiones = null;
    marca("todo", "");
    $("carpetas").textContent = privado() ? "" : "Sin confirmar. Vuelve a abrir Canales.";
  } finally {
    if (revision === revisionCanales) { guardandoCanales = false; controlesCanales(); }
  }
}
function cargarCarpetas() { canales(); }
const igualCarpeta = (a, b) => String(a).replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase() === String(b).replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
function pintarCarpetas() {
  if (privado()) { $("carpetas").replaceChildren(); return; }
  const c = conexiones; if (!c) return;
  marca("todo", c.todas ? "si" : "no"); $("carpetas").classList.toggle("auto", c.todas);
  const cs = foto ? foto.canales : [];
  $("carpetas").innerHTML = c.carpetas.map((x, i) => {
    const ch = cs.find((y) => igualCarpeta(y.carpeta, x.carpeta) || foto.sesiones.some((s) => s.canal === y.canal && igualCarpeta(s.carpeta, x.carpeta)));
    const on = c.todas || x.conectada;
    return `<li class="row"><b class="${ch ? "" : "no"}">${ch ? "CH " + pad(ch.canal) : "—"}</b><span data-ruta data-tip="${esc(x.carpeta)}">${esc(x.ver || x.carpeta)}</span>${ch && ch.te ? `<em class="ask">${ch.te} te ${ch.te === 1 ? "espera" : "esperan"}</em>` : ""}` +
      `<span class="opts"><button type="button" data-i="${i}" aria-pressed="${on}">${c.todas ? "AUTOMÁTICA" : on ? "CONECTADA" : "CONECTAR"}</button></span></li>`;
  }).join("");
  $("carpetas").querySelectorAll("button[data-i]").forEach(b => b.onclick = e => {
    if (!e.isTrusted || osd.hidden || b.disabled || c !== conexiones || c.todas) return;
    const x = c.carpetas[+b.dataset.i];
    canales({ carpeta: x.carpeta, accion: x.conectada ? "quitar" : "conectar" });
  });
  controlesCanales();
}
$("todo").querySelectorAll("button").forEach(b => b.onclick = e => {
  const si = b.dataset.v === "si";
  if (!e.isTrusted || osd.hidden || b.disabled || !conexiones || si === conexiones.todas) return;
  canales({ todas: true, accion: si ? "conectar" : "quitar" });
});
$("menu").addEventListener("click", () => { if (!osd.hidden) cargarCarpetas(); });
osd.querySelector('.osd-tabs [data-p="canales"]').addEventListener("click", cargarCarpetas);

// ——— MENÚ › AVISOS › ESPERA y RESPONDER llegan al servidor ———
let esperaActual = null, inicializada = false;
function reflejarEspera() {
  const e = esperaActual, sinControl = !CLAVE || !e || !enLinea;
  const terminal = e?.segundos === 0;
  $("lb-responder").textContent = terminal ? "Solo terminal" : "Responder";
  $("lb-espera").textContent = e?.fija ? "Espera · " + String(e.segundos).replace(".", ",") + " s" : "Espera";
  $("espera").querySelectorAll("button").forEach(b => b.disabled = sinControl || e.fija);
  $("responder").querySelectorAll("button").forEach(b => b.disabled = sinControl || terminal);
  marca("espera", e?.segundos ?? "");
  marca("responder", sinControl ? "" : responderAqui && !terminal ? "si" : "no");
}
async function mandarEspera(espera, inicial = false) {
  if (!CLAVE || !enLinea || !esperaActual || esperaActual.fija) return;
  try {
    const r = await pide("ajustes", { espera, inicial });
    if (r.espera === espera && !inicial) save("visor-espera", String(espera));
  } catch {
    $("lb-espera").textContent = "Sin confirmar";
  }
}
function recibirEspera(e) {
  if (!e || soloLectura) return;
  if (!esperaActual || esperaActual.segundos !== e.segundos || esperaActual.fija !== e.fija) {
    esperaActual = e;
    reflejarEspera();
  }
  if (inicializada) return;
  inicializada = true;
  const guardada = +load("visor-espera", "");
  if (!e.fija && !e.ajustada && [30, 60, 120].includes(guardada)) mandarEspera(guardada, true);
}
$("espera").querySelectorAll("button").forEach(b => b.onclick = () => mandarEspera(+b.dataset.v));
$("responder").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => setTimeout(presente, 0)));

// ——— Canal TODAS: una ficha por proyecto con la sesión que te espera o la que se movió por última vez ———
const ultimaCarpeta = (c) => String(c || "").split(/[\\/]/).filter(Boolean).pop() || "";
function fichas(f) {
  return f.canales.map((c) => {
    const S = f.sesiones.filter((s) => s.canal === c.canal); if (!S.length) return null;
    const s = S.find((x) => x.necesita.length) || S.reduce((x, y) => (y.agentes[0].ultimo > x.agentes[0].ultimo ? y : x)), L = s.agentes[0], n = s.necesita[0], nombre = esc(nombreDe(s, L));
    return { canal: c.canal, carpeta: esc(ultimaCarpeta(c.carpeta)), nombre, st: n ? n.tipo : ST[L.estado] ? L.estado : "think", texto: esc(linea(n ? n.texto : /^(wait|bg)$/.test(L.estado) ? "" : L.texto, 60)), te: c.te, t: trait(idDe(s.id, "L") + nombre) };
  }).filter(Boolean);
}
function verTodas(on) { todas = on; mosaico(on && foto ? fichas(foto) : null, (n) => { verTodas(false); if (n !== canal) cambiar(n); aplicar(paused ? original : ultima || original); }); }

// El original se conserva localmente para poder volver, incluso en pausa.
// A la interfaz solo se entrega una copia sin texto de sesiones, rutas,
// órdenes, opciones, resultados, historial ni datos del modelo.
function paraCompartir(f) {
  return {
    ...f,
    canales: f.canales.map(c => ({ ...c, carpeta: "" })),
    sesiones: f.sesiones.map(s => ({
      ...s, carpeta: "", proyecto: "", titulo: "", encargo: "", traza: [],
      plan: s.plan.map((p,i) => ({ hecha:p.hecha, texto:"Paso " + pad(i+1) })),
      agentes: s.agentes.map(d => ({
        ...d, encargo:"", modelo:"", eventos:[],
        texto: (CARA[ST[d.estado]?.f] || "En curso").split(":")[0],
      })),
      necesita: s.necesita.map(n => ({ ...n, texto:"Solicitud oculta", detalle:"", pregunta:"", opciones:null })),
    })),
    interferencias: (f.interferencias || []).map(x => ({ ...x, corto:"Archivo oculto" })),
  };
}

function actualizarPrivacidad() {
  cancelarRevision();
  hideTip();
  tipEl.textContent = "";
  const cubrir = privado();
  // localStorage da la orden de ocultar a todas; sessionStorage conserva
  // esa protección al recargar una pestaña, aunque otra ya haya salido.
  try { if (!soloLectura) sessionStorage.setItem("visor-proteger", cubrir ? "1" : ""); } catch {}
  if (cubrir) {
    cerrarAvisos();
    try { actx?.close()?.catch(() => {}); } catch {}
    actx = null;
    $("avzBody").hidden = true;
    $("avz").setAttribute("aria-expanded","false");
    for (const g of Object.values(OTROS)) g.name = "Agente " + pad(g.id.slice(1));
  }
  $("avz").disabled = cubrir || soloLectura;
  controlesCanales();
  pintaNotif();
  pintarCarpetas();
  needsClave = "";
  if (original) { aplicar(original); layout(); }
  // Al volver, enfocar el texto, nunca el botón que aprobaría con Enter.
  if (!cubrir) {
    if (!osd.hidden) cargarCarpetas();
    else needsEl.querySelector(".acts button[data-n]")?.closest(".need")?.querySelector(".q")?.focus();
  }
}
$("priv").addEventListener("click", actualizarPrivacidad);
function cancelarRevision() { for (const n of needs) delete n.revisada; }
// Activar en todas las ventanas del mismo origen, salir solo en la actual.
window.addEventListener("storage", e => {
  if (!soloLectura && e.key === "visor-priv" && e.newValue === "1" && !privado()) {
    setPriv(true, false);
    actualizarPrivacidad();
  }
});
if (soloLectura) {
  document.title = "BlinkDeck · " + modoVisor;
  $("tipoClave").textContent = "Temporal";
}
try { if (!soloLectura && sessionStorage.getItem("visor-proteger") === "1") setPriv(true, false); } catch {}
actualizarPrivacidad();

// ——— Cada foto ———
function aplicar(datos) {
  original = datos;
  const n = elegir(datos);
  const f = foto = privado() ? paraCompartir(datos) : datos;
  if (T0 === null) T0 = Math.min(f.ahora, ...f.sesiones.map((s) => s.inicio));
  elapsed = seg(ahoraMs());
  senal(n != null);
  if (n !== canal) cambiar(n);
  const nuevoCanal = !Object.keys(A).length;
  const S = f.sesiones.filter((s) => s.canal === canal);
  const exenta = S.length ? S.reduce((x, y) => (y.agentes[0].ultimo > x.agentes[0].ultimo ? y : x)).id : null;
  for (const s of S) { for (const d of s.agentes) poner(s, d, nuevoCanal, exenta); hilos(s); }
  if (nuevoCanal && S.length) setTimeout(layout, 60);
  pintarPlan(S); necesidades(f); pintarCanal(f, S);
  if (todas) { if (f.canales.length > 1) mosaico(fichas(f), (n) => { verTodas(false); if (n !== canal) cambiar(n); aplicar(paused ? original : ultima || original); }); else verTodas(false); }
  if (detailId && A[detailId]) renderDetail();
  primera = false;
}
function recibir(f) {
  if (!f || !Array.isArray(f.sesiones)) return;
  if (!Array.isArray(f.canales)) f.canales = [];
  recibirEspera(f.espera);
  ultima = f; off = (f.ahora || Date.now()) - Date.now();
  if (!paused) aplicar(f);
}
// Lo que depende del tiempo (recoger subagentes, aparcar sesiones) se repasa aunque no lleguen fotos nuevas
setInterval(() => { if (enLinea && original && !paused) aplicar(original); }, 2000);
// El reloj de la maqueta sigue al del servidor entre foto y foto
setInterval(() => {
  if (!enLinea || paused || T0 === null) return;
  elapsed = seg(ahoraMs());
  const S = foto ? foto.sesiones.filter((s) => s.canal === canal) : [];
  $("sTime").textContent = S.length ? stamp(elapsed - seg(Math.min(...S.map((s) => s.inicio)))) : "0:00";
}, 250);

// Sin transporte o sin proyecto no se puede enfocar un permiso detrás de la nieve.
const contenido = screen.querySelector(".content"), cartel = snow.querySelector("p");
let sinConexion = "CONECTANDO", cambioCanal;
function senal(hay) {
  const ok = enLinea && hay && !vacio && !snow.classList.contains("cambio");
  snow.hidden = ok;
  contenido.inert = !ok || !osd.hidden;
  screen.classList.toggle("sin-conexion", !enLinea);
  const texto = !enLinea ? sinConexion : vacio ? "CANAL VACÍO" : !hay && soloLectura ? "CARGANDO" : "SIN SEÑAL";
  if (cartel.textContent !== texto) cartel.textContent = texto;
  const srv = $("srv");
  srv.textContent = !enLinea ? "○ " + sinConexion :
    soloLectura ? modoVisor.toUpperCase() + " · SOLO LECTURA" : "● EN MARCHA · " + location.host;
  srv.className = "val " + (enLinea ? "ok" : "err");
}
function perderSenal(mensaje = "SIN CONEXIÓN") {
  if (!enLinea && sinConexion === mensaje) return;
  cancelarRevision(); enLinea = false; sinConexion = mensaje; primera = true;
  clearTimeout(cambioCanal); snow.classList.remove("cambio");
  cerrarAvisos(); hideTip();
  revisionCanales++; guardandoCanales = false; conexiones = null;
  $("carpetas").replaceChildren(); marca("todo", "");
  controlesCanales(); reflejarEspera();
  senal(false);
  needsClave = ""; paintNeeds();
}
// La rueda pasa al siguiente proyecto, con un instante de pantalla negra
$("knob").onclick = () => {
  beep(440); if (!enLinea || !foto || !foto.canales.length) return;
  // Con un solo proyecto, la rueda pasa a un canal vacío: pantalla negra con «sin señal», como un monitor sin entrada; otra vuelta y regresa
  if (foto.canales.length === 1) {
    vacio = !vacio; snow.classList.remove("cambio");
    aplicar(paused ? original : ultima || original); presente(); return;
  }
  vacio = false;
  // Después del último proyecto viene TODAS (si hay más de uno), y después el primero
  const cs = foto.canales, i = cs.findIndex((c) => c.canal === canal);
  if (!todas && i === cs.length - 1 && cs.length > 1) { verTodas(true); pintarCanal(foto, foto.sesiones.filter((s) => s.canal === canal)); return; }
  const sig = todas ? cs[0].canal : cs[(i + 1) % cs.length].canal;
  if (todas) verTodas(false);
  if (sig === canal) { aplicar(paused ? original : ultima || original); return; }
  cambiar(sig); snow.classList.add("cambio"); senal(false);
  clearTimeout(cambioCanal);
  cambioCanal = setTimeout(() => { snow.classList.remove("cambio"); aplicar(paused ? original : ultima || original); }, reduce ? 0 : 220);
};
// Pausa congela la imagen; al quitarla vuelve al presente
{ const p = $("pause").onclick; $("pause").onclick = e => {
  p(e); cancelarRevision(); needsClave = ""; presente();
  if (!paused && ultima) aplicar(ultima);
  else paintNeeds();
}; }

// La página dice si está a la vista: solo entonces el servidor sostiene los permisos para responderlos aquí
function presente() {
  if (!CLAVE || !enLinea) return;
  fetch("presencia", {
    method: "POST", keepalive: true, redirect: "error",
    headers: { "content-type": "application/json", "x-visor-clave": CLAVE },
    body: JSON.stringify({ pagina: PAGINA, visible: !document.hidden && !vacio && !paused, responder: responderAqui, privado: privado() }),
  }).catch(() => {});
}
$("priv").addEventListener("click", presente);
window.addEventListener("storage", e => { if(e.key==="visor-priv")presente(); });
document.addEventListener("visibilitychange", () => {
  if(document.hidden){ cancelarRevision(); paintNeeds(); }
  presente();
});
setInterval(presente, 20000);

// Teclas: M sonido, V visto, P pausa (con el menú cerrado)
document.addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || !osd.hidden || /input|textarea|select/i.test(e.target.tagName)) return;
  const k = e.key.toLowerCase(), b = k === "m" ? "sound" : k === "v" ? "seen" : k === "p" ? "pause" : null;
  if (b && !$(b).disabled) { e.preventDefault(); $(b).click(); }
});

// «open» solo confirma el transporte. Esperar datos completos antes de
// indicar «en marcha» o enviar la presencia de una página con capacidad de actuar.
function conectar() {
  const es = new EventSource("eventos?pagina=" + PAGINA);
  es.onmessage = e => {
    let f;
    try { f = JSON.parse(e.data); } catch { perderSenal(); return; }
    if (!f || !Number.isFinite(f.ahora) || !Array.isArray(f.sesiones) || !Array.isArray(f.canales)) {
      perderSenal(); return;
    }
    if (!INSTANCIA || f.instancia !== INSTANCIA || f.modo !== modoVisor) {
      es.close();
      perderSenal("SEÑAL NUEVA · RECARGA");
      return;
    }
    const primeraFoto = !enLinea;
    enLinea = true;
    recibir(f);
    if (primeraFoto) {
      if (paused) senal(!!foto?.canales.length);
      reflejarEspera(); controlesCanales(); presente();
      if (!osd.hidden) cargarCarpetas();
    }
  };
  es.onerror = () => es.readyState === EventSource.CLOSED ? perderSenal("ABRE EL VISOR DE NUEVO") : perderSenal();
  window.addEventListener("pagehide", () => { es.close(); perderSenal(); }, { once: true });
}
window.addEventListener("pageshow", e => { if (e.persisted) conectar(); });
reflejarEspera(); senal(false); conectar();
})();
