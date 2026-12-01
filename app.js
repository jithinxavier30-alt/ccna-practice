// CCNA Daily Practice – main app. Content comes from content.json (Jithin's notes only).
import * as SN from "./subnet.js";

// ---------------- small helpers ----------------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pad = (n) => String(n).padStart(2, "0");
const dstr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => dstr(new Date());
const addDays = (s, n) => { const d = new Date(s + "T00:00:00"); d.setDate(d.getDate() + n); return dstr(d); };
const niceDate = (s) => new Date(s + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" });
const INTERVALS = [1, 3, 7, 14];
const main = () => $("#main");

function toast(msg, ms = 2600) {
  const t = $("#toast"); t.textContent = msg; t.classList.add("show");
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove("show"), ms);
}
function modal(html, { onOpen } = {}) {
  const m = $("#modal"); $("#modalBody").innerHTML = html; m.classList.add("show");
  const close = () => m.classList.remove("show");
  $$("[data-close]", m).forEach((b) => (b.onclick = close));
  onOpen && onOpen(m, close);
  return close;
}
function confirmBox(text, yes = "Yes", no = "Cancel") {
  return new Promise((res) => {
    modal(`<p>${text}</p><div class="row end"><button class="btn ghost" id="cNo">${no}</button><button class="btn" id="cYes">${yes}</button></div>`, {
      onOpen: (m, close) => { $("#cNo").onclick = () => { close(); res(false); }; $("#cYes").onclick = () => { close(); res(true); }; },
    });
  });
}

// ---------------- state ----------------
const KEY = "ccna-state-v1";
const blank = () => ({
  v: 1, updatedAt: 0, packets: {}, qstats: {}, days: {}, subnet: {}, cmd: { total: 0, correct: 0 }, mocks: [], reports: [],
  settings: { mockMin: 60, mockCount: 50, neg: 0, tips: true, remindTime: "20:00", settingsAt: 0 },
});
let state = (() => { try { return Object.assign(blank(), JSON.parse(localStorage.getItem(KEY)) || {}); } catch { return blank(); } })();
state.settings = Object.assign(blank().settings, state.settings);
function save({ sync = true } = {}) {
  state.updatedAt = Date.now();
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {}
  if (sync) Sync.schedulePush();
}
const P = (id) => (state.packets[id] ||= { read: false, revisions: 0, history: [], next: null, last: null });
const markDay = () => { state.days[today()] = true; };

function mergeStates(a, b) {
  const out = blank();
  out.updatedAt = Math.max(a.updatedAt || 0, b.updatedAt || 0);
  const ids = new Set([...Object.keys(a.packets || {}), ...Object.keys(b.packets || {})]);
  for (const id of ids) {
    const x = a.packets?.[id], y = b.packets?.[id];
    if (!x || !y) { out.packets[id] = x || y; continue; }
    const hist = [...(x.history || []), ...(y.history || [])];
    const seen = new Set(); const history = hist.filter((h) => { const k = h.t || h.d + h.score; if (seen.has(k)) return false; seen.add(k); return true; }).sort((p, q) => (p.t || 0) - (q.t || 0));
    const main = (x.revisions || 0) >= (y.revisions || 0) ? x : y;
    out.packets[id] = { read: x.read || y.read, revisions: Math.max(x.revisions || 0, y.revisions || 0), history, next: main.next, last: main.last };
  }
  for (const src of [a.qstats || {}, b.qstats || {}]) for (const [k, v] of Object.entries(src)) if (!out.qstats[k] || (v.s || 0) > (out.qstats[k].s || 0)) out.qstats[k] = v;
  out.days = { ...(a.days || {}), ...(b.days || {}) };
  for (const src of [a.subnet || {}, b.subnet || {}]) for (const [k, v] of Object.entries(src)) if (!out.subnet[k] || (v.total || 0) > (out.subnet[k].total || 0)) out.subnet[k] = v;
  out.cmd = (a.cmd?.total || 0) >= (b.cmd?.total || 0) ? a.cmd || out.cmd : b.cmd;
  const mk = new Map(); [...(a.mocks || []), ...(b.mocks || [])].forEach((m) => mk.set(m.at, m)); out.mocks = [...mk.values()].sort((p, q) => p.at - q.at);
  const rp = new Map(); [...(a.reports || []), ...(b.reports || [])].forEach((r) => rp.set(r.id, { ...rp.get(r.id), ...r, synced: rp.get(r.id)?.synced || r.synced })); out.reports = [...rp.values()];
  out.settings = Object.assign(blank().settings, (a.settings?.settingsAt || 0) >= (b.settings?.settingsAt || 0) ? a.settings : b.settings);
  return out;
}

// ---------------- content ----------------
let C = null; // content
let PACKETS = []; // flat list in order
let PIDX = {}; // id -> {packet, section, index}
async function loadContent() {
  const r = await fetch("content.json", { cache: "no-cache" });
  C = await r.json();
  PACKETS = []; PIDX = {};
  C.sections.forEach((s) => s.packets.forEach((p) => { PIDX[p.id] = { p, s, i: PACKETS.length }; PACKETS.push(p); }));
}
const allQuestions = (filter = () => true) => PACKETS.filter(filter).flatMap((p) => p.quiz.map((q, i) => ({ ...q, qid: `${p.id}:${i}`, pid: p.id, sid: PIDX[p.id].s.id })));

// ---------------- stats ----------------
function recordAnswer(qid, ok) {
  const st = (state.qstats[qid] ||= { s: 0, c: 0, r: [] });
  st.s++; if (ok) st.c++; st.r = [...(st.r || []), ok ? 1 : 0].slice(-5);
}
function sectionAccuracy(sid) {
  const sec = C.sections.find((s) => s.id === sid);
  let sum = 0, n = 0;
  sec.packets.forEach((p) => p.quiz.forEach((q, i) => { const st = state.qstats[`${p.id}:${i}`]; if (st?.r?.length) { sum += st.r.reduce((a, b) => a + b, 0); n += st.r.length; } }));
  return n ? { pct: Math.round((sum / n) * 100), n } : { pct: null, n: 0 };
}
const isWeak = (sid) => { const a = sectionAccuracy(sid); return a.n >= 5 && a.pct < 70; };
const dueList = () => PACKETS.filter((p) => { const s = state.packets[p.id]; return s?.revisions > 0 && s.next && s.next <= today(); });
const nextNew = () => PACKETS.find((p) => !(state.packets[p.id]?.revisions > 0));
const revisedCount = () => PACKETS.filter((p) => state.packets[p.id]?.revisions > 0).length;
const mockUnlocked = () => revisedCount() === PACKETS.length;
function streak() {
  let n = 0, d = today();
  if (!state.days[d]) d = addDays(d, -1);
  while (state.days[d]) { n++; d = addDays(d, -1); }
  return n;
}

