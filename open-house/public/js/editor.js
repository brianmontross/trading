// Listing editor: details & AI research → video → rooms & script → voice-over
// studio → door photo & publish → social share kit.
import { $, $$, esc, api, toast, money, uploadMedia, telHref } from "./common.js";
import { TourPlayer, fmtTime, wordBudget, wordCount, pickMime, applyVideoAudio } from "./player.js";

const COLORS = ["#c9a14a", "#2f6db5", "#1f8a5b", "#9b4dca", "#d2683a", "#2a9d9b", "#b8457a", "#5a6b8c"];
let L = null;          // the listing being edited
let ctx = null;        // { app, state }
let saveTimer = null;
let micStream = null;
let preview = null;    // TourPlayer used for previews
let recording = null;  // current studio recording session

export async function renderEditor(app, id, state) {
  cleanup();
  ctx = { app, state };
  const { listing } = await api(`/api/listings/${id}`);
  L = listing;
  app.innerHTML = `
    <div class="page-head">
      <div><a href="#/listings" class="muted" style="text-decoration:none">← All open houses</a><h1 id="ed-title">${esc(L.address)}</h1></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <a class="btn ghost" href="/h/${esc(L.slug)}" target="_blank" rel="noopener">Preview as visitor ↗</a>
        <span class="pill ${L.status === "published" ? "ok" : "warn"}" id="ed-status" style="align-self:center">${L.status === "published" ? "Live" : "Draft"}</span>
      </div>
    </div>
    <div class="editor">
      <nav class="steps" id="steps">
        <a href="#" data-sec="sec-details"><span class="n">1</span>Home details</a>
        <a href="#" data-sec="sec-video"><span class="n">2</span>Walkthrough video</a>
        <a href="#" data-sec="sec-rooms"><span class="n">3</span>Rooms &amp; script</a>
        <a href="#" data-sec="sec-studio"><span class="n">4</span>Record voice-over</a>
        <a href="#" data-sec="sec-door"><span class="n">5</span>Door photo &amp; publish</a>
        <a href="#" data-sec="sec-share"><span class="n">6</span>Share on social</a>
      </nav>
      <div>
        <section class="card section" id="sec-details"></section>
        <section class="card section" id="sec-video"></section>
        <section class="card section" id="sec-rooms"></section>
        <section class="card section" id="sec-studio"></section>
        <section class="card section" id="sec-door"></section>
        <section class="card section" id="sec-share"></section>
        <div style="display:flex;justify-content:flex-end"><button class="btn danger small" id="ed-delete">Delete this open house</button></div>
      </div>
    </div>`;
  $$("#steps a").forEach((a) => (a.onclick = (e) => { e.preventDefault(); $("#" + a.dataset.sec).scrollIntoView({ behavior: "smooth", block: "start" }); }));
  $("#ed-delete").onclick = async () => {
    if (!confirm("Delete this open house? Visitors and offers stay in your lists.")) return;
    await api(`/api/listings/${L.id}`, { method: "DELETE" });
    location.hash = "#/listings";
  };
  renderDetails();
  renderVideo();
  renderRooms();
  renderStudio();
  renderDoor();
  renderShare();
  updateSteps();
  const jump = location.hash.split("/")[3];
  if (jump) setTimeout(() => $("#sec-" + jump)?.scrollIntoView({ block: "start" }), 50);
  window.addEventListener("hashchange", cleanup, { once: true });
}

function cleanup() {
  clearTimeout(saveTimer);
  preview?.destroy();
  preview = null;
  if (recording) recording.cancel();
  micStream?.getTracks().forEach((t) => t.stop());
  micStream = null;
}

async function save(patch, quiet = false) {
  try {
    const { listing } = await api(`/api/listings/${L.id}`, { method: "PUT", body: patch });
    L = listing;
    if (!quiet) toast("Saved");
    updateSteps();
    return L;
  } catch (e) {
    toast(e.message, true);
    throw e;
  }
}

function updateSteps() {
  const done = {
    "sec-details": !!(L.price || L.research || L.description),
    "sec-video": !!L.video,
    "sec-rooms": (L.segments || []).some((s) => s.script),
    "sec-studio": (L.segments || []).length > 0 && L.segments.every((s) => s.audio),
    "sec-door": L.status === "published",
    "sec-share": !!L.shareCard,
  };
  $$("#steps a").forEach((a) => a.classList.toggle("done", !!done[a.dataset.sec]));
  const st = $("#ed-status");
  if (st) { st.textContent = L.status === "published" ? "Live" : "Draft"; st.className = `pill ${L.status === "published" ? "ok" : "warn"}`; }
}

function busy(btn, text) {
  const old = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = text;
  return () => { btn.disabled = false; btn.innerHTML = old; };
}

// ================================================================ 1. details

