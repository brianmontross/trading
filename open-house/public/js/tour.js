// The visitor's open house: front door → sign-in → agent intro → narrated
// walkthrough → thank-you → schedule a showing → make an offer.
import { $, $$, esc, money, telHref, firstName, uploadRaw } from "./common.js";
import { TourPlayer, applyVideoAudio } from "./player.js";

const slug = document.body.dataset.slug;
const video = $("#stage-video");
const voice = $("#voice");
const SILENT = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=";
let L = null;          // listing
let A = null;          // agent
let visitor = null;    // { leadId, token, firstName, lastName, email, phone, hasAgent, agentName, agentCompany, agentPhone }
let player = null;
let ccOn = false;
let mediaInUse = false; // set once a real clip starts, so the unlock step never pauses it

const store = {
  get() { try { return JSON.parse(localStorage.getItem(`oh-visitor-${slug}`)); } catch { return null; } },
  set(v) { try { localStorage.setItem(`oh-visitor-${slug}`, JSON.stringify(v)); } catch {} },
};

async function publicApi(path, body) {
  const res = await fetch(path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Something went wrong. Please try again.");
  return data;
}

function track(type, room) {
  if (!visitor?.leadId) return;
  fetch(`/api/public/leads/${visitor.leadId}/event`, {
    method: "POST", headers: { "Content-Type": "application/json" }, keepalive: true,
    body: JSON.stringify({ token: visitor.token, type, room }),
  }).catch(() => {});
}

// ------------------------------------------------------------------ door

async function init() {
  try {
    ({ listing: L } = await publicApi(`/api/public/listings/${encodeURIComponent(slug)}`));
  } catch (e) {
    $("#door-address").textContent = "This open house isn't available";
    return;
  }
  A = L.agent || {};
  const bg = L.doorPhoto || L.homePhoto;
  if (bg) {
    $("#door-bg").style.backgroundImage = `url("${encodeURI(bg)}")`;
    $("#door-bg").style.backgroundPosition = "center 30%";
  }
  $("#door-address").textContent = L.address;
  $("#door-facts").textContent = [money(L.price), L.beds && `${L.beds} bed`, L.baths && `${L.baths} bath`, L.sqft && `${L.sqft} sq ft`].filter(Boolean).join("  ·  ");
  $("#door-headline").textContent = L.headline || (A.name ? `${firstName(A.name)} is at the door to welcome you.` : "");
  $("#door-agent").innerHTML = A.name ? `${A.photo ? `<img src="${esc(A.photo)}" alt="">` : ""}<span>Hosted by <b>${esc(A.name)}</b>${A.company ? ` · ${esc(A.company)}` : ""}</span>` : "";
  setContactLinks();
  if (L.status !== "published") $("#door-headline").textContent = "Preview — only you can see this until it's published.";
  $("#enter").disabled = false;
  $("#enter").onclick = onEnter;
  visitor = store.get();
  // Preload the first clip so it starts instantly.
  video.src = A.introVideo || L.video || "";
  if (location.hash === "#offer" && visitor) openOffer();
}

function setContactLinks() {
  const tel = telHref(A.phone);
  for (const [id, href] of [["#bb-call", tel && `tel:${tel}`], ["#bb-text", tel && `sms:${tel}`], ["#bb-email", A.email && `mailto:${A.email}?subject=${encodeURIComponent(L.address)}`],
    ["#f-call", tel && `tel:${tel}`], ["#f-text", tel && `sms:${tel}`], ["#f-email", A.email && `mailto:${A.email}?subject=${encodeURIComponent(L.address)}`]]) {
    const el = $(id);
    if (href) el.href = href; else el.hidden = true;
  }
  $("#bb-offer").onclick = openOffer;
  $("#f-offer").onclick = openOffer;
}

/** iOS/Safari only let media play with sound after a tap — unlock both elements now. */
function unlockMedia() {
  try {
    video.muted = false;
    const p1 = video.play();
    p1?.then(() => { if (!mediaInUse) video.pause(); }).catch(() => {});
    if (!mediaInUse) {
      voice.src = SILENT;
      const p2 = voice.play();
      p2?.then(() => { if (voice.src === SILENT) voice.pause(); }).catch(() => {});
    }
  } catch {}
}

function onEnter() {
  unlockMedia();
  if (visitor?.leadId) {
    startVisit(true);
    return;
  }
  $("#signin").hidden = false;
  setTimeout(() => $("#r-first").focus(), 50);
}

// ------------------------------------------------------------------ sign-in

$$("input[name=hasAgent]").forEach((r) => (r.onchange = () => ($("#r-agent").hidden = $("input[name=hasAgent]:checked").value !== "yes")));

$("#signin-form").onsubmit = async (e) => {
  e.preventDefault();
  unlockMedia();
  const err = $("#r-err");
  err.hidden = true;
  const body = {
    firstName: $("#r-first").value.trim(), lastName: $("#r-last").value.trim(),
    email: $("#r-email").value.trim(), phone: $("#r-phone").value.trim(),
    hasAgent: $("input[name=hasAgent]:checked").value === "yes",
    agentName: $("#r-aname").value.trim(), agentCompany: $("#r-acompany").value.trim(), agentPhone: $("#r-aphone").value.trim(),
  };
  const btn = $("#r-submit");
  btn.disabled = true;
  try {
    const { leadId, token } = await publicApi(`/api/public/listings/${encodeURIComponent(slug)}/register`, body);
    visitor = { ...body, leadId, token };
    store.set(visitor);
    $("#signin").hidden = true;
    startVisit(false);
  } catch (ex) {
    err.textContent = ex.message;
    err.hidden = false;
  } finally {
    btn.disabled = false;
  }
};

// ------------------------------------------------------------------ the visit

async function startVisit(returning) {
  $("#door").hidden = true;
  $("#final").hidden = true;
  $("#stage").hidden = false;
  $("#bottom-bar").hidden = false;
  await intro(returning);
  await tour();
  await closing();
  showFinal();
}

function resetStage() {
  mediaInUse = true;
  for (const id of ["#room-chip", "#name-caption", "#details", "#cc", "#contact-card", "#fallback", "#tap-play", "#controls", "#skip-intro"]) $(id).hidden = true;
  player?.destroy();
  player = null;
  voice.pause();
}

/**
 * Play one of the agent's clips. Resolves when it ends or is skipped.
 * opts.caption: text shown at opts.cue seconds (their first name).
 */
function playClip(src, { caption, cue, contact } = {}) {
  return new Promise((resolve) => {
    resetStage();
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      video.onended = video.ontimeupdate = null;
      video.pause();
      resolve();
    };
    applyVideoAudio(video, "full");
    video.src = src;
    video.currentTime = 0;
    const capAt = cue ?? 0.8;
    let shown = false;
    video.ontimeupdate = () => {
      if (caption && !shown && video.currentTime >= capAt) {
        shown = true;
        const el = $("#name-caption");
        el.textContent = caption;
        el.hidden = false;
        setTimeout(() => (el.hidden = true), 3800);
      }
    };
    video.onended = finish;
    if (contact) showContact(contact);
    const skip = $("#skip-intro");
    skip.hidden = false;
    skip.textContent = "Skip ›";
    skip.onclick = finish;
    tryPlay(video);
  });
}

