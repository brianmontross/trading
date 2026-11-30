// Agent dashboard: sign-in, listings, visitors, offers, profile & videos, team.
import { $, $$, esc, api, toast, money, uploadMedia, firstName } from "./common.js";
import { renderEditor } from "./editor.js";
import { recordVideo } from "./recorder.js";
import { fmtTime } from "./player.js";

const app = $("#app");
export const state = { user: null, setup: {} };

// ------------------------------------------------------------------ boot & routing

async function boot() {
  const me = await api("/api/me");
  state.user = me.user;
  state.setup = me.setup;
  window.addEventListener("hashchange", route);
  route();
}

function route() {
  if (!state.user) return renderAuth();
  $("#topbar").hidden = false;
  $("#nav-team").hidden = state.user.role !== "admin";
  const [, page = "listings", id] = (location.hash || "#/listings").split("?")[0].split("/");
  $$("#nav a").forEach((a) => a.classList.toggle("active", a.dataset.nav === page || (page === "listing" && a.dataset.nav === "listings")));
  window.scrollTo(0, 0);
  const pages = { listings: renderListings, listing: () => renderEditor(app, id, state), leads: renderLeads, offers: renderOffers, profile: renderProfile, team: renderTeam };
  (pages[page] || renderListings)().catch?.((e) => toast(e.message, true));
}

$("#logout").onclick = async () => {
  await api("/api/logout", { method: "POST" });
  state.user = null;
  $("#topbar").hidden = true;
  location.hash = "";
  renderAuth();
};

// ------------------------------------------------------------------ auth

