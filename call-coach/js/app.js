import { OBJECTIONS, SCRIPTS, CATEGORIES } from "./library.js";
import { prepare, match, search, tail } from "./matcher.js";
import { readFileInBrowser, parseText } from "./importer.js";
import { LiveListener, speechSupported } from "./speech.js";
import { AICoach, AI_MODELS, buildSystem, parseSuggestion } from "./ai.js";
import {
  newProfile, observe, addManual, removeFact, factsOf, currentTone, motivationScore,
  bridgeFor, closeLine, summarize, mergeAIFacts, primaryMotivation, TYPE_LABELS,
} from "./profile.js";

const $ = (id) => document.getElementById(id);

// ───────────── storage ─────────────
const store = {
  get(key, fallback) {
    try { const v = localStorage.getItem("callcoach." + key); return v == null ? fallback : JSON.parse(v); }
    catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem("callcoach." + key, JSON.stringify(value)); return true; }
    catch { notify("Couldn't save on this device (storage full or private mode)."); return false; }
  },
};

const settings = Object.assign(
  { font: 1, lang: "en-US", sensitivity: 4, wakeLock: true, light: false, ai: false, apiKey: "", model: AI_MODELS[0].id, name: "", brokerage: "", area: "", callType: "circle" },
  store.get("settings", {})
);
let custom = Object.assign({ objections: [], scripts: [] }, store.get("custom", {}));

// ───────────── state ─────────────
let prepared = [];
let allScripts = [];
let finals = [];          // [{t, text, hit}]
let interim = "";
let current = null;       // {item, idx, score, at}
let pinned = false;
let callStart = 0, timerId = null;
let hitsThisCall = [];    // ordered objection ids
let scriptIdx = 0;
let wakeLock = null;
let pipWin = null;
const ai = new AICoach();
let aiSystem = null, aiTimer = null, aiDirty = false;
// Seller notes for the homeowner on the line. Saved continuously so a reload mid-call loses nothing.
let profile = Object.assign(newProfile(), store.get("currentProfile", {}));
let freshFactIds = new Set();
const saveProfile = () => store.set("currentProfile", profile);

function rebuild() {
  prepared = prepare([...OBJECTIONS, ...custom.objections]);
  allScripts = [...SCRIPTS, ...custom.scripts];
  aiSystem = null; // rebuild lazily
  fillCallTypes();
}

// Fill [Your Name] etc. from settings
function personalize(s) {
  return String(s)
    .replace(/\[Your Name\]/g, settings.name || "[Your Name]")
    .replace(/\[Brokerage\]/g, settings.brokerage || "[Brokerage]")
    .replace(/\[Area\]/g, settings.area || "[Area]");
}

function notify(msg, ms = 6000) {
  const n = $("notice");
  n.textContent = msg; n.hidden = false;
  clearTimeout(notify._t);
  if (ms) notify._t = setTimeout(() => (n.hidden = true), ms);
}

// ───────────── main card ─────────────
function show(item, { score = 0, flash = true, idx = 0 } = {}) {
  current = { item, idx, score, at: Date.now() };
  const card = $("mainCard");
  card.classList.remove("idle");
  const cat = item.categoryLabel || CATEGORIES[item.category] || (item.custom ? "My library" : "");
  $("cardTag").textContent = "Say this" + (cat ? " · " + cat : "");
  $("cardTag").className = "tag hot";
  $("cardTitle").textContent = item.title;
  renderResponse();
  $("cardTip").hidden = !item.tip;
  $("cardTip").textContent = item.tip ? "💡 " + item.tip : "";
  if (flash) { card.classList.remove("flash"); void card.offsetWidth; card.classList.add("flash"); }
  if (!hitsThisCall.includes(item.id)) hitsThisCall.push(item.id);
  if (item.id !== "close" && !profile.objections.includes(item.title)) { profile.objections.push(item.title); saveProfile(); }
}

function renderResponse() {
  if (!current) return;
  const r = current.item.responses;
  $("cardResponse").textContent = personalize(r[current.idx % r.length]);
  $("cardCount").textContent = r.length > 1 ? `${(current.idx % r.length) + 1} / ${r.length}` : "";
  renderBridge();
}

// The "tie it to their why" line under the response
function renderBridge() {
  const el = $("cardBridge");
  const b = current && current.item.id !== "close" ? bridgeFor(current.item, profile) : null;
  el.hidden = !b;
  el.textContent = b ? personalize(b) : "";
}