// ---------------- rich text ----------------
// **bold**; optional word-wrapping for read-aloud
let RC = null; // read context {words:[]}
function wrapWords(text) {
  return text.replace(/\S+/g, (w) => {
    const raw = w.replace(/&lt;|&gt;|&amp;|&quot;|&#39;/g, " ");
    const norm = raw.toLowerCase().replace(/[^a-z0-9]/g, "");
    const lenient = !norm || norm.length <= 2 || /\d/.test(norm) || /[<>&]/.test(w);
    const i = RC.words.length; RC.words.push({ norm, lenient, done: false });
    return `<span class="w${lenient ? " len" : ""}" data-w="${i}">${w}</span>`;
  });
}
function fmt(str) {
  const parts = String(str).split(/(\*\*[^*]+\*\*)/g);
  return parts.map((p) => {
    const bold = /^\*\*[^*]+\*\*$/.test(p);
    let t = esc(bold ? p.slice(2, -2) : p);
    if (RC) t = wrapWords(t);
    return bold ? `<b>${t}</b>` : t;
  }).join("");
}
function blocks(list) {
  return list.map((b) => {
    if (typeof b === "string") return `<p>${fmt(b)}</p>`;
    if (b.list) return `<ul>${b.list.map((x) => `<li>${fmt(x)}</li>`).join("")}</ul>`;
    if (b.table) return `<div class="tablewrap"><table><thead><tr>${b.table[0].map((c) => `<th>${fmt(c)}</th>`).join("")}</tr></thead><tbody>${b.table.slice(1).map((r) => `<tr>${r.map((c) => `<td>${fmt(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
    if (b.code) return `<pre class="code">${RC ? wrapWords(esc(b.code)) : esc(b.code)}</pre>`;
    if (b.diagram === "osi") return osiDiagram();
    if (b.tip) return state.settings.tips ? `<div class="tip"><span class="tipmark">💡 Everyday example (not from your notes)</span>${fmt(b.tip)}</div>` : "";
    return "";
  }).join("");
}


// ---------------- OSI interactive diagram ----------------
const OSI = [
  [7, "Application", "#4f8ef7", "Software layer", "Gives the user an interface: Chrome, Firefox, Gmail, Dropbox. Uses protocols like HTTP, HTTPS and FTP.", "Data", "The user creates data in an application (the 400 pages).", "Opens the data in that specific application."],
  [6, "Presentation", "#7a6cf0", "Software layer", "Translates data, encrypts it (sender) and decrypts it (receiver). File types such as .mp3, .docx, .pdf show how data is presented.", "Data", "Translates the data (Arabic to English in the story) and encrypts it.", "Decrypts and converts the data back to the same format (.mp3, .docx, .pdf)."],
  [5, "Session", "#2fa8a0", "Software layer", "Sets up an end-to-end connection and keeps it until all data has reached the other side. Also called the end-to-end layer.", "Data", "Contacts the receiver, checks availability, opens the connection.", "Confirms all data was received, then closes the connection."],
  [4, "Transport", "#3aa655", "Backbone (heart) of the OSI model", "Divides data into segments, does flow control and error control. Protocols: TCP (acknowledges, re-sends lost data) and UDP (fast, no session, no acknowledgement, used for video streaming).", "Segment", "Divides the data into small segments (4 sets of 100 pages).", "Joins the segments back into one."],
  [3, "Network", "#d9a21b", "Hardware layer", "Logical addressing (IPv4, IPv6), routing and path decision. Data unit: packet. Router works here.", "Packet", "Adds sender and receiver IP address on each segment and decides the route.", "Checks the IP address is its own and passes the packet up."],
  [2, "Data Link", "#e07a2e", "Hardware layer", "Physical addressing: adds sender and receiver MAC address to make a frame (framing). Lets upper layers use the media.", "Frame", "Adds sender and receiver MAC address to make a frame.", "Converts the bits back into a frame and passes it up."],
  [1, "Physical", "#c8493f", "Hardware layer", "Converts bits (0 and 1) into signals and sends them on the media: electrical signal on LAN cable, light signal on optical fibre.", "Bits", "Sends the frame as signals on the cable or fibre.", "Receives the signals and converts them to bits 0 and 1."]
];
function osiInfo(root, i, dir) {
  const L = OSI[i];
  root.querySelectorAll(".osil").forEach((b, k) => b.classList.toggle("on", k === i));
  let extra = "";
  if (dir === "down") extra = `<p><b>Sender:</b> ${L[6]}</p>`;
  else if (dir === "up") extra = `<p><b>Receiver:</b> ${L[7]}</p>`;
  else extra = `<p><b>Sender:</b> ${L[6]}</p><p><b>Receiver:</b> ${L[7]}</p>`;
  root.querySelector(".osi-info").innerHTML = `<h4>Layer ${L[0]} – ${L[1]}</h4><p class="muted small">${L[3]} · data unit: ${L[5]}</p><p>${L[4]}</p>${extra}`;
}
window.osiTap = (el) => { const r = el.closest(".osi"); clearInterval(r._t); osiInfo(r, +el.dataset.i, ""); };
window.osiPlay = (el, dir) => {
  const r = el.closest(".osi"); clearInterval(r._t);
  const order = dir === "down" ? [0, 1, 2, 3, 4, 5, 6] : [6, 5, 4, 3, 2, 1, 0];
  let n = 0;
  const step = () => { if (n >= 7) { clearInterval(r._t); return; } osiInfo(r, order[n++], dir); };
  step(); r._t = setInterval(step, 1800);
};
function osiDiagram() {
  return `<div class="osi"><p class="small muted">Tap a layer to see what it does. Or press a button to watch the data go through the layers.</p>` +
    OSI.map((L, i) => `<button class="osil" data-i="${i}" style="background:${L[2]}" onclick="osiTap(this)"><b>${L[0]}</b> ${L[1]}<span>${L[3].split(" (")[0]}</span></button>`).join("") +
    `<div class="osi-info">Tap a layer above.</div>` +
    `<div class="row"><button class="btn" onclick="osiPlay(this,'down')">▶ Sender: 7 → 1</button><button class="btn" onclick="osiPlay(this,'up')">▲ Receiver: 1 → 7</button></div></div>`;
}

// ---------------- read aloud ----------------
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const Reader = {
  rec: null, on: false, ptr: 0, ctx: null, onUpdate: null,
  similar(a, b) {
    if (a === b) return true;
    if (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a))) return true;
    if (a.length >= 5 && Math.abs(a.length - b.length) <= 1) {
      let i = 0, j = 0, e = 0;
      while (i < a.length && j < b.length) { if (a[i] === b[j]) { i++; j++; } else { e++; if (e > 1) return false; if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; } } }
      return e + (a.length - i) + (b.length - j) <= 1;
    }
    return false;
  },
  feed(text) {
    const W = this.ctx.words;
    for (const raw of text.toLowerCase().split(/\s+/)) {
      const w = raw.replace(/[^a-z0-9]/g, ""); if (!w) continue;
      let hit = -1;
      for (let k = Math.max(0, this.ptr - 15); k < Math.min(W.length, this.ptr + 18); k++) {
        if (!W[k].lenient && !W[k].done && this.similar(w, W[k].norm)) { hit = k; if (k >= this.ptr) break; }
      }
      if (hit < 0) continue;
      W[hit].done = true;
      if (hit >= this.ptr) { for (let k = this.ptr; k < hit; k++) if (W[k].lenient) W[k].done = true; this.ptr = hit + 1; }
    }
    this.onUpdate && this.onUpdate();
  },
  coverage() {
    const W = this.ctx.words.filter((w) => !w.lenient);
    return W.length ? W.filter((w) => w.done).length / W.length : 1;
  },
  start() {
    if (!SR) return false;
    this.on = true; this.processed = new Set();
    const rec = (this.rec = new SR());
    rec.lang = "en-IN"; rec.continuous = true; rec.interimResults = false;
    rec.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal && !this.processed.has(i)) { this.processed.add(i); this.feed(e.results[i][0].transcript); }
      }
    };
    rec.onerror = (e) => { if (e.error === "not-allowed" || e.error === "service-not-allowed") { this.on = false; toast("Microphone permission is blocked. Allow the mic for this site, or use the backup button."); this.onUpdate && this.onUpdate(); } };
    rec.onend = () => { if (this.on) { this.processed = new Set(); try { rec.start(); } catch {} } };
    try { rec.start(); } catch { return false; }
    return true;
  },
  stop() { this.on = false; try { this.rec && this.rec.stop(); } catch {} },
};

// ---------------- sync (Firebase) ----------------
const FB_VER = "10.12.2";
const Sync = {
  ready: false, user: null, fb: null, pushT: null, status: "Not signed in",
  async init() {
    try {
      const cfg = await import("./firebase-config.js");
      const base = `https://www.gstatic.com/firebasejs/${FB_VER}`;
      const [appM, authM, fsM] = await Promise.all([import(`${base}/firebase-app.js`), import(`${base}/firebase-auth.js`), import(`${base}/firebase-firestore.js`)]);
      const app = appM.initializeApp(cfg.firebaseConfig);
      const auth = authM.getAuth(app); const db = fsM.getFirestore(app);
      this.fb = { authM, fsM, auth, db, allowed: cfg.allowedEmail };
      this.ready = true;
      authM.getRedirectResult(auth).catch(() => {});
      authM.onAuthStateChanged(auth, async (u) => {
        if (u && this.fb.allowed && u.email !== this.fb.allowed) { toast("This app is only for " + this.fb.allowed); await authM.signOut(auth); return; }
        this.user = u; this.status = u ? "Signed in as " + u.email : "Not signed in";
        if (u) { await this.pull(); this.pushReports(); }
        render();
      });
    } catch (e) { this.status = "Sync not available (offline?)"; }
  },
  async signIn() {
    if (!this.ready) { toast("Sync is still loading. Check the internet and try again."); return; }
    const { authM, auth } = this.fb; const prov = new authM.GoogleAuthProvider(); prov.setCustomParameters({ login_hint: this.fb.allowed || "" });
    try { await authM.signInWithPopup(auth, prov); } catch (e) { if (e.code === "auth/popup-blocked" || e.code === "auth/operation-not-supported-in-this-environment") await authM.signInWithRedirect(auth, prov); else if (e.code !== "auth/popup-closed-by-user" && e.code !== "auth/cancelled-popup-request") toast("Sign-in failed: " + e.code); }
  },
  async signOut() { if (this.ready) await this.fb.authM.signOut(this.fb.auth); },
  ref() { const { fsM, db } = this.fb; return fsM.doc(db, "users", this.user.uid); },
  async pull() {
    if (!this.user) return;
    try {
      const snap = await this.fb.fsM.getDoc(this.ref());
      if (snap.exists()) { const remote = JSON.parse(snap.data().data || "{}"); state = mergeStates(state, remote); }
      save({ sync: false }); await this.push(); this.status = "Synced " + new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
    } catch (e) { this.status = "Sync error: " + (e.code || e.message); }
  },
  schedulePush() { if (!this.user) return; clearTimeout(this.pushT); this.pushT = setTimeout(() => this.push(), 1500); },
  async push() {
    if (!this.user) return;
    try { await this.fb.fsM.setDoc(this.ref(), { data: JSON.stringify(state), updatedAt: state.updatedAt, email: this.user.email }); this.status = "Synced " + new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }); }
    catch (e) { this.status = "Saved on this device (will sync later)"; }
  },
  async pushReports() {
    if (!this.user) return;
    const { fsM, db } = this.fb;
    for (const r of state.reports.filter((r) => !r.synced)) {
      try { await fsM.setDoc(fsM.doc(db, "reports", r.id), { ...r, synced: true, email: this.user.email }); r.synced = true; } catch {}
    }
    save({ sync: false });
  },
};
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && Sync.user) Sync.pull().then(render); });

