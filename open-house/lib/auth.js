// Password hashing (scrypt) and cookie sessions.
import crypto from "node:crypto";

const SESSION_DAYS = 30;

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, 64);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

export function verifyPassword(password, stored) {
  const [scheme, saltHex, hashHex] = String(stored || "").split("$");
  if (scheme !== "scrypt" || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = crypto.scryptSync(String(password), Buffer.from(saltHex, "hex"), expected.length);
  return crypto.timingSafeEqual(expected, actual);
}

export function parseCookies(header) {
  const out = {};
  for (const part of String(header || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function createSession(db, userId) {
  const token = crypto.randomBytes(32).toString("base64url");
  const expires = Date.now() + SESSION_DAYS * 864e5;
  // prune expired sessions while we're here
  db.data.sessions = db.data.sessions.filter((s) => s.expires > Date.now());
  db.data.sessions.push({ token: sha(token), userId, expires });
  db.save();
  return { token, expires };
}

export function sessionUser(db, req) {
  const token = parseCookies(req.headers.cookie).oh_session;
  if (!token) return null;
  const s = db.data.sessions.find((x) => x.token === sha(token));
  if (!s || s.expires < Date.now()) return null;
  return db.get("users", s.userId);
}

export function destroySession(db, req) {
  const token = parseCookies(req.headers.cookie).oh_session;
  if (!token) return;
  db.data.sessions = db.data.sessions.filter((x) => x.token !== sha(token));
  db.save();
}

export function sessionCookie(token, expires, secure) {
  const attrs = [
    `oh_session=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Expires=${new Date(expires).toUTCString()}`,
  ];
  if (secure) attrs.push("Secure");
  return attrs.join("; ");
}

export function clearCookie() {
  return "oh_session=; Path=/; HttpOnly; SameSite=Lax; Expires=Thu, 01 Jan 1970 00:00:00 GMT";
}

export function sha(s) {
  return crypto.createHash("sha256").update(String(s)).digest("hex");
}

/** Remove secrets before sending a user record to the browser. */
export function publicUser(u) {
  if (!u) return null;
  const { passHash, ...rest } = u;
  return rest;
}
