// AgentMatch Global Network
//
// Connects to any number of MLSs around the world, pulls every registered
// agent, every listing and every buyer saved search, and matches buyer
// searches against listings from *all* connected MLSs. The moment a match is
// found, the buyer's agent and the listing agent are both emailed.
//
// Brokerages running the Brokerage Edition can federate into the network with
// an API key (see /api/federation/*).

import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { Router, HttpError, bearer, int } from '../../core/http.js';
import { createContext, envBool } from '../../core/context.js';
import { registerCommonRoutes } from '../../core/api.js';

const UI_DIR = join(dirname(fileURLToPath(import.meta.url)), '../../ui');

const hostOf = (url) => { try { return new URL(url).host.toLowerCase(); } catch { return null; } };

export function createGlobalApp(opts = {}) {
  const ctx = createContext({
    dbFile: opts.dbFile ?? process.env.DB_FILE ?? 'data/global.db',
    appName: opts.appName ?? process.env.APP_NAME ?? 'AgentMatch Global Network',
    publicUrl: opts.publicUrl ?? process.env.PUBLIC_URL ?? `http://localhost:${opts.port ?? process.env.PORT ?? 4000}`,
    scope: 'global',
    requireSubscription: opts.requireSubscription ?? envBool(process.env.REQUIRE_SUBSCRIPTION, true),
    transport: opts.transport, clientFactory: opts.clientFactory, log: opts.log,
  });
  const { store, engine } = ctx;
  const router = new Router();

  router.get('/api/meta', () => ({ app: 'global', name: ctx.appName, requireSubscription: ctx.entitlements.requireSubscription }), { public: true });
  registerCommonRoutes(router, ctx);

  // ----- plans an agent / office / brokerage has purchased -----
  // Hook your billing provider's webhook (e.g. Stripe checkout.session.completed)
  // up to POST /api/subscriptions.
  router.get('/api/subscriptions', () => store.listSubscriptions());
  router.post('/api/subscriptions', ({ body }) => {
    const sub = store.addSubscription(body);
    // Matches that were blocked only by a missing plan become eligible now.
    const n = engine.rematchAll();
    return { ...sub, rematched: n };
  });
  router.delete('/api/subscriptions/:id', ({ params }) => { store.cancelSubscription(int(params.id)); return { ok: true }; });

  // ----- brokerages running the Brokerage Edition -----
  router.get('/api/tenants', () => store.listTenants());
  router.post('/api/tenants', ({ body }) => {
    if (!body.name) throw new HttpError(400, 'name is required');
    const t = store.createTenant(body.name);
    return { ...t, note: 'Store this API key in the Brokerage Edition settings. It is shown only once.' };
  });

  const tenantAuth = (req) => {
    const t = store.tenantByApiKey(bearer(req));
    if (!t) throw new HttpError(401, 'Invalid federation API key');
    return t;
  };

  // A brokerage pushes its agents, listings and buyer searches. Items that
  // came from an MLS this network is already connected to are skipped
  // (they're ingested from the MLS directly), so nobody gets duplicate emails.
  router.post('/api/federation/push', ({ req, body }) => {
    const tenant = tenantAuth(req);
    const sourceId = tenant.source_id;
    const connectedHosts = new Set(store.listSources().filter((s) => s.kind === 'reso').map((s) => hostOf(s.config.baseUrl)).filter(Boolean));
    const alreadyCovered = (item) => item.origin?.mlsHost && connectedHosts.has(String(item.origin.mlsHost).toLowerCase());
    const out = { agents: 0, listings: 0, searches: 0, skipped: 0, matches: 0, errors: [] };
    for (const a of body.agents || []) {
      try { engine.ingestAgent(sourceId, a); out.agents++; } catch (e) { out.errors.push(`agent ${a.memberKey}: ${e.message}`); }
    }
    for (const l of body.listings || []) {
      if (alreadyCovered(l)) { out.skipped++; continue; }
      try { out.matches += engine.ingestListing(sourceId, l).matches.length; out.listings++; } catch (e) { out.errors.push(`listing ${l.listingKey}: ${e.message}`); }
    }
    for (const s of body.searches || []) {
      if (alreadyCovered(s)) { out.skipped++; continue; }
      try {
        const r = engine.ingestSearch(sourceId, s);
        out.matches += r.matches.length;
        out.searches++;
        if (r.parseError) out.errors.push(`search ${s.searchKey}: ${r.parseError}`);
      } catch (e) { out.errors.push(`search ${s.searchKey}: ${e.message}`); }
    }
    return out;
  }, { public: true });

  // Network matches that involve the brokerage's agents (on any MLS profile).
  router.get('/api/federation/matches', ({ req, query }) => {
    const tenant = tenantAuth(req);
    const emails = ctx.db.prepare(`SELECT DISTINCT email FROM agents WHERE source_id=? AND email IS NOT NULL`).all(tenant.source_id).map((r) => r.email);
    if (!emails.length) return [];
    const ids = new Set(ctx.db.prepare(`SELECT id FROM agents WHERE email IN (${emails.map(() => '?').join(',')})`).all(...emails).map((r) => r.id));
    const all = store.listMatches({ limit: int(query.limit, 500) });
    return all.filter((m) => ids.has(m.buyerAgentId) || ids.has(m.listingAgentId));
  }, { public: true });

  const server = router.server({ adminToken: opts.adminToken ?? process.env.ADMIN_TOKEN, staticDir: UI_DIR, log: ctx.log });
  return { ctx, server, router };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = int(process.env.PORT, 4000);
  const { ctx, server } = createGlobalApp({ port });
  server.listen(port, () => {
    console.log(`${ctx.appName} running on http://localhost:${port}`);
    ctx.sync.start(int(process.env.SYNC_INTERVAL_SECONDS, 60) * 1000);
    setInterval(() => ctx.notifier.flush().catch(() => {}), 30_000).unref();
  });
}