/** Text card stand-in when the agent hasn't recorded a clip. */
function fallbackCard(html, { seconds = 6, contact, button = "Continue ›" } = {}) {
  return new Promise((resolve) => {
    resetStage();
    video.removeAttribute("src");
    const fb = $("#fallback");
    fb.innerHTML = `<div class="inner">${A.photo ? `<img src="${esc(A.photo)}" alt="">` : ""}<p>${html}</p><button class="btn gold">${button}</button></div>`;
    fb.hidden = false;
    fb.classList.toggle("with-contact", !!contact);
    if (contact) showContact(contact);
    const t = setTimeout(done, seconds * 1000);
    function done() { clearTimeout(t); fb.hidden = true; resolve(); }
    $("button", fb).onclick = done;
  });
}

function tryPlay(el) {
  const p = el.play();
  p?.catch((e) => {
    if (e?.name !== "NotAllowedError") return;
    const b = $("#tap-play");
    b.hidden = false;
    b.onclick = () => { b.hidden = true; el.play().catch(() => {}); };
  });
}

function showContact(kind) {
  const c = $("#contact-card");
  const tel = telHref(A.phone);
  if (kind === "schedule") {
    c.innerHTML = `<div class="eyebrow" style="color:var(--warn)">Schedule a private walkthrough</div>
      ${A.phone ? `<div class="big-contact">${esc(A.phone)}</div>` : ""}
      <div class="acts">${tel ? `<a class="btn" href="tel:${tel}">📞 Call</a><a class="btn" href="sms:${tel}?&body=${encodeURIComponent(`Hi ${firstName(A.name)}, I just toured ${L.address} online and would like to see it in person.`)}">💬 Text</a>` : ""}</div>`;
  } else {
    c.innerHTML = `<div class="eyebrow" style="color:var(--warn)">Ready to make an offer?</div>
      ${A.email ? `<div class="big-contact" style="font-size:20px">${esc(A.email)}</div>` : ""}
      <div class="acts">${A.email ? `<a class="btn ghost" href="mailto:${esc(A.email)}?subject=${encodeURIComponent("Offer: " + L.address)}">✉️ Email</a>` : ""}<button class="btn gold" data-offer>Make an offer</button></div>`;
    $("[data-offer]", c).onclick = openOffer;
  }
  c.hidden = false;
}

