// End to end: mock MLSs -> Global Network and Brokerage Edition over HTTP.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startAllMocks } from '../src/mock-mls/server.js';
import { createGlobalApp } from '../src/apps/global/server.js';
import { createProApp } from '../src/apps/pro/server.js';
import { createTransport } from '../src/core/email/transports.js';

const quiet = { info() {}, error() {} };
let mocks;
let global;
let brokerage;
let gUrl;
let bUrl;
const gMail = createTransport({ EMAIL_TRANSPORT: 'memory' });
const bMail = createTransport({ EMAIL_TRANSPORT: 'memory' });
const ADMIN = 'secret-admin';

const listen = (server) => new Promise((r) => server.listen(0, () => r(`http://localhost:${server.address().port}`)));
async function call(base, path, { method = 'GET', body, token = ADMIN } = {}) {
  const res = await fetch(base + path, {
    method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}
const waitFor = async (fn, ms = 3000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 25)); }
  return false;
};

before(async () => {
  mocks = await startAllMocks({ ports: {}, log: quiet });
  global = createGlobalApp({ dbFile: ':memory:', transport: gMail, requireSubscription: false, adminToken: ADMIN, log: quiet });
  brokerage = createProApp({ dbFile: ':memory:', transport: bMail, adminToken: ADMIN, log: quiet });
  gUrl = await listen(global.server);
  bUrl = await listen(brokerage.server);
});

after(() => {
  for (const m of Object.values(mocks)) m.server.close();
  global.server.close();
  brokerage.server.close();
});

test('admin API requires the token; unsubscribe and webhooks do not', async () => {
  assert.equal((await call(gUrl, '/api/stats', { token: null })).status, 401);
  assert.equal((await call(gUrl, '/api/stats')).status, 200);
  assert.equal((await call(gUrl, '/unsubscribe?t=nope', { token: null })).status, 404);
});