function renderDetails() {
  const r = L.research;
  const el = $("#sec-details");
  const f = (k, label, ph = "") => `<div class="field"><label for="d-${k}">${label}</label><input id="d-${k}" type="text" data-k="${k}" value="${esc(L[k] || "")}" placeholder="${ph}"></div>`;
  el.innerHTML = `
    <h2>1 · Home details</h2>
    <p class="lead">Enter the address and MLS number, paste the MLS sheet if you have it, then let the AI pull everything together — features by room, sale history and the neighborhood. Always double-check before publishing.</p>
    <div class="row">${f("address", "Address")}${f("mls", "MLS #")}${f("price", "List price", "$799,000")}</div>
    <div class="row">${f("beds", "Beds")}${f("baths", "Baths")}${f("sqft", "Sq ft")}${f("yearBuilt", "Year built")}${f("lot", "Lot size")}</div>
    ${f("headline", "Headline on the welcome screen <span class='hint'>(optional)</span>", "Welcome to our virtual open house")}
    <div class="field"><label for="d-description">Description</label><textarea id="d-description" data-k="description" rows="4">${esc(L.description || "")}</textarea></div>
    <div class="field"><label for="d-pasted">Paste the MLS listing sheet <span class="hint">(optional — copy the full listing text from your MLS; the AI reads it first)</span></label><textarea id="d-pasted" rows="4" placeholder="Paste remarks, room dimensions, features, taxes…">${esc(L.mlsPasted || "")}</textarea></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
      <button class="btn" id="d-save">Save details</button>
      <button class="btn gold" id="d-research" ${ctx.state.setup.ai ? "" : "disabled title='Set ANTHROPIC_API_KEY on the server'"}>✨ Pull listing info &amp; history</button>
      ${ctx.state.setup.mls ? `<span class="pill ok">MLS feed connected</span>` : `<span class="hint">Uses your pasted MLS sheet + public web sources.</span>`}
    </div>
    ${r ? `
      <div class="research">
        <div class="card"><div class="tagline">Summary</div><p style="margin:6px 0 0">${esc(r.summary)}</p>
          <ul>${Object.entries(r.facts || {}).filter(([, v]) => v).map(([k, v]) => `<li><b>${esc(k)}:</b> ${esc(v)}</li>`).join("")}</ul></div>
        <div class="card"><div class="tagline">Features by room</div><ul id="d-hl">${(r.highlights || []).map((h, i) => `<li><span class="area">${esc(h.area)}:</span> ${esc(h.detail)} <a href="#" data-del-hl="${i}" title="Remove" style="text-decoration:none">✕</a></li>`).join("")}</ul>
          <form id="d-add-hl" style="display:flex;gap:6px;margin-top:8px"><input type="text" placeholder="Room" style="max-width:110px" required><input type="text" placeholder="Add a feature" required><button class="btn small">Add</button></form></div>
        <div class="card"><div class="tagline">History</div><ul>${(r.history || []).map((h) => `<li>${esc(h)}</li>`).join("") || "<li class='muted'>Nothing found</li>"}</ul></div>
        <div class="card"><div class="tagline">Neighborhood</div><ul>${(r.neighborhood || []).map((h) => `<li>${esc(h)}</li>`).join("") || "<li class='muted'>Nothing found</li>"}</ul>
          ${(r.sources || []).length ? `<div class="tagline" style="margin-top:10px">Sources</div><ul>${r.sources.map((s) => `<li style="word-break:break-all">${/^https?:\/\//.test(s) ? `<a href="${esc(s)}" target="_blank" rel="noopener">${esc(s)}</a>` : esc(s)}</li>`).join("")}</ul>` : ""}
          ${r.webResearch === false ? `<p class="hint">Web research wasn't available; facts came from the MLS sheet only.</p>` : ""}</div>
      </div>` : ""}`;

  const collect = () => Object.fromEntries($$("[data-k]", el).map((i) => [i.dataset.k, i.value]));
  $("#d-save").onclick = async () => { await save({ ...collect(), mlsPasted: $("#d-pasted").value }); $("#ed-title").textContent = L.address; };
  $("#d-research").onclick = async (e) => {
    const done = busy(e.target, "Researching… (about a minute)");
    try {
      await save(collect(), true);
      const { listing } = await api(`/api/listings/${L.id}/research`, { method: "POST", body: { pasted: $("#d-pasted").value } });
      L = listing;
      renderDetails();
      updateSteps();
      toast("Listing info pulled in — review it below.");
    } catch (err) { toast(err.message, true); done(); }
  };
  $$("[data-del-hl]", el).forEach((a) => (a.onclick = async (e) => {
    e.preventDefault();
    const research = { ...L.research, highlights: L.research.highlights.filter((_, i) => i !== Number(a.dataset.delHl)) };
    await save({ research }, true);
    renderDetails();
  }));
  $("#d-add-hl")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const [area, detail] = $$("input", e.target).map((i) => i.value.trim());
    const research = { ...L.research, highlights: [...(L.research.highlights || []), { area, detail }] };
    await save({ research }, true);
    renderDetails();
  });
}

// ================================================================ 2. video

function renderVideo() {
  const el = $("#sec-video");
  el.innerHTML = `
    <h2>2 · Walkthrough video</h2>
    <p class="lead">Upload your walkthrough — start outside, walk in the front door and move through the home the way you would at a real open house. Keep the camera steady and pause a few seconds in each room. MP4 (H.264) works best on every device.</p>
    ${L.video ? `<div class="video-box"><video id="v-prev" src="${esc(L.video)}" controls playsinline preload="metadata"></video></div>` : ""}
    <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-top:12px">
      <label class="btn ${L.video ? "ghost" : "gold"} file-btn">${L.video ? "Replace video" : "Upload walkthrough video"}<input type="file" accept="video/*" id="v-file"></label>
      <div style="flex:1;min-width:200px" id="v-progress" hidden><div class="progress"><div></div></div><span class="hint" id="v-ptext"></span></div>
      ${L.video ? `<label style="margin:0">Video's own sound:
        <select id="v-audio" style="width:auto;display:inline-block;margin-left:6px">
          <option value="mute" ${L.videoAudio === "mute" ? "selected" : ""}>Muted (just your voice-over)</option>
          <option value="low" ${L.videoAudio === "low" ? "selected" : ""}>Low in the background</option>
          <option value="full" ${L.videoAudio === "full" ? "selected" : ""}>Full volume</option>
        </select></label>` : ""}
    </div>
    ${L.duration ? `<p class="hint">Length: ${fmtTime(L.duration)}</p>` : ""}`;

  $("#v-file").onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (L.segments?.length && !confirm("Replacing the video clears the rooms you've laid out. Continue?")) return;
    $("#v-progress").hidden = false;
    try {
      const duration = await probeDuration(file);
      const url = await uploadMedia("video", file, (p) => {
        $("#v-progress .progress > div").style.width = `${p * 100}%`;
        $("#v-ptext").textContent = `Uploading ${Math.round(p * 100)}% of ${(file.size / 1024 ** 2).toFixed(0)} MB`;
      });
      await save({ video: url, duration, segments: [] });
      renderVideo(); renderRooms(); renderStudio(); renderDoor();
    } catch (err) {
      toast(err.message, true);
      $("#v-progress").hidden = true;
    }
  };
  $("#v-audio")?.addEventListener("change", (e) => save({ videoAudio: e.target.value }));
  const v = $("#v-prev");
  v?.addEventListener("loadedmetadata", () => {
    if (v.duration && Math.abs(v.duration - (L.duration || 0)) > 0.3) save({ duration: v.duration }, true);
  });
}

