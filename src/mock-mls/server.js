// A mock RESO Web API server standing in for a real MLS during development
// and demos. Supports $filter / $top / $skip / $orderby on Member, Property and
// SavedSearch, bearer-token auth, plus /admin endpoints to add or change
// records and fire webhooks (so you can watch a new listing get matched and
// emailed in real time).

import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { parseFilter, evaluateFilter } from '../core/mls/odata.js';
import { generateAll } from './data.js';

const RESOURCES = ['Member', 'Property', 'SavedSearch'];
const KEY = { Member: 'MemberKey', Property: 'ListingKey', SavedSearch: 'SavedSearchKey' };

export function createMockMls({ data, token = null, log = console }) {
  const records = Object.fromEntries(RESOURCES.map((r) => [r, [...data[r]]]));
  const webhooks = [];
  let lastTs = Math.max(...RESOURCES.flatMap((r) => records[r].map((x) => Date.parse(x.ModificationTimestamp))));
  const stamp = () => new Date((lastTs = Math.max(Date.now(), lastTs + 1))).toISOString();

  const send = (res, status, body) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };

  async function upsert(resource, rec) {
    const k = KEY[resource];
    if (!rec[k]) throw new Error(`${k} is required`);
    const list = records[resource];
    const i = list.findIndex((x) => x[k] === rec[k]);
    const next = { ...(i >= 0 ? list[i] : {}), ...rec, ModificationTimestamp: stamp() };
    if (i >= 0) list[i] = next; else list.push(next);
    await Promise.allSettled(webhooks.map((w) => fetch(w.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(w.secret ? { 'x-webhook-secret': w.secret } : {}) },
      body: JSON.stringify(w.mode === 'ping' ? { resource } : { resource, records: [next] }),
    }).catch((e) => log.error?.(`[mock-mls] webhook ${w.url} failed: ${e.message}`))));
    return next;
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (url.pathname === '/oauth/token' && req.method === 'POST') {
        return send(res, 200, { access_token: token || 'demo', token_type: 'Bearer', expires_in: 3600 });
      }
      if (url.pathname.startsWith('/admin/')) {
        let raw = '';
        for await (const c of req) raw += c;
        const body = raw ? JSON.parse(raw) : {};
        const what = url.pathname.split('/')[2];
        if (what === 'webhooks' && req.method === 'POST') {
          webhooks.push({ url: body.url, secret: body.secret, mode: body.mode || 'records' });
          return send(res, 200, { ok: true, webhooks: webhooks.length });
        }
        if (RESOURCES.includes(what) && req.method === 'POST') return send(res, 200, await upsert(what, body));
        return send(res, 404, { error: 'unknown admin endpoint' });
      }
      const m = /^\/odata\/(\w+)$/.exec(url.pathname);
      if (m && req.method === 'GET') {
        if (token && req.headers.authorization !== `Bearer ${token}`) return send(res, 401, { error: 'unauthorized' });
        const resource = m[1];
        if (!RESOURCES.includes(resource)) return send(res, 404, { error: `Unknown resource ${resource}` });
        let rows = records[resource];
        const filter = url.searchParams.get('$filter');
        if (filter) {
          const ast = parseFilter(filter);
          rows = rows.filter((r) => evaluateFilter(ast, r));
        }
        const order = url.searchParams.get('$orderby');
        if (order) {
          const [field, dir] = order.split(/\s+/);
          rows = [...rows].sort((a, b) => (a[field] < b[field] ? -1 : a[field] > b[field] ? 1 : 0) * (dir === 'desc' ? -1 : 1));
        }
        const top = Math.min(Number(url.searchParams.get('$top') || 100), 1000);
        const skip = Number(url.searchParams.get('$skip') || 0);
        const page = rows.slice(skip, skip + top);
        const body = { '@odata.context': `${resource}`, value: page };
        if (skip + top < rows.length) {
          const next = new URL(url);
          next.searchParams.set('$skip', String(skip + top));
          body['@odata.nextLink'] = `http://${req.headers.host}${next.pathname}${next.search}`;
        }
        return send(res, 200, body);
      }
      if (url.pathname === '/') {
        return send(res, 200, { mls: data.region?.name, resources: Object.fromEntries(RESOURCES.map((r) => [r, records[r].length])) });
      }
      send(res, 404, { error: 'not found' });
    } catch (err) {
      send(res, 400, { error: err.message });
    }
  });
  return { server, records, upsert, webhooks };
}

export const MOCK_PORTS = { longisland: 4101, london: 4102, toronto: 4103, costadelsol: 4104 };

/** Starts one mock MLS per demo region. */
export async function startAllMocks({ ports = MOCK_PORTS, token = 'demo-token', log = console } = {}) {
  const all = generateAll();
  const out = {};
  for (const [key, data] of Object.entries(all)) {
    const mock = createMockMls({ data, token, log });
    await new Promise((r) => mock.server.listen(ports[key] ?? 0, r));
    const port = mock.server.address().port;
    out[key] = { ...mock, port, region: data.region, baseUrl: `http://localhost:${port}/odata`, token };
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const mocks = await startAllMocks();
  for (const [key, m] of Object.entries(mocks)) {
    console.log(`${m.region.name.padEnd(34)} ${m.baseUrl}  (token: ${m.token})  ${key}`);
  }
}