function renderAuth(mode) {
  $("#topbar").hidden = true;
  const first = state.setup.firstUser;
  mode = mode || (first ? "signup" : "login");
  app.innerHTML = `
    <div class="auth">
      <div style="text-align:center;margin-bottom:18px"><img src="/img/icon.svg" width="56" height="56" alt=""></div>
      <div class="card">
        <h1>${mode === "signup" ? (first ? "Create the admin account" : "Create your agent account") : "Agent sign in"}</h1>
        ${first ? `<p class="muted">You're the first one here — this account will be the admin. You can add other agents from the Team page.</p>` : ""}
        <form id="auth-form">
          ${mode === "signup" ? `<div class="field"><label for="a-name">Your name</label><input id="a-name" type="text" autocomplete="name" required></div>` : ""}
          <div class="field"><label for="a-email">Email</label><input id="a-email" type="email" autocomplete="email" required></div>
          <div class="field"><label for="a-pass">Password ${mode === "signup" ? '<span class="hint">(8+ characters)</span>' : ""}</label><input id="a-pass" type="password" autocomplete="${mode === "signup" ? "new-password" : "current-password"}" required minlength="${mode === "signup" ? 8 : 1}"></div>
          ${mode === "signup" && !first ? `<div class="field"><label for="a-code">Sign-up code <span class="hint">(from your admin)</span></label><input id="a-code" type="text" required></div>` : ""}
          <p class="error" id="a-err" hidden></p>
          <button class="btn" style="width:100%">${mode === "signup" ? "Create account" : "Sign in"}</button>
        </form>
        ${!first ? `<p class="muted" style="text-align:center;margin:14px 0 0">${mode === "signup" ? `Have an account? <a href="#" id="swap">Sign in</a>` : state.setup.signupCode ? `New agent with a sign-up code? <a href="#" id="swap">Create an account</a>` : ""}</p>` : ""}
      </div>
    </div>`;
  $("#swap")?.addEventListener("click", (e) => { e.preventDefault(); renderAuth(mode === "signup" ? "login" : "signup"); });
  $("#auth-form").onsubmit = async (e) => {
    e.preventDefault();
    const body = { email: $("#a-email").value, password: $("#a-pass").value, name: $("#a-name")?.value, code: $("#a-code")?.value };
    try {
      const r = await api(mode === "signup" ? "/api/signup" : "/api/login", { method: "POST", body });
      state.user = r.user;
      state.setup.firstUser = false;
      location.hash = mode === "signup" ? "#/profile" : "#/listings";
      route();
    } catch (err) {
      $("#a-err").textContent = err.message;
      $("#a-err").hidden = false;
    }
  };
}

// ------------------------------------------------------------------ listings

async function renderListings() {
  const { listings } = await api("/api/listings");
  const profileMissing = !state.user.photo || !state.user.phone || !state.user.introVideo;
  app.innerHTML = `
    <div class="page-head">
      <h1>Your open houses</h1>
      <button class="btn gold" id="new-listing">＋ New open house</button>
    </div>
    ${!state.setup.ai ? `<div class="setup-note"><b>AI is off.</b> Add <code>ANTHROPIC_API_KEY</code> to the server's environment to turn on listing research, room detection and script writing. Everything else works without it.</div>` : ""}
    ${profileMissing ? `<div class="setup-note">👋 Finish <a href="#/profile">your profile</a> first — your photo, cell number and the intro / thank-you videos are used on every open house.</div>` : ""}
    <div class="grid">
      ${listings.map((l) => `
        <div class="card listing-card">
          <div class="thumb">${l.homePhoto || l.doorPhoto ? `<img src="${esc(l.homePhoto || l.doorPhoto)}" alt="">` : l.video ? `<video src="${esc(l.video)}#t=1" muted preload="metadata"></video>` : "No photo yet"}</div>
          <div class="body">
            <h3>${esc(l.address)}</h3>
            <div class="muted" style="font-size:14px">${[l.mls && "MLS " + esc(l.mls), money(l.price), l.beds && esc(l.beds) + " bd", l.baths && esc(l.baths) + " ba"].filter(Boolean).join(" · ")}${state.user.role === "admin" && l.agentId !== state.user.id ? ` · ${esc(l.agentName)}` : ""}</div>
            <div class="stats">
              <span class="pill ${l.status === "published" ? "ok" : "warn"}">${l.status === "published" ? "Live" : "Draft"}</span>
              <span class="pill">${l.leads} visitor${l.leads === 1 ? "" : "s"}</span>
              <span class="pill ${l.offers ? "ok" : ""}">${l.offers} offer${l.offers === 1 ? "" : "s"}</span>
            </div>
            <div class="actions">
              <a class="btn small" href="#/listing/${l.id}">Edit</a>
              <a class="btn small ghost" href="/h/${esc(l.slug)}" target="_blank" rel="noopener">${l.status === "published" ? "View" : "Preview"}</a>
              <a class="btn small ghost" href="#/listing/${l.id}/share">Share</a>
            </div>
          </div>
        </div>`).join("") || `<div class="card"><h3>No open houses yet</h3><p class="muted">Click <b>New open house</b> and enter the address and MLS number to get started.</p></div>`}
    </div>`;
  $("#new-listing").onclick = newListingDialog;
}

function newListingDialog() {
  const bg = document.createElement("div");
  bg.className = "modal-bg";
  bg.innerHTML = `
    <form class="modal" style="width:min(520px,100%)">
      <h2>New open house</h2>
      <div class="field"><label for="n-addr">Home address</label><input id="n-addr" type="text" placeholder="123 Main St, Huntington, NY 11743" required></div>
      <div class="field"><label for="n-mls">MLS number</label><input id="n-mls" type="text"></div>
      <div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn ghost cancel">Cancel</button><button class="btn gold">Create</button></div>
    </form>`;
  document.body.appendChild(bg);
  $("#n-addr", bg).focus();
  $(".cancel", bg).onclick = () => bg.remove();
  $("form", bg).onsubmit = async (e) => {
    e.preventDefault();
    try {
      const { listing } = await api("/api/listings", { method: "POST", body: { address: $("#n-addr", bg).value, mls: $("#n-mls", bg).value } });
      bg.remove();
      location.hash = `#/listing/${listing.id}`;
    } catch (err) { toast(err.message, true); }
  };
}

// ------------------------------------------------------------------ visitors

const STAGE_LABEL = {
  registered: ["Signed in", ""], intro: ["Met you", ""], tour: ["Touring", "warn"], finished: ["Finished tour", "ok"],
  offer_opened: ["Opened offer form", "ok"], offer_sent: ["Sent an offer", "ok"],
};

