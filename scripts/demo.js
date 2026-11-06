// Runs the whole system locally:
//   4 mock MLSs (Long Island, London, Toronto, Costa del Sol)
//   Global Network (free)    http://localhost:4000
//   AgentMatch Pro (paid)    http://localhost:4001  (Harbor Light Real Estate, Long Island)
// Emails are written to data/demo-outbox/ as .html/.txt and shown in each app's "Emails" tab.

import { rmSync } from 'node:fs';
import { startAllMocks } from '../src/mock-mls/server.js';
import { createGlobalApp } from '../src/apps/global/server.js';
import { createProApp } from '../src/apps/pro/server.js';
import { createTransport } from '../src/core/email/transports.js';
import { mapProperty } from '../src/core/mls/reso.js';

const GLOBAL_PORT = 4000;
const PRO_PORT = 4001;
const quiet = { info() {}, error: console.error };

for (const f of ['data/demo-global.db', 'data/demo-pro.db', 'data/demo-outbox']) {
  rmSync(f, { recursive: true, force: true });
  rmSync(`${f}-wal`, { force: true });
  rmSync(`${f}-shm`, { force: true });
}
const transport = (dir) => createTransport({ EMAIL_TRANSPORT: process.env.EMAIL_TRANSPORT || 'file', EMAIL_OUTBOX_DIR: dir, ...process.env });

console.log('Starting mock MLSs…');
const mocks = await startAllMocks({ log: quiet });

// ---------- Global Network ----------
const global = createGlobalApp({
  dbFile: 'data/demo-global.db', port: GLOBAL_PORT, requireSubscription: true,
  transport: transport('data/demo-outbox/global'), log: quiet,
});
await new Promise((r) => global.server.listen(GLOBAL_PORT, r));
const g = global.ctx.store;

const sourceIds = {};
for (const [key, m] of Object.entries(mocks)) {
  const s = g.createSource({
    name: m.region.name, country: m.region.country, currency: m.region.currency, areaUnit: m.region.areaUnit,
    config: { baseUrl: m.baseUrl, token: m.token, webhookSecret: `whsec-${key}` },
  });
  sourceIds[key] = s.id;
  // The MLS pushes every change to the network instantly.
  m.webhooks.push({ url: `http://localhost:${GLOBAL_PORT}/api/sources/${s.id}/webhook`, secret: `whsec-${key}` });
}

// Offices that bought AgentMatch Pro for their agents. Everyone else is on the free tier.
for (const [key, office] of [['longisland', 'LI-NSRG'], ['london', 'LDN-THM'], ['toronto', 'TOR-LKS'], ['costadelsol', 'CDS-SOL']]) {
  g.addSubscription({ scope: 'office', ref: `${sourceIds[key]}:${office}`, plan: 'pro-office' });
}

console.log('Global Network: syncing all MLSs…');
for (const id of Object.values(sourceIds)) await global.ctx.sync.syncSource(id);

// ---------- For sale by owner homes (fictional owners) ----------
const OWNERS = ['Olivia Owens', 'Henry Holt', 'Sofia Ruiz', 'Liam Byrne', 'Ava Chen', 'Noah Fischer', 'Mia Dubois', 'Lucas Silva'];
const fsbo = [];
let n = 0;
for (const m of Object.values(mocks)) {
  const src = { country: m.region.country, currency: m.region.currency, areaUnit: m.region.areaUnit };
  for (const rec of m.records.Property.filter((p) => p.StandardStatus === 'Active').slice(0, 4)) {
    const l = mapProperty(rec, src);
    const owner = OWNERS[n++ % OWNERS.length];
    fsbo.push({
      ...l, listingKey: `FSBO-${rec.ListingKey}`, agentKey: undefined, mlsNumber: undefined, url: undefined,
      address: l.address.replace(/^(\d+)/, (d) => String(Number(d) + 2)), price: Math.round((l.price * 0.97) / 1000) * 1000,
      sellerName: owner, sellerEmail: `${owner.toLowerCase().replace(' ', '.')}@owners.example`, sellerPhone: `${m.region.phone}${String(900 + n).padStart(4, '0')}`,
    });
  }
}
const imp = await (await fetch(`http://localhost:${GLOBAL_PORT}/api/fsbo/import`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ records: fsbo }),
})).json();
console.log(`For sale by owner: imported ${imp.imported} homes`);

// ---------- AgentMatch Pro (a company that bought it) ----------
const tenant = g.createTenant('Harbor Light Real Estate');
const pro = createProApp({
  dbFile: 'data/demo-pro.db', port: PRO_PORT,
  transport: transport('data/demo-outbox/pro'), log: quiet,
});
await new Promise((r) => pro.server.listen(PRO_PORT, r));
const p = pro.ctx.store;
p.setSetting('company', { name: 'Harbor Light Real Estate', accountType: 'company', globalUrl: `http://localhost:${GLOBAL_PORT}`, globalApiKey: tenant.apiKey, shareToGlobal: true });
const li = mocks.longisland;
const ps = p.createSource({
  name: li.region.name, country: 'US', currency: 'USD', areaUnit: 'sqft',
  config: { baseUrl: li.baseUrl, token: li.token, officeKeys: ['LI-HLRE'], webhookSecret: 'whsec-pro' },
});
li.webhooks.push({ url: `http://localhost:${PRO_PORT}/api/sources/${ps.id}/webhook`, secret: 'whsec-pro' });

console.log('AgentMatch Pro: pulling Harbor Light agents from the MLS…');
await pro.ctx.sync.syncSource(ps.id);
await pro.federation.push({ full: true });
global.ctx.engine.rematchAll(); // Harbor Light's FSBO matches are released now that they're Pro

await Promise.all([global.ctx.engine.idle(), pro.ctx.engine.idle()]);
const gs = g.stats();
const ps2 = p.stats();
const kinds = Object.fromEntries(global.ctx.db.prepare(`SELECT kind, COUNT(*) n FROM outbox WHERE status='sent' GROUP BY kind`).all().map((r) => [r.kind, r.n]));
console.log(`
  Global Network (free)   http://localhost:${GLOBAL_PORT}
    ${gs.sources} sources · ${gs.agents} agents · ${gs.activeListings} active listings (${gs.fsboListings} for sale by owner) · ${gs.searches} buyer searches
    ${gs.matches} matches (${gs.crossBorderMatches} across borders, ${gs.fsboMatches} for sale by owner)
    Emails: ${kinds.buyer_agent || 0} free potential-match · ${kinds.buyer_agent_pro || 0} Pro buyer · ${kinds.listing_agent || 0} Pro listing agent · ${kinds.fsbo_buyer_agent || 0} Pro FSBO

  AgentMatch Pro (paid)   http://localhost:${PRO_PORT}   (Harbor Light Real Estate)
    ${ps2.rosterAgents} agents · ${ps2.matches} private matches between them · see "Network matches" for everything else

  Public pages: http://localhost:${GLOBAL_PORT}/sell.html (for sale by owner)  ·  http://localhost:${GLOBAL_PORT}/pro.html (plans)
  Emails: data/demo-outbox/  (also in each app's "Emails" tab)

  Try it live – in another terminal run:  npm run demo:new-listing
`);
