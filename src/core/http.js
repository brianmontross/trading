import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { timingSafeEqual } from 'node:crypto';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json' };

export function sendJson(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

export function sendHtml(res, status, html) {
  res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' });
  res.end(html);
}

async function readBody(req, limit = 5 * 1024 * 1024) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new HttpError(413, 'Body too large');
    chunks.push(c);
  }
  if (!chunks.length) return {};
  const text = Buffer.concat(chunks).toString('utf8');
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, 'Body must be JSON');
  }
}

export function safeEqual(a, b) {
  const x = Buffer.from(String(a ?? ''));
  const y = Buffer.from(String(b ?? ''));
  return x.length === y.length && timingSafeEqual(x, y);
}

export function bearer(req) {
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : null;
}

/**
 * Minimal router. Handlers get ({ req, res, params, query, body }) and return
 * a JSON-serializable value (sent as 200) or handle `res` themselves.
 */
export class Router {
  constructor() {
    this.routes = [];
  }

  on(method, path, handler, { public: isPublic = false } = {}) {
    const keys = [];
    const re = new RegExp(`^${path.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; })}/?$`);
    this.routes.push({ method, re, keys, handler, isPublic });
    return this;
  }

  get(p, h, o) { return this.on('GET', p, h, o); }
  post(p, h, o) { return this.on('POST', p, h, o); }
  put(p, h, o) { return this.on('PUT', p, h, o); }
  delete(p, h, o) { return this.on('DELETE', p, h, o); }

  /**
   * @param {object} o
   * @param {string} [o.adminToken] when set, non-public /api routes need `Authorization: Bearer <token>`.
   * @param {string} [o.staticDir] serves the dashboard UI.
   */
  server({ adminToken, staticDir, log = console } = {}) {
    return createServer(async (req, res) => {
      const url = new URL(req.url, 'http://localhost');
      try {
        for (const r of this.routes) {
          if (r.method !== req.method) continue;
          const m = r.re.exec(url.pathname);
          if (!m) continue;
          if (adminToken && !r.isPublic && url.pathname.startsWith('/api/') && !safeEqual(bearer(req), adminToken)) {
            throw new HttpError(401, 'Admin token required');
          }
          const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
          const body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? await readBody(req) : undefined;
          const out = await r.handler({ req, res, params, query: Object.fromEntries(url.searchParams), body });
          if (!res.headersSent) sendJson(res, 200, out ?? { ok: true });
          return;
        }
        if (req.method === 'GET' && staticDir && !url.pathname.startsWith('/api/')) {
          const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
          const file = normalize(join(staticDir, rel));
          if (file.startsWith(normalize(staticDir))) {
            try {
              const data = await readFile(file);
              res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' });
              res.end(data);
              return;
            } catch { /* fall through to 404 */ }
          }
        }
        throw new HttpError(404, 'Not found');
      } catch (err) {
        const status = err.status || (/required|must|invalid|needs/i.test(err.message) ? 400 : 500);
        if (status >= 500) log.error?.(err);
        if (!res.headersSent) sendJson(res, status, { error: err.message });
      }
    });
  }
}

export const int = (v, d) => (v == null || v === '' ? d : Number.parseInt(v, 10));