// ---------------- help buttons ----------------
function askClaudeText(q, chosen, where) {
  return `CCNA app question (${where})\n\nQuestion: ${q.q}\nMy answer: ${chosen ?? "-"}\nCorrect answer: ${q.o[q.a]}\nApp explanation: ${q.e}\n\nPlease explain this to me in very simple English, using only my CCNA notes.`;
}
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); toast("Copied. Paste it in your CCNA chat."); }
  catch { modal(`<p>Copy this text and paste it in your CCNA chat:</p><textarea class="ta" rows="8">${esc(t)}</textarea><div class="row end"><button class="btn" data-close>Done</button></div>`); }
}
function reportProblem(where, detail = "") {
  modal(`<h3>Report a problem</h3><p class="muted">Where: ${esc(where)}</p><textarea id="rpText" class="ta" rows="5" placeholder="What is wrong or unclear? (wrong answer, spelling, confusing explanation…)"></textarea>
    <div class="row end"><button class="btn ghost" data-close>Cancel</button><button class="btn" id="rpSend">Save</button></div>`, {
    onOpen: (m, close) => {
      $("#rpSend").onclick = () => {
        const text = $("#rpText").value.trim(); if (!text) return toast("Please type the problem first.");
        state.reports.push({ id: "r" + Date.now(), at: new Date().toISOString(), where, detail, text, status: "open", synced: false });
        save(); Sync.pushReports(); close(); toast("Saved. Your CCNA chat will fix it at the next update.");
      };
    },
  });
}

// ---------------- quiz engine ----------------
// opts: {title, questions, where, onDone(correct,total,answers), backHref}
function runQuiz(opts) {
  const qs = opts.questions.map((q) => ({ ...q, order: shuffle([0, 1, 2, 3]) }));
  let idx = 0, correct = 0, answered = false; const answers = [];
  const draw = () => {
    const q = qs[idx];
    main().innerHTML = `
      <div class="topbar"><a class="back" href="${opts.backHref || "#practice"}">‹</a><div><div class="small muted">${esc(opts.title)}</div><div class="small">Question ${idx + 1} of ${qs.length}</div></div><div class="score">✔ ${correct}</div></div>
      <div class="bar"><span style="width:${(idx / qs.length) * 100}%"></span></div>
      <div class="card"><div class="qtext">${esc(q.q)}</div>
        <div class="opts">${q.order.map((oi) => `<button class="opt" data-o="${oi}">${esc(q.o[oi])}</button>`).join("")}</div>
        <div id="fb"></div></div>`;
    answered = false;
    $$(".opt").forEach((b) => (b.onclick = () => answer(+b.dataset.o)));
  };
  const answer = (oi) => {
    if (answered) return; answered = true;
    const q = qs[idx]; const ok = oi === q.a; if (ok) correct++;
    answers.push({ qid: q.qid, ok, chosen: oi });
    if (q.qid) recordAnswer(q.qid, ok);
    $$(".opt").forEach((b) => { const o = +b.dataset.o; b.disabled = true; if (o === q.a) b.classList.add("right"); else if (o === oi) b.classList.add("wrong"); });
    $("#fb").innerHTML = `<div class="feedback ${ok ? "ok" : "no"}"><b>${ok ? "Correct! 🎉" : "Not quite."}</b> ${esc(q.e)}</div>
      <div class="helprow"><button class="chip" id="hSimple">Explain more simply</button><button class="chip" id="hAsk">Ask Claude</button><button class="chip" id="hRep">Report a problem</button></div>
      <div id="simple"></div>
      <button class="btn wide" id="next">${idx + 1 < qs.length ? "Next question →" : "See result"}</button>`;
    $("#hSimple").onclick = () => ($("#simple").innerHTML = `<div class="simple">🙂 ${esc(q.s)}</div>`);
    $("#hAsk").onclick = () => copyText(askClaudeText(q, q.o[oi], `${opts.title}${q.pid ? ", packet " + PIDX[q.pid].p.title : ""}`));
    $("#hRep").onclick = () => reportProblem(`${opts.title} – Q: ${q.q}`, q.qid || "");
    $("#next").onclick = () => { idx++; if (idx < qs.length) draw(); else { markDay(); save(); opts.onDone(correct, qs.length, answers); } };
    $("#next").scrollIntoView({ behavior: "smooth", block: "nearest" });
  };
  draw();
}

// ---------------- screens ----------------
const routes = {};
function nav(active) {
  $$("#nav a").forEach((a) => a.classList.toggle("on", a.dataset.tab === active));
}