async function intro(returning) {
  track("intro");
  const name = firstName(visitor?.firstName);
  if (A.introVideo) {
    await playClip(A.introVideo, { caption: `Nice to meet you, ${name}!`, cue: A.introNameCue });
  } else {
    await fallbackCard(`Hi ${esc(name)}! I'm <b>${esc(firstName(A.name) || "your host")}</b>${A.company ? ` with ${esc(A.company)}` : ""}. ${returning ? "Welcome back" : "Nice to meet you"} — let's begin!`, { seconds: 5, button: "Let's begin ›" });
  }
}

function tour() {
  return new Promise((resolve) => {
    resetStage();
    track("tour");
    const segs = L.segments?.length ? L.segments : [{ id: "all", room: "Tour", start: 0, end: L.duration || 1e6, details: [], script: "" }];
    ccOn = segs.some((s) => !s.audio && s.script);
    $("#c-cc").classList.toggle("on", ccOn);
    video.src = L.video;
    buildChapters(segs);
    $("#controls").hidden = false;
    const skip = $("#skip-intro");
    skip.hidden = false;
    skip.textContent = "Skip to the end ›";
    let ended = false;
    const end = () => { if (ended) return; ended = true; track("finished"); resetStage(); resolve(); };
    skip.onclick = end;

    player = new TourPlayer({
      video, audio: voice, segments: segs, videoAudio: L.videoAudio,
      onSegment: (i, seg) => showRoom(i, seg, segs.length),
      onTick: (t) => updateChapters(segs, t),
      onEnd: end,
      onBlocked: () => {
        const b = $("#tap-play");
        b.hidden = false;
        b.onclick = () => { b.hidden = true; player.resume(); setPlayIcon(); };
      },
    });
    $("#c-play").onclick = () => { player.paused ? player.resume() : player.pause(); setPlayIcon(); };
    $("#c-cc").onclick = () => { ccOn = !ccOn; $("#c-cc").classList.toggle("on", ccOn); showCc(segs[player.index]); };
    $("#c-skip").onclick = () => (player.index + 1 < segs.length ? player.seekTo(player.index + 1) : end());
    player.start(0).then(setPlayIcon);
  });
}

function setPlayIcon() {
  const b = $("#c-play");
  b.textContent = player?.paused ? "▶" : "❚❚";
  b.setAttribute("aria-label", player?.paused ? "Play" : "Pause");
}

function buildChapters(segs) {
  const total = segs.at(-1).end - segs[0].start || 1;
  $("#chapters").innerHTML = segs.map((s, i) => `<button class="chapter" data-i="${i}" style="flex-grow:${Math.max(0.02, (s.end - s.start) / total)}" title="${esc(s.room)}"><div class="fill"></div><span>${esc(s.room)}</span></button>`).join("");
  $$("#chapters .chapter").forEach((b) => (b.onclick = () => player?.seekTo(Number(b.dataset.i))));
}

function updateChapters(segs, t) {
  $$("#chapters .chapter").forEach((b, i) => {
    const s = segs[i];
    const p = t >= s.end ? 1 : t <= s.start ? 0 : (t - s.start) / (s.end - s.start);
    $(".fill", b).style.width = `${p * 100}%`;
  });
}