async function renderLeads() {
  const [{ leads }, { listings }] = await Promise.all([api("/api/leads"), api("/api/listings")]);
  const filter = new URLSearchParams(location.hash.split("?")[1] || "").get("listing") || "";
  const rows = leads.filter((l) => !filter || l.listingId === filter);
  app.innerHTML = `
    <div class="page-head">
      <h1>Visitors</h1>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <select id="lf" style="width:auto"><option value="">All open houses</option>${listings.map((l) => `<option value="${l.id}" ${l.id === filter ? "selected" : ""}>${esc(l.address)}</option>`).join("")}</select>
        <a class="btn ghost" href="/api/leads.csv">⬇ Export CSV</a>
      </div>
    </div>
    <p class="muted">Everyone who signed in at the door, like the sheet on the counter at a real open house.</p>
    <div class="table-wrap"><table>
      <thead><tr><th>When</th><th>Name</th><th>Contact</th><th>Their agent</th><th>Open house</th><th>How far they got</th></tr></thead>
      <tbody>${rows.map((l) => {
        const [label, cls] = STAGE_LABEL[l.furthest] || [l.furthest, ""];
        return `<tr>
          <td style="white-space:nowrap">${new Date(l.createdAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</td>
          <td><b>${esc(l.firstName)} ${esc(l.lastName)}</b></td>
          <td><a href="mailto:${esc(l.email)}">${esc(l.email)}</a><br><a href="tel:${esc(l.phone)}">${esc(l.phone)}</a> · <a href="sms:${esc(l.phone)}">text</a></td>
          <td>${l.hasAgent ? `${esc(l.agentName)}<br><span class="muted">${esc(l.agentCompany)} · ${esc(l.agentPhone)}</span>` : `<span class="pill ok">No agent</span>`}</td>
          <td>${esc(l.address)}</td>
          <td><span class="pill ${cls}">${esc(label)}</span></td>
        </tr>`;
      }).join("") || `<tr><td colspan="6" class="muted">No visitors yet. Share your open house link to start getting sign-ins.</td></tr>`}</tbody>
    </table></div>`;
  $("#lf").onchange = (e) => (location.hash = "#/leads" + (e.target.value ? "?listing=" + e.target.value : ""));
}

// ------------------------------------------------------------------ offers

async function renderOffers() {
  const { offers } = await api("/api/offers");
  const $f = (n) => (n === null || n === undefined ? "—" : "$" + Number(n).toLocaleString("en-US"));
  app.innerHTML = `
    <div class="page-head"><h1>Offers</h1></div>
    <div style="display:flex;flex-direction:column;gap:14px">
    ${offers.map((o) => `
      <div class="card offer-card" data-id="${o.id}">
        <div class="offer-head">
          <div><div class="tagline">${esc(o.address_listing)}</div><div class="price">${$f(o.offerPrice)}</div></div>
          <div class="muted">${new Date(o.submittedAt || o.createdAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</div>
        </div>
        <dl>
          <dt>Buyer(s) on pre-approval</dt><dd>${o.buyers.map(esc).join(", ")}</dd>
          <dt>Current address</dt><dd>${esc(o.address)}</dd>
          <dt>Email / phone</dt><dd><a href="mailto:${esc(o.email)}">${esc(o.email)}</a> · <a href="tel:${esc(o.phone)}">${esc(o.phone)}</a></dd>
          <dt>Financing</dt><dd>${esc(o.financing || "—")}${o.lender ? " · " + esc(o.lender) : ""}${o.preApprovalAmount ? " · pre-approved for " + $f(o.preApprovalAmount) : ""}</dd>
          <dt>Total down payment</dt><dd>${$f(o.totalDown)}</dd>
          <dt>Deposit on contract</dt><dd>${$f(o.depositOnContract)}</dd>
          <dt>Due at closing</dt><dd>${$f(o.dueAtClosing)}</dd>
          ${o.closingDate ? `<dt>Preferred closing</dt><dd>${esc(o.closingDate)}</dd>` : ""}
          <dt>Contingencies</dt><dd>${[o.contingencies.inspection && "Inspection", o.contingencies.appraisal && "Appraisal", o.contingencies.sellerConcession && `Seller concession ${o.contingencies.sellerConcessionPct}%`].filter(Boolean).join(", ") || "None"}</dd>
          <dt>Buyer's agent</dt><dd>${o.hasAgent ? `${esc(o.agent.name)} · ${esc(o.agent.company)} · <a href="mailto:${esc(o.agent.email)}">${esc(o.agent.email)}</a> · ${esc(o.agent.phone)}` : "None"}</dd>
          ${o.notes ? `<dt>Notes from buyer</dt><dd style="white-space:pre-wrap">${esc(o.notes)}</dd>` : ""}
          <dt>Documents</dt><dd>${(o.files || []).map((f) => `<a href="/api/offers/${o.id}/files/${f.id}">${f.kind === "funds" ? "Proof of funds" : "Pre-approval"}: ${esc(f.name)}</a>`).join("<br>") || "None attached"}</dd>
        </dl>
        <div class="row">
          <div><label>Status</label><select class="o-status">${["new", "reviewing", "countered", "accepted", "declined"].map((s) => `<option ${o.status === s ? "selected" : ""}>${s}</option>`).join("")}</select></div>
          <div style="grid-column:span 2"><label>Private notes</label><input type="text" class="o-notes" value="${esc(o.agentNotes || "")}"></div>
        </div>
      </div>`).join("") || `<div class="card"><p class="muted">No offers yet. Buyers can submit one from the button at the bottom of every open house.</p></div>`}
    </div>`;
  $$(".offer-card").forEach((card) => {
    const save = async () => {
      try { await api(`/api/offers/${card.dataset.id}`, { method: "PUT", body: { status: $(".o-status", card).value, agentNotes: $(".o-notes", card).value } }); toast("Saved"); }
      catch (e) { toast(e.message, true); }
    };
    $(".o-status", card).onchange = save;
    $(".o-notes", card).onchange = save;
  });
}

// ------------------------------------------------------------------ profile & videos

const VIDEO_SLOTS = [
  {
    key: "introVideo", cue: "introNameCue", title: "1 · Introduction",
    when: "Plays right after the visitor signs in.",
    script: (u) => `“Hi, I'm <b>${esc(firstName(u.name) || "[your name]")}</b>${u.company ? ` with <b>${esc(u.company)}</b>` : ""}. <i>(glance down at the sign-in sheet)</i> … nice to meet you, <i>(pause about one second)</i> … Let's begin!”`,
    cueHelp: "Their first name pops up on screen at this moment (during your pause). Play your video and tap “Set name moment” right when you pause.",
  },
  {
    key: "thanksVideo", cue: "thanksNameCue", title: "2 · Thank you",
    when: "Plays when the tour ends — turn toward the camera.",
    script: () => `<i>(turn to the camera)</i> “Thank you so much for coming to our open house, <i>(pause about one second)</i> … I hope you loved it as much as I do.”`,
    cueHelp: "Their first name pops up on screen at this moment.",
  },
  {
    key: "scheduleVideo", title: "3 · Schedule a real walkthrough",
    when: "Your cell number shows on screen with Call and Text buttons.",
    script: (u) => `“If you'd like to schedule a real walkthrough, call or text me at <b>${esc(u.phone || "[your cell]")}</b>. I'd love to show you around in person.”`,
  },
  {
    key: "offerVideo", title: "4 · Making an offer",
    when: "Your email shows on screen with the Make an Offer button.",
    script: (u) => `“And if you're ready to put in an offer, email me at <b>${esc(u.contactEmail || u.email || "[your email]")}</b>, or tap the <b>Make an Offer</b> button right below this video.”`,
  },
];

async function renderProfile() {
  const u = state.user;
  app.innerHTML = `
    <div class="page-head"><h1>My profile &amp; videos</h1></div>
    <div class="card section">
      <h2>Your contact card</h2>
      <p class="lead">Shown to visitors on every open house.</p>
      <div class="media-pick" style="margin-bottom:16px">
        <div class="preview tall" id="p-photo-prev">${u.photo ? `<img src="${esc(u.photo)}" alt="">` : "Headshot"}</div>
        <div class="controls">
          <label class="btn ghost file-btn">Upload headshot<input type="file" accept="image/*" id="p-photo"></label>
          <span class="hint">A friendly, well-lit headshot.</span>
        </div>
      </div>
      <form id="p-form">
        <div class="row">
          <div class="field"><label for="p-name">Full name</label><input id="p-name" type="text" value="${esc(u.name || "")}"></div>
          <div class="field"><label for="p-company">Brokerage / company</label><input id="p-company" type="text" value="${esc(u.company || "")}"></div>
          <div class="field"><label for="p-title">Title <span class="hint">(optional)</span></label><input id="p-title" type="text" value="${esc(u.title || "")}" placeholder="Licensed Real Estate Salesperson"></div>
        </div>
        <div class="row">
          <div class="field"><label for="p-phone">Cell phone (call &amp; text)</label><input id="p-phone" type="tel" value="${esc(u.phone || "")}"></div>
          <div class="field"><label for="p-email">Email for offers</label><input id="p-email" type="email" value="${esc(u.contactEmail || u.email || "")}"></div>
          <div class="field"><label for="p-web">Website <span class="hint">(optional)</span></label><input id="p-web" type="url" value="${esc(u.website || "")}"></div>
        </div>
        <button class="btn">Save contact card</button>
      </form>
    </div>

    <div class="card section">
      <h2>Your open house videos</h2>
      <p class="lead">Record these once — they're used on every listing. Use the suggested lines or your own words. You can record right here with your camera or upload a video from your phone.</p>
      <div id="slots"></div>
    </div>

    <div class="card section">
      <h2>Change password</h2>
      <form id="pw-form" class="row">
        <div class="field"><label for="pw-cur">Current password</label><input id="pw-cur" type="password" autocomplete="current-password" required></div>
        <div class="field"><label for="pw-new">New password</label><input id="pw-new" type="password" autocomplete="new-password" minlength="8" required></div>
        <div class="field" style="align-self:end"><button class="btn ghost">Update password</button></div>
      </form>
    </div>`;

  $("#p-photo").onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      toast("Uploading photo…");
      const url = await uploadMedia("image", f);
      await saveProfile({ photo: url });
      $("#p-photo-prev").innerHTML = `<img src="${esc(url)}" alt="">`;
    } catch (err) { toast(err.message, true); }
  };
  $("#p-form").onsubmit = async (e) => {
    e.preventDefault();
    await saveProfile({
      name: $("#p-name").value, company: $("#p-company").value, title: $("#p-title").value,
      phone: $("#p-phone").value, email: $("#p-email").value, website: $("#p-web").value,
    });
    renderSlots();
  };
  $("#pw-form").onsubmit = async (e) => {
    e.preventDefault();
    try { await api("/api/me/password", { method: "POST", body: { current: $("#pw-cur").value, password: $("#pw-new").value } }); toast("Password updated"); e.target.reset(); }
    catch (err) { toast(err.message, true); }
  };
  renderSlots();
}

async function saveProfile(patch) {
  try {
    const { user } = await api("/api/me", { method: "PUT", body: patch });
    state.user = user;
    toast("Saved");
  } catch (e) { toast(e.message, true); throw e; }
}

function renderSlots() {
  const u = state.user;
  $("#slots").innerHTML = VIDEO_SLOTS.map((s) => `
    <div class="video-slot" data-key="${s.key}">
      <div>${u[s.key] ? `<video src="${esc(u[s.key])}" controls playsinline preload="metadata"></video>` : `<div class="empty">No video yet</div>`}</div>
      <div>
        <h3 style="margin-bottom:2px">${s.title}</h3>
        <div class="muted" style="font-size:14px">${s.when}</div>
        <div class="suggest"><b>Suggested:</b> ${s.script(u)}</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <button class="btn small rec">● Record with camera</button>
          <label class="btn small ghost file-btn">Upload video<input type="file" accept="video/*"></label>
          ${u[s.key] ? `<button class="btn small danger del">Remove</button>` : ""}
          <span class="up-status hint"></span>
        </div>
        ${s.cue && u[s.key] ? `
          <div style="margin-top:10px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">
            <button class="btn small ghost set-cue">⏱ Set name moment</button>
            <span class="hint">Name appears at <b class="cue-val">${u[s.cue] != null ? fmtTime(u[s.cue]) : "not set (shows at the end)"}</b></span>
          </div>
          <div class="hint" style="margin-top:4px">${s.cueHelp}</div>` : ""}
      </div>
    </div>`).join("");

  $$(".video-slot").forEach((el) => {
    const slot = VIDEO_SLOTS.find((s) => s.key === el.dataset.key);
    const status = $(".up-status", el);
    const store = async (blob) => {
      try {
        status.textContent = "Uploading…";
        const url = await uploadMedia("video", blob, (p) => (status.textContent = `Uploading ${Math.round(p * 100)}%`));
        await saveProfile({ [slot.key]: url, ...(slot.cue ? { [slot.cue]: null } : {}) });
        renderSlots();
      } catch (e) { status.textContent = ""; toast(e.message, true); }
    };
    $(".rec", el).onclick = async () => {
      const blob = await recordVideo({ title: slot.title.replace(/^\d · /, ""), script: slot.script(state.user) });
      if (blob) store(blob);
    };
    $("input[type=file]", el).onchange = (e) => e.target.files[0] && store(e.target.files[0]);
    $(".del", el)?.addEventListener("click", async () => { await saveProfile({ [slot.key]: null }); renderSlots(); });
    $(".set-cue", el)?.addEventListener("click", async () => {
      const t = $("video", el).currentTime;
      await saveProfile({ [slot.cue]: Math.round(t * 10) / 10 });
      $(".cue-val", el).textContent = fmtTime(t);
    });
  });
}

// ------------------------------------------------------------------ team

async function renderTeam() {
  const { team } = await api("/api/team");
  app.innerHTML = `
    <div class="page-head"><h1>Team</h1></div>
    <p class="muted">Add agents who can create their own open houses. Each agent sees only their own listings, visitors and offers; admins see everything.</p>
    <div class="table-wrap" style="margin-bottom:18px"><table>
      <thead><tr><th>Name</th><th>Email</th><th>Role</th><th></th></tr></thead>
      <tbody>${team.map((m) => `<tr><td>${esc(m.name || "")}</td><td>${esc(m.email)}</td><td>${m.role}</td><td>${m.id !== state.user.id ? `<button class="btn small danger" data-del="${m.id}">Remove</button>` : ""}</td></tr>`).join("")}</tbody>
    </table></div>
    <form class="card" id="t-form">
      <h3>Add an agent</h3>
      <div class="row">
        <div class="field"><label for="t-name">Name</label><input id="t-name" type="text" required></div>
        <div class="field"><label for="t-email">Email</label><input id="t-email" type="email" required></div>
        <div class="field"><label for="t-pass">Temporary password</label><input id="t-pass" type="text" minlength="8" required></div>
      </div>
      <label class="check"><input type="checkbox" id="t-admin"> Make admin</label>
      <button class="btn">Add agent</button>
    </form>`;
  $$("[data-del]").forEach((b) => (b.onclick = async () => {
    if (!confirm("Remove this agent's account? Their listings stay in the system.")) return;
    await api(`/api/team/${b.dataset.del}`, { method: "DELETE" });
    renderTeam();
  }));
  $("#t-form").onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api("/api/team", { method: "POST", body: { name: $("#t-name").value, email: $("#t-email").value, password: $("#t-pass").value, admin: $("#t-admin").checked } });
      toast("Agent added — send them the sign-in link and temporary password.");
      renderTeam();
    } catch (err) { toast(err.message, true); }
  };
}

boot().catch((e) => { app.innerHTML = `<p class="error">${esc(e.message)}</p>`; });