// 🎯 Close: a personalized appointment close from everything they've shared
function showClose() {
  const item = {
    id: "close", category: "appointment", title: "Close for the appointment",
    responses: [closeLine(profile)],
    tip: primaryMotivation(profile) ? null : "Tip: find out WHY they'd move first — the close gets much stronger.",
  };
  show(item);
  $("cardTag").textContent = "Close · built from their notes";
  pinned = true; updatePin();
}

function cycle(delta) {
  if (!current) return;
  const n = current.item.responses.length;
  current.idx = (current.idx + delta + n) % n;
  renderResponse();
}

function renderAlts(results) {
  const box = $("alts");
  box.innerHTML = "";
  for (const { item } of results) {
    if (current && item.id === current.item.id) continue;
    const b = document.createElement("button");
    b.textContent = item.title;
    b.onclick = () => { show(item); pinned = true; updatePin(); };
    box.appendChild(b);
  }
}

function updatePin() {
  $("btnPin").classList.toggle("on", pinned);
  $("btnPin").textContent = pinned ? "📌 Pinned" : "📌 Pin";
}

// ───────────── live matching ─────────────
let matchTimer = null;
function scheduleMatch() {
  clearTimeout(matchTimer);
  matchTimer = setTimeout(runMatch, 180);
}

function runMatch() {
  const opts = { limit: 4, minScore: Number(settings.sensitivity), category: categoryForCallType(settings.callType) };
  // Newest words win: try what's being said right now, then fall back to the
  // last few lines (objections often span two recognition chunks).
  const latest = interim || finals[finals.length - 1]?.text || "";
  let results = match(latest, prepared, opts);
  if (!results.length) {
    const recent = tail(finals.slice(-3).map((f) => f.text).join(" ") + " " + interim, 30);
    results = match(recent, prepared, opts);
  }
  if (!results.length) return;
  const top = results[0];
  if (pinned) { renderAlts(results); return; }
  const now = Date.now();
  const isNew = !current || current.item.id !== top.item.id;
  // Don't flip the card too fast: keep the current one ≥5s unless the new match is clearly stronger
  if (isNew && current && now - current.at < 5000 && top.score < current.score + 2) { renderAlts(results); return; }
  if (isNew) {
    show(top.item, { score: top.score });
    const last = finals[finals.length - 1];
    if (last) { last.hit = true; renderTranscript(); }
  } else {
    current.score = Math.max(current.score, top.score);
  }
  renderAlts(results);
}

function categoryForCallType(type) {
  return { expired: "expired", fsbo: "fsbo", absentee: "landlord", preforeclosure: "distress" }[type] || null;
}

