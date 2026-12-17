// Visor en vivo: alimenta el diseño de la maqueta con las fotos del servidor (ver contrato/CONTRATO.md).
// pagina.html es la maqueta sin su demostración (la construye construir.mjs) y dibuja; este archivo solo traduce
// cada foto a sus funciones (mk, set, paintNeeds…). No calcula estados: eso lo hace el motor.
(() => {
"use strict";
const CLAVE = (document.querySelector('meta[name="visor-clave"]') || {}).content || "", PAGINA = Math.random().toString(36).slice(2, 10);
const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ESC[c]);   // todo lo que llega de fuera se escapa antes de dibujarlo
const pad = (n) => String(n).padStart(2, "0");
const linea = (s, n) => { s = String(s ?? "").split("\n").map((x) => x.trim()).filter(Boolean).join(" "); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const carpetaCorta = (c) => (String(c || "").split(/[\\/]/).filter(Boolean).pop() || "").toUpperCase();
const modeloCorto = (m) => { const x = /(opus|sonnet|haiku|fable)/i.exec(m || ""); return x ? x[1].toLowerCase() : String(m || "").slice(0, 10); };
const rol = (d) => (d.id === "L" ? "lead" : /^(explore|plan)$/i.test(d.tipo || "") ? "scout" : "work");
const nombreDe = (s, d) => (!d ? "" : d.id === "L" ? linea(s.titulo, 60) || linea(s.encargo, 60) || carpetaCorta(s.carpeta) || "Sesión" : d.encargo || d.tipo || "Subagente");
const hora = (t) => { const d = new Date(t); return pad(d.getHours()) + ":" + pad(d.getMinutes()); };
const INACTIVA_MS = 7 * 60 * 1000;   // una sesión que lleva 7 minutos en tu turno sale del escenario y queda en «Inactivos»

let vacio = false; // canal vacío tras el único proyecto
let todas = false, foto = null, ultima = null, off = 0, T0 = null, canal = null, enLinea = false, primera = true;
const IDS = new Map(); let nId = 0;
const idDe = (sid, aid) => { const k = sid + "|" + aid; if (!IDS.has(k)) IDS.set(k, "g" + (++nId)); return IDS.get(k); };
const seg = (t) => (t - T0) / 1000;           // milisegundos del servidor → segundos del reloj de la maqueta
const ahoraMs = () => Date.now() + off;

// ——— Agentes: se crean al aparecer y se ponen al día con cada foto ———
const memo = new WeakMap();
function textoDe(s, d) {
  // «Espera a 02 03»: la maqueta dibuja las caras de esos agentes
  if ((d.estado === "wait" || d.estado === "bg") && d.texto) {
    const ms = d.texto.split(" "), ids = ms.map((m) => s.agentes.find((x) => x.matricula === m)).filter(Boolean).map((x) => idDe(s.id, x.id)).filter((id) => A[id]);
    if (ids.length && ids.length === ms.length) return ids;
  }
  return esc(linea(d.texto, 120));
}
function poner(s, d, nuevoCanal, exenta) {
  const id = idDe(s.id, d.id), par = d.padre ? idDe(s.id, d.padre) : null, nombre = esc(nombreDe(s, d)), modelo = esc(modeloCorto(d.modelo));
  if (!A[id]) {
    if (par && !A[par]) return;
    mk(id, par, rol(d), nombre, modelo, d.fondo);
    const a = A[id]; a.born = seg(d.nacio); a.seg = [[seg(d.nacio), "idle"]];
    // Al entrar en un canal, lo que ya acabó no se anima: aparece ya recogido
    if (par && d.termino != null && (nuevoCanal || ahoraMs() - d.termino > 4000)) { a.folded = true; a.el.hidden = true; }
  }
  const a = A[id], m = memo.get(a) || {}, st = ST[d.estado] ? d.estado : "think", texto = textoDe(s, d);
  if (a.name !== nombre) { a.name = nombre; a.el.querySelector(".plate").innerHTML = nombre; a.el.setAttribute("aria-label", nombre); a.el.dataset.tip = nombre + "|Tócala para ver todo lo que hizo."; a.hl.querySelector(".hn").innerHTML = nombre; }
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
      r.textContent = h && h.resultado && h.estado !== "run" ? "⎿ " + linea(h.resultado, 90) : ""; r.className = "hr " + (h && h.estado === "err" ? "err" : h && h.estado === "ok" ? "ok" : "");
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
let needsClave = "";
function necesidades(f) {
  const nuevas = [];
  for (const s of f.sesiones) for (const n of s.necesita) {
    const k = s.id + "|" + n.agente + "|" + n.tipo + "|" + n.desde, id = idDe(s.id, n.agente), d = s.agentes.find((x) => x.id === n.agente), otro = s.canal !== canal;
    if (otro || !A[id]) OTROS[id] = { id, name: esc(nombreDe(s, d)), role: d ? rol(d) : "lead", t: trait(id + (d ? d.id : "")), st: n.tipo };
    nuevas.push({ k, id, s, n, otro });
  }
  nuevas.sort((x, y) => x.n.desde - y.n.desde);
  const antes = new Map(needs.map((x) => [x.k, x])), ahora = new Set(nuevas.map((x) => x.k)), lista = [];
  for (const x of nuevas) {
    let n = antes.get(x.k);
    if (!n) {
      n = { k: x.k, estado: "pend" };
      n.fin = (r) => responder(n, r);
      if (!primera && !vistas.has(x.k)) { suena("need"); avisar(`CH ${pad(x.s.canal)} te necesita`, x.n.texto, x.k); }
      vistas.add(x.k);
    }
    Object.assign(n, { id: x.id, st: ST[x.n.tipo] ? x.n.tipo : "ask", text: esc(linea(x.n.texto, 160)), canal: x.otro ? "CH " + pad(x.s.canal) : null, t0: seg(x.n.desde),
      opts: x.n.tipo === "ask" && x.n.unica && x.n.opciones && x.n.opciones.length ? x.n.opciones.map((o) => esc(o)) : null, pid: x.n.pid, terminal: !x.n.pid });
    lista.push(n); recordar(x, n);
  }
  // Lo que ya no está en la cola: si lo respondiste aquí se enseña el resultado un momento; si se respondió en la terminal, se va
  for (const n of needs) if (!ahora.has(n.k)) {
    if (n.estado === "env") { n.estado = n.r === "no" ? "no" : "ok"; n.sale = Date.now() + 1300; }
    if (n.sale && Date.now() < n.sale) lista.push(n);
  }
  needs.length = 0; needs.push(...lista);
  interferencias(f);
  const clave = needs.map((n) => n.k + n.estado + (n.pid || "") + n.canal + n.text).join("|") + responderAqui + choques.map((c) => c.id + c.visto + c.tb + c.b).join("|");
  if (clave !== needsClave) { needsClave = clave; paintNeeds(); } else pintarTiempos();
  if (needs.some((n) => n.sale)) setTimeout(() => foto && !paused && necesidades(foto), 1400);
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
function responder(n, r) {
  if (n.estado !== "pend" || !n.pid) return;
  n.estado = "env"; n.r = r; needsClave = ""; paintNeeds();
  const decision = r === "si" ? "allow" : r === "no" ? "deny" : "answer";
  // Las opciones se dibujan escapadas; al servidor va el texto original
  const opcion = decision === "answer" ? new DOMParser().parseFromString(r, "text/html").documentElement.textContent : undefined;
  fetch("responder", { method: "POST", headers: { "content-type": "application/json", "x-visor-clave": CLAVE }, body: JSON.stringify({ id: n.pid, decision, opcion }) })
    .then((x) => { if (!x.ok) caduca(n); }).catch(() => caduca(n));
}
function caduca(n) { if (n.estado !== "env") return; n.estado = "cad"; needsClave = ""; paintNeeds(); setTimeout(() => { if (n.estado === "cad") { n.estado = "pend"; n.terminal = true; n.pid = undefined; needsClave = ""; paintNeeds(); } }, 2600); }
// Si alguien lleva un rato esperándote, vuelve a sonar (MENÚ › AVISOS › RECORDAR)
function recordar(x, n) {
  const min = +load("visor-recordar", "2"); if (!min || n.estado !== "pend") return;
  const r = x.k + "|" + min;
  if (ahoraMs() - x.n.desde >= min * 60000 && !recordados.has(r)) { recordados.add(r); if (!primera) { suena("need"); avisar(`CH ${pad(x.s.canal)} sigue esperándote`, x.n.texto, x.k); } }
}
// Aviso del sistema solo con el Visor tapado y si diste permiso. En privado, sin el texto
function avisar(titulo, cuerpo, tag) {
  if (!document.hidden || !("Notification" in window) || Notification.permission !== "granted") return;
  try { new Notification(titulo, { body: screen.classList.contains("privado") ? "" : linea(cuerpo, 140), tag, silent: true }); } catch (e) {}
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
  const c = foto && foto.canales.find((x) => x.canal === n); if (c) save("visor-ch-carpeta", c.carpeta);
}
let carpetasClave = "";
function pintarCanal(f, S) {
  const c = f.canales.find((x) => x.canal === canal);
  $("chHud").innerHTML = todas ? "TODAS<small></small>" : c ? `CH ${pad(c.canal)}<small>${esc(carpetaCorta(c.carpeta))}</small>` : "CH —<small></small>";
  $("chOut").textContent = vacio && c ? "CH " + pad(c.canal + 1) : todas ? "TODAS" : c ? "CH " + pad(c.canal) : "CH —";
  $("knob").querySelector("svg").style.transform = `rotate(${(todas ? f.canales.length : (c ? c.canal : 1) - 1) * 45}deg)`;
  calls = S.reduce((t, s) => t + s.agentes.reduce((u, d) => u + d.acciones, 0), 0);
  errs = S.reduce((t, s) => t + s.agentes.reduce((u, d) => u + (d.fallosHora ?? d.errores), 0), 0);   // fallos de la última hora
  counts();
  const k = f.canales.map((x) => x.canal + x.carpeta + x.te).join("|");
  if (k !== carpetasClave) { carpetasClave = k; pintarCarpetas(); }
}

// ——— MENÚ › CANALES: conectar todo, o carpeta por carpeta, sin terminal. El servidor cambia los ajustes de Claude y guarda copia ———
let conexiones = null;
const pide = (ruta, cuerpo) => fetch(ruta, cuerpo ? { method: "POST", headers: { "content-type": "application/json", "x-visor-clave": CLAVE }, body: JSON.stringify(cuerpo) } : { headers: { "x-visor-clave": CLAVE } })
  .then((r) => r.json().then((j) => (r.ok ? j : Promise.reject(new Error(j.error || r.status)))));
function cargarCarpetas() { if (!CLAVE) return; pide("canales").then((j) => { conexiones = j; pintarCarpetas(); }).catch(() => {}); }
const igualCarpeta = (a, b) => String(a).replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase() === String(b).replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
function pintarCarpetas() {
  const c = conexiones; if (!c) return;
  marca("todo", c.todas ? "si" : "no"); $("carpetas").classList.toggle("auto", c.todas);
  const cs = foto ? foto.canales : [];
  $("carpetas").innerHTML = c.carpetas.map((x, i) => {
    const ch = cs.find((y) => igualCarpeta(y.carpeta, x.carpeta) || foto.sesiones.some((s) => s.canal === y.canal && igualCarpeta(s.carpeta, x.carpeta)));
    const on = c.todas || x.conectada;
    return `<li class="row"><b class="${ch ? "" : "no"}">${ch ? "CH " + pad(ch.canal) : "—"}</b><span data-tip="${esc(x.carpeta)}">${esc(x.ver || x.carpeta)}</span>${ch && ch.te ? `<em class="ask">${ch.te} te ${ch.te === 1 ? "espera" : "esperan"}</em>` : ""}` +
      `<span class="opts"><button type="button" data-i="${i}" aria-pressed="${on}">${c.todas ? "AUTOMÁTICA" : on ? "CONECTADA" : "CONECTAR"}</button></span></li>`;
  }).join("");
  $("carpetas").querySelectorAll("button[data-i]").forEach((b) => b.onclick = () => {
    const x = c.carpetas[+b.dataset.i]; b.disabled = true;
    pide("canales", { carpeta: x.carpeta, accion: x.conectada ? "quitar" : "conectar" }).then((j) => { conexiones = j; pintarCarpetas(); })
      .catch((e) => { b.disabled = false; b.textContent = "ERROR"; b.dataset.tip = "No se pudo|" + esc(e.message); });
  });
}
$("todo").querySelectorAll("button").forEach((b) => b.onclick = () => {
  const si = b.dataset.v === "si"; if (!conexiones || si === conexiones.todas) return;
  marca("todo", b.dataset.v);
  pide("canales", { todas: true, accion: si ? "conectar" : "quitar" }).then((j) => { conexiones = j; pintarCarpetas(); }).catch(() => pintarCarpetas());
});
$("menu").addEventListener("click", () => { if (!osd.hidden) cargarCarpetas(); });
osd.querySelector('.osd-tabs [data-p="canales"]').addEventListener("click", cargarCarpetas);

// ——— MENÚ › AVISOS › ESPERA y RESPONDER llegan al servidor ———
function mandarEspera() { if (CLAVE) pide("ajustes", { espera: +load("visor-espera", "60") }).catch(() => {}); }
$("espera").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => setTimeout(mandarEspera, 0)));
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
function verTodas(on) { todas = on; mosaico(on && foto ? fichas(foto) : null, (n) => { verTodas(false); if (n !== canal) cambiar(n); aplicar(ultima || foto); }); }

// ——— Cada foto ———
function aplicar(f) {
  foto = f;
  if (T0 === null) T0 = Math.min(f.ahora, ...f.sesiones.map((s) => s.inicio));
  elapsed = seg(ahoraMs());
  const n = elegir(f);
  senal(n != null);
  if (n !== canal) cambiar(n);
  const nuevoCanal = !Object.keys(A).length;
  const S = f.sesiones.filter((s) => s.canal === canal);
  const exenta = S.length ? S.reduce((x, y) => (y.agentes[0].ultimo > x.agentes[0].ultimo ? y : x)).id : null;
  for (const s of S) { for (const d of s.agentes) poner(s, d, nuevoCanal, exenta); hilos(s); }
  if (nuevoCanal && S.length) setTimeout(layout, 60);
  pintarPlan(S); necesidades(f); pintarCanal(f, S);
  if (todas) { if (f.canales.length > 1) mosaico(fichas(f), (n) => { verTodas(false); if (n !== canal) cambiar(n); aplicar(ultima || foto); }); else verTodas(false); }
  if (detailId && A[detailId]) renderDetail();
  primera = false;
}
function recibir(f) {
  if (!f || !Array.isArray(f.sesiones)) return;
  if (!Array.isArray(f.canales)) f.canales = [];
  ultima = f; off = (f.ahora || Date.now()) - Date.now();
  if (!paused) aplicar(f);
}
// Lo que depende del tiempo (recoger subagentes, aparcar sesiones) se repasa aunque no lleguen fotos nuevas
setInterval(() => { if (foto && !paused) aplicar(foto); }, 2000);
// El reloj de la maqueta sigue al del servidor entre foto y foto
setInterval(() => {
  if (paused || T0 === null) return;
  elapsed = seg(ahoraMs());
  const S = foto ? foto.sesiones.filter((s) => s.canal === canal) : [];
  $("sTime").textContent = S.length ? stamp(elapsed - seg(Math.min(...S.map((s) => s.inicio)))) : "0:00";
}, 250);

// ——— Señal: sin servidor o sin ningún proyecto, «sin señal» ———
function senal(hay) {
  const ok = enLinea && hay;
  if (vacio) snow.hidden = false;
  else if (ok === snow.hidden) { snow.hidden = ok; clearInterval(noiseT); }
  const srv = $("srv"); srv.textContent = enLinea ? "● EN MARCHA · " + location.host : "○ SIN CONEXIÓN"; srv.className = "val " + (enLinea ? "ok" : "err");
}
// La rueda pasa al siguiente proyecto, con un instante de pantalla negra
$("knob").onclick = () => {
  beep(440); if (!foto || !foto.canales.length) return;
  // Con un solo proyecto, la rueda pasa a un canal vacío: pantalla negra con «sin señal», como un monitor sin entrada; otra vuelta y regresa
  if (foto.canales.length === 1) { vacio = !vacio; snow.classList.remove("cambio"); snow.hidden = !vacio; aplicar(paused ? foto : ultima || foto); return; }
  vacio = false;
  // Después del último proyecto viene TODAS (si hay más de uno), y después el primero
  const cs = foto.canales, i = cs.findIndex((c) => c.canal === canal);
  if (!todas && i === cs.length - 1 && cs.length > 1) { verTodas(true); pintarCanal(foto, foto.sesiones.filter((s) => s.canal === canal)); return; }
  const sig = todas ? cs[0].canal : cs[(i + 1) % cs.length].canal;
  if (todas) verTodas(false);
  if (sig === canal) { aplicar(ultima || foto); return; }
  cambiar(sig); snow.classList.add("cambio"); snow.hidden = false;
  setTimeout(() => { snow.hidden = true; snow.classList.remove("cambio"); aplicar(paused ? foto : ultima || foto); }, reduce ? 0 : 220);
};
// Pausa congela la imagen; al quitarla vuelve al presente
{ const p = $("pause").onclick; $("pause").onclick = (e) => { p(e); if (!paused && ultima) aplicar(ultima); }; }

// La página dice si está a la vista: solo entonces el servidor sostiene los permisos para responderlos aquí
function presente() { if (!CLAVE) return; try { fetch("presencia", { method: "POST", keepalive: true, headers: { "content-type": "application/json", "x-visor-clave": CLAVE }, body: JSON.stringify({ pagina: PAGINA, visible: !document.hidden, responder: responderAqui }) }).catch(() => {}); } catch (e) {} }
document.addEventListener("visibilitychange", presente); setInterval(presente, 20000); presente();

// Teclas: M sonido, V visto, P pausa (con el menú cerrado)
document.addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || !osd.hidden || /input|textarea|select/i.test(e.target.tagName)) return;
  const k = e.key.toLowerCase(), b = k === "m" ? "sound" : k === "v" ? "seen" : k === "p" ? "pause" : null;
  if (b && !$(b).disabled) { e.preventDefault(); $(b).click(); }
});

function conectar() {
  const es = new EventSource("eventos");
  es.onopen = () => { enLinea = true; senal(!!(foto && foto.canales.length)); mandarEspera(); presente(); };
  es.onmessage = (e) => { let f; try { f = JSON.parse(e.data); } catch (x) { return; } enLinea = true; recibir(f); };
  es.onerror = () => { enLinea = false; senal(false); };
}
senal(false); conectar();
})();
