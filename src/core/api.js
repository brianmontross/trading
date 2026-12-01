// HTTP API shared by the Global Network and the Brokerage Edition.

import { HttpError, int, safeEqual, sendHtml } from './http.js';
import { mapMember, mapProperty, mapSavedSearch } from './mls/reso.js';
import { toSqm } from './units.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function manualSource(store, ctxName) {
  const existing = store.listSources().find((s) => s.kind === 'manual');
  return existing || store.createSource({ name: ctxName || 'Direct entry', kind: 'manual' });
}

function need(v, msg) {
  if (v == null || v === '') throw new HttpError(400, msg);
  return v;
}

/** Converts a dashboard listing form (sq ft / acres) to the stored shape. */
export function listingFromInput(b) {
  return {
    listingKey: b.listingKey || `M-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    mlsNumber: b.mlsNumber, status: b.status || 'Active',
    address: b.address, city: b.city, county: b.county, state: b.state, postalCode: b.postalCode,
    country: need(b.country, 'country is required'),
    lat: b.lat != null && b.lat !== '' ? Number(b.lat) : null, lng: b.lng != null && b.lng !== '' ? Number(b.lng) : null,
    price: need(b.price, 'price is required') && Number(b.price), currency: b.currency || 'USD',
    beds: b.beds != null && b.beds !== '' ? Number(b.beds) : null, baths: b.baths != null && b.baths !== '' ? Number(b.baths) : null,
    areaSqm: b.areaSqm ?? toSqm(b.area, b.areaUnit || 'sqft'), lotSqm: b.lotSqm ?? toSqm(b.lot, b.lotUnit || 'sqft'),
    propertyType: b.propertyType, propertySubType: b.propertySubType,
    yearBuilt: b.yearBuilt ? Number(b.yearBuilt) : null,
    features: Array.isArray(b.features) ? b.features : String(b.features || '').split(',').map((s) => s.trim()).filter(Boolean),
    photoUrl: b.photoUrl, url: b.url, remarks: b.remarks,
  };
}

export function registerCommonRoutes(router, ctx, { sourceGuard } = {}) {
  const { store, engine, sync, notifier } = ctx;

  router.get('/api/stats', () => ({ app: ctx.appName, scope: ctx.scope, ...store.stats() }));

  // ----- MLS sources -----
  const redact = (s) => ({
    ...s, config: { ...s.config, token: s.config.token ? '••••' : undefined, clientSecret: s.config.clientSecret ? '••••' : undefined, webhookSecret: s.config.webhookSecret ? '••••' : undefined },
  });
  router.get('/api/sources', () => store.listSources().map(redact));

  router.post('/api/sources', ({ body }) => {
    const { name, country, currency, areaUnit, baseUrl, token, tokenUrl, clientId, clientSecret, scope, officeKeys, webhookSecret, savedSearchResource } = body;
    need(name, 'name is required');
    need(baseUrl, 'baseUrl (RESO Web API root, e.g. https://api.mls.com/odata) is required');
    const keys = Array.isArray(officeKeys) ? officeKeys : String(officeKeys || '').split(',').map((s) => s.trim()).filter(Boolean);
    sourceGuard?.(body);
    return redact(store.createSource({
      name, kind: 'reso', country, currency: currency || 'USD', areaUnit: areaUnit || 'sqft',
      config: { baseUrl, token, tokenUrl, clientId, clientSecret, scope, officeKeys: keys, webhookSecret, savedSearchResource },
    }));
  });

  router.put('/api/sources/:id', ({ params, body }) => {
    const patch = { ...body };
    if (typeof patch.officeKeys === 'string') patch.officeKeys = patch.officeKeys.split(',').map((s) => s.trim()).filter(Boolean);
    const { name, country, currency, areaUnit, status, ...config } = patch;
    return redact(store.updateSource(int(params.id), Object.fromEntries(Object.entries({ name, country, currency, areaUnit, status, config }).filter(([, v]) => v !== undefined))));
  });

  router.delete('/api/sources/:id', ({ params }) => { store.deleteSource(int(params.id)); return { ok: true }; });

  router.post('/api/sources/:id/sync', async ({ params, query }) => sync.syncSource(int(params.id), { full: query.full === '1' }));

  // MLS push notifications. Either carries the changed records (RESO shape)
  // for instant ingestion, or is just a ping that triggers an incremental sync.
  router.post('/api/sources/:id/webhook', async ({ params, body, req, query, res }) => {
    const source = store.getSource(int(params.id));
    if (!source) throw new HttpError(404, 'Unknown source');
    const secret = source.config.webhookSecret;
    if (secret && !safeEqual(req.headers['x-webhook-secret'] || query.secret, secret)) throw new HttpError(401, 'Bad webhook secret');
    const records = Array.isArray(body.records) ? body.records : null;
    // Pushed records are trusted data, so they need a shared secret; a bare
    // ping only triggers a pull from the MLS and is safe without one.
    if (records && !secret) throw new HttpError(403, 'Set a webhook secret on this MLS connection to accept pushed records');
    if (!records) {
      sync.syncSource(source.id).catch((err) => ctx.log.error?.(`[webhook] sync failed: ${err.message}`));
      res.statusCode = 202;
      return { accepted: true, mode: 'sync' };
    }
    const resource = body.resource || 'Property';
    let matches = 0;
    const roster = sync.rosterMode ? sync.rosterKeys(source.id) : null;
    for (const rec of records) {
      if (resource === 'Member') {
        if (roster && !roster.has(String(rec.MemberKey))) continue;
        engine.ingestAgent(source.id, mapMember(rec, source));
      } else if (resource === 'Property') {
        const l = mapProperty(rec, source);
        if (roster && !roster.has(String(l.agentKey))) continue;
        matches += engine.ingestListing(source.id, l).matches.length;
      } else if (resource === 'SavedSearch') {
        const s = mapSavedSearch(rec, source);
        if (roster && !roster.has(String(s.agentKey))) continue;
        matches += engine.ingestSearch(source.id, s).matches.length;
      }
    }
    return { accepted: true, mode: 'records', count: records.length, matches };
  }, { public: true });

  // ----- agents -----
  router.get('/api/agents', ({ query }) => store.listAgents({
    q: query.q, sourceId: int(query.sourceId), roster: query.roster != null ? query.roster === '1' : undefined,
    limit: int(query.limit, 100), offset: int(query.offset, 0),
  }));

  router.get('/api/agents/:id', ({ params }) => {
    const id = int(params.id);
    const agent = store.getAgent(id);
    if (!agent) throw new HttpError(404, 'Agent not found');
    return {
      agent,
      entitled: ctx.entitlements.covers(agent),
      searches: store.listSearches({ agentId: id }),
      listings: store.listListings({ agentId: id }),
      matches: store.listMatches({ agentId: id }),
    };
  });

  router.put('/api/agents/:id', ({ params, body }) => {
    const id = int(params.id);
    if (body.optedOut != null) store.setOptOut(id, body.optedOut);
    if (body.inRoster != null) store.setRoster(id, body.inRoster);
    const a = store.getAgent(id);
    if (!a) throw new HttpError(404, 'Agent not found');
    const fields = ['firstName', 'lastName', 'email', 'phone', 'officeName'];
    if (fields.some((f) => body[f] != null)) store.upsertAgent(a.sourceId, { memberKey: a.memberKey, ...Object.fromEntries(fields.map((f) => [f, body[f]])) });
    return store.getAgent(id);
  });

  // ----- listings -----
  router.get('/api/listings', ({ query }) => store.listListings({ q: query.q, sourceId: int(query.sourceId), agentId: int(query.agentId), kind: query.kind, limit: int(query.limit, 100), offset: int(query.offset, 0) }));
  router.get('/api/listings/:id', ({ params }) => {
    const l = store.getListing(int(params.id));
    if (!l) throw new HttpError(404, 'Listing not found');
    return { ...l, valuation: ctx.valuer.estimate(l) };
  });

  router.post('/api/listings', ({ body }) => {
    const agent = store.getAgent(int(need(body.agentId, 'agentId (listing agent) is required')));
    if (!agent) throw new HttpError(400, 'Unknown agentId');
    const sourceId = body.sourceId ? int(body.sourceId) : manualSource(store).id;
    const listing = listingFromInput(body);
    const r = engine.ingestListing(sourceId, { ...listing, agentId: agent.id });
    return { ...r, listing: store.getListing(r.id) };
  });

  // ----- buyer searches -----
  router.get('/api/searches', ({ query }) => store.listSearches({ q: query.q, sourceId: int(query.sourceId), agentId: int(query.agentId), limit: int(query.limit, 100), offset: int(query.offset, 0) }));
  router.get('/api/searches/:id', ({ params }) => store.getSearch(int(params.id)) || (() => { throw new HttpError(404, 'Search not found'); })());

  router.post('/api/searches', ({ body }) => {
    const agent = store.getAgent(int(need(body.agentId, "agentId (buyer's agent) is required")));
    if (!agent) throw new HttpError(400, 'Unknown agentId');
    need(body.criteria, 'criteria is required');
    const sourceId = body.sourceId ? int(body.sourceId) : manualSource(store).id;
    const r = engine.ingestSearch(sourceId, {
      searchKey: body.searchKey || `S-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      agentId: agent.id, name: body.name, criteria: body.criteria, minScore: body.minScore ? int(body.minScore) : undefined,
    });
    if (r.parseError) throw new HttpError(400, r.parseError);
    return { ...r, search: store.getSearch(r.id) };
  });

  router.put('/api/searches/:id', ({ params, body }) => {
    const s = store.getSearch(int(params.id));
    if (!s) throw new HttpError(404, 'Search not found');
    const r = engine.ingestSearch(s.sourceId, {
      searchKey: s.searchKey, agentId: s.agentId, name: body.name ?? s.name, criteria: body.criteria ?? s.criteria,
      minScore: body.minScore ?? s.minScore, active: body.active ?? s.active, rawQuery: s.rawQuery,
    });
    return { ...r, search: store.getSearch(r.id) };
  });

  // ----- matches -----
  router.get('/api/matches', ({ query }) => store.listMatches({
    agentId: int(query.agentId), searchId: int(query.searchId), listingId: int(query.listingId), minScore: int(query.minScore),
    limit: int(query.limit, 100), offset: int(query.offset, 0),
  }));
  router.get('/api/matches/:id', ({ params }) => {
    const m = store.getMatch(int(params.id));
    if (!m) throw new HttpError(404, 'Match not found');
    return { ...m, valuation: ctx.valuer.estimate(m.listing) };
  });
  router.post('/api/rematch', () => ({ evaluated: engine.rematchAll() }));

  // ----- email outbox -----
  router.get('/api/outbox', ({ query }) => store.listOutbox({ status: query.status, limit: int(query.limit, 100), offset: int(query.offset, 0) }));
  router.get('/api/outbox/:id', ({ params }) => store.getOutbox(int(params.id)) || (() => { throw new HttpError(404, 'Email not found'); })());
  router.post('/api/outbox/flush', async () => { await notifier.flush(); return { ok: true }; });

  // ----- one-click unsubscribe (CAN-SPAM / GDPR / CASL) -----
  const unsubscribe = ({ query, res }) => {
    const agent = query.t ? store.optOutByToken(query.t) : null;
    sendHtml(res, agent ? 200 : 404, `<!doctype html><meta name="viewport" content="width=device-width">
      <body style="font:16px system-ui;max-width:520px;margin:60px auto;padding:0 16px">
      <h2>${agent ? 'You are unsubscribed' : 'Link not recognized'}</h2>
      <p>${agent ? `${esc(agent.email || agent.name)} will no longer receive match emails from ${esc(ctx.appName)}.` : 'This unsubscribe link is invalid or expired.'}</p></body>`);
  };
  router.get('/unsubscribe', unsubscribe, { public: true });
  router.post('/unsubscribe', unsubscribe, { public: true });
}
