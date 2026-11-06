// AgentMatch Global Network (platform 1, free for agents)
//
// Connects to any number of MLSs around the world, pulls every registered
// agent, every listing and every buyer saved search, and matches buyer
// searches against listings from *all* connected MLSs. The moment a match is
// found, the buyer's agent is emailed about the potential match with the
// listing agent's contact details.
//
// Agents and companies who buy AgentMatch Pro (platform 2) get the paid
// emails: the full breakdown and home value, "your listing matched a buyer"
// emails, and For Sale By Owner matches with the seller's details. A Pro
// account links in with an API key (see /api/federation/*).

import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { Router, HttpError, bearer, int } from '../../core/http.js';
import { createContext, envBool } from '../../core/context.js';
import { registerCommonRoutes, listingFromInput } from '../../core/api.js';

const UI_DIR = join(dirname(fileURLToPath(import.meta.url)), '../../ui');

const hostOf = (url) => { try { return new URL(url).host.toLowerCase(); } catch { return null; } };

export function createGlobalApp(opts = {}) {
  const ctx = createContext({
    dbFile: opts.dbFile ?? process.env.DB_FILE ?? 'data/global.db',
    appName: opts.appName ?? process.env.APP_NAME ?? 'AgentMatch Global Network',
    publicUrl: opts.publicUrl ?? process.env.PUBLIC_URL ?? `http://localhost:${opts.port ?? process.env.PORT ?? 4000}`,
    scope: 'global',
    requireSubscription: opts.requireSubscription ?? envBool(process.env.REQUIRE_SUBSCRIPTION, true),
    upgradeUrl: opts.upgradeUrl ?? process.env.UPGRADE_URL,
    transport: opts.transport, clientFactory: opts.clientFactory, log: opts.log,
  });
  const { store, engine } = ctx;
  const router = new Router();

  router.get('/api/meta', () => ({ app: 'global', name: ctx.appName, requireSubscription: ctx.entitlements.requireSubscription }), { public: true });
  registerCommonRoutes(router, ctx);

  // ----- For Sale By Owner -----
  const fsboSource = () => store.listSources().find((s) => s.kind === 'fsbo') || store.createSource({ name: 'For Sale By Owner', kind: 'fsbo' });
  const ingestFsbo = (input) => {
    const seller = { sellerName: String(input.sellerName || '').trim(), sellerEmail: String(input.sellerEmail || '').trim(), sellerPhone: String(input.sellerPhone || '').trim() || null };
    if (!seller.sellerName || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(seller.sellerEmail)) throw new HttpError(400, "The seller's name and a valid email are required");
    if (!input.address || !input.city) throw new HttpError(400, 'address and city are required');
    const listing = { ...listingFromInput({ propertyType: 'Residential', ...input }), ...seller, kind: 'fsbo', agentId: null, mlsNumber: null };
    if (!input.listingKey) listing.listingKey = `FSBO-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    // Owners rarely know their coordinates; without them, "within N km" buyer
    // searches can't match, so place the home at its city's center.
    if (listing.lat == null || listing.lng == null) Object.assign(listing, store.cityCenter(listing.city, listing.country) || {});
    const r = engine.ingestListing(fsboSource().id, listing);
    return { ...r, valuation: ctx.valuer.estimate(store.getListing(r.id)) };
  };

  // Public form for owners (src/ui/sell.html). The owner must agree to be
  // contacted by buyer's agents; a hidden "website" field catches bots.
  const recent = new Map();
  router.post('/api/fsbo', ({ body, req }) => {
    if (body.website) return { ok: true };
    if (body.consent !== true) throw new HttpError(400, "Please agree to be contacted by buyer's agents");
    const ip = req.socket.remoteAddress;
    const hits = (recent.get(ip) || []).filter((t) => Date.now() - t < 3600_000);
    if (hits.length >= 10) throw new HttpError(429, 'Too many submissions, try again later');
    recent.set(ip, [...hits, Date.now()]);
    const r = ingestFsbo(body);
    return { ok: true, id: r.id, matchedBuyers: r.matches.length, valuation: r.valuation };
  }, { public: true });

  // Bulk import from a licensed FSBO data provider (each record must carry the owner's consent).
  router.post('/api/fsbo/import', ({ body }) => {
    const out = { imported: 0, matches: 0, errors: [] };
    for (const rec of body.records || []) {
      try {
        const r = ingestFsbo(rec);
        out.imported++;
        out.matches += r.matches.length;
      } catch (e) { out.errors.push(`${rec.address || rec.listingKey}: ${e.message}`); }
    }
    return out;
  });

  router.put('/api/fsbo/:id', ({ params, body }) => {
    const l = store.getListing(int(params.id));
    if (!l || l.kind !== 'fsbo') throw new HttpError(404, 'For sale by owner listing not found');
    const { id, sourceId, sourceName, agentName, seller, updatedAt, ...rest } = l;
    return engine.ingestListing(l.sourceId, {
      ...rest, sellerName: seller.name, sellerEmail: seller.email, sellerPhone: seller.phone, status: body.status ?? l.status, price: body.price ?? l.price,
    });
  });

  // ----- plans an agent / office / company has purchased -----
  // Hook your billing provider's webhook (e.g. Stripe checkout.session.completed)
  // up to POST /api/subscriptions.
  router.get('/api/subscriptions', () => store.listSubscriptions());
  router.post('/api/subscriptions', ({ body }) => {
    const sub = store.addSubscription(body);
    // For-sale-by-owner matches held back for lack of a plan are sent now.
    const n = engine.rematchAll();
    return { ...sub, rematched: n };
  });
  router.delete('/api/subscriptions/:id', ({ params }) => { store.cancelSubscription(int(params.id)); return { ok: true }; });

  // ----- AgentMatch Pro accounts (companies or individual agents) -----
  router.get('/api/tenants', () => store.listTenants());
  router.post('/api/tenants', ({ body }) => {
    if (!body.name) throw new HttpError(400, 'name is required');
    const t = store.createTenant(body.name);
    return { ...t, note: 'Enter this API key in the AgentMatch Pro account settings. It is shown only once.' };
  });

  const tenantAuth = (req) => {
    const t = store.tenantByApiKey(bearer(req));
    if (!t) throw new HttpError(401, 'Invalid federation API key');
    return t;
  };

  // A Pro account pushes its agents, listings and buyer searches. Items that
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

  // Network matches that involve the Pro account's agents (on any MLS profile).
  router.get('/api/federation/matches', ({ req, query }) => {
    const tenant = tenantAuth(req);
    const emails = ctx.db.prepare(`SELECT DISTINCT email FROM agents WHERE source_id=? AND email IS NOT NULL`).all(tenant.source_id).map((r) => r.email);
    if (!emails.length) return [];
    const ids = new Set(ctx.db.prepare(`SELECT id FROM agents WHERE email IN (${emails.map(() => '?').join(',')})`).all(...emails).map((r) => r.id));
    const all = store.listMatches({ limit: int(query.limit, 500) });
    return all.filter((m) => ids.has(m.buyerAgentId) || ids.has(m.listingAgentId));
  }, { public: true });

  // Full detail of one of those matches, including the home value and, for
  // for-sale-by-owner homes, the seller's contact details.
  router.get('/api/federation/matches/:id', ({ req, params }) => {
    const tenant = tenantAuth(req);
    const m = store.getMatch(int(params.id));
    const mine = (a) => a?.email && store.tenantSourcesForEmail(a.email).includes(tenant.source_id);
    if (!m || !(mine(m.buyerAgent) || mine(m.listingAgent))) throw new HttpError(404, 'Match not found');
    return { ...m, valuation: ctx.valuer.estimate(m.listing) };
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