routes.home = () => {
  nav("home");
  const due = dueList(); const nn = nextNew(); const rc = revisedCount(); const st = streak();
  const pct = Math.round((rc / PACKETS.length) * 100);
  const weak = C.sections.filter((s) => isWeak(s.id));
  main().innerHTML = `
    <div class="hero"><div><div class="muted small">${new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}</div><h1>Hi Jithin 👋</h1></div>
      <a class="gear" href="#settings" aria-label="Settings">⚙︎</a></div>
    <div class="stats3">
      <div class="stat"><b>${st}</b><span>day${st === 1 ? "" : "s"} in a row 🔥</span></div>
      <div class="stat"><b>${rc}/${PACKETS.length}</b><span>packets revised</span></div>
      <div class="stat"><b>${due.length}</b><span>due today</span></div>
    </div>
    <div class="bar big"><span style="width:${pct}%"></span></div>
    ${!Sync.user ? `<div class="card note"><b>Save your progress online</b><p class="small">Sign in with Google so your phone and laptop share the same progress.</p><button class="btn" id="signin">Sign in with Google</button></div>` : ""}
    ${nn ? `<div class="card accent"><div class="small muted">Today's new packet · ${esc(PIDX[nn.id].s.title)}</div><h2>${esc(nn.title)}</h2><a class="btn wide" href="#packet/${nn.id}">Start →</a></div>`
      : `<div class="card accent"><h2>All packets revised at least once! 🎓</h2><p>The mock exam is open. Keep doing the due revisions.</p><a class="btn wide" href="#mock">Mock exam →</a></div>`}
    ${due.length ? `<h3>Revise again today</h3><div class="list">${due.map((p) => `<a class="item" href="#packet/${p.id}"><span>${esc(p.title)}</span><span class="tag">Round ${state.packets[p.id].revisions + 1}</span></a>`).join("")}</div>` : ""}
    ${weak.length ? `<h3>Weak topics (below 70%)</h3><div class="list">${weak.map((s) => `<a class="item" href="#quiz/section/${s.id}"><span>${esc(s.title)}</span><span class="tag warn">${sectionAccuracy(s.id).pct}%</span></a>`).join("")}</div>` : ""}
    <h3>Practice</h3>
    <div class="grid2">
      <a class="tile" href="#quiz/mixed">🔀<b>Mixed quiz</b><span>10 questions</span></a>
      <a class="tile" href="#subnet">🧮<b>Subnetting</b><span>random practice</span></a>
      <a class="tile" href="#cmd">⌨️<b>Commands</b><span>type & modes</span></a>
      <a class="tile" href="#mock">📝<b>Mock exam</b><span>${mockUnlocked() ? "open" : "🔒 " + (PACKETS.length - rc) + " packets left"}</span></a>
    </div>`;
  const si = $("#signin"); if (si) si.onclick = () => Sync.signIn();
};

routes.revise = () => {
  nav("revise");
  main().innerHTML = `<h1>Revise</h1><p class="muted small">Read aloud → friend explains → quiz (4/5 to pass). Packets come back after 1, 3, 7 and 14 days.</p>` +
    C.sections.map((s) => {
      const done = s.packets.filter((p) => state.packets[p.id]?.revisions > 0).length;
      return `<details class="sec" ${s.packets.some((p) => p === nextNew()) ? "open" : ""}><summary><span>${esc(s.title)}</span><span class="tag">${done}/${s.packets.length}</span></summary>
      <div class="list">${s.packets.map((p) => {
        const st = state.packets[p.id] || {};
        const status = st.revisions > 0 ? `<span class="tag ok">✔ ×${st.revisions}</span>${st.next ? `<span class="tag ${st.next <= today() ? "warn" : ""}">${st.next <= today() ? "due" : niceDate(st.next)}</span>` : ""}` : st.read ? `<span class="tag">🎤 read</span>` : `<span class="tag muted">new</span>`;
        return `<a class="item" href="#packet/${p.id}"><span>${esc(p.title)}</span><span class="tags">${status}</span></a>`;
      }).join("")}</div></details>`;
    }).join("");
};

routes.packet = (id, step) => {
  nav("revise");
  const info = PIDX[id]; if (!info) return (location.hash = "#revise");
  const { p, s } = info; const st = P(id);
  step = step || (st.read ? (st.revisions > 0 ? "note" : "friend") : "note");
  const tabs = [["note", "1 · Read aloud"], ["friend", "2 · Friend explains"], ["quiz", "3 · Quiz"]];
  const head = `<div class="topbar"><a class="back" href="#revise">‹</a><div><div class="small muted">${esc(s.title)}</div><div class="ptitle">${esc(p.title)}</div></div></div>
    <div class="steps">${tabs.map(([k, l]) => `<a class="${k === step ? "on" : ""} ${k === "quiz" && !st.read ? "locked" : ""}" href="#packet/${id}/${k}">${l}${k === "quiz" && !st.read ? " 🔒" : ""}</a>`).join("")}</div>`;
  Reader.stop();
  if (step === "note") {
    RC = { words: [] };
    const html = blocks(p.note);
    main().innerHTML = head + `
      <div class="readbox">
        ${st.read ? `<div class="pill ok">✔ You have read this packet aloud</div>` : `<div class="small">Tap <b>🎤 Start reading</b> and read the note aloud. Words turn green as you say them. Numbers and short words are skipped, so don't worry about them.</div>`}
        <div class="row"><button class="btn" id="mic">${SR ? "🎤 Start reading" : "🎤 Not supported here"}</button><div class="cov"><div class="bar"><span id="covbar"></span></div><span id="covtxt" class="small">0%</span></div></div>
      </div>
      <div class="card notes" id="notes">${html}</div>
      <div class="row end"><button class="linkbtn" id="backup">Mic not working? I read it aloud</button></div>
      <a class="btn wide" href="#packet/${id}/friend">Next: Friend explains →</a>`;
    const ctx = RC; RC = null;
    const update = () => {
      ctx.words.forEach((w, i) => { if (w.done) { const el = document.querySelector(`[data-w="${i}"]`); el && el.classList.add("g"); } });
      const c = Reader.coverage();
      $("#covbar").style.width = Math.round(c * 100) + "%"; $("#covtxt").textContent = Math.round(c * 100) + "%";
      $("#mic").textContent = Reader.on ? "⏹ Stop" : "🎤 Start reading";
      if (c >= 0.9 && !st.read) { st.read = true; markDay(); save(); Reader.stop(); toast("Read aloud ✓ Great job! Now the friend explanation."); setTimeout(() => (location.hash = `#packet/${id}/friend`), 1400); }
    };
    Reader.ptr = 0; Reader.ctx = ctx; Reader.onUpdate = update;
    $("#mic").onclick = () => {
      if (!SR) return toast("Read-aloud needs Chrome or Edge. Use the backup button.");
      if (Reader.on) { Reader.stop(); update(); } else { if (Reader.start()) { toast("Listening… read the note aloud."); } update(); }
    };
    $("#backup").onclick = async () => { if (await confirmBox("Did you read the whole note aloud?", "Yes, I read it")) { st.read = true; markDay(); save(); location.hash = `#packet/${id}/friend`; } };
    update();
  } else if (step === "friend") {
    main().innerHTML = head + `<div class="card friend">${blocks(p.friend)}</div>
      <div class="row between small"><label class="toggle"><input type="checkbox" id="tips" ${state.settings.tips ? "checked" : ""}> Show 💡 examples</label><button class="linkbtn" id="rep">Report a problem</button></div>
      ${st.read ? `<a class="btn wide" href="#packet/${id}/quiz">Next: Quiz →</a>` : `<a class="btn wide" href="#packet/${id}/note">First read the note aloud 🎤</a>`}`;
    $("#tips").onchange = (e) => { state.settings.tips = e.target.checked; state.settings.settingsAt = Date.now(); save(); routes.packet(id, "friend"); };
    $("#rep").onclick = () => reportProblem(`Friend explanation – ${p.title}`, id);
  } else {
    if (!st.read) { toast("Read the note aloud first 🎤"); return (location.hash = `#packet/${id}/note`); }
    const qs = shuffle(p.quiz.map((q, i) => ({ ...q, qid: `${id}:${i}`, pid: id }))).slice(0, 5);
    runQuiz({
      title: p.title, questions: qs, backHref: `#packet/${id}/friend`,
      onDone: (c, n) => {
        const pass = c >= 4;
        st.history.push({ d: today(), t: Date.now(), score: c });
        st.last = today();
        if (pass) { st.revisions++; st.next = addDays(today(), INTERVALS[Math.min(st.revisions - 1, 3)]); }
        save();
        const nn = nextNew();
        main().innerHTML = `<div class="card center result ${pass ? "ok" : "no"}"><div class="big">${c}/${n}</div>
          <h2>${pass ? "Revised ✓" : "Almost!"}</h2>
          <p>${pass ? `This was revision round ${st.revisions}. It will come back on <b>${niceDate(st.next)}</b>.` : "You need 4 out of 5. Read the note and the friend explanation again, then try the quiz again."}</p>
          ${pass ? (nn ? `<a class="btn wide" href="#packet/${nn.id}">Next packet: ${esc(nn.title)} →</a>` : "") + `<a class="btn ghost wide" href="#home">Home</a>`
            : `<a class="btn wide" href="#packet/${id}/note">Read again</a><a class="btn ghost wide" href="#packet/${id}/quiz">Try quiz again</a>`}</div>`;
      },
    });
  }
  window.scrollTo(0, 0);
};