function probeDuration(file) {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    v.preload = "metadata";
    v.onloadedmetadata = () => { resolve(Number.isFinite(v.duration) ? v.duration : 0); URL.revokeObjectURL(v.src); };
    v.onerror = () => resolve(0);
    v.src = URL.createObjectURL(file);
  });
}

// ================================================================ 3. rooms & script

function segsWithEnds(segs, duration) {
  const s = segs.slice().sort((a, b) => a.start - b.start);
  if (s.length) s[0] = { ...s[0], start: 0 };
  return s.map((x, i) => ({ ...x, end: i + 1 < s.length ? s[i + 1].start : duration || x.end }));
}

function renderRooms() {
  const el = $("#sec-rooms");
  if (!L.video) {
    el.innerHTML = `<h2>3 · Rooms &amp; script</h2><p class="muted">Upload the walkthrough video first.</p>`;
    return;
  }
  const segs = segsWithEnds(L.segments || [], L.duration);
  el.innerHTML = `
    <h2>3 · Rooms &amp; script</h2>
    <p class="lead">The AI watches your video, marks where each room starts, places each detail and bit of history in the right room, and writes what you'll say — sized to how long the camera stays in each room.</p>
    <div class="video-box"><video id="r-video" src="${esc(L.video)}" controls playsinline preload="auto"></video></div>
    <div class="timeline" id="r-timeline" title="Click to jump">${timelineHtml(segs)}</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:10px">
      <button class="btn gold" id="r-analyze" ${ctx.state.setup.ai ? "" : "disabled"}>✨ ${segs.length ? "Re-detect rooms & rewrite script" : "Detect rooms & write script"}</button>
      <button class="btn ghost" id="r-add">＋ Add room at current time</button>
      ${segs.length ? `<button class="btn ghost" id="r-rewrite" ${ctx.state.setup.ai ? "" : "disabled"}>✨ Rewrite all scripts…</button>` : ""}
      <span class="hint" id="r-status"></span>
    </div>
    ${!L.research && ctx.state.setup.ai ? `<p class="hint">Tip: run “Pull listing info” in step 1 first so the script includes the home's facts and history.</p>` : ""}
    <div class="rooms" id="r-list">
      ${segs.map((s, i) => roomCard(s, i)).join("") || `<p class="muted">No rooms yet. Click <b>Detect rooms &amp; write script</b>, or play the video and add rooms by hand.</p>`}
    </div>`;

  const video = $("#r-video");
  video.addEventListener("timeupdate", () => { const head = $("#r-head"); if (head) head.style.left = `${(video.currentTime / (L.duration || video.duration || 1)) * 100}%`; });
  $("#r-timeline").onclick = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    video.currentTime = ((e.clientX - r.left) / r.width) * (L.duration || video.duration);
  };

  $("#r-analyze").onclick = analyzeVideo;
  $("#r-add").onclick = () => {
    const t = Math.round(video.currentTime * 10) / 10;
    const segments = [...currentRooms().filter((s) => Math.abs(s.start - t) > 0.4), { id: rid(), room: "New room", start: t, end: t, details: [], script: "" }];
    persistRooms(segsWithEnds(segments, L.duration), true);
  };
  $("#r-rewrite")?.addEventListener("click", async (e) => {
    const instruction = prompt("Anything to change? (e.g. “more upbeat”, “mention the new roof”, “shorter”) — or leave blank", "");
    if (instruction === null) return;
    const done = busy(e.target, "Rewriting…");
    try {
      const { listing } = await api(`/api/listings/${L.id}/scripts`, { method: "POST", body: { instruction } });
      L = listing; renderRooms(); renderStudio(); toast("Scripts rewritten");
    } catch (err) { toast(err.message, true); done(); }
  });

  $$(".room", el).forEach((card) => {
    const id = card.dataset.id;
    const onEdit = () => { updateBudget(card); queueRoomSave(); };
    $$("input, textarea", card).forEach((i) => i.addEventListener("input", onEdit));
    $(".r-start", card).addEventListener("change", () => { flushRoomSave(true); });
    $(".r-room", card).addEventListener("change", () => flushRoomSave(false));
    $(".set-start", card).onclick = () => { $(".r-start", card).value = video.currentTime.toFixed(1); flushRoomSave(true); };
    $(".play-room", card).onclick = () => {
      const s = segsWithEnds(L.segments, L.duration).find((x) => x.id === id);
      video.currentTime = s.start;
      video.play();
      const stop = () => { if (video.currentTime >= s.end) { video.pause(); video.removeEventListener("timeupdate", stop); } };
      video.addEventListener("timeupdate", stop);
    };
    $(".del-room", card).onclick = () => {
      if (!confirm("Remove this room? Its time is merged into the room before it.")) return;
      persistRooms(segsWithEnds(currentRooms().filter((s) => s.id !== id), L.duration), true);
    };
    $(".rewrite-room", card).onclick = async (e) => {
      const instruction = prompt("How should this part change? (or leave blank for a fresh take)", "");
      if (instruction === null) return;
      await flushRoomSave(false);
      const done = busy(e.target, "Writing…");
      try {
        const { listing } = await api(`/api/listings/${L.id}/scripts`, { method: "POST", body: { instruction, segmentId: id } });
        L = listing; renderRooms(); renderStudio();
      } catch (err) { toast(err.message, true); done(); }
    };
  });
}

const rid = () => Math.random().toString(36).slice(2, 10);

function timelineHtml(segs) {
  return segs.map((s, i) => `<div class="seg" style="width:${((s.end - s.start) / (L.duration || 1)) * 100}%;background:${COLORS[i % COLORS.length]}">${esc(s.room)}</div>`).join("") + `<div class="head" id="r-head"></div>`;
}

/** Rooms as currently shown (includes typing that hasn't been saved yet). */
function currentRooms() {
  return $("#r-list .room") ? collectRooms() : L.segments || [];
}

function roomCard(s, i) {
  const secs = Math.max(0, s.end - s.start);
  return `
    <div class="card room" data-id="${esc(s.id)}" style="border-left-color:${COLORS[i % COLORS.length]}">
      <div class="room-head">
        <input type="text" class="r-room room-name" value="${esc(s.room)}" aria-label="Room name">
        <span class="time">starts at <input type="number" step="0.1" min="0" class="r-start" value="${s.start.toFixed(1)}" aria-label="Start time in seconds">s</span>
        <button class="btn small ghost set-start" title="Use the video's current time">⏱ Use current time</button>
        <span class="muted" style="font-size:13px">ends ${fmtTime(s.end)} · ${secs.toFixed(0)} s</span>
        <span style="flex:1"></span>
        ${s.audio ? (s.stale ? `<span class="pill warn">Script changed — re-record</span>` : `<span class="pill ok">🎙 Recorded</span>`) : ""}
      </div>
      <div class="grid2">
        <div><label>On-screen details <span class="hint">(one per line)</span></label><textarea class="r-details" rows="5">${esc((s.details || []).join("\n"))}</textarea></div>
        <div><label>Your script <span class="budget"></span></label><textarea class="r-script script">${esc(s.script || "")}</textarea></div>
      </div>
      <div class="room-foot">
        <button class="btn small ghost play-room">▶ Play this room</button>
        <button class="btn small ghost rewrite-room" ${ctx.state.setup.ai ? "" : "disabled"}>✨ Rewrite</button>
        <span style="flex:1"></span>
        <button class="btn small danger del-room">Remove room</button>
      </div>
    </div>`;
}

function updateBudget(card) {
  const s = (L.segments || []).find((x) => x.id === card.dataset.id);
  if (!s) return;
  const all = segsWithEnds(L.segments, L.duration);
  const me = all.find((x) => x.id === s.id);
  const budget = wordBudget(Math.max(1, me.end - me.start));
  const n = wordCount($(".r-script", card).value);
  const b = $(".budget", card);
  const cls = n <= budget * 1.1 ? "ok" : n <= budget * 1.5 ? "warn" : "bad";
  b.className = `budget pill ${cls}`;
  b.textContent = `${n} / ~${budget} words`;
  b.title = cls === "ok" ? "Fits this room" : "Longer than the room — the video will pause on the last frame until you finish.";
}

function collectRooms() {
  return $$("#r-list .room").map((card) => {
    const old = L.segments.find((s) => s.id === card.dataset.id) || {};
    const script = $(".r-script", card).value;
    return {
      ...old,
      id: card.dataset.id,
      room: $(".r-room", card).value.trim() || "Room",
      start: Math.max(0, Number($(".r-start", card).value) || 0),
      details: $(".r-details", card).value.split("\n").map((x) => x.trim()).filter(Boolean),
      script,
      stale: old.audio ? old.stale || script.trim() !== (old.script || "").trim() : false,
    };
  });
}

function queueRoomSave() {
  clearTimeout(saveTimer);
  $("#r-status").textContent = "Unsaved changes…";
  saveTimer = setTimeout(() => flushRoomSave(false), 1200);
}

async function flushRoomSave(rerender) {
  clearTimeout(saveTimer);
  if (!$("#r-list .room")) return;
  await persistRooms(segsWithEnds(collectRooms(), L.duration), rerender);
}

async function persistRooms(segments, rerender) {
  await save({ segments }, true);
  const st = $("#r-status");
  if (st) st.textContent = "All changes saved";
  if (rerender) {
    // Keep anything typed while the save was in flight.
    let pending = false;
    if ($("#r-list .room")) {
      const typed = new Map(collectRooms().map((x) => [x.id, x]));
      L.segments = L.segments.map((x) => {
        const t = typed.get(x.id);
        if (!t) return x;
        const merged = { ...x, room: t.room, details: t.details, script: t.script, stale: t.stale };
        if (JSON.stringify(merged) !== JSON.stringify(x)) pending = true;
        return merged;
      });
    }
    renderRooms();
    if (pending) queueRoomSave();
  } else {
    $$("#r-list .room").forEach(updateBudget);
    const tl = $("#r-timeline");
    if (tl) tl.innerHTML = timelineHtml(segsWithEnds(L.segments || [], L.duration));
  }
  if (!recording && !preview) renderStudio();
}

async function analyzeVideo(e) {
  if ((L.segments || []).some((s) => s.audio) && !confirm("This replaces your rooms, scripts and recorded voice-overs. Continue?")) return;
  const done = busy(e.target, "Watching your video…");
  const status = $("#r-status");
  try {
    const { frames, duration } = await grabFrames(L.video, (i, n) => (status.textContent = `Reading frames ${i}/${n}…`));
    status.textContent = "AI is finding the rooms and writing your script (1–2 minutes)…";
    const { listing } = await api(`/api/listings/${L.id}/analyze`, { method: "POST", body: { frames, duration } });
    L = listing;
    renderRooms(); renderStudio(); updateSteps();
    toast(`Found ${L.segments.length} rooms — review the script, then record.`);
  } catch (err) {
    toast(err.message, true);
    status.textContent = "";
    done();
  }
}

/** Sample ~1 frame every few seconds (max 80) as small JPEGs for the AI. */
async function grabFrames(src, onProgress) {
  const v = document.createElement("video");
  v.muted = true;
  v.playsInline = true;
  v.preload = "auto";
  v.src = src;
  await new Promise((res, rej) => {
    v.onloadeddata = res;
    v.onerror = () => rej(new Error("This browser can't decode the video (iPhone HEVC .mov files often don't play in Chrome). Try Safari, or export the video as MP4."));
  });
  const duration = v.duration;
  const n = Math.min(80, Math.max(6, Math.round(duration / 2.5)));
  const step = duration / n;
  const w = 512;
  const h = Math.round((v.videoHeight / v.videoWidth) * w) || 288;
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d");
  const frames = [];
  for (let i = 0; i < n; i++) {
    const t = Math.min(duration - 0.05, i * step + step / 2);
    await new Promise((res) => { v.onseeked = res; v.currentTime = t; });
    g.drawImage(v, 0, 0, w, h);
    frames.push({ t, data: c.toDataURL("image/jpeg", 0.6).split(",")[1] });
    onProgress?.(i + 1, n);
  }
  v.removeAttribute("src");
  return { frames, duration };
}

// ================================================================ 4. voice-over studio

function renderStudio() {
  const el = $("#sec-studio");
  const segs = segsWithEnds(L.segments || [], L.duration);
  if (!L.video || !segs.length) {
    el.innerHTML = `<h2>4 · Record your voice-over</h2><p class="muted">Lay out the rooms and script first (step 3).</p>`;
    return;
  }
  const recorded = segs.filter((s) => s.audio && !s.stale).length;
  el.innerHTML = `
    <h2>4 · Record your voice-over</h2>
    <p class="lead">Read your script while the video plays — it's like walking them through in person. The words light up at a comfortable pace. If you need a little longer in a room, the video holds on the last frame until you press <b>Done</b> (or the space bar). Use headphones or a quiet room.</p>
    <div class="studio">
      <div>
        <div class="video-box"><video id="st-video" src="${esc(L.video)}" playsinline preload="auto" muted></video><div class="countdown" id="st-count" hidden></div><div class="hold-note" id="st-hold" hidden></div></div>
        <audio id="st-audio" preload="auto"></audio>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
          <button class="btn gold" id="st-all">● Record the whole tour</button>
          <button class="btn ghost" id="st-preview" ${recorded ? "" : "disabled"}>▶ Preview with my voice</button>
          <button class="btn" id="st-done" hidden>✓ Done (space)</button>
          <button class="btn danger" id="st-cancel" hidden>Cancel</button>
        </div>
        <p class="hint">${recorded}/${segs.length} rooms recorded.</p>
      </div>
      <div>
        <div class="prompter"><div class="room-label" id="st-room">${esc(segs[0].room)}</div><div class="words" id="st-words">${esc(segs[0].script || "(no script)")}</div><div class="meter" id="st-meter"></div></div>
        <div class="studio-list">${segs.map((s, i) => `
          <div class="studio-item" data-i="${i}">
            <span class="name">${esc(s.room)} <span class="hint">${(s.end - s.start).toFixed(0)}s</span></span>
            ${s.audio ? (s.stale ? `<span class="pill warn">re-record</span>` : `<span class="pill ok">✓</span>`) : `<span class="pill">not yet</span>`}
            <button class="btn small ghost st-rec" title="Record this room">●</button>
            ${s.audio ? `<button class="btn small ghost st-play" title="Play this room">▶</button>` : ""}
          </div>`).join("")}</div>
      </div>
    </div>`;

  $$(".studio-item").forEach((it) => {
    const i = Number(it.dataset.i);
    it.querySelector(".st-rec").onclick = () => recordFrom(i, false);
    it.querySelector(".st-play")?.addEventListener("click", () => startPreview(i, true));
    it.querySelector(".name").onclick = () => showPrompter(i);
  });
  $("#st-all").onclick = () => recordFrom(0, true);
  $("#st-preview").onclick = () => (preview && !preview.paused ? stopPreview() : startPreview(0, false));
}

function showPrompter(i, spoken = 0) {
  const segs = segsWithEnds(L.segments, L.duration);
  const s = segs[i];
  if (!s) return;
  $("#st-room").textContent = `${s.room} · ${i + 1}/${segs.length}`;
  const words = (s.script || "(no script for this room)").split(/(\s+)/);
  let n = 0;
  $("#st-words").innerHTML = words.map((w) => {
    if (!w.trim()) return w;
    n++;
    const cls = n <= spoken ? "said" : n === Math.ceil(spoken) + 1 && spoken > 0 ? "now" : "";
    return cls ? `<span class="${cls}">${esc(w)}</span>` : esc(w);
  }).join("");
  $$(".studio-item").forEach((it) => it.classList.toggle("active", Number(it.dataset.i) === i));
}

async function getMic() {
  if (micStream && micStream.active) return micStream;
  micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  return micStream;
}

function studioButtons(isRecording) {
  $("#st-all").hidden = isRecording;
  $("#st-preview").hidden = isRecording;
  $("#st-done").hidden = !isRecording;
  $("#st-cancel").hidden = !isRecording;
  $$(".st-rec, .st-play").forEach((b) => (b.disabled = isRecording));
}

async function recordFrom(i, chain) {
  stopPreview();
  let stream;
  try { stream = await getMic(); }
  catch (e) { return toast("Microphone blocked — allow mic access in your browser to record.", true); }
  const mime = pickMime("audio");
  if (mime === null) return toast("This browser can't record audio. Try Chrome or Safari.", true);

  const video = $("#st-video");
  const segs = segsWithEnds(L.segments, L.duration);
  let cancelled = false;
  studioButtons(true);
  recording = { cancel: () => { cancelled = true; recording?.stop?.(); } };
  $("#st-cancel").onclick = () => recording?.cancel();

  for (let k = i; k < segs.length && !cancelled; k++) {
    const s = segs[k];
    showPrompter(k);
    video.pause();
    applyVideoAudio(video, "mute");
    video.currentTime = s.start;
    await new Promise((r) => (video.onseeked = r));
    const cd = $("#st-count");
    cd.hidden = false;
    for (const n of k === i ? [3, 2, 1] : [2, 1]) { cd.textContent = n; await sleep(700); if (cancelled) break; }
    cd.hidden = true;
    if (cancelled) break;

    const chunks = [];
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const stopped = new Promise((r) => (rec.onstop = r));
    rec.start(500);
    const t0 = performance.now();
    video.play().catch(() => {});
    const hold = $("#st-hold");
    const budget = wordBudget(Math.max(1, s.end - s.start));
    const total = wordCount(s.script);
    let raf;
    const tick = () => {
      const el = (performance.now() - t0) / 1000;
      if (video.currentTime >= s.end - 0.05 && !video.paused) { video.pause(); }
      hold.hidden = !(video.paused && el > 0.5);
      hold.textContent = "Video is holding — finish your sentence, then press Done";
      showPrompter(k, Math.min(total, el * 2.3));
      $("#st-meter").innerHTML = `<span class="rec-dot"></span> ${el.toFixed(1)}s of ${(s.end - s.start).toFixed(1)}s · ${total} words (room fits ~${budget})`;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    await new Promise((resolve) => {
      const finish = () => { document.removeEventListener("keydown", onKey); resolve(); };
      const onKey = (e) => { if (e.code === "Space" && !/input|textarea/i.test(e.target.tagName)) { e.preventDefault(); finish(); } };
      document.addEventListener("keydown", onKey);
      $("#st-done").onclick = finish;
      $("#st-cancel").onclick = () => { cancelled = true; finish(); };
      recording.stop = finish;
    });
    cancelAnimationFrame(raf);
    const seconds = (performance.now() - t0) / 1000;
    video.pause();
    $("#st-hold").hidden = true;
    rec.stop();
    await stopped;
    if (cancelled) break;

    const blob = new Blob(chunks, { type: (rec.mimeType || mime || "audio/webm").split(";")[0] });
    $("#st-meter").textContent = "Saving…";
    try {
      const url = await uploadMedia("audio", blob);
      const segments = L.segments.map((x) => (x.id === s.id ? { ...x, audio: url, audioDuration: seconds, stale: false } : x));
      await save({ segments }, true);
    } catch (e) { toast(e.message, true); cancelled = true; }
    if (!chain) break;
  }
  recording = null;
  studioButtons(false);
  if (!cancelled) toast(chain ? "Voice-over recorded! Preview it to hear how it plays." : "Room recorded");
  renderStudio();
  renderRooms();
}

function startPreview(i, single) {
  stopPreview();
  const video = $("#st-video");
  const audio = $("#st-audio");
  const segs = segsWithEnds(L.segments, L.duration);
  preview = new TourPlayer({
    video, audio, segments: segs, videoAudio: L.videoAudio,
    onSegment: (k) => {
      showPrompter(k);
      if (single && k !== i) stopPreview();
    },
    onTick: (t, s, k) => {
      const el = audio.src && !audio.paused ? audio.currentTime : t - s.start;
      showPrompter(k, Math.min(wordCount(s.script), el * 2.3));
    },
    onWait: (w) => { $("#st-hold").hidden = !w; $("#st-hold").textContent = "Holding for your voice-over…"; },
    onEnd: () => stopPreview(),
  });
  $("#st-preview").textContent = "■ Stop preview";
  preview.start(i);
}

function stopPreview() {
  if (!preview) return;
  preview.destroy();
  preview = null;
  const b = $("#st-preview");
  if (b) b.textContent = "▶ Preview with my voice";
  const h = $("#st-hold");
  if (h) h.hidden = true;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ================================================================ 5. door photo & publish

function renderDoor() {
  const el = $("#sec-door");
  const u = ctx.state.user;
  const segs = L.segments || [];
  const checks = [
    [!!L.video, "Walkthrough video uploaded"],
    [segs.length > 0 && segs.some((s) => s.script), "Rooms and script ready"],
    [segs.length > 0 && segs.every((s) => s.audio), `Voice-over recorded (${segs.filter((s) => s.audio).length}/${segs.length} rooms)`],
    [!!L.doorPhoto, "Photo of you at the front door"],
    [!!u.introVideo, "Your intro video (My profile)"],
    [!!u.thanksVideo, "Your thank-you video (My profile)"],
    [!!u.phone, "Your cell number (My profile)"],
  ];
  const link = `${location.origin}/h/${L.slug}`;
  el.innerHTML = `
    <h2>5 · Door photo &amp; publish</h2>
    <p class="lead">Visitors arrive at the front door: a photo of you standing at the door, smiling, ready to welcome them, with a big <b>Enter here</b> button.</p>
    <div class="media-pick">
      <div class="preview tall">${L.doorPhoto ? `<img src="${esc(L.doorPhoto)}" alt="">` : "You at the front door"}</div>
      <div class="controls">
        <label class="btn ghost file-btn">${L.doorPhoto ? "Replace" : "Upload"} door photo<input type="file" accept="image/*" id="door-file"></label>
        <span class="hint">Tip: stand beside the open front door, facing the camera. Portrait (vertical) photos look best on phones.</span>
      </div>
    </div>
    <h3 style="margin-top:20px">Checklist</h3>
    <ul style="list-style:none;padding:0;margin:0 0 14px">${checks.map(([ok, t]) => `<li style="margin:4px 0">${ok ? "✅" : "⬜️"} ${t}</li>`).join("")}</ul>
    <div class="linkbox"><input type="text" readonly value="${esc(link)}" id="pub-link"><button class="btn ghost" id="copy-link">Copy link</button></div>
    <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap">
      ${L.status === "published"
        ? `<button class="btn ghost" id="pub-toggle">Unpublish (back to draft)</button><a class="btn" href="${esc(link)}" target="_blank" rel="noopener">Open live page ↗</a>`
        : `<button class="btn gold" id="pub-toggle" ${L.video ? "" : "disabled"}>Publish open house</button><span class="hint" style="align-self:center">Only you can see it while it's a draft.</span>`}
    </div>`;
  $("#door-file").onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try { toast("Uploading…"); await save({ doorPhoto: await uploadMedia("image", f) }); renderDoor(); }
    catch (err) { toast(err.message, true); }
  };
  $("#copy-link").onclick = () => copy(link);
  $("#pub-toggle").onclick = async () => {
    await save({ status: L.status === "published" ? "draft" : "published" });
    renderDoor();
    renderShare();
  };
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast("Copied"); }
  catch { prompt("Copy this:", text); }
}

// ================================================================ 6. share kit

function renderShare() {
  const el = $("#sec-share");
  const u = ctx.state.user;
  const link = `${location.origin}/h/${L.slug}`;
  const caption = defaultCaption(link);
  el.innerHTML = `
    <h2>6 · Share on social media</h2>
    <p class="lead">Post a photo of you and the home. Anyone who taps it lands at the front door of your virtual open house. The wide image also shows up automatically when you paste the link on Facebook, LinkedIn, X or in a text.</p>
    <div class="row">
      <div class="media-pick">
        <div class="preview">${L.homePhoto ? `<img src="${esc(L.homePhoto)}" alt="">` : "Home photo"}</div>
        <div class="controls"><label class="btn ghost small file-btn">Home photo<input type="file" accept="image/*" id="sh-home"></label><span class="hint">Best exterior shot</span></div>
      </div>
      <div class="media-pick">
        <div class="preview tall">${L.agentSharePhoto || u.photo ? `<img src="${esc(L.agentSharePhoto || u.photo)}" alt="">` : "Your photo"}</div>
        <div class="controls"><label class="btn ghost small file-btn">Your photo<input type="file" accept="image/*" id="sh-agent"></label><span class="hint">Defaults to your headshot</span></div>
      </div>
    </div>
    <div class="share-previews"><canvas id="card-wide" width="1200" height="630"></canvas><canvas id="card-square" width="1080" height="1080"></canvas></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <button class="btn gold" id="sh-save">${L.shareCard ? "Update" : "Save"} link preview image</button>
      <button class="btn ghost" id="dl-wide">⬇ Wide image (Facebook / LinkedIn / X)</button>
      <button class="btn ghost" id="dl-square">⬇ Square image (Instagram)</button>
    </div>
    <div class="field" style="margin-top:16px"><label for="sh-caption">Caption</label><textarea id="sh-caption" rows="5">${esc(caption)}</textarea></div>
    <div class="share-buttons">
      <button class="btn small" id="sh-copy">Copy caption + link</button>
      <button class="btn small ghost" id="sh-native">Share…</button>
      <a class="btn small ghost" target="_blank" rel="noopener" href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(link)}">Facebook</a>
      <a class="btn small ghost" target="_blank" rel="noopener" href="https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(link)}">LinkedIn</a>
      <a class="btn small ghost" target="_blank" rel="noopener" id="sh-x" href="#">X</a>
      <a class="btn small ghost" target="_blank" rel="noopener" id="sh-wa" href="#">WhatsApp</a>
      <a class="btn small ghost" id="sh-mail" href="#">Email</a>
      <a class="btn small ghost" id="sh-sms" href="#">Text</a>
    </div>
    <p class="hint">Instagram &amp; TikTok don't allow links in posts: post the square image and put the link in your bio or story link sticker.</p>
    ${L.status !== "published" ? `<p class="hint">⚠️ Publish the open house (step 5) before sharing — drafts aren't visible to the public.</p>` : ""}`;

  const setLinks = () => {
    const c = $("#sh-caption").value;
    const withLink = c.includes(link) ? c : `${c}\n${link}`;
    $("#sh-x").href = `https://twitter.com/intent/tweet?text=${encodeURIComponent(withLink)}`;
    $("#sh-wa").href = `https://wa.me/?text=${encodeURIComponent(withLink)}`;
    $("#sh-mail").href = `mailto:?subject=${encodeURIComponent("Virtual open house: " + L.address)}&body=${encodeURIComponent(withLink)}`;
    $("#sh-sms").href = `sms:?&body=${encodeURIComponent(withLink)}`;
    return withLink;
  };
  setLinks();
  $("#sh-caption").oninput = setLinks;
  $("#sh-copy").onclick = () => copy(setLinks());
  $("#sh-native").onclick = async () => {
    const text = setLinks();
    try {
      const blob = await canvasBlob($("#card-square"));
      const file = new File([blob], "open-house.png", { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], text, title: L.address });
      else if (navigator.share) await navigator.share({ text, url: link, title: L.address });
      else copy(text);
    } catch (e) { if (e.name !== "AbortError") copy(text); }
  };
  const pick = (id, key) => ($(id).onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try { toast("Uploading…"); await save({ [key]: await uploadMedia("image", f) }, true); renderShare(); }
    catch (err) { toast(err.message, true); }
  });
  pick("#sh-home", "homePhoto");
  pick("#sh-agent", "agentSharePhoto");
  $("#dl-wide").onclick = () => download($("#card-wide"), "open-house-wide.png");
  $("#dl-square").onclick = () => download($("#card-square"), "open-house-square.png");
  $("#sh-save").onclick = async (e) => {
    const done = busy(e.target, "Saving…");
    try {
      const [wide, square] = await Promise.all([canvasBlob($("#card-wide")), canvasBlob($("#card-square"))]);
      const [shareCard, shareSquare] = await Promise.all([uploadMedia("image", wide), uploadMedia("image", square)]);
      await save({ shareCard, shareSquare });
      toast("Saved — links you share now show this image.");
    } catch (err) { toast(err.message, true); }
    done();
  };
  drawCards();
}