function showRoom(i, seg, n) {
  if (!seg) return;
  track("tour", seg.room);
  const chip = $("#room-chip");
  chip.innerHTML = `${esc(seg.room)}<small>${i + 1} of ${n}</small>`;
  chip.hidden = seg.room === "Tour";
  chip.style.animation = "none"; void chip.offsetWidth; chip.style.animation = "";
  const d = $("#details");
  if (seg.details?.length) {
    d.innerHTML = `<button class="min" aria-label="Show or hide details">▾</button><h4>${esc(seg.room)}</h4><ul>${seg.details.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
    d.hidden = false;
    $(".min", d).onclick = () => d.classList.toggle("collapsed");
  } else d.hidden = true;
  showCc(seg);
}

function showCc(seg) {
  const cc = $("#cc");
  cc.textContent = seg?.script || "";
  cc.hidden = !(ccOn && seg?.script);
}

async function closing() {
  const name = firstName(visitor?.firstName);
  if (A.thanksVideo) await playClip(A.thanksVideo, { caption: `Thank you for coming, ${name}!`, cue: A.thanksNameCue });
  else await fallbackCard(`Thank you so much for coming to our open house, <b>${esc(name)}</b>!`, { seconds: 4 });

  if (A.scheduleVideo) await playClip(A.scheduleVideo, { contact: "schedule" });
  else if (A.phone) await fallbackCard(`If you'd like to schedule a real walkthrough, call or text me at <b>${esc(A.phone)}</b>.`, { seconds: 7, contact: "schedule" });

  if (A.offerVideo) await playClip(A.offerVideo, { contact: "offer" });
  else if (A.email) await fallbackCard(`If you'd like to put in an offer, email me at <b>${esc(A.email)}</b> — or tap <b>Make an offer</b> below.`, { seconds: 7, contact: "offer" });
}

function showFinal() {
  resetStage();
  $("#stage").hidden = true;
  $("#final").hidden = false;
  const name = firstName(visitor?.firstName);
  $("#final-title").textContent = name ? `Thanks for visiting, ${name}!` : "Thanks for visiting!";
  $("#final-sub").innerHTML = `${esc(L.address)}<br>${esc(A.name || "")}${A.company ? ` · ${esc(A.company)}` : ""}${A.phone ? `<br>${esc(A.phone)}` : ""}${A.email ? ` · ${esc(A.email)}` : ""}`;
  if (A.photo) { $("#final-photo").src = A.photo; $("#final-photo").hidden = false; }
  $("#f-replay").onclick = async () => { $("#final").hidden = true; $("#stage").hidden = false; await tour(); await closing(); showFinal(); };
  $("#f-share").onclick = async () => {
    const url = location.origin + location.pathname;
    try {
      if (navigator.share) await navigator.share({ title: `Virtual open house: ${L.address}`, url });
      else { await navigator.clipboard.writeText(url); $("#f-share").textContent = "Link copied!"; }
    } catch {}
  };
}

// ------------------------------------------------------------------ offer form

const num = (s) => {
  const n = Number(String(s || "").replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? n : NaN;
};
const fmt$ = (n) => (Number.isFinite(n) ? "$" + n.toLocaleString("en-US", { maximumFractionDigits: 2 }) : "");

function addBuyer(value = "") {
  const row = document.createElement("div");
  row.className = "buyer-row";
  row.innerHTML = `<input type="text" class="o-buyer" autocomplete="name" value="${esc(value)}" aria-label="Buyer name"><button type="button" class="btn ghost small" aria-label="Remove buyer">✕</button>`;
  $("button", row).onclick = () => { if ($$(".o-buyer").length > 1) row.remove(); };
  $("#o-buyers").appendChild(row);
}

let offerReady = false;
function openOffer() {
  if (!offerReady) {
    offerReady = true;
    addBuyer(visitor ? `${visitor.firstName} ${visitor.lastName}`.trim() : "");
    $("#o-add-buyer").onclick = () => addBuyer();
    if (visitor) {
      $("#o-email").value = visitor.email || "";
      $("#o-phone").value = visitor.phone || "";
      if (visitor.hasAgent) {
        $("#o-has-agent").checked = true;
        $("#o-agent").hidden = false;
        $("#o-aname").value = visitor.agentName || "";
        $("#o-acompany").value = visitor.agentCompany || "";
        $("#o-aphone").value = visitor.agentPhone || "";
      }
    }
    $("#o-title").textContent = `Make an offer on ${L.address}`;
  }
  player?.pause();
  if (!video.paused) video.pause();
  setPlayIcon();
  $("#offer").hidden = false;
  $("#offer").scrollTop = 0;
  track("offer_opened");
}

$("#o-close").onclick = () => ($("#offer").hidden = true);
$("#o-has-agent").onchange = (e) => ($("#o-agent").hidden = !e.target.checked);
$("#o-c-sell").onchange = (e) => ($("#o-c-sell-box").hidden = !e.target.checked);

function recalc() {
  const price = num($("#o-price").value);
  const down = num($("#o-down").value);
  const dep = num($("#o-deposit").value);
  $("#o-atclose").value = Number.isFinite(down) && Number.isFinite(dep) && $("#o-down").value && $("#o-deposit").value ? fmt$(Math.max(0, down - dep)) : "";
  $("#o-down-pct").textContent = price > 0 && down > 0 ? `${((down / price) * 100).toFixed(1)}% of the offer price` : "";
  const pct = Number($("#o-c-pct").value);
  $("#o-c-amt").textContent = price > 0 && pct > 0 ? `≈ ${fmt$(Math.round((price * Math.min(pct, 3.5)) / 100))}${pct > 3.5 ? " — max is 3.5%" : ""}` : "";
}
["#o-price", "#o-down", "#o-deposit", "#o-c-pct"].forEach((id) => $(id).addEventListener("input", recalc));

$("#offer-form").onsubmit = async (e) => {
  e.preventDefault();
  const err = $("#o-err");
  err.hidden = true;
  const pct = Number($("#o-c-pct").value);
  const problems = [];
  if ($("#o-c-sell").checked && !(pct > 0 && pct <= 3.5)) problems.push("Seller concession must be between 0 and 3.5%.");
  const files = [...$("#o-f-pre").files].map((f) => ({ f, kind: "preapproval" })).concat([...$("#o-f-funds").files].map((f) => ({ f, kind: "funds" })));
  const tooBig = files.find(({ f }) => f.size > 40 * 1024 ** 2);
  if (tooBig) problems.push(`"${tooBig.f.name}" is over 40 MB.`);
  if (problems.length) { err.textContent = problems.join(" "); err.hidden = false; return; }

  const body = {
    buyers: $$(".o-buyer").map((i) => i.value.trim()).filter(Boolean),
    address: $("#o-address").value, email: $("#o-email").value, phone: $("#o-phone").value,
    financing: $("#o-financing").value, lender: $("#o-lender").value, preApprovalAmount: $("#o-preamt").value,
    offerPrice: $("#o-price").value, closingDate: $("#o-closing").value,
    totalDown: $("#o-down").value, depositOnContract: $("#o-deposit").value, dueAtClosing: $("#o-atclose").value,
    contingencies: { inspection: $("#o-c-insp").checked, appraisal: $("#o-c-appr").checked, sellerConcession: $("#o-c-sell").checked, sellerConcessionPct: pct },
    hasAgent: $("#o-has-agent").checked,
    agent: { name: $("#o-aname").value, company: $("#o-acompany").value, email: $("#o-aemail").value, phone: $("#o-aphone").value },
    notes: $("#o-notes").value,
    leadId: visitor?.leadId, leadToken: visitor?.token,
  };
  const btn = $("#o-submit");
  btn.disabled = true;
  btn.textContent = "Sending…";
  try {
    const { offerId, uploadToken } = await publicApi(`/api/public/listings/${encodeURIComponent(slug)}/offers`, body);
    if (files.length) {
      $("#o-progress").hidden = false;
      const total = files.reduce((a, x) => a + x.f.size, 0) || 1;
      let sent = 0;
      for (const { f, kind } of files) {
        $("#o-ptext").textContent = `Uploading ${f.name}…`;
        const type = f.type || guessType(f.name);
        await uploadRaw(`/api/public/offers/${offerId}/files?token=${uploadToken}&kind=${kind}&name=${encodeURIComponent(f.name)}`, f, {
          contentType: type,
          onProgress: (p) => ($("#o-progress .progress > div").style.width = `${((sent + p * f.size) / total) * 100}%`),
        });
        sent += f.size;
      }
    }
    await publicApi(`/api/public/offers/${offerId}/submit`, { token: uploadToken });
    $("#offer").hidden = true;
    $("#od-text").textContent = `${firstName(A.name) || "The listing agent"} has your offer${files.length ? " and documents" : ""} and will reach out to you soon${A.phone ? ` — or call/text ${A.phone} any time` : ""}.`;
    $("#offer-done").hidden = false;
  } catch (ex) {
    err.textContent = ex.message;
    err.hidden = false;
  } finally {
    btn.disabled = false;
    btn.textContent = "Submit my offer";
  }
};
$("#od-close").onclick = () => ($("#offer-done").hidden = true);

function guessType(name) {
  const ext = name.split(".").pop().toLowerCase();
  return { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", heic: "image/heic", heif: "image/heif", webp: "image/webp", doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", csv: "text/csv", xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }[ext] || "application/octet-stream";
}

init();