routes.practice = () => {
  nav("practice");
  main().innerHTML = `<h1>Practice</h1>
    <div class="grid2">
      <a class="tile" href="#quiz/mixed">🔀<b>Mixed revision quiz</b><span>10 questions, weak topics more often</span></a>
      <a class="tile" href="#subnet">🧮<b>Subnetting</b><span>5 types, learn & test</span></a>
      <a class="tile" href="#cmd">⌨️<b>Commands</b><span>type it, which prompt</span></a>
      <a class="tile" href="#mock">📝<b>Mock exam</b><span>${mockUnlocked() ? "50 questions" : "🔒 after all packets"}</span></a>
    </div>
    <h3>Quiz by section</h3>
    <div class="list">${C.sections.map((s) => { const a = sectionAccuracy(s.id); return `<a class="item" href="#quiz/section/${s.id}"><span>${esc(s.title)}</span><span class="tag ${a.pct !== null && a.pct < 70 ? "warn" : a.pct !== null ? "ok" : "muted"}">${a.pct === null ? "–" : a.pct + "%"}</span></a>`; }).join("")}</div>`;
};

routes.quiz = (kind, sid) => {
  nav("practice");
  let qs, title;
  if (kind === "section") {
    const s = C.sections.find((x) => x.id === sid); title = s.title;
    qs = shuffle(allQuestions((p) => PIDX[p.id].s.id === sid)).slice(0, 10);
  } else {
    title = "Mixed revision quiz";
    const studied = PACKETS.filter((p) => state.packets[p.id]?.read || state.packets[p.id]?.revisions > 0);
    const pool = allQuestions((p) => !studied.length || studied.includes(p));
    const weight = (q) => { const st = state.qstats[q.qid]; let w = isWeak(q.sid) ? 3 : 1; if (st?.r?.length && !st.r[st.r.length - 1]) w += 2; if (!st) w += 0.5; return w; };
    const picked = []; const left = [...pool];
    while (picked.length < 10 && left.length) {
      const tot = left.reduce((a, q) => a + weight(q), 0); let r = Math.random() * tot; let k = 0;
      for (; k < left.length; k++) { r -= weight(left[k]); if (r <= 0) break; }
      picked.push(left.splice(Math.min(k, left.length - 1), 1)[0]);
    }
    qs = picked;
  }
  runQuiz({
    title, questions: qs, backHref: "#practice",
    onDone: (c, n, ans) => {
      const wrong = ans.filter((a) => !a.ok);
      main().innerHTML = `<div class="card center result ${c / n >= 0.7 ? "ok" : "no"}"><div class="big">${c}/${n}</div><h2>${Math.round((c / n) * 100)}%</h2>
        ${wrong.length ? `<p>Packets to look at again:</p><div class="list">${[...new Set(wrong.map((w) => w.qid.split(":")[0]))].map((pid) => `<a class="item" href="#packet/${pid}/friend"><span>${esc(PIDX[pid].p.title)}</span></a>`).join("")}</div>` : "<p>Perfect score! 🎉</p>"}
        <a class="btn wide" href="#quiz/${kind}${sid ? "/" + sid : ""}">Another quiz</a><a class="btn ghost wide" href="#practice">Back</a></div>`;
    },
  });
};

// ---------- subnetting ----------
let SQ = null; // current subnet question {q, type, mode, step}
routes.subnet = (type, mode) => {
  nav("practice");
  if (!type) {
    main().innerHTML = `<div class="topbar"><a class="back" href="#practice">‹</a><div class="ptitle">Subnetting practice</div></div>
      <p class="small muted"><b>Learn mode</b>: one step at a time with hints and full working. <b>Test mode</b>: give all answers, then see the working. Get 5 right in a row to master a type.</p>
      ${SN.TYPES.map((t) => { const st = state.subnet[t.id] || {}; return `<div class="card"><div class="row between"><div><b>${t.name}</b><div class="small muted">${t.desc}</div></div><span class="tag ${st.streak >= 5 || st.mastered ? "ok" : ""}">${st.mastered ? "⭐ mastered" : "streak " + (st.streak || 0) + "/5"}</span></div>
        <div class="row"><a class="btn" href="#subnet/${t.id}/learn">Learn</a><a class="btn ghost" href="#subnet/${t.id}/test">Test</a></div></div>`; }).join("")}`;
    return;
  }
  const T = SN.TYPES.find((t) => t.id === type);
  if (!SQ || SQ.type !== type || SQ.mode !== mode || SQ.finished) SQ = { q: T.gen(), type, mode, step: 0, vals: {}, results: {} };
  const { q } = SQ; const fields = SN.fieldsFor(q);
  const st = (state.subnet[type] ||= { streak: 0, total: 0, correct: 0, mastered: false });
  const fieldHtml = (f, i) => {
    const res = SQ.results[f.key]; const val = SQ.vals[f.key] ?? "";
    const cls = res === true ? "right" : res === false ? "wrong" : "";
    const locked = mode === "learn" && (i !== SQ.step || res === true);
    const hidden = mode === "learn" && i > SQ.step;
    if (hidden) return "";
    const input = f.choices
      ? `<div class="choices">${f.choices.map((c) => `<button class="opt sm ${val === c ? "sel" : ""} ${res !== undefined && c === f.answer ? "right" : ""}" data-f="${f.key}" data-c="${c}" ${locked || (mode === "test" && SQ.checked) ? "disabled" : ""}>${c}</button>`).join("")}</div>`
      : `<input class="inp ${cls}" data-f="${f.key}" value="${esc(val)}" inputmode="${f.kind === "num" ? "numeric" : "decimal"}" autocomplete="off" placeholder="${f.kind === "ip" ? "e.g. 192.168.1.0" : ""}" ${locked || (mode === "test" && SQ.checked) ? "disabled" : ""}>`;
    const hint = mode === "learn" && i === SQ.step && res !== true ? `<div class="hint">💭 ${SN.hintFor(q, f.key)}</div>` : "";
    const fix = res === false && (mode === "test" || SQ.showAns?.[f.key]) ? `<div class="small bad">Answer: <b>${esc(f.answer)}</b></div>` : "";
    return `<div class="field">${f.group !== undefined && !f.key.startsWith("p") ? "" : ""}<label>${esc(f.label)}</label>${input}${hint}${fix}</div>`;
  };
  const allDone = fields.every((f) => SQ.results[f.key] === true || (mode === "learn" && SQ.showAns?.[f.key]));
  main().innerHTML = `<div class="topbar"><a class="back" href="#subnet">‹</a><div><div class="ptitle">${T.name}</div><div class="small muted">${mode === "learn" ? "Learn mode" : "Test mode"} · streak ${st.streak}/5${st.mastered ? " · ⭐" : ""}</div></div></div>
    <div class="card"><div class="qtext">${SN.questionText(q)}</div>
    ${q.type === "vlsm" ? `<div class="small muted">Sorted: ${q.nets.map((n) => n.need).join(" › ")}</div>` : ""}
    <div id="fields">${fields.map(fieldHtml).join("")}</div>
    <div class="row">${mode === "test" && !SQ.checked ? `<button class="btn wide" id="check">Check answers</button>` : ""}
    ${mode === "learn" && !allDone ? `<button class="btn wide" id="checkStep">Check this step</button>` : ""}</div>
    <div id="work">${SQ.finished || (mode === "test" && SQ.checked) || allDone ? `<h3>Full working</h3>${SN.working(q)}` : ""}</div>
    ${SQ.finished || (mode === "test" && SQ.checked) ? `<div class="row"><button class="btn wide" id="nextQ">Next question →</button></div><div class="row end"><button class="linkbtn" id="rep">Report a problem</button></div>` : ""}
    </div>`;
  $$("input.inp").forEach((inp) => {
    inp.oninput = () => (SQ.vals[inp.dataset.f] = inp.value);
    inp.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); ($("#checkStep") || $("#check"))?.click(); } };
  });
  $$("button[data-c]").forEach((b) => (b.onclick = () => { SQ.vals[b.dataset.f] = b.dataset.c; if (mode === "learn") $("#checkStep").click(); else routes.subnet(type, mode); }));
  const finish = () => {
    const allRight = fields.every((f) => SQ.results[f.key] === true && !SQ.showAns?.[f.key]) && !SQ.anyWrong;
    st.total++; if (allRight) { st.correct++; st.streak++; } else st.streak = 0;
    if (st.streak >= 5 && !st.mastered) { st.mastered = true; toast("⭐ 5 in a row! You have mastered " + T.name); }
    SQ.finished = true; markDay(); save();
  };
  const ch = $("#check");
  if (ch) ch.onclick = () => {
    fields.forEach((f) => { SQ.results[f.key] = f.check(SQ.vals[f.key] ?? ""); });
    SQ.checked = true; SQ.anyWrong = fields.some((f) => !SQ.results[f.key]); finish();
    routes.subnet(type, mode);
    toast(SQ.anyWrong ? "Some answers are wrong. See the working below." : "All correct! 🎉");
  };
  const cs = $("#checkStep");
  if (cs) cs.onclick = () => {
    const f = fields[SQ.step]; const ok = f.check(SQ.vals[f.key] ?? "");
    SQ.tries = SQ.tries || {};
    if (ok) { SQ.results[f.key] = true; SQ.step++; toast("Correct ✔"); }
    else {
      SQ.anyWrong = true; SQ.tries[f.key] = (SQ.tries[f.key] || 0) + 1; SQ.results[f.key] = false;
      if (SQ.tries[f.key] >= 2) { SQ.showAns = { ...(SQ.showAns || {}), [f.key]: true }; SQ.vals[f.key] = f.answer; SQ.results[f.key] = true; SQ.step++; toast("Here is the answer. Read the hint and move on."); }
      else toast("Not yet. Read the hint and try once more.");
    }
    if (SQ.step >= fields.length) finish();
    routes.subnet(type, mode);
    const nx = $(`#fields .field:last-child input`); nx && !nx.disabled && nx.focus();
  };
  const nq = $("#nextQ"); if (nq) nq.onclick = () => { SQ = null; routes.subnet(type, mode); window.scrollTo(0, 0); };
  const rp = $("#rep"); if (rp) rp.onclick = () => reportProblem(`Subnetting ${T.name}: ${SN.questionText(q).replace(/<[^>]+>/g, "")}`);
};