function defaultCaption(link) {
  const u = ctx.state.user;
  const facts = [L.beds && `${L.beds} bed`, L.baths && `${L.baths} bath`, L.sqft && `${L.sqft} sq ft`].filter(Boolean).join(" · ");
  return `🏡 You're invited to a virtual open house!

${L.address}${L.price ? ` · ${money(L.price)}` : ""}${facts ? `\n${facts}` : ""}

Tap the link and I'll meet you at the front door and walk you through every room, just like you're here in person. 🚪✨
${u.phone ? `\nQuestions or want a private showing? Call or text me at ${u.phone}.` : ""}

👉 ${link}

#OpenHouse #VirtualOpenHouse #HomeForSale #RealEstate`;
}

function loadImg(src) {
  return new Promise((res) => {
    if (!src) return res(null);
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => res(null);
    img.src = src;
  });
}

async function drawCards() {
  const u = ctx.state.user;
  const [home, agent] = await Promise.all([loadImg(L.homePhoto || L.doorPhoto), loadImg(L.agentSharePhoto || u.photo)]);
  const data = {
    home, agent,
    address: L.address,
    facts: [money(L.price), L.beds && `${L.beds} bd`, L.baths && `${L.baths} ba`, L.sqft && `${Number(String(L.sqft).replace(/\D/g, "")).toLocaleString()} sq ft`].filter(Boolean).join("  ·  "),
    name: u.name || "", company: u.company || "", phone: u.phone || "",
  };
  drawCard($("#card-wide"), data, "wide");
  drawCard($("#card-square"), data, "square");
}

