// Tiny JSON-file database. Fine for a single agent team (hundreds of listings,
// thousands of leads). Writes are atomic (temp file + rename) and debounced.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const EMPTY = () => ({ users: [], sessions: [], listings: [], leads: [], offers: [] });

export class DB {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, "db.json");
    fs.mkdirSync(dir, { recursive: true });
    this.data = EMPTY();
    if (fs.existsSync(this.file)) {
      try {
        this.data = { ...EMPTY(), ...JSON.parse(fs.readFileSync(this.file, "utf8")) };
      } catch (e) {
        const bad = this.file + ".corrupt-" + Date.now();
        fs.copyFileSync(this.file, bad);
        console.error(`db.json could not be read; saved a copy to ${bad} and started fresh`);
      }
    }
    this._timer = null;
  }

  save() {
    clearTimeout(this._timer);
    this._timer = setTimeout(() => this.flush(), 50);
  }

  flush() {
    clearTimeout(this._timer);
    const tmp = this.file + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 1));
    fs.renameSync(tmp, this.file);
  }

  // ---- generic helpers ----
  all(table) { return this.data[table]; }
  get(table, id) { return this.data[table].find((r) => r.id === id) || null; }
  find(table, fn) { return this.data[table].find(fn) || null; }
  filter(table, fn) { return this.data[table].filter(fn); }

  insert(table, row) {
    const rec = { id: newId(), createdAt: new Date().toISOString(), ...row };
    this.data[table].push(rec);
    this.save();
    return rec;
  }

  update(table, id, patch) {
    const rec = this.get(table, id);
    if (!rec) return null;
    Object.assign(rec, patch, { updatedAt: new Date().toISOString() });
    this.save();
    return rec;
  }

  remove(table, id) {
    const i = this.data[table].findIndex((r) => r.id === id);
    if (i >= 0) { this.data[table].splice(i, 1); this.save(); return true; }
    return false;
  }
}

export function newId(bytes = 9) {
  return crypto.randomBytes(bytes).toString("base64url");
}

/** URL-friendly slug from an address, made unique with a short suffix. */
export function slugify(text) {
  const base = String(text || "home")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 60) || "home";
  return `${base}-${crypto.randomBytes(3).toString("hex")}`;
}