// ---------- commands ----------
let CQ = null;
function genCmd(kind) {
  const cm = C.commands;
  if (kind === "mode") {
    const m = SN.pick(cm.mode);
    const opts = shuffle([m.prompt, ...shuffle(cm.prompts.filter((p) => p !== m.prompt)).slice(0, 3)]);
    return { kind, text: `Where do you type: <code>${esc(m.cmd)}</code> ?`, opts, answer: m.prompt };
  }
  if (Math.random() < 0.25) {
    const a = SN.rnd(1, 4), b = SN.rnd(1, 4) === a ? (a % 4) + 1 : SN.rnd(1, 4);
    const link = SN.pick(["100.0.0", "150.0.0", "200.0.0"]); const hop = `${link}.${SN.rnd(1, 2)}`;
    const remove = Math.random() < 0.3;
    const ans = `${remove ? "no " : ""}ip route 192.168.${b === a ? a + 1 : b}.0 255.255.255.0 ${hop}`;
    return { kind: "type", text: `${remove ? "Remove the static route" : "Add a static route"} to network <b>192.168.${b === a ? a + 1 : b}.0/24</b> with next hop <b>${hop}</b>.`, answers: [ans], from: "s11p2" };
  }
  const t = SN.pick(cm.type);
  return { kind: "type", text: esc(t.task), answers: t.answers, from: t.from };
}
const normCmd = (s) => String(s).trim().toLowerCase().replace(/\s+/g, " ");
routes.cmd = (kind) => {
  nav("practice");
  if (!kind) {
    const s = state.cmd;
    main().innerHTML = `<div class="topbar"><a class="back" href="#practice">‹</a><div class="ptitle">Commands practice</div></div>
      <p class="small muted">Score so far: ${s.correct}/${s.total}</p>
      <a class="card tilewide" href="#cmd/type">⌨️ <b>Type the command</b><div class="small muted">Read the task, type the exact command from your notes.</div></a>
      <a class="card tilewide" href="#cmd/mode">🧭 <b>Which prompt?</b><div class="small muted">Router>, Router#, Router(config)#… where does each command go?</div></a>
      <a class="card tilewide" href="#packet/s14p1/friend">⚠️ <b>My Packet Tracer errors</b><div class="small muted">Revise the errors packet.</div></a>`;
    return;
  }
  if (!CQ || CQ.kind !== kind || CQ.done) CQ = genCmd(kind);
  const q = CQ;
  main().innerHTML = `<div class="topbar"><a class="back" href="#cmd">‹</a><div class="ptitle">${kind === "mode" ? "Which prompt?" : "Type the command"}</div><div class="score">${state.cmd.correct}/${state.cmd.total}</div></div>
    <div class="card"><div class="qtext">${q.text}</div>
    ${kind === "mode" ? `<div class="opts">${q.opts.map((o) => `<button class="opt mono" data-o="${esc(o)}">${esc(o)}</button>`).join("")}</div>`
      : `<input class="inp mono" id="cin" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="type the command"><button class="btn wide" id="cgo">Check</button>`}
    <div id="cfb"></div></div>`;
  const done = (ok, shown) => {
    state.cmd.total++; if (ok) state.cmd.correct++; markDay(); save(); CQ.done = true;
    $("#cfb").innerHTML = `<div class="feedback ${ok ? "ok" : "no"}"><b>${ok ? "Correct! 🎉" : "Not quite."}</b> ${ok ? "" : "Answer: "}<code>${esc(shown)}</code>${q.answers && q.answers.length > 1 ? `<div class="small">Also accepted: ${q.answers.map(esc).join(" / ")}</div>` : ""}</div>
      <div class="helprow">${q.from ? `<a class="chip" href="#packet/${q.from}/note">Open the note</a>` : ""}<button class="chip" id="crep">Report a problem</button></div>
      <button class="btn wide" id="cnext">Next →</button>`;
    $("#cnext").onclick = () => { CQ = null; routes.cmd(kind); };
    $("#crep").onclick = () => reportProblem(`Commands: ${q.text.replace(/<[^>]+>/g, "")}`);
  };
  if (kind === "mode") $$(".opt").forEach((b) => (b.onclick = () => { if (CQ.done) return; const ok = b.dataset.o === q.answer; $$(".opt").forEach((x) => { x.disabled = true; if (x.dataset.o === q.answer) x.classList.add("right"); else if (x === b) x.classList.add("wrong"); }); done(ok, q.answer); }));
  else {
    const go = () => { if (CQ.done) return; const v = normCmd($("#cin").value); if (!v) return; const ok = q.answers.some((a) => normCmd(a) === v); $("#cin").classList.add(ok ? "right" : "wrong"); $("#cin").disabled = true; $("#cgo").remove(); done(ok, q.answers[0]); };
    $("#cgo").onclick = go; $("#cin").onkeydown = (e) => e.key === "Enter" && go(); $("#cin").focus();
  }
};