// ───────────── transcript ─────────────
function fmtTime(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function renderTranscript() {
  const el = $("transcript");
  const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  el.innerHTML = "";
  for (const f of finals.slice(-60)) {
    const d = document.createElement("div");
    d.className = "line" + (f.hit ? " hit" : "");
    const t = document.createElement("time"); t.textContent = fmtTime(f.t);
    d.append(t, document.createTextNode(f.text));
    el.appendChild(d);
  }
  if (interim) {
    const d = document.createElement("div"); d.className = "line interim"; d.textContent = interim;
    el.appendChild(d);
  }
  if (atBottom) el.scrollTop = el.scrollHeight;
}

// ───────────── listening ─────────────
const listener = new LiveListener({
  lang: settings.lang,
  onInterim: (text) => { interim = text; renderTranscript(); scheduleMatch(); },
  onFinal: (text) => {
    const t = Date.now() - callStart;
    finals.push({ t, text });
    interim = "";
    const { added } = observe(profile, text, t);
    if (added.length || profile.tones.length) {
      added.forEach((f) => freshFactIds.add(f.id));
      saveProfile(); renderNotes();
      if (current) { renderBridge(); if (current.item.id === "close") $("cardResponse").textContent = personalize(closeLine(profile)); }
    }
    renderTranscript();
    runMatch();
    queueAI();
  },
  onState: (s) => {
    const btn = $("btnListen");
    if (s === "stopped" && callStart) endCall(false);
    btn.title = s;
  },
  onError: (msg) => notify(msg),
});

async function startCall() {
  if (!speechSupported()) {
    notify("This browser can't do live speech recognition. On iPhone/iPad use Safari; on a computer use Chrome or Edge. You can still use search and scripts.", 0);
    return;
  }
  finals = []; interim = ""; hitsThisCall = []; pinned = false; updatePin();
  // Seller notes are kept (you may have typed the name or loaded a callback before dialing).
  current = null; scriptIdx = 0; renderScript();
  $("mainCard").classList.add("idle");
  $("cardTag").textContent = "Listening for objections…"; $("cardTag").className = "tag";
  $("cardTitle").textContent = "Listening… objections and answers will pop up here.";
  $("cardResponse").textContent = ""; $("cardTip").hidden = true; $("cardCount").textContent = "";
  $("alts").innerHTML = ""; $("aiCard").hidden = true;
  renderTranscript();

  listener.lang = settings.lang;
  if (!listener.start()) return;
  callStart = Date.now();
  $("btnListen").setAttribute("aria-pressed", "true");
  $("btnListen").querySelector(".label").textContent = "End call";
  timerId = setInterval(() => ($("timer").textContent = fmtTime(Date.now() - callStart)), 500);
  if (settings.wakeLock && "wakeLock" in navigator) {
    try { wakeLock = await navigator.wakeLock.request("screen"); } catch {}
  }
}

function endCall(stopListener = true) {
  if (!callStart) return;
  const dur = Date.now() - callStart;
  callStart = 0; // set first: listener.stop() fires onState("stopped") synchronously
  if (stopListener) listener.stop();
  ai.cancel();
  clearInterval(timerId);
  $("btnListen").setAttribute("aria-pressed", "false");
  $("btnListen").querySelector(".label").textContent = "Start call";
  try { wakeLock && wakeLock.release(); } catch {}
  wakeLock = null;
  if (finals.length || profile.facts.length) {
    showSummary(dur);
    saveCallToHistory(dur);
  }
}

function saveCallToHistory(dur) {
  const calls = store.get("calls", []);
  calls.unshift({
    id: "c" + Date.now().toString(36), at: Date.now(), dur,
    callType: settings.callType, profile, transcript: finals.map((f) => ({ t: f.t, text: f.text })),
  });
  store.set("calls", calls.slice(0, 150));
  // fresh notes for the next homeowner
  profile = newProfile(); freshFactIds.clear(); saveProfile(); renderNotes();
}

function showSummary(dur) {
  const byId = Object.fromEntries(prepared.map((p) => [p.id, p]));
  const body = $("summaryBody");
  body.innerHTML = "";
  const p = document.createElement("p");
  p.textContent = `Duration ${fmtTime(dur)} · ${hitsThisCall.length} objection(s) detected`;
  body.appendChild(p);
  const ul = document.createElement("ul");
  for (const id of hitsThisCall) { const li = document.createElement("li"); li.textContent = byId[id]?.title || id; ul.appendChild(li); }
  body.appendChild(ul);
  const notes = summarize(profile);
  $("summaryNotes").textContent = notes;
  summaryText =
    `Call ${new Date().toLocaleString()} (${fmtTime(dur)})\n${notes}\n\nTranscript:\n` +
    finals.map((f) => `[${fmtTime(f.t)}] ${f.text}`).join("\n");
  $("summaryDlg").showModal();
}
let summaryText = "";

// ───────────── AI coach ─────────────
function queueAI() {
  if (!settings.ai || !settings.apiKey) return;
  aiDirty = true;
  clearTimeout(aiTimer);
  aiTimer = setTimeout(runAI, 600);
}

async function runAI() {
  if (!aiDirty || !callStart) return;
  aiDirty = false;
  const card = $("aiCard");
  card.hidden = false;
  $("aiStatus").textContent = "thinking…";
  if (!aiSystem) aiSystem = buildSystem([...OBJECTIONS, ...custom.objections], allScripts);
  const transcript = finals.slice(-30).map((f) => f.text).join("\n").slice(-3000);
  const script = allScripts.find((s) => s.id === settings.callType);
  try {
    const text = await ai.suggest(
      { apiKey: settings.apiKey, model: settings.model, system: aiSystem, transcript, context: script ? script.title : "", notes: summarize(profile) },
      (partial) => renderAI(partial)
    );
    if (text) {
      renderAI(text); $("aiStatus").textContent = "";
      const s = parseSuggestion(text);
      const added = mergeAIFacts(profile, s.facts, Date.now() - callStart);
      if (s.tone) profile.aiTone = s.tone;
      if (added.length || s.tone) { added.forEach((f) => freshFactIds.add(f.id)); saveProfile(); renderNotes(); renderBridge(); }
    }
  } catch (err) {
    $("aiStatus").textContent = "";
    const msg = err?.status === 401 ? "AI: API key was rejected — check it in Settings." :
      err?.status === 429 ? "AI: rate limited, will retry on the next line." :
      `AI unavailable: ${err?.message || err}`;
    notify(msg);
  }
}

function renderAI(text) {
  const s = parseSuggestion(text);
  $("aiHeard").textContent = s.heard ? "Heard: " + s.heard : "";
  $("aiSay").textContent = personalize(s.say || "");
  $("aiNext").textContent = s.next ? "→ " + s.next : "";
}

// ───────────── scripts ─────────────
function fillCallTypes() {
  const sel = $("callType");
  sel.innerHTML = "";
  for (const s of allScripts) {
    const o = document.createElement("option");
    o.value = s.id; o.textContent = s.title + (s.custom ? " ★" : "");
    sel.appendChild(o);
  }
  if (!allScripts.some((s) => s.id === settings.callType)) settings.callType = allScripts[0]?.id;
  sel.value = settings.callType;
  renderScript();
}

function renderScript() {
  const s = allScripts.find((x) => x.id === settings.callType);
  if (!s) return;
  scriptIdx = Math.max(0, Math.min(scriptIdx, s.steps.length - 1));
  $("scriptTitle").textContent = s.title;
  $("scriptStep").textContent = personalize(s.steps[scriptIdx]);
  $("scriptPos").textContent = `Step ${scriptIdx + 1} of ${s.steps.length}`;
}

// ───────────── search ─────────────
function runSearch() {
  const q = $("searchInput").value;
  const box = $("searchResults");
  box.innerHTML = "";
  if (!q.trim()) return;
  for (const { item } of search(q, prepared, 8)) {
    const b = document.createElement("button");
    b.textContent = item.title;
    b.onclick = () => { show(item); pinned = true; updatePin(); $("searchInput").value = ""; box.innerHTML = ""; };
    box.appendChild(b);
  }
}

// ───────────── library dialog ─────────────
function renderLibrary() {
  const f = $("libFilter").value.trim();
  const list = $("libList");
  list.innerHTML = "";
  const items = f ? search(f, prepared, 500).map((r) => r.item) : prepared;
  const mine = items.filter((i) => i.custom), builtIn = items.filter((i) => !i.custom);
  const section = (label, arr) => {
    if (!arr.length) return;
    const h = document.createElement("div"); h.className = "lib-section"; h.textContent = `${label} (${arr.length})`;
    list.appendChild(h);
    for (const o of arr.slice(0, 300)) {
      const d = document.createElement("div"); d.className = "lib-item";
      const h4 = document.createElement("h4"); h4.textContent = o.title;
      const meta = document.createElement("div"); meta.className = "meta";
      meta.textContent = (o.categoryLabel || CATEGORIES[o.category] || "Mine") + (o.source ? " · " + o.source : "");
      const ul = document.createElement("ul");
      for (const r of o.responses) { const li = document.createElement("li"); li.textContent = r; ul.appendChild(li); }
      d.append(h4, meta, ul);
      if (o.custom) {
        const del = document.createElement("button"); del.className = "link danger"; del.textContent = "delete";
        del.onclick = () => { custom.objections = custom.objections.filter((x) => x.id !== o.id); saveCustom(); renderLibrary(); };
        meta.append(" · ", del);
      }
      d.onclick = (e) => { if (e.target.tagName !== "BUTTON") { show(o); pinned = true; updatePin(); $("libraryDlg").close(); } };
      list.appendChild(d);
    }
  };
  section("My library", mine);
  section("Built-in", builtIn);
  if (custom.scripts.length) {
    const h = document.createElement("div"); h.className = "lib-section"; h.textContent = `My scripts (${custom.scripts.length})`;
    list.appendChild(h);
    for (const s of custom.scripts) {
      const d = document.createElement("div"); d.className = "lib-item";
      const h4 = document.createElement("h4"); h4.textContent = s.title;
      const meta = document.createElement("div"); meta.className = "meta"; meta.textContent = `${s.steps.length} lines`;
      const del = document.createElement("button"); del.className = "link danger"; del.textContent = "delete";
      del.onclick = () => { custom.scripts = custom.scripts.filter((x) => x.id !== s.id); saveCustom(); renderLibrary(); };
      meta.append(" · ", del);
      d.append(h4, meta);
      list.appendChild(d);
    }
  }
}

function saveCustom() { store.set("custom", custom); rebuild(); }

function mergeImport(result) {
  // de-duplicate by title
  const seen = new Set(custom.objections.map((o) => o.title.toLowerCase()));
  let added = 0;
  for (const o of result.objections) {
    if (seen.has(o.title.toLowerCase())) continue;
    seen.add(o.title.toLowerCase()); custom.objections.push(o); added++;
  }
  const seenS = new Set(custom.scripts.map((s) => s.title.toLowerCase()));
  let addedS = 0;
  for (const s of result.scripts) {
    if (seenS.has(s.title.toLowerCase())) continue;
    seenS.add(s.title.toLowerCase()); custom.scripts.push(s); addedS++;
  }
  saveCustom();
  return { added, addedS };
}

async function importFiles(files) {
  const out = $("importResult");
  let total = { added: 0, addedS: 0 }, errors = [];
  for (const file of files) {
    try {
      const r = mergeImport(await readFileInBrowser(file));
      total.added += r.added; total.addedS += r.addedS;
    } catch (e) { errors.push(e.message || String(e)); }
  }
  out.textContent = `Imported ${total.added} objection(s) and ${total.addedS} script(s).` + (errors.length ? " Problems: " + errors.join(" | ") : "");
  renderLibrary();
}

function exportLibrary() {
  const blob = new Blob([JSON.stringify({ type: "call-coach-library", exported: new Date().toISOString(), ...custom }, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = "call-coach-my-library.json"; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ───────────── settings dialog ─────────────
function applySettings() {
  document.documentElement.style.setProperty("--scale", settings.font);
  document.documentElement.dataset.theme = settings.light ? "light" : "dark";
  store.set("settings", settings);
}

function bindSettings() {
  const modelSel = $("setModel");
  for (const m of AI_MODELS) { const o = document.createElement("option"); o.value = m.id; o.textContent = m.label; modelSel.appendChild(o); }
  const map = [
    ["setFont", "font", "value", Number], ["setLang", "lang", "value", String], ["setSensitivity", "sensitivity", "value", Number],
    ["setWakeLock", "wakeLock", "checked", Boolean], ["setTheme", "light", "checked", Boolean], ["setAI", "ai", "checked", Boolean],
    ["setKey", "apiKey", "value", (v) => v.trim()], ["setModel", "model", "value", String],
    ["setName", "name", "value", String], ["setBrokerage", "brokerage", "value", String], ["setArea", "area", "value", String],
  ];
  for (const [id, key, prop, cast] of map) {
    const el = $(id);
    el[prop] = settings[key];
    el.addEventListener(el.type === "range" ? "input" : "change", () => {
      settings[key] = cast(el[prop]);
      applySettings();
      if (key === "ai" && !settings.ai) $("aiCard").hidden = true;
      renderResponse(); renderScript();
    });
  }
}

// ───────────── seller notes panel ─────────────
function renderNotes() {
  $("cName").value = profile.contact.name || "";
  $("cPhone").value = profile.contact.phone || "";
  $("cAddr").value = profile.contact.address || "";
  const score = motivationScore(profile);
  $("motScore").textContent = `${score}/10`;
  $("motBar").style.width = score * 10 + "%";
  const tone = currentTone(profile);
  const chip = $("toneChip");
  const toneText = profile.aiTone || (tone && tone.label);
  chip.hidden = !toneText;
  chip.textContent = toneText ? `${tone ? tone.emoji + " " : ""}${toneText}` : "";
  chip.title = "Tone, judged from their words";

  const list = $("notesList");
  list.innerHTML = "";
  if (!profile.facts.length) {
    const p = document.createElement("p"); p.className = "muted small";
    p.textContent = "As they talk, their reason for selling, timeline, family, wants and details show up here — and get used in your responses and close.";
    list.appendChild(p);
  }
  for (const [type, label] of Object.entries(TYPE_LABELS)) {
    const fs = factsOf(profile, type);
    if (!fs.length) continue;
    const g = document.createElement("div"); g.className = "notes-group";
    const b = document.createElement("b"); b.textContent = label; g.appendChild(b);
    for (const f of fs) {
      const c = document.createElement("span");
      c.className = "chip " + type + (freshFactIds.has(f.id) ? " new" : "");
      c.title = f.quote ? `"${f.quote}"` : "";
      c.append(document.createTextNode(f.value));
      if (f.source === "ai") { const a = document.createElement("span"); a.className = "ai"; a.textContent = "AI"; c.appendChild(a); }
      const x = document.createElement("button"); x.type = "button"; x.textContent = "✕"; x.title = "Remove";
      x.onclick = () => { removeFact(profile, f.id); saveProfile(); renderNotes(); renderBridge(); };
      c.appendChild(x);
      g.appendChild(c);
    }
    list.appendChild(g);
  }
  freshFactIds.clear();
}

function bindNotes() {
  const sel = $("noteType");
  for (const [type, label] of Object.entries(TYPE_LABELS)) {
    const o = document.createElement("option"); o.value = type; o.textContent = label; sel.appendChild(o);
  }
  sel.value = "note";
  for (const [id, key] of [["cName", "name"], ["cPhone", "phone"], ["cAddr", "address"]]) {
    $(id).addEventListener("input", (e) => { profile.contact[key] = e.target.value; saveProfile(); if (current) renderResponse(); });
  }
  $("noteForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const v = $("noteInput").value.trim();
    if (!v) return;
    addManual(profile, sel.value, v);
    $("noteInput").value = "";
    saveProfile(); renderNotes(); renderBridge();
  });
  $("btnNewLead").onclick = () => {
    if (profile.facts.length && !confirm("Clear the current notes and start a new lead? (Finished calls are already saved in 🗂 Past calls.)")) return;
    profile = newProfile(); saveProfile(); renderNotes(); renderBridge();
  };
}

// ───────────── past calls ─────────────
function renderHistory() {
  const q = $("historyFilter").value.trim().toLowerCase();
  const list = $("historyList");
  list.innerHTML = "";
  const calls = store.get("calls", []);
  const shown = calls.filter((c) => !q || (summarize(c.profile) + " " + c.transcript.map((x) => x.text).join(" ")).toLowerCase().includes(q));
  if (!shown.length) { const p = document.createElement("p"); p.className = "muted"; p.textContent = calls.length ? "No matches." : "No saved calls yet. Calls are saved here when you tap End call."; list.appendChild(p); }
  for (const c of shown.slice(0, 100)) {
    const d = document.createElement("div"); d.className = "lib-item";
    const h = document.createElement("h4");
    const pm = primaryMotivation(c.profile);
    h.textContent = (c.profile.contact.name || c.profile.contact.phone || "Unnamed homeowner") + (pm ? ` — ${pm.label}` : "");
    const meta = document.createElement("div"); meta.className = "meta";
    meta.textContent = `${new Date(c.at).toLocaleString()} · ${fmtTime(c.dur)} · motivation ${motivationScore(c.profile)}/10`;
    const pre = document.createElement("pre"); pre.className = "notes-pre"; pre.textContent = summarize(c.profile); pre.hidden = true;
    const actions = document.createElement("div"); actions.className = "card-actions";
    const mk = (label, fn, cls = "ghost") => { const b = document.createElement("button"); b.type = "button"; b.className = cls; b.textContent = label; b.onclick = fn; actions.appendChild(b); };
    mk("Notes", () => (pre.hidden = !pre.hidden));
    mk("Use for callback", () => {
      profile = JSON.parse(JSON.stringify(c.profile));
      profile.tones = []; profile.objections = profile.objections || [];
      saveProfile(); renderNotes(); renderBridge();
      $("historyDlg").close();
      notify(`Loaded notes for ${c.profile.contact.name || "this homeowner"} — the coach will use them on this call.`);
    });
    mk("Copy", async () => {
      const txt = `Call ${new Date(c.at).toLocaleString()}\n${summarize(c.profile)}\n\nTranscript:\n` + c.transcript.map((f) => `[${fmtTime(f.t)}] ${f.text}`).join("\n");
      try { await navigator.clipboard.writeText(txt); notify("Copied."); } catch { notify("Couldn't copy on this device."); }
    });
    mk("Delete", () => {
      if (!confirm("Delete this call's notes?")) return;
      store.set("calls", store.get("calls", []).filter((x) => x.id !== c.id)); renderHistory();
    }, "ghost danger");
    d.append(h, meta, actions, pre);
    list.appendChild(d);
  }
}

// ───────────── always-on-top pop-out (desktop Chrome/Edge) ─────────────
async function popOut() {
  if (pipWin) { pipWin.close(); return; }
  const main = $("coach");
  const placeholder = document.createElement("div");
  main.replaceWith(placeholder);
  pipWin = await window.documentPictureInPicture.requestWindow({ width: 440, height: 620 });
  for (const sheet of document.styleSheets) {
    try {
      const style = pipWin.document.createElement("style");
      style.textContent = [...sheet.cssRules].map((r) => r.cssText).join("\n");
      pipWin.document.head.appendChild(style);
    } catch {}
  }
  pipWin.document.documentElement.dataset.theme = document.documentElement.dataset.theme;
  pipWin.document.documentElement.style.setProperty("--scale", settings.font);
  pipWin.document.body.classList.add("pip");
  pipWin.document.body.appendChild(main);
  pipWin.addEventListener("pagehide", () => { placeholder.replaceWith(main); pipWin = null; });
}

// ───────────── wire up ─────────────
function init() {
  applySettings();
  rebuild();
  bindSettings();

  $("btnListen").onclick = () => (callStart ? endCall() : startCall());
  $("btnPrevResp").onclick = () => cycle(-1);
  $("btnNextResp").onclick = () => cycle(1);
  $("btnPin").onclick = () => { pinned = !pinned; updatePin(); };
  $("btnClose").onclick = showClose;
  $("btnHistory").onclick = () => { renderHistory(); $("historyDlg").showModal(); };
  $("historyFilter").addEventListener("input", renderHistory);
  bindNotes();
  renderNotes();
  $("btnScriptPrev").onclick = () => { scriptIdx--; renderScript(); };
  $("btnScriptNext").onclick = () => { scriptIdx++; renderScript(); };
  $("callType").onchange = (e) => { settings.callType = e.target.value; scriptIdx = 0; store.set("settings", settings); renderScript(); };
  $("btnClearTranscript").onclick = () => { finals = []; interim = ""; renderTranscript(); };
  $("searchInput").addEventListener("input", runSearch);
  $("btnSettings").onclick = () => $("settingsDlg").showModal();
  $("btnLibrary").onclick = () => { renderLibrary(); $("libraryDlg").showModal(); };
  $("libFilter").addEventListener("input", renderLibrary);
  $("fileInput").addEventListener("change", (e) => { importFiles([...e.target.files]); e.target.value = ""; });
  $("btnPasteImport").onclick = () => {
    const r = mergeImport(parseText($("pasteText").value, "pasted text"));
    $("importResult").textContent = `Imported ${r.added} objection(s) and ${r.addedS} script(s).`;
    $("pasteText").value = ""; renderLibrary();
  };
  $("btnExport").onclick = exportLibrary;
  $("btnClearMine").onclick = () => {
    if (confirm("Delete all imported objections and scripts from this device?")) { custom = { objections: [], scripts: [] }; saveCustom(); renderLibrary(); }
  };
  $("btnCopyNotes").onclick = async () => {
    try { await navigator.clipboard.writeText(summaryText); $("btnCopyNotes").textContent = "Copied ✓"; }
    catch { notify("Couldn't copy — select the text manually."); }
    setTimeout(() => ($("btnCopyNotes").textContent = "Copy notes"), 2000);
  };

  if ("documentPictureInPicture" in window) { $("btnPip").hidden = false; $("btnPip").onclick = popOut; }

  // keyboard shortcuts (desktop / iPad keyboard)
  document.addEventListener("keydown", (e) => {
    if (e.target.matches("input, textarea, select") || document.querySelector("dialog[open]")) return;
    if (e.key === " ") { e.preventDefault(); callStart ? endCall() : startCall(); }
    else if (e.key === "ArrowRight") cycle(1);
    else if (e.key === "ArrowLeft") cycle(-1);
    else if (e.key === "ArrowDown") { scriptIdx++; renderScript(); }
    else if (e.key === "ArrowUp") { scriptIdx--; renderScript(); }
    else if (e.key.toLowerCase() === "p") { pinned = !pinned; updatePin(); }
    else if (e.key.toLowerCase() === "c") showClose();
    else if (e.key === "/") { e.preventDefault(); $("searchInput").focus(); }
  });

  if (!speechSupported()) notify("Live listening isn't supported in this browser. Use Safari (iPhone/iPad) or Chrome/Edge (computer). Search & scripts still work.", 0);
  if (location.protocol === "file:") notify("Open this through a web address (https:// or localhost) — microphone access is blocked for local files. See README.", 0);

  if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => {});
}

init();
