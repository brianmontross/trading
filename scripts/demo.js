// Runs the whole system locally:
//   4 mock MLSs (Long Island, London, Toronto, Costa del Sol)
//   Global Network       http://localhost:4000
//   Brokerage Edition    http://localhost:4001  (Harbor Light Real Estate, Long Island)
// Emails are written to data/demo-outbox/ as .html/.txt and shown in each app's "Emails" tab.

import { rmSync } from 'node:fs';
import { startAllMocks } from '../src/mock-mls/server.js';
import { createGlobalApp } from '../src/apps/global/server.js';
import { createBrokerageApp } from '../src/apps/brokerage/server.js';
import { createTransport } from '../src/core/email/transports.js';

const GLOBAL_PORT = 4000;
const BROKERAGE_PORT = 4001;
const quiet = { info() {}, error: console.error };

for (const f of ['data/demo-global.db', 'data/demo-brokerage.db', 'data/demo-outbox']) {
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

// Who has bought the service (either agent in a match being covered is enough).
for (const [key, office] of [['longisland', 'LI-NSRG'], ['longisland', 'LI-GCP'], ['london', 'LDN-THM'], ['toronto', 'TOR-LKS'], ['costadelsol', 'CDS-SOL']]) {
  g.addSubscription({ scope: 'office', ref: `${sourceIds[key]}:${office}`, plan: 'office-pro' });
}

console.log('Global Network: syncing all MLSs…');
for (const id of Object.values(sourceIds)) await global.ctx.sync.syncSource(id);

// ---------- Brokerage Edition ----------
const tenant = g.createTenant('Harbor Light Real Estate');
const brokerage = createBrokerageApp({
  dbFile: 'data/demo-brokerage.db', port: BROKERAGE_PORT,
  transport: transport('data/demo-outbox/brokerage'), log: quiet,
});
await new Promise((r) => brokerage.server.listen(BROKERAGE_PORT, r));
const b = brokerage.ctx.store;
b.setSetting('company', { name: 'Harbor Light Real Estate', globalUrl: `http://localhost:${GLOBAL_PORT}`, globalApiKey: tenant.apiKey, shareToGlobal: true });
const li = mocks.longisland;
const bs = b.createSource({
  name: li.region.name, country: 'US', currency: 'USD', areaUnit: 'sqft',
  config: { baseUrl: li.baseUrl, token: li.token, officeKeys: ['LI-HLRE'], webhookSecret: 'whsec-brokerage' },
});
li.webhooks.push({ url: `http://localhost:${BROKERAGE_PORT}/api/sources/${bs.id}/webhook`, secret: 'whsec-brokerage' });

console.log('Brokerage Edition: pulling Harbor Light agents from the MLS…');
await brokerage.ctx.sync.syncSource(bs.id);
await brokerage.federation.push({ full: true });

await Promise.all([global.ctx.engine.idle(), brokerage.ctx.engine.idle()]);
const gs = g.stats();
const bst = b.stats();
console.log(`
  Global Network      http://localhost:${GLOBAL_PORT}
    ${gs.sources} MLS connections · ${gs.agents} agents · ${gs.activeListings} active listings · ${gs.searches} buyer searches
    ${gs.matches} matches (${gs.crossMlsMatches} across MLSs, ${gs.crossBorderMatches} across borders) · ${gs.emailsSent} emails

  Brokerage Edition   http://localhost:${BROKERAGE_PORT}   (Harbor Light Real Estate)
    ${bst.rosterAgents} agents on roster · ${bst.activeListings} active listings · ${bst.searches} buyer searches
    ${bst.matches} internal matches · ${bst.emailsSent} emails

  Emails: data/demo-outbox/  (also in each app's "Emails" tab)

  Try it live – in another terminal run:  npm run demo:new-listing
  A Harbor Light agent lists a home on the Long Island MLS; the MLS webhook fires, both
  apps match it within milliseconds and email the buyer agents and the listing agent.
`);