// ---------- mock exam ----------
const MK = "ccna-mock-run";
function buildMock() {
  const n = state.settings.mockCount;
  const bySec = C.sections.map((s) => ({ s, qs: shuffle(allQuestions((p) => PIDX[p.id].s.id === s.id)) }));
  const total = bySec.reduce((a, x) => a + x.qs.length, 0);
  let quota = bySec.map((x) => Math.max(1, Math.round((x.qs.length / total) * n)));
  while (quota.reduce((a, b) => a + b, 0) > n) { const i = quota.indexOf(Math.max(...quota)); quota[i]--; }
  while (quota.reduce((a, b) => a + b, 0) < n) { const i = SN.rnd(0, quota.length - 1); if (quota[i] < bySec[i].qs.length) quota[i]++; }
  const qs = shuffle(bySec.flatMap((x, i) => x.qs.slice(0, quota[i]))).map((q) => ({ qid: q.qid, order: shuffle([0, 1, 2, 3]) }));
  return { start: Date.now(), mins: state.settings.mockMin, neg: state.settings.neg, qs, ans: {}, cur: 0 };
}
const qById = (qid) => { const [pid, i] = qid.split(":"); const p = PIDX[pid]?.p; return p ? { ...p.quiz[+i], qid, pid, sid: PIDX[pid].s.id } : null; };
let mockTimer = null;
routes.mock = (sub) => {
  nav("mock"); clearInterval(mockTimer);
  let run = null; try { run = JSON.parse(localStorage.getItem(MK)); } catch {}
  if (sub === "result") return mockResult(state.mocks[state.mocks.length - 1]);
  if (!run) {
    const unlocked = mockUnlocked(); const rc = revisedCount();
    main().innerHTML = `<h1>Mock exam</h1>
      <div class="card"><p><b>${state.settings.mockCount} multiple-choice questions</b> from all sections · <b>${state.settings.mockMin} minutes</b> · ${state.settings.neg ? `−${state.settings.neg} per wrong answer` : "no negative marking"}.</p>
      <p class="small muted">You can change the time and marking in Settings once your teacher confirms the exam format.</p>
      ${unlocked ? `<button class="btn wide" id="mstart">Start mock exam</button>` : `<div class="pill">🔒 Opens after every packet is revised once. ${rc}/${PACKETS.length} done.</div><a class="btn wide" href="#revise">Go to revision</a>`}</div>
      ${state.mocks.length ? `<h3>Past mock exams</h3><div class="list">${[...state.mocks].reverse().map((m, i) => `<a class="item" href="#mock/r${state.mocks.length - 1 - i}"><span>${new Date(m.at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })} · ${m.score}/${m.total}</span><span class="tag ${m.score / m.total >= 0.7 ? "ok" : "warn"}">${Math.round((m.score / m.total) * 100)}%</span></a>`).join("")}</div>` : ""}`;
    const b = $("#mstart"); if (b) b.onclick = async () => { if (await confirmBox(`Start the ${state.settings.mockMin}-minute timer now?`, "Start")) { localStorage.setItem(MK, JSON.stringify(buildMock())); routes.mock(); } };
    return;
  }
  if (sub && sub[0] === "r") return mockResult(state.mocks[+sub.slice(1)]);
  const endAt = run.start + run.mins * 60000;
  const persist = () => localStorage.setItem(MK, JSON.stringify(run));
  const submit = () => {
    clearInterval(mockTimer);
    let right = 0, wrong = 0; const bySec = {}; const wrongList = [];
    run.qs.forEach((x) => {
      const q = qById(x.qid); if (!q) return; const a = run.ans[x.qid];
      const b = (bySec[q.sid] ||= { r: 0, n: 0 }); b.n++;
      if (a === q.a) { right++; b.r++; } else { if (a !== undefined) wrong++; wrongList.push({ qid: x.qid, chosen: a }); }
      if (a !== undefined) recordAnswer(x.qid, a === q.a);
    });
    const score = Math.round((right - wrong * run.neg) * 100) / 100;
    const res = { at: Date.now(), score, right, wrong, total: run.qs.length, used: Math.min(run.mins * 60, Math.round((Date.now() - run.start) / 1000)), bySec, wrongList, neg: run.neg };
    state.mocks.push(res); markDay(); save(); localStorage.removeItem(MK);
    location.hash = "#mock/result";
  };
  const draw = () => {
    const x = run.qs[run.cur]; const q = qById(x.qid);
    main().innerHTML = `<div class="topbar"><div class="ptitle">Mock exam</div><div class="timer" id="tm"></div></div>
      <div class="small muted">Question ${run.cur + 1} of ${run.qs.length} · answered ${Object.keys(run.ans).length}</div>
      <div class="card"><div class="qtext">${esc(q.q)}</div><div class="opts">${x.order.map((oi) => `<button class="opt ${run.ans[x.qid] === oi ? "sel" : ""}" data-o="${oi}">${esc(q.o[oi])}</button>`).join("")}</div></div>
      <div class="row between"><button class="btn ghost" id="prev" ${run.cur === 0 ? "disabled" : ""}>‹ Prev</button><button class="btn ghost" id="grid">All questions</button><button class="btn ghost" id="nxt" ${run.cur === run.qs.length - 1 ? "disabled" : ""}>Next ›</button></div>
      <button class="btn wide" id="sub">Submit exam</button>`;
    $$(".opt").forEach((b) => (b.onclick = () => { run.ans[x.qid] = +b.dataset.o; persist(); if (run.cur < run.qs.length - 1) run.cur++; persist(); draw(); }));
    $("#prev").onclick = () => { run.cur--; persist(); draw(); };
    $("#nxt").onclick = () => { run.cur++; persist(); draw(); };
    $("#grid").onclick = () => modal(`<h3>Jump to a question</h3><div class="qgrid">${run.qs.map((y, i) => `<button class="${run.ans[y.qid] !== undefined ? "done" : ""} ${i === run.cur ? "cur" : ""}" data-i="${i}">${i + 1}</button>`).join("")}</div><div class="row end"><button class="btn ghost" data-close>Close</button></div>`,
      { onOpen: (m, close) => $$(".qgrid button", m).forEach((b) => (b.onclick = () => { run.cur = +b.dataset.i; persist(); close(); draw(); })) });
    $("#sub").onclick = async () => { const left = run.qs.length - Object.keys(run.ans).length; if (await confirmBox(left ? `${left} questions are not answered. Submit anyway?` : "Submit the exam?", "Submit")) submit(); };
    tick();
  };
  const tick = () => { const s = Math.max(0, Math.round((endAt - Date.now()) / 1000)); const el = $("#tm"); if (el) { el.textContent = `⏱ ${Math.floor(s / 60)}:${pad(s % 60)}`; el.classList.toggle("warn", s < 300); } if (s <= 0) { toast("Time is up! Submitting."); submit(); } };
  mockTimer = setInterval(tick, 1000);
  draw();
};
function mockResult(m) {
  if (!m) return (location.hash = "#mock");
  main().innerHTML = `<div class="topbar"><a class="back" href="#mock">‹</a><div class="ptitle">Mock exam result</div></div>
    <div class="card center result ${m.score / m.total >= 0.7 ? "ok" : "no"}"><div class="big">${m.score}/${m.total}</div><p>${m.right} right · ${m.wrong} wrong · ${m.total - m.right - m.wrong} skipped${m.neg ? ` · −${m.neg} per wrong` : ""} · time ${Math.floor(m.used / 60)} min</p></div>
    <h3>By section</h3><div class="list">${C.sections.filter((s) => m.bySec[s.id]).map((s) => { const b = m.bySec[s.id]; const pc = Math.round((b.r / b.n) * 100); return `<div class="item"><span>${esc(s.title)}</span><span class="tag ${pc >= 70 ? "ok" : "warn"}">${b.r}/${b.n}</span></div>`; }).join("")}</div>
    ${m.wrongList.length ? `<h3>Questions to review</h3>${m.wrongList.map((w) => { const q = qById(w.qid); if (!q) return ""; return `<div class="card"><div class="qtext">${esc(q.q)}</div><div class="small">${w.chosen !== undefined ? `Your answer: <span class="bad">${esc(q.o[w.chosen])}</span><br>` : "Not answered<br>"}Correct: <b class="good">${esc(q.o[q.a])}</b></div><div class="feedback">${esc(q.e)}</div><div class="simple">🙂 ${esc(q.s)}</div><div class="helprow"><a class="chip" href="#packet/${q.pid}/friend">Open the packet</a></div></div>`; }).join("")}` : ""}`;
}