function cover(g, img, x, y, w, h) {
  const r = Math.max(w / img.width, h / img.height);
  const iw = img.width * r, ih = img.height * r;
  g.drawImage(img, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);
}

function wrapText(g, text, x, y, maxW, lh, maxLines) {
  const words = String(text).split(/\s+/);
  let line = "", lines = [];
  for (const w of words) {
    const t = line ? line + " " + w : w;
    if (g.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  lines = lines.slice(0, maxLines);
  lines.forEach((l, i) => g.fillText(l, x, y + i * lh));
  return y + lines.length * lh;
}

function drawCard(c, d, layout) {
  const g = c.getContext("2d");
  const W = c.width, H = c.height;
  g.clearRect(0, 0, W, H);
  g.fillStyle = "#14213d";
  g.fillRect(0, 0, W, H);
  if (d.home) cover(g, d.home, 0, 0, W, H);
  // gradient for legibility
  const grad = layout === "wide" ? g.createLinearGradient(0, 0, W * 0.75, 0) : g.createLinearGradient(0, H * 0.3, 0, H);
  grad.addColorStop(0, "rgba(14,22,44,0.92)");
  grad.addColorStop(layout === "wide" ? 0.55 : 0.45, "rgba(14,22,44,0.7)");
  grad.addColorStop(1, "rgba(14,22,44,0)");
  if (layout === "wide") { g.fillStyle = grad; g.fillRect(0, 0, W, H); }
  else {
    const g2 = g.createLinearGradient(0, H * 0.25, 0, H);
    g2.addColorStop(0, "rgba(14,22,44,0)");
    g2.addColorStop(0.45, "rgba(14,22,44,0.75)");
    g2.addColorStop(1, "rgba(14,22,44,0.95)");
    g.fillStyle = g2; g.fillRect(0, 0, W, H);
  }

  const pad = layout === "wide" ? 64 : 72;
  const maxW = layout === "wide" ? W * 0.55 : W - pad * 2;
  let y = layout === "wide" ? 110 : H * 0.5;

  g.fillStyle = "#e3c27a";
  g.font = `700 ${layout === "wide" ? 26 : 34}px Inter, system-ui, sans-serif`;
  g.letterSpacing = "4px";
  g.fillText("VIRTUAL OPEN HOUSE", pad, y);
  g.letterSpacing = "0px";
  y += layout === "wide" ? 64 : 84;

  g.fillStyle = "#fff";
  g.font = `600 ${layout === "wide" ? 54 : 70}px "Playfair Display", Georgia, serif`;
  y = wrapText(g, d.address, pad, y, maxW, layout === "wide" ? 64 : 82, 3);
  if (d.facts) {
    g.font = `500 ${layout === "wide" ? 28 : 36}px Inter, system-ui, sans-serif`;
    g.fillStyle = "#dfe5f2";
    g.fillText(d.facts, pad, y + 6);
    y += layout === "wide" ? 50 : 64;
  }

  // "Enter here" button
  const bw = layout === "wide" ? 330 : 420, bh = layout === "wide" ? 70 : 88;
  const by = y + 18;
  g.fillStyle = "#c9a14a";
  roundRect(g, pad, by, bw, bh, bh / 2);
  g.fill();
  g.fillStyle = "#14213d";
  g.font = `700 ${layout === "wide" ? 28 : 36}px Inter, system-ui, sans-serif`;
  g.textAlign = "center";
  g.fillText("▶  Tap to enter", pad + bw / 2, by + bh / 2 + (layout === "wide" ? 10 : 13));
  g.textAlign = "left";

  // agent badge
  const r = layout === "wide" ? 92 : 110;
  const cx = layout === "wide" ? W - r - 56 : W - r - pad;
  const cy = layout === "wide" ? H - r - 56 : 70 + r;
  g.save();
  g.beginPath(); g.arc(cx, cy, r + 6, 0, Math.PI * 2); g.fillStyle = "#c9a14a"; g.fill();
  g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.closePath(); g.clip();
  g.fillStyle = "#1f3060"; g.fillRect(cx - r, cy - r, r * 2, r * 2);
  if (d.agent) cover(g, d.agent, cx - r, cy - r, r * 2, r * 2);
  g.restore();
  if (d.name) {
    g.textAlign = "center";
    g.fillStyle = "#fff";
    g.font = `700 ${layout === "wide" ? 24 : 30}px Inter, system-ui, sans-serif`;
    const ny = layout === "wide" ? cy - r - 46 : cy + r + 44;
    g.shadowColor = "rgba(0,0,0,0.6)"; g.shadowBlur = 8;
    g.fillText(d.name, cx, ny);
    g.font = `500 ${layout === "wide" ? 19 : 24}px Inter, system-ui, sans-serif`;
    if (d.company) g.fillText(d.company, cx, ny + (layout === "wide" ? 26 : 32));
    g.shadowBlur = 0;
    g.textAlign = "left";
  }
  if (layout === "square" && d.phone) {
    g.fillStyle = "#dfe5f2";
    g.font = "500 30px Inter, system-ui, sans-serif";
    g.fillText(`Call or text ${d.phone}`, pad, H - 56);
  }
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function canvasBlob(c) {
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Couldn't create the image."))), "image/png"));
}

async function download(c, name) {
  const blob = await canvasBlob(c);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export { telHref };