test('global network syncs every MLS and matches across them', async () => {
  for (const m of Object.values(mocks)) {
    const s = await call(gUrl, '/api/sources', {
      method: 'POST',
      body: { name: m.region.name, country: m.region.country, currency: m.region.currency, areaUnit: m.region.areaUnit, baseUrl: m.baseUrl, token: m.token, webhookSecret: 'wh' },
    });
    assert.equal(s.status, 200, JSON.stringify(s.body));
    assert.equal(s.body.config.token, '••••'); // secrets are never echoed back
    const r = await call(gUrl, `/api/sources/${s.body.id}/sync`, { method: 'POST' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(r.body.listings > 0 && r.body.agents > 0 && r.body.searches > 0);
    m.webhooks.push({ url: `${gUrl}/api/sources/${s.body.id}/webhook`, secret: 'wh' });
  }
  await global.ctx.engine.idle();
  const stats = (await call(gUrl, '/api/stats')).body;
  assert.ok(stats.matches > 50);
  assert.ok(stats.crossBorderMatches > 0, 'expected matches between agents in different countries');
  assert.equal(stats.emailsSent, stats.matches * 2);
  const listed = (await call(gUrl, '/api/sources')).body;
  assert.ok(listed.every((s) => s.config.token === '••••'));
});

test('an MLS webhook makes a new listing match and email within the request', async () => {
  const before = gMail.sent.length;
  await mocks.longisland.upsert('Property', {
    ListingKey: 'LI-NEW-1', ListingId: 'LI999', ListAgentKey: 'LI-M0001', ListOfficeKey: 'LI-NSRG', StandardStatus: 'Active',
    UnparsedAddress: '1 Test Ln', City: 'Huntington', StateOrProvince: 'NY', PostalCode: '11743', Country: 'US',
    ListPrice: 50000, BedroomsTotal: 7, BathroomsTotalInteger: 6, LivingArea: 6000, LivingAreaUnits: 'Square Feet',
    PropertyType: 'Residential', PropertySubType: 'Single Family Residence', YearBuilt: 2025,
    PoolPrivateYN: true, GarageYN: true, FireplaceYN: true, ViewYN: true, WaterfrontYN: true, BasementYN: true, CoolingYN: true,
  });
  await global.ctx.engine.idle();
  const id = global.ctx.db.prepare(`SELECT id FROM listings WHERE listing_key='LI-NEW-1'`).get()?.id;
  assert.ok(id, 'listing was ingested from the webhook');
  const ms = (await call(gUrl, `/api/matches?listingId=${id}`)).body;
  assert.ok(ms.length > 0);
  assert.equal(gMail.sent.length - before, ms.length * 2);

  const detail = (await call(gUrl, `/api/matches/${ms[0].id}`)).body;
  assert.ok(detail.criteria.length >= 3);
  assert.equal(detail.listingAgent.email.endsWith('northshorerealty.example'), true);
});

test('for-sale-by-owner form: needs consent, then matches buyers and emails Pro agents with the seller details', async () => {
  const home = {
    sellerName: 'Olive Owner', sellerEmail: 'olive@home.example', sellerPhone: '+1 631 555 0199',
    address: '12 Owner Ln', city: 'Huntington', state: 'NY', postalCode: '11743', country: 'US', lat: 40.87, lng: -73.43,
    price: 50000, currency: 'USD', beds: 7, baths: 6, area: 6000, propertyType: 'Residential', propertySubType: 'Single Family Residence',
    yearBuilt: 2025, features: 'pool,garage,fireplace,view,waterfront,basement,cooling',
  };
  assert.equal((await call(gUrl, '/api/fsbo', { method: 'POST', body: home, token: null })).status, 400);
  const before = gMail.sent.length;
  const r = await call(gUrl, '/api/fsbo', { method: 'POST', body: { ...home, consent: true }, token: null });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.matchedBuyers > 0);
  assert.ok(r.body.valuation?.estimate > 0, 'owner sees an estimated value');
  await global.ctx.engine.idle();
  const sent = gMail.sent.slice(before);
  assert.equal(sent.length, r.body.matchedBuyers);
  assert.ok(sent.every((e) => e.kind === 'fsbo_buyer_agent' && /olive@home\.example/.test(e.text) && /ESTIMATED VALUE/.test(e.text)));
  // Bots filling the hidden field are silently dropped.
  const bot = await call(gUrl, '/api/fsbo', { method: 'POST', body: { ...home, consent: true, website: 'spam' }, token: null });
  assert.equal(bot.status, 200);
  assert.equal((await call(gUrl, '/api/listings?kind=fsbo')).body.length, 1);
});

test('webhook rejects a wrong secret', async () => {
  const r = await call(gUrl, '/api/sources/1/webhook', { method: 'POST', body: { records: [] }, token: null });
  assert.equal(r.status, 401);
});

test('brokerage edition matches only its own agents and federates to the network', async () => {
  const li = mocks.longisland;
  const src = await call(bUrl, '/api/sources', {
    method: 'POST', body: { name: 'Long Island MLS', country: 'US', baseUrl: li.baseUrl, token: li.token, officeKeys: 'LI-HLRE' },
  });
  await call(bUrl, `/api/sources/${src.body.id}/sync`, { method: 'POST' });
  await brokerage.ctx.engine.idle();

  const roster = (await call(bUrl, '/api/agents?roster=1')).body;
  assert.equal(roster.length, 6);
  assert.ok(roster.every((a) => a.officeName === 'Harbor Light Real Estate'));
  const rosterIds = new Set(roster.map((a) => a.id));
  const ms = (await call(bUrl, '/api/matches')).body;
  assert.ok(ms.every((m) => rosterIds.has(m.buyerAgentId) && rosterIds.has(m.listingAgentId)));

  // Find another agent on the MLS directory and add them to the company.
  const dir = (await call(bUrl, `/api/sources/${src.body.id}/directory?q=baysidehomes`)).body;
  assert.ok(dir.length > 0 && dir.every((a) => !a.inRoster));
  const added = await call(bUrl, '/api/roster', { method: 'POST', body: { sourceId: src.body.id, member: dir[0] } });
  assert.equal(added.body.inRoster, true);
  await waitFor(() => !brokerage.ctx.sync.running.size);

  // Manually added agent without an MLS profile.
  const manual = await call(bUrl, '/api/roster', { method: 'POST', body: { firstName: 'New', lastName: 'Hire', email: 'new.hire@harborlight.example' } });
  assert.equal(manual.status, 200);

  // Link to the global network.
  const tenant = (await call(gUrl, '/api/tenants', { method: 'POST', body: { name: 'Harbor Light Real Estate' } })).body;
  assert.match(tenant.apiKey, /^amk_/);
  await call(bUrl, '/api/company', { method: 'PUT', body: { name: 'Harbor Light Real Estate', globalUrl: gUrl, globalApiKey: tenant.apiKey, shareToGlobal: false } });
  const push = (await call(bUrl, '/api/federation/push?full=1', { method: 'POST' })).body;
  assert.match(push.skipped, /off/);

  await call(bUrl, '/api/company', { method: 'PUT', body: { shareToGlobal: true } });
  const r = (await call(bUrl, '/api/federation/push?full=1', { method: 'POST' })).body;
  assert.ok(r.agents >= 7);
  // Listings/searches the network already pulls straight from the same MLS are skipped (no duplicate emails).
  assert.ok(r.skipped > 0);
  assert.deepEqual(r.errors, []);

  // A listing entered only in the brokerage app reaches the network.
  const before = gMail.sent.length;
  const created = await call(bUrl, '/api/listings', {
    method: 'POST',
    body: { agentId: manual.body.id, address: '9 Harbor Rd', city: 'Huntington', state: 'NY', postalCode: '11743', country: 'US', price: 60000, beds: 7, baths: 6, area: 6000, features: 'pool,garage,fireplace,view,waterfront,basement,cooling', propertySubType: 'Single Family Residence', propertyType: 'Residential', yearBuilt: 2025 },
  });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  const r2 = (await call(bUrl, '/api/federation/push', { method: 'POST' })).body;
  assert.equal(r2.listings, 1);
  assert.ok(r2.matches > 0, 'the brokerage listing matched buyers elsewhere on the network');
  await global.ctx.engine.idle();
  assert.ok(gMail.sent.length > before);

  const net = (await call(bUrl, '/api/network-matches')).body;
  assert.ok(net.length > 0);
  const detail = (await call(bUrl, `/api/network-matches/${net[0].id}`)).body;
  assert.ok(detail.criteria.length > 0 && 'valuation' in detail);
  // Matches that don't involve this account's agents aren't visible to it.
  const others = global.ctx.store.listMatches({ limit: 1000 }).find((m) => !net.some((n) => n.id === m.id));
  assert.equal((await call(bUrl, `/api/network-matches/${others.id}`)).status, 404);

  // Bad API key is refused.
  const bad = await call(gUrl, '/api/federation/push', { method: 'POST', body: {}, token: 'amk_wrong' });
  assert.equal(bad.status, 401);
});

test('one-click unsubscribe stops future emails', async () => {
  const agent = global.ctx.store.listAgents({ limit: 1 })[0];
  const res = await fetch(`${gUrl}/unsubscribe?t=${agent.unsubscribeToken}`);
  assert.equal(res.status, 200);
  assert.equal(global.ctx.store.getAgent(agent.id).optedOut, true);
});