// ---------- progress ----------
routes.progress = () => {
  nav("progress");
  const rc = revisedCount(); const totalRev = PACKETS.reduce((a, p) => a + (state.packets[p.id]?.revisions || 0), 0);
  const days = Object.keys(state.days).length;
  main().innerHTML = `<h1>Progress</h1>
    <div class="stats3"><div class="stat"><b>${rc}/${PACKETS.length}</b><span>packets revised</span></div><div class="stat"><b>${totalRev}</b><span>total revisions</span></div><div class="stat"><b>${days}</b><span>study days</span></div></div>
    <h3>Score by section <span class="small muted">(last 5 answers per question)</span></h3>
    <div class="list">${C.sections.map((s) => { const a = sectionAccuracy(s.id); return `<div class="item col"><div class="row between"><span>${esc(s.title)}</span><span class="tag ${a.pct === null ? "muted" : a.pct < 70 ? "warn" : "ok"}">${a.pct === null ? "not started" : a.pct + "%"}</span></div><div class="bar"><span class="${a.pct !== null && a.pct < 70 ? "w" : ""}" style="width:${a.pct || 0}%"></span></div></div>`; }).join("")}</div>
    <h3>Subnetting</h3><div class="list">${SN.TYPES.map((t) => { const s = state.subnet[t.id] || {}; return `<div class="item"><span>${t.name}</span><span class="tag ${s.mastered ? "ok" : ""}">${s.correct || 0}/${s.total || 0}${s.mastered ? " ⭐" : ""}</span></div>`; }).join("")}</div>
    <h3>Commands</h3><div class="list"><div class="item"><span>Correct</span><span class="tag">${state.cmd.correct}/${state.cmd.total}</span></div></div>
    <h3>Mock exams</h3>${state.mocks.length ? `<div class="list">${state.mocks.map((m, i) => `<a class="item" href="#mock/r${i}"><span>${new Date(m.at).toLocaleDateString("en-IN")}</span><span class="tag">${m.score}/${m.total}</span></a>`).join("")}</div>` : `<p class="muted small">No mock exam yet.</p>`}
    <h3>Last 14 days</h3><div class="days">${Array.from({ length: 14 }, (_, i) => addDays(today(), i - 13)).map((d) => `<span class="${state.days[d] ? "on" : ""}" title="${d}">${new Date(d + "T00:00:00").getDate()}</span>`).join("")}</div>`;
};

// ---------- settings ----------
let installEvt = null;
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvt = e; });
function calendarLink() {
  const [hh, mm] = state.settings.remindTime.split(":");
  const d = addDays(today(), 1).replace(/-/g, "");
  const start = `${d}T${hh}${mm}00`; const endM = (+mm + 30) % 60, endH = (+hh + (+mm + 30 >= 60 ? 1 : 0)) % 24;
  const end = `${d}T${pad(endH)}${pad(endM)}00`;
  const u = new URL("https://calendar.google.com/calendar/render");
  u.searchParams.set("action", "TEMPLATE"); u.searchParams.set("text", "CCNA revision – teach yourself one packet 📚");
  u.searchParams.set("details", "Open the app: " + location.href.split("#")[0]);
  u.searchParams.set("dates", `${start}/${end}`); u.searchParams.set("ctz", "Asia/Kolkata"); u.searchParams.set("recur", "RRULE:FREQ=DAILY");
  return u.toString();
}
routes.settings = () => {
  nav("home");
  const s = state.settings;
  const open = state.reports.filter((r) => r.status !== "fixed");
  main().innerHTML = `<div class="topbar"><a class="back" href="#home">‹</a><div class="ptitle">Settings</div></div>
    <div class="card"><h3>Account & sync</h3><p class="small">${esc(Sync.status)}</p>
      ${Sync.user ? `<button class="btn ghost" id="so">Sign out</button> <button class="btn ghost" id="sy">Sync now</button>` : `<button class="btn" id="si">Sign in with Google</button>`}</div>
    <div class="card"><h3>Install the app</h3>
      ${installEvt ? `<button class="btn" id="inst">Install on this device</button>` : `<p class="small">Phone (Chrome): ⋮ menu → <b>Add to Home screen</b> / <b>Install app</b>.<br>Laptop (Chrome/Edge): click the install icon at the right end of the address bar, or ⋮ → <b>Cast, save and share → Install</b>.</p>`}</div>
    <div class="card"><h3>Daily reminder</h3><label class="small">Time <input type="time" id="rt" value="${s.remindTime}" class="inp sm"></label>
      <a class="btn" id="cal" target="_blank" rel="noopener" href="${calendarLink()}">Add daily reminder to Google Calendar</a></div>
    <div class="card"><h3>Mock exam</h3>
      <label class="small">Time (minutes) <input type="number" min="10" max="180" id="mm" value="${s.mockMin}" class="inp sm"></label>
      <label class="small">Number of questions <input type="number" min="10" max="100" id="mc" value="${s.mockCount}" class="inp sm"></label>
      <label class="small">Negative mark per wrong answer <select id="ng" class="inp sm">${[0, 0.25, 0.33, 0.5, 1].map((v) => `<option ${v === s.neg ? "selected" : ""}>${v}</option>`).join("")}</select></label></div>
    <div class="card"><h3>Friend explanation</h3><label class="toggle"><input type="checkbox" id="tp" ${s.tips ? "checked" : ""}> Show 💡 everyday examples (not from your notes)</label></div>
    <div class="card"><h3>Reported problems (${open.length})</h3>${open.length ? open.map((r) => `<div class="small rep"><b>${esc(r.where)}</b><br>${esc(r.text)}<br><span class="muted">${new Date(r.at).toLocaleString("en-IN")} · ${r.synced ? "sent" : "waiting to send"}</span></div>`).join("") : `<p class="small muted">None.</p>`}</div>
    <p class="small muted center">Notes version ${esc(C.version)} · updated ${esc(C.updated)} · ${PACKETS.length} packets</p>`;
  const set = (k, v) => { s[k] = v; s.settingsAt = Date.now(); save(); };
  $("#rt").onchange = (e) => { set("remindTime", e.target.value || "20:00"); $("#cal").href = calendarLink(); };
  $("#mm").onchange = (e) => set("mockMin", Math.max(10, +e.target.value || 60));
  $("#mc").onchange = (e) => set("mockCount", Math.min(100, Math.max(10, +e.target.value || 50)));
  $("#ng").onchange = (e) => set("neg", +e.target.value);
  $("#tp").onchange = (e) => set("tips", e.target.checked);
  const si = $("#si"); if (si) si.onclick = () => Sync.signIn();
  const so = $("#so"); if (so) so.onclick = async () => { await Sync.signOut(); render(); };
  const sy = $("#sy"); if (sy) sy.onclick = async () => { await Sync.pull(); render(); toast(Sync.status); };
  const ib = $("#inst"); if (ib) ib.onclick = async () => { installEvt.prompt(); await installEvt.userChoice; installEvt = null; render(); };
};

// ---------------- router ----------------
function render() {
  if (!C) return;
  if (!location.hash.startsWith("#packet")) Reader.stop();
  const [name, a, b] = (location.hash.slice(1) || "home").split("/");
  (routes[name] || routes.home)(a, b);
}
window.addEventListener("hashchange", () => { render(); window.scrollTo(0, 0); });

(async function boot() {
  try { await loadContent(); } catch (e) { main().innerHTML = `<div class="card"><h2>Could not load the notes</h2><p>Check the internet and reload.</p></div>`; return; }
  render();
  Sync.init();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
})();
