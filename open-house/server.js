// Online Open House server. Plain Node (no framework).
//   node server.js            → http://localhost:3000/admin
// Environment: see README.md (.env is loaded if present).
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";

loadDotEnv();

const { DB, newId, slugify } = await import("./lib/db.js");
const auth = await import("./lib/auth.js");
const v = await import("./lib/validate.js");
const ai = await import("./lib/ai.js");
const mls = await import("./lib/mls.js");
const { notifyAgent, notifyConfigured } = await import("./lib/notify.js");

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(HERE, "public");
const DATA = path.resolve(process.env.DATA_DIR || path.join(HERE, "data"));
const UPLOADS = path.join(DATA, "uploads");
const PRIVATE = path.join(DATA, "private");
fs.mkdirSync(UPLOADS, { recursive: true });
fs.mkdirSync(PRIVATE, { recursive: true });

const db = new DB(DATA);
const PORT = Number(process.env.PORT || 3000);

// ------------------------------------------------------------------ media types

const MEDIA = {
  video: { max: 4 * 1024 ** 3, types: { "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm", "video/x-m4v": "m4v" } },
  image: { max: 30 * 1024 ** 2, types: { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" } },
  audio: {
    max: 200 * 1024 ** 2,
    types: { "audio/webm": "webm", "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/aac": "aac", "audio/mpeg": "mp3", "audio/ogg": "ogg", "audio/wav": "wav", "audio/x-wav": "wav" },
  },
};
const DOC_TYPES = {
  "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/heic": "heic", "image/heif": "heif", "image/webp": "webp",
  "application/msword": "doc", "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "text/csv": "csv", "application/vnd.ms-excel": "xls", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
};
const EXT_TYPE = {
  mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm", m4v: "video/x-m4v",
  jpg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif",
  m4a: "audio/mp4", aac: "audio/aac", mp3: "audio/mpeg", ogg: "audio/ogg", wav: "audio/wav",
  pdf: "application/pdf", heic: "image/heic", heif: "image/heif", doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", csv: "text/csv",
  xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  html: "text/html; charset=utf-8", css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8",
  svg: "image/svg+xml", ico: "image/x-icon", json: "application/json", webmanifest: "application/manifest+json",
};
const baseType = (ct) => String(ct || "").split(";")[0].trim().toLowerCase();

// ------------------------------------------------------------------ helpers

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function send(res, status, body, headers = {}) {
  const isObj = body !== null && typeof body === "object" && !Buffer.isBuffer(body);
  res.writeHead(status, {
    "Content-Type": isObj ? "application/json; charset=utf-8" : "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
    ...headers,
  });
  res.end(isObj ? JSON.stringify(body) : body);
}

async function readJson(req, limit = 1024 * 1024) {
  if (!baseType(req.headers["content-type"]).includes("json")) throw new HttpError(415, "Expected JSON.");
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new HttpError(413, "Request too large.");
    chunks.push(c);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"); }
  catch { throw new HttpError(400, "Invalid JSON."); }
}

/** Stream a raw request body to disk with a size cap. */
async function saveBody(req, dest, max) {
  const declared = Number(req.headers["content-length"] || 0);
  if (declared > max) throw new HttpError(413, `File too large (max ${Math.round(max / 1024 ** 2)} MB).`);
  let size = 0;
  const limiter = new Transform({
    transform(chunk, _enc, cb) {
      size += chunk.length;
      if (size > max) cb(new HttpError(413, `File too large (max ${Math.round(max / 1024 ** 2)} MB).`));
      else cb(null, chunk);
    },
  });
  try {
    await pipeline(req, limiter, fs.createWriteStream(dest));
  } catch (e) {
    fs.rmSync(dest, { force: true });
    throw e instanceof HttpError ? e : new HttpError(400, "Upload interrupted.");
  }
  if (!size) { fs.rmSync(dest, { force: true }); throw new HttpError(400, "Empty file."); }
  return size;
}

function serveFile(req, res, file, type, extraHeaders = {}) {
  let stat;
  try { stat = fs.statSync(file); } catch { return send(res, 404, "Not found"); }
  if (!stat.isFile()) return send(res, 404, "Not found");
  const headers = {
    "Content-Type": type,
    "Accept-Ranges": "bytes",
    "X-Content-Type-Options": "nosniff",
    "Last-Modified": stat.mtime.toUTCString(),
    ...extraHeaders,
  };
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
  if (range) {
    let start = range[1] === "" ? stat.size - Number(range[2]) : Number(range[1]);
    let end = range[1] !== "" && range[2] !== "" ? Number(range[2]) : stat.size - 1;
    if (range[1] === "") end = stat.size - 1;
    start = Math.max(0, start);
    end = Math.min(end, stat.size - 1);
    if (start > end || start >= stat.size) {
      res.writeHead(416, { "Content-Range": `bytes */${stat.size}` });
      return res.end();
    }
    res.writeHead(206, { ...headers, "Content-Range": `bytes ${start}-${end}/${stat.size}`, "Content-Length": end - start + 1 });
    if (req.method === "HEAD") return res.end();
    return fs.createReadStream(file, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...headers, "Content-Length": stat.size });
  if (req.method === "HEAD") return res.end();
  fs.createReadStream(file).pipe(res);
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

function origin(req) {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/+$/, "");
  const proto = (req.headers["x-forwarded-proto"] || "").split(",")[0] || (req.socket.encrypted ? "https" : "http");
  return `${proto}://${req.headers["x-forwarded-host"] || req.headers.host}`;
}

function isSecure(req) {
  return (req.headers["x-forwarded-proto"] || "").startsWith("https") || !!req.socket.encrypted || String(process.env.PUBLIC_URL || "").startsWith("https");
}

function clientIp(req) {
  return (req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket.remoteAddress || "?";
}

// Simple per-IP rate limit for public endpoints.
const buckets = new Map();
function rateLimit(req, key, perMinute) {
  const id = `${key}:${clientIp(req)}`;
  const now = Date.now();
  const b = buckets.get(id) || { n: 0, reset: now + 60_000 };
  if (now > b.reset) { b.n = 0; b.reset = now + 60_000; }
  b.n++;
  buckets.set(id, b);
  if (b.n > perMinute) throw new HttpError(429, "Too many requests — please wait a minute and try again.");
}
setInterval(() => { const now = Date.now(); for (const [k, b] of buckets) if (now > b.reset) buckets.delete(k); }, 300_000).unref();

function requireUser(req) {
  const u = auth.sessionUser(db, req);
  if (!u) throw new HttpError(401, "Please sign in.");
  return u;
}

/** Mutating calls from the dashboard must carry this header (blocks cross-site form posts). */
function requireXhr(req) {
  if (req.headers["x-requested-with"] !== "openhouse") throw new HttpError(403, "Missing request header.");
}

function ownListing(user, id) {
  const l = db.get("listings", id);
  if (!l || (l.agentId !== user.id && user.role !== "admin")) throw new HttpError(404, "Listing not found.");
  return l;
}

const PROFILE_FIELDS = ["name", "company", "phone", "email", "title", "license", "website", "photo", "brandColor",
  "introVideo", "introNameCue", "thanksVideo", "thanksNameCue", "scheduleVideo", "offerVideo"];

function publicAgent(u) {
  if (!u) return null;
  const out = {};
  for (const k of PROFILE_FIELDS) out[k] = u[k] ?? null;
  out.email = u.contactEmail || u.email;
  return out;
}

const LISTING_FIELDS = ["address", "mls", "price", "beds", "baths", "sqft", "yearBuilt", "lot", "description",
  "video", "duration", "doorPhoto", "homePhoto", "agentSharePhoto", "shareCard", "shareSquare", "videoAudio", "status", "headline"];

function sanitizeSegments(segs, duration) {
  if (!Array.isArray(segs)) return undefined;
  return segs.slice(0, 80).map((s) => ({
    id: v.str(s.id, 20) || newId(6),
    room: v.str(s.room, 60) || "Room",
    start: Math.max(0, Number(s.start) || 0),
    end: Math.max(0, Number(s.end) || 0),
    details: (Array.isArray(s.details) ? s.details : []).map((d) => v.str(d, 200)).filter(Boolean).slice(0, 8),
    script: v.text(s.script, 3000),
    audio: typeof s.audio === "string" && s.audio.startsWith("/media/") ? s.audio : null,
    audioDuration: Number(s.audioDuration) || null,
    stale: !!s.stale,
  })).filter((s) => !duration || s.start < duration).sort((a, b) => a.start - b.start);
}

function publicListing(l) {
  const agent = db.get("users", l.agentId);
  return {
    slug: l.slug,
    address: l.address,
    headline: l.headline || "",
    mls: l.mls,
    price: l.price, beds: l.beds, baths: l.baths, sqft: l.sqft, yearBuilt: l.yearBuilt, lot: l.lot,
    description: l.description,
    video: l.video, duration: l.duration, videoAudio: l.videoAudio || "mute",
    doorPhoto: l.doorPhoto || l.homePhoto || null,
    homePhoto: l.homePhoto || null,
    segments: (l.segments || []).map(({ id, room, start, end, details, script, audio, audioDuration }) =>
      ({ id, room, start, end, details, script, audio, audioDuration })),
    status: l.status,
    agent: publicAgent(agent),
  };
}

function leadCounts(listingId) {
  return {
    leads: db.filter("leads", (x) => x.listingId === listingId).length,
    offers: db.filter("offers", (x) => x.listingId === listingId && x.submitted).length,
  };
}

// ------------------------------------------------------------------ routes

const routes = [];
const route = (method, pattern, handler) => {
  const keys = [];
  const re = new RegExp("^" + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return "([^/]+)"; }) + "/?$");
  routes.push({ method, re, keys, handler });
};

// ---- pages
route("GET", "/", (req, res) => send(res, 302, "", { Location: "/admin" }));
route("GET", "/admin", (req, res) => serveFile(req, res, path.join(PUBLIC, "admin.html"), EXT_TYPE.html, { "X-Frame-Options": "DENY", "Cache-Control": "no-cache" }));
route("GET", "/h/:slug", (req, res, p) => {
  const l = db.find("listings", (x) => x.slug === p.slug);
  const user = auth.sessionUser(db, req);
  const canPreview = l && user && (l.agentId === user.id || user.role === "admin");
  if (!l || (l.status !== "published" && !canPreview)) {
    return send(res, 404, "<!doctype html><meta name=viewport content='width=device-width'><title>Open house not found</title><body style='font-family:system-ui;padding:40px;text-align:center'><h1>This open house isn't available</h1><p>The link may be old or the listing has closed.</p></body>", { "Content-Type": EXT_TYPE.html });
  }
  const agent = db.get("users", l.agentId) || {};
  const base = origin(req);
  const img = l.shareCard || l.homePhoto || l.doorPhoto || agent.photo || "";
  const priceTxt = l.price ? ` · $${Number(String(l.price).replace(/[^\d.]/g, "")).toLocaleString("en-US")}` : "";
  const desc = `Step inside ${l.address} — a guided virtual open house with ${agent.name || "your agent"}${agent.company ? ` of ${agent.company}` : ""}. Tap "Enter here" to start your walkthrough.`;
  const html = fs.readFileSync(path.join(PUBLIC, "tour.html"), "utf8")
    .replaceAll("{{TITLE}}", esc(`Virtual Open House · ${l.address}${priceTxt}`))
    .replaceAll("{{DESC}}", esc(desc))
    .replaceAll("{{IMAGE}}", esc(img ? base + img : ""))
    .replaceAll("{{URL}}", esc(`${base}/h/${l.slug}`))
    .replaceAll("{{SLUG}}", esc(l.slug));
  send(res, 200, html, { "Content-Type": EXT_TYPE.html, "Cache-Control": "no-cache" });
});

// ---- account
route("GET", "/api/me", (req, res) => {
  const u = auth.sessionUser(db, req);
  send(res, 200, {
    user: auth.publicUser(u),
    setup: {
      ai: ai.aiConfigured(),
      mls: mls.mlsConfigured(),
      notify: notifyConfigured(),
      firstUser: db.all("users").length === 0,
      signupCode: !!process.env.SIGNUP_CODE,
    },
  });
});

route("POST", "/api/signup", async (req, res) => {
  rateLimit(req, "auth", 10);
  const b = await readJson(req);
  const first = db.all("users").length === 0;
  if (!first) {
    if (!process.env.SIGNUP_CODE) throw new HttpError(403, "Sign-ups are closed. Ask your admin to add you on the Team page.");
    if (String(b.code || "") !== process.env.SIGNUP_CODE) throw new HttpError(403, "That sign-up code isn't right.");
  }
  const email = v.str(b.email, 120).toLowerCase();
  if (!v.isEmail(email)) throw new HttpError(400, "Enter a valid email.");
  if (String(b.password || "").length < 8) throw new HttpError(400, "Password must be at least 8 characters.");
  if (db.find("users", (u) => u.email === email)) throw new HttpError(409, "That email already has an account.");
  const user = db.insert("users", {
    email, name: v.str(b.name, 100), passHash: auth.hashPassword(b.password), role: first ? "admin" : "agent",
  });
  const s = auth.createSession(db, user.id);
  send(res, 200, { user: auth.publicUser(user) }, { "Set-Cookie": auth.sessionCookie(s.token, s.expires, isSecure(req)) });
});

route("POST", "/api/login", async (req, res) => {
  rateLimit(req, "auth", 10);
  const b = await readJson(req);
  const user = db.find("users", (u) => u.email === v.str(b.email, 120).toLowerCase());
  if (!user || !auth.verifyPassword(b.password, user.passHash)) throw new HttpError(401, "Email or password is incorrect.");
  const s = auth.createSession(db, user.id);
  send(res, 200, { user: auth.publicUser(user) }, { "Set-Cookie": auth.sessionCookie(s.token, s.expires, isSecure(req)) });
});

route("POST", "/api/logout", (req, res) => {
  auth.destroySession(db, req);
  send(res, 200, { ok: true }, { "Set-Cookie": auth.clearCookie() });
});

route("PUT", "/api/me", async (req, res) => {
  requireXhr(req);
  const user = requireUser(req);
  const b = await readJson(req);
  const patch = {};
  for (const k of PROFILE_FIELDS) {
    if (!(k in b)) continue;
    if (k.endsWith("NameCue")) patch[k] = b[k] === null || b[k] === "" ? null : Math.max(0, Number(b[k]) || 0);
    else if (["photo", "introVideo", "thanksVideo", "scheduleVideo", "offerVideo"].includes(k)) patch[k] = typeof b[k] === "string" && b[k].startsWith("/media/") ? b[k] : null;
    else patch[k] = v.str(b[k], 200);
  }
  if ("email" in patch) { patch.contactEmail = patch.email; delete patch.email; }
  const u = db.update("users", user.id, patch);
  send(res, 200, { user: auth.publicUser(u) });
});

route("POST", "/api/me/password", async (req, res) => {
  requireXhr(req);
  const user = requireUser(req);
  const b = await readJson(req);
  if (!auth.verifyPassword(b.current, user.passHash)) throw new HttpError(400, "Current password is incorrect.");
  if (String(b.password || "").length < 8) throw new HttpError(400, "New password must be at least 8 characters.");
  db.update("users", user.id, { passHash: auth.hashPassword(b.password) });
  send(res, 200, { ok: true });
});

// ---- team (admin)
route("GET", "/api/team", (req, res) => {
  const user = requireUser(req);
  if (user.role !== "admin") throw new HttpError(403, "Admins only.");
  send(res, 200, { team: db.all("users").map(auth.publicUser) });
});
route("POST", "/api/team", async (req, res) => {
  requireXhr(req);
  const user = requireUser(req);
  if (user.role !== "admin") throw new HttpError(403, "Admins only.");
  const b = await readJson(req);
  const email = v.str(b.email, 120).toLowerCase();
  if (!v.isEmail(email)) throw new HttpError(400, "Enter a valid email.");
  if (String(b.password || "").length < 8) throw new HttpError(400, "Temporary password must be at least 8 characters.");
  if (db.find("users", (u) => u.email === email)) throw new HttpError(409, "That email already has an account.");
  const u = db.insert("users", { email, name: v.str(b.name, 100), passHash: auth.hashPassword(b.password), role: b.admin ? "admin" : "agent" });
  send(res, 200, { user: auth.publicUser(u) });
});
route("DELETE", "/api/team/:id", (req, res, p) => {
  requireXhr(req);
  const user = requireUser(req);
  if (user.role !== "admin") throw new HttpError(403, "Admins only.");
  if (p.id === user.id) throw new HttpError(400, "You can't remove yourself.");
  db.remove("users", p.id);
  db.data.sessions = db.data.sessions.filter((s) => s.userId !== p.id);
  db.save();
  send(res, 200, { ok: true });
});

// ---- uploads (agent media)
route("PUT", "/api/upload", async (req, res, _p, url) => {
  requireXhr(req);
  requireUser(req);
  const kind = url.searchParams.get("kind");
  const spec = MEDIA[kind];
  if (!spec) throw new HttpError(400, "Unknown upload kind.");
  const ext = spec.types[baseType(req.headers["content-type"])];
  if (!ext) throw new HttpError(415, `That ${kind} format isn't supported.`);
  const name = `${newId(12)}.${ext}`;
  await saveBody(req, path.join(UPLOADS, name), spec.max);
  send(res, 200, { url: `/media/${name}` });
});

route("GET", "/media/:file", (req, res, p) => {
  const m = /^([\w-]+)\.(\w+)$/.exec(p.file);
  if (!m || !EXT_TYPE[m[2]] || ["html", "js", "css", "svg"].includes(m[2])) return send(res, 404, "Not found");
  serveFile(req, res, path.join(UPLOADS, p.file), EXT_TYPE[m[2]], { "Cache-Control": "public, max-age=31536000, immutable" });
});

// ---- listings
route("GET", "/api/listings", (req, res) => {
  const user = requireUser(req);
  const list = db.filter("listings", (l) => l.agentId === user.id || user.role === "admin")
    .map((l) => ({ ...l, ...leadCounts(l.id), agentName: db.get("users", l.agentId)?.name || "" }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  send(res, 200, { listings: list });
});

route("POST", "/api/listings", async (req, res) => {
  requireXhr(req);
  const user = requireUser(req);
  const b = await readJson(req);
  const address = v.str(b.address, 250);
  if (!address) throw new HttpError(400, "Enter the home's address.");
  const l = db.insert("listings", {
    agentId: user.id, slug: slugify(address), address, mls: v.str(b.mls, 40), status: "draft", segments: [], videoAudio: "mute",
  });
  send(res, 200, { listing: l });
});

route("GET", "/api/listings/:id", (req, res, p) => {
  const user = requireUser(req);
  const l = ownListing(user, p.id);
  send(res, 200, { listing: { ...l, ...leadCounts(l.id) } });
});

route("PUT", "/api/listings/:id", async (req, res, p) => {
  requireXhr(req);
  const user = requireUser(req);
  const l = ownListing(user, p.id);
  const b = await readJson(req, 4 * 1024 * 1024);
  const patch = {};
  for (const k of LISTING_FIELDS) {
    if (!(k in b)) continue;
    if (["video", "doorPhoto", "homePhoto", "agentSharePhoto", "shareCard", "shareSquare"].includes(k)) {
      patch[k] = typeof b[k] === "string" && b[k].startsWith("/media/") ? b[k] : null;
    } else if (k === "duration") patch[k] = Math.max(0, Number(b[k]) || 0);
    else if (k === "status") patch[k] = b[k] === "published" ? "published" : "draft";
    else if (k === "videoAudio") patch[k] = ["mute", "low", "full"].includes(b[k]) ? b[k] : "mute";
    else if (k === "description") patch[k] = v.text(b[k], 6000);
    else patch[k] = v.str(b[k], 250);
  }
  if ("research" in b && b.research && typeof b.research === "object") {
    patch.research = JSON.parse(JSON.stringify(b.research).slice(0, 200_000));
  }
  const segs = sanitizeSegments(b.segments, patch.duration ?? l.duration);
  if (segs) patch.segments = segs;
  if (patch.status === "published" && !(patch.video ?? l.video)) throw new HttpError(400, "Upload the walkthrough video before publishing.");
  const updated = db.update("listings", l.id, patch);
  send(res, 200, { listing: { ...updated, ...leadCounts(l.id) } });
});

route("DELETE", "/api/listings/:id", (req, res, p) => {
  requireXhr(req);
  const user = requireUser(req);
  const l = ownListing(user, p.id);
  db.remove("listings", l.id);
  send(res, 200, { ok: true });
});

route("POST", "/api/listings/:id/research", async (req, res, p) => {
  requireXhr(req);
  const user = requireUser(req);
  const l = ownListing(user, p.id);
  const b = await readJson(req, 512 * 1024);
  let feed = null;
  try { feed = await mls.lookupMls(l.mls); } catch (e) { console.warn("MLS lookup failed:", e.message); }
  const research = await ai.researchListing({
    address: l.address, mls: l.mls, mlsText: mls.mlsToText(feed), pasted: v.text(b.pasted, 30000),
  });
  research.mlsFeed = feed;
  const f = research.facts || {};
  const patch = { research, mlsPasted: v.text(b.pasted, 30000) };
  // Fill empty basics from what was found (never overwrite the agent's entries).
  for (const k of ["price", "beds", "baths", "sqft", "yearBuilt", "lot"]) {
    if (!l[k] && (feed?.[k] || f[k])) patch[k] = v.str(feed?.[k] ?? f[k], 60);
  }
  if (!l.description && (feed?.remarks || research.summary)) patch.description = v.text(feed?.remarks || research.summary, 6000);
  const updated = db.update("listings", l.id, patch);
  send(res, 200, { listing: updated });
});

route("POST", "/api/listings/:id/analyze", async (req, res, p) => {
  requireXhr(req);
  const user = requireUser(req);
  const l = ownListing(user, p.id);
  const b = await readJson(req, 60 * 1024 * 1024);
  const duration = Number(b.duration) || l.duration;
  if (!duration) throw new HttpError(400, "Video length is unknown — reload the video and try again.");
  const frames = (Array.isArray(b.frames) ? b.frames : [])
    .filter((f) => typeof f?.data === "string" && /^[A-Za-z0-9+/=]+$/.test(f.data.slice(0, 200)))
    .slice(0, 90)
    .map((f) => ({ t: Number(f.t) || 0, data: f.data }));
  if (frames.length < 2) throw new HttpError(400, "Couldn't read frames from the video.");
  const segs = await ai.analyzeTour(l, user, frames, duration);
  const segments = segs.map((s) => ({ ...s, id: newId(6), audio: null, audioDuration: null }));
  const updated = db.update("listings", l.id, { segments, duration });
  send(res, 200, { listing: updated });
});

route("POST", "/api/listings/:id/scripts", async (req, res, p) => {
  requireXhr(req);
  const user = requireUser(req);
  const l = ownListing(user, p.id);
  const b = await readJson(req);
  if (!l.segments?.length) throw new HttpError(400, "Add rooms first.");
  const only = b.segmentId ? v.str(b.segmentId, 20) : null;
  const out = await ai.rewriteScripts(l, user, l.segments, v.text(b.instruction, 500), only);
  const byId = new Map(out.map((s) => [s.id, s]));
  const segments = l.segments.map((s) => {
    const n = byId.get(s.id);
    if (!n) return s;
    const changed = n.script.trim() !== (s.script || "").trim();
    return { ...s, script: v.text(n.script, 3000), details: n.details.map((d) => v.str(d, 200)).slice(0, 8), stale: !!s.audio && (changed || !!s.stale) };
  });
  const updated = db.update("listings", l.id, { segments });
  send(res, 200, { listing: updated });
});

// ---- leads & offers (agent side)
function visibleListingIds(user) {
  return new Set(db.filter("listings", (l) => l.agentId === user.id || user.role === "admin").map((l) => l.id));
}

route("GET", "/api/leads", (req, res, _p, url) => {
  const user = requireUser(req);
  const ids = visibleListingIds(user);
  const lid = url.searchParams.get("listing");
  const leads = db.filter("leads", (x) => ids.has(x.listingId) && (!lid || x.listingId === lid))
    .map((x) => ({ ...x, token: undefined, address: db.get("listings", x.listingId)?.address || "" }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  send(res, 200, { leads });
});

route("GET", "/api/leads.csv", (req, res) => {
  const user = requireUser(req);
  const ids = visibleListingIds(user);
  const cols = ["createdAt", "address", "firstName", "lastName", "email", "phone", "hasAgent", "agentName", "agentCompany", "agentPhone", "furthest"];
  const q = (s) => {
    let t = String(s ?? "");
    if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; // stop spreadsheet formula injection
    return `"${t.replace(/"/g, '""')}"`;
  };
  const rows = db.filter("leads", (x) => ids.has(x.listingId)).map((x) => {
    const r = { ...x, address: db.get("listings", x.listingId)?.address || "", hasAgent: x.hasAgent ? "yes" : "no" };
    return cols.map((c) => q(r[c])).join(",");
  });
  send(res, 200, [cols.join(","), ...rows].join("\r\n"), {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="open-house-leads.csv"`,
  });
});

function offerForAgent(o) {
  const { uploadToken, ...rest } = o;
  return { ...rest, address_listing: db.get("listings", o.listingId)?.address || "" };
}

route("GET", "/api/offers", (req, res) => {
  const user = requireUser(req);
  const ids = visibleListingIds(user);
  const offers = db.filter("offers", (o) => ids.has(o.listingId) && o.submitted)
    .map(offerForAgent).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  send(res, 200, { offers });
});

route("PUT", "/api/offers/:id", async (req, res, p) => {
  requireXhr(req);
  const user = requireUser(req);
  const o = db.get("offers", p.id);
  if (!o || !visibleListingIds(user).has(o.listingId)) throw new HttpError(404, "Offer not found.");
  const b = await readJson(req);
  const status = ["new", "reviewing", "countered", "accepted", "declined"].includes(b.status) ? b.status : o.status;
  send(res, 200, { offer: offerForAgent(db.update("offers", o.id, { status, agentNotes: v.text(b.agentNotes ?? o.agentNotes, 3000) })) });
});

route("GET", "/api/offers/:id/files/:fid", (req, res, p) => {
  const user = requireUser(req);
  const o = db.get("offers", p.id);
  if (!o || !visibleListingIds(user).has(o.listingId)) throw new HttpError(404, "Not found.");
  const f = (o.files || []).find((x) => x.id === p.fid);
  if (!f) throw new HttpError(404, "Not found.");
  const safeName = f.name.replace(/[^\w.\- ]/g, "_");
  serveFile(req, res, path.join(PRIVATE, o.id, f.stored), EXT_TYPE[f.stored.split(".").pop()] || "application/octet-stream", {
    "Content-Disposition": `attachment; filename="${safeName}"`,
    "Cache-Control": "private, no-store",
  });
});

// ---- public (visitors)
function publishedBySlug(slug, req) {
  const l = db.find("listings", (x) => x.slug === slug);
  if (!l) throw new HttpError(404, "Open house not found.");
  if (l.status !== "published") {
    const u = auth.sessionUser(db, req);
    if (!u || (u.id !== l.agentId && u.role !== "admin")) throw new HttpError(404, "Open house not found.");
  }
  return l;
}

route("GET", "/api/public/listings/:slug", (req, res, p) => {
  send(res, 200, { listing: publicListing(publishedBySlug(p.slug, req)) });
});

route("POST", "/api/public/listings/:slug/register", async (req, res, p) => {
  rateLimit(req, "register", 12);
  const l = publishedBySlug(p.slug, req);
  const { value, errors } = v.validateRegistration(await readJson(req));
  if (errors.length) throw new HttpError(400, errors.join(" "));
  const token = newId(16);
  const lead = db.insert("leads", { ...value, listingId: l.id, agentId: l.agentId, token, furthest: "registered", events: [] });
  const agent = db.get("users", l.agentId);
  notifyAgent(agent?.contactEmail || agent?.email, `New open house visitor: ${value.firstName} ${value.lastName} — ${l.address}`, [
    `${value.firstName} ${value.lastName} just signed in to your virtual open house at ${l.address}.`,
    `Email: ${value.email}`, `Phone: ${value.phone}`,
    value.hasAgent ? `Has an agent: ${value.agentName} (${value.agentCompany}) ${value.agentPhone}` : "Not working with an agent.",
  ]);
  send(res, 200, { leadId: lead.id, token });
});

const STAGES = ["registered", "intro", "tour", "finished", "offer_opened", "offer_sent"];
route("POST", "/api/public/leads/:id/event", async (req, res, p) => {
  rateLimit(req, "event", 60);
  const b = await readJson(req, 4096);
  const lead = db.get("leads", p.id);
  if (!lead || lead.token !== b.token) throw new HttpError(404, "Not found.");
  const type = STAGES.includes(b.type) ? b.type : null;
  if (!type) throw new HttpError(400, "Unknown event.");
  const events = (lead.events || []).slice(-50);
  events.push({ type, at: new Date().toISOString(), room: v.str(b.room, 60) || undefined });
  const furthest = STAGES.indexOf(type) > STAGES.indexOf(lead.furthest) ? type : lead.furthest;
  db.update("leads", lead.id, { events, furthest });
  send(res, 200, { ok: true });
});

route("POST", "/api/public/listings/:slug/offers", async (req, res, p) => {
  rateLimit(req, "offer", 6);
  const l = publishedBySlug(p.slug, req);
  const b = await readJson(req, 64 * 1024);
  const { value, errors } = v.validateOffer(b);
  if (errors.length) throw new HttpError(400, errors.join(" "));
  const lead = b.leadId ? db.get("leads", b.leadId) : null;
  const uploadToken = newId(18);
  const offer = db.insert("offers", {
    ...value, listingId: l.id, agentId: l.agentId, leadId: lead && lead.token === b.leadToken ? lead.id : null,
    status: "new", files: [], submitted: false, uploadToken,
  });
  send(res, 200, { offerId: offer.id, uploadToken });
});

route("PUT", "/api/public/offers/:id/files", async (req, res, p, url) => {
  rateLimit(req, "offerfile", 30);
  const o = db.get("offers", p.id);
  if (!o || o.uploadToken !== url.searchParams.get("token") || o.submitted) throw new HttpError(404, "Not found.");
  if ((o.files || []).length >= 20) throw new HttpError(400, "Too many files.");
  const kind = url.searchParams.get("kind") === "funds" ? "funds" : "preapproval";
  const ext = DOC_TYPES[baseType(req.headers["content-type"])];
  if (!ext) throw new HttpError(415, "Please upload a PDF, photo, Word or Excel file.");
  const fid = newId(8);
  const dir = path.join(PRIVATE, o.id);
  fs.mkdirSync(dir, { recursive: true });
  const stored = `${fid}.${ext}`;
  const size = await saveBody(req, path.join(dir, stored), 40 * 1024 ** 2);
  const files = [...(o.files || []), { id: fid, kind, name: v.str(url.searchParams.get("name"), 150) || stored, stored, size }];
  db.update("offers", o.id, { files });
  send(res, 200, { ok: true, fileId: fid });
});

route("POST", "/api/public/offers/:id/submit", async (req, res, p) => {
  const b = await readJson(req, 4096);
  const o = db.get("offers", p.id);
  if (!o || o.uploadToken !== b.token) throw new HttpError(404, "Not found.");
  if (!o.submitted) {
    db.update("offers", o.id, { submitted: true, submittedAt: new Date().toISOString() });
    if (o.leadId) {
      const lead = db.get("leads", o.leadId);
      if (lead) db.update("leads", lead.id, { furthest: "offer_sent" });
    }
    const l = db.get("listings", o.listingId);
    const agent = db.get("users", o.agentId);
    const $ = (n) => (n === null || n === undefined ? "—" : `$${Number(n).toLocaleString("en-US")}`);
    notifyAgent(agent?.contactEmail || agent?.email, `New offer on ${l?.address}: ${$(o.offerPrice)}`, [
      `Buyers: ${o.buyers.join(", ")}`, `Offer: ${$(o.offerPrice)}`, `Total down: ${$(o.totalDown)} (on contract ${$(o.depositOnContract)}, at closing ${$(o.dueAtClosing)})`,
      `Financing: ${o.financing || "—"} ${o.lender ? "· " + o.lender : ""} ${o.preApprovalAmount ? "· pre-approved " + $(o.preApprovalAmount) : ""}`,
      `Contingencies: ${[o.contingencies.inspection && "inspection", o.contingencies.appraisal && "appraisal", o.contingencies.sellerConcession && `seller concession ${o.contingencies.sellerConcessionPct}%`].filter(Boolean).join(", ") || "none"}`,
      `Documents attached: ${o.files.length}`, `Email: ${o.email} · Phone: ${o.phone}`,
      "Open your dashboard to review the offer and download documents.",
    ]);
  }
  send(res, 200, { ok: true });
});

route("GET", "/healthz", (req, res) => send(res, 200, "ok"));

// ------------------------------------------------------------------ static + dispatch

function serveStatic(req, res, pathname) {
  const rel = path.normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, "");
  const file = path.join(PUBLIC, rel);
  if (!file.startsWith(PUBLIC + path.sep)) return send(res, 404, "Not found");
  const ext = path.extname(file).slice(1);
  if (!EXT_TYPE[ext] || path.basename(file) === "tour.html") return send(res, 404, "Not found");
  serveFile(req, res, file, EXT_TYPE[ext], { "Cache-Control": "no-cache" });
}

const server = http.createServer(async (req, res) => {
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Permissions-Policy", "camera=(self), microphone=(self), geolocation=()");
  let url;
  try { url = new URL(req.url, "http://x"); } catch { return send(res, 400, "Bad request"); }
  const method = req.method === "HEAD" ? "GET" : req.method;
  try {
    for (const r of routes) {
      if (r.method !== method) continue;
      const m = r.re.exec(url.pathname);
      if (!m) continue;
      const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
      return await r.handler(req, res, params, url);
    }
    if (method === "GET") return serveStatic(req, res, url.pathname);
    send(res, 404, { error: "Not found" });
  } catch (e) {
    const status = e.status || 500;
    if (status >= 500 && !e.status) console.error(e);
    if (!res.headersSent) send(res, status, { error: status >= 500 && !e.status ? "Something went wrong on the server." : e.message });
    else res.end();
  }
});
server.requestTimeout = 0; // long video uploads
server.headersTimeout = 60_000;

if (process.env.NODE_ENV !== "test" || process.argv.includes("--listen")) {
  server.listen(PORT, () => {
    console.log(`Online Open House running on http://localhost:${PORT}/admin`);
    if (!ai.aiConfigured()) console.log("  (AI features off: set ANTHROPIC_API_KEY to turn on research, room detection and scripts)");
  });
}
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { db.flush(); process.exit(0); });

export { server, db };

function loadDotEnv() {
  const file = path.join(path.dirname(fileURLToPath(import.meta.url)), ".env");
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
