// AgentMatch Pro (platform 2, paid)
//
// Bought by a real estate company for its agents, or by an individual agent.
// It links to the MLS and finds the account's agents there (by office ID or
// one by one), then:
//  - links the account to the Global Network, which turns on the paid emails
//    for every agent on it: the full what-matched/what-didn't breakdown and
//    estimated home value, "your listing matched a buyer" emails with the
//    buyer's agent's details, and For Sale By Owner homes that match their
//    buyers, with the seller's contact details;
//  - for companies, also matches the company's own agents with each other,
//    privately, without the network.

import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { Router, HttpError, int } from '../../core/http.js';
import { createContext } from '../../core/context.js';
import { registerCommonRoutes, manualSource } from '../../core/api.js';
import { mapMember } from '../../core/mls/reso.js';
import { Federation } from './federation.js';

const UI_DIR = join(dirname(fileURLToPath(import.meta.url)), '../../ui');

export function createProApp(opts = {}) {
  let federation;
  const ctx = createContext({
    dbFile: opts.dbFile ?? process.env.DB_FILE ?? 'data/pro.db',
    appName: opts.appName ?? process.env.APP_NAME ?? 'AgentMatch Pro',
    publicUrl: opts.publicUrl ?? process.env.PUBLIC_URL ?? `http://localhost:${opts.port ?? process.env.PORT ?? 4001}`,
    scope: 'organization',
    rosterMode: true,
    requireSubscription: false, // the Pro license covers every agent on the account
    transport: opts.transport, clientFactory: opts.clientFactory, log: opts.log,
    onChange: () => federation?.schedule(),
  });
  federation = new Federation(ctx);
  ctx.federation = federation;
  ctx.sync.onSynced = () => federation.schedule(0);

  const { store, sync } = ctx;
  if (opts.company || process.env.COMPANY_NAME) {
    const cur = store.getSetting('company', {});
    if (!cur.name) store.setSetting('company', { name: process.env.COMPANY_NAME, ...opts.company });
  }

  const router = new Router();
  router.get('/api/meta', () => ({ app: 'pro', name: ctx.appName, company: { ...store.getSetting('company', {}), globalApiKey: undefined } }), { public: true });
  registerCommonRoutes(router, ctx);

  // ----- company settings -----
  router.get('/api/company', () => {
    const c = store.getSetting('company', {});
    return { ...c, globalApiKey: c.globalApiKey ? '••••' : '', lastPush: store.getSetting('federation.lastResult') };
  });
  router.put('/api/company', ({ body }) => {
    const cur = store.getSetting('company', {});
    const next = { ...cur };
    for (const k of ['name', 'accountType', 'globalUrl', 'shareToGlobal']) if (body[k] !== undefined) next[k] = body[k];
    if (body.globalApiKey && body.globalApiKey !== '••••') next.globalApiKey = body.globalApiKey;
    store.setSetting('company', next);
    if (next.shareToGlobal && !cur.shareToGlobal) federation.push({ full: true }).catch((e) => ctx.log.error?.(`[federation] ${e.message}`));
    return { ...next, globalApiKey: next.globalApiKey ? '••••' : '' };
  });

  // ----- find your agents on the MLS -----
  router.get('/api/sources/:id/directory', async ({ params, query }) => {
    const source = store.getSource(int(params.id));
    if (!source || source.kind !== 'reso') throw new HttpError(404, 'MLS not found');
    const rows = await sync.client(source).searchMembers(query.q, { limit: int(query.limit, 25) });
    const roster = sync.rosterKeys(source.id);
    return rows.map((r) => ({ ...mapMember(r, source), inRoster: roster.has(String(r.MemberKey)) }));
  });

  // Add an agent to the company roster: from the MLS directory (sourceId +
  // member) or by hand (no MLS). Their listings and searches are then pulled.
  router.post('/api/roster', async ({ body }) => {
    if (body.sourceId) {
      const source = store.getSource(int(body.sourceId));
      if (!source) throw new HttpError(400, 'Unknown sourceId');
      const member = body.member || { memberKey: body.memberKey };
      if (!member.memberKey) throw new HttpError(400, 'member.memberKey is required');
      const id = ctx.engine.ingestAgent(source.id, member, { inRoster: true });
      if (source.kind === 'reso') {
        // New roster members' existing listings/searches predate the cursors.
        store.setCursor(source.id, 'Property', null);
        store.setCursor(source.id, 'SavedSearch', null);
        sync.syncSource(source.id).catch((e) => ctx.log.error?.(`[roster] sync failed: ${e.message}`));
      }
      return store.getAgent(id);
    }
    if (!body.email || !(body.firstName || body.lastName)) throw new HttpError(400, 'name and email are required');
    const src = manualSource(store);
    const id = ctx.engine.ingestAgent(src.id, {
      memberKey: body.memberKey || `staff-${body.email.toLowerCase()}`, firstName: body.firstName, lastName: body.lastName,
      email: body.email, phone: body.phone, officeName: body.officeName || store.getSetting('company', {}).name, country: body.country,
    }, { inRoster: true });
    return store.getAgent(id);
  });

  router.delete('/api/roster/:agentId', ({ params }) => { store.setRoster(int(params.agentId), false); return { ok: true }; });

  // ----- global network link -----
  router.post('/api/federation/push', ({ query }) => federation.push({ full: query.full === '1' }));
  router.get('/api/network-matches', () => federation.networkMatches());
  router.get('/api/network-matches/:id', ({ params }) => federation.request(`/api/federation/matches/${int(params.id)}`));

  const server = router.server({ adminToken: opts.adminToken ?? process.env.ADMIN_TOKEN, staticDir: UI_DIR, log: ctx.log });
  return { ctx, server, router, federation };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = int(process.env.PORT, 4001);
  const { ctx, server } = createProApp({ port });
  server.listen(port, () => {
    console.log(`${ctx.appName} running on http://localhost:${port}`);
    ctx.sync.start(int(process.env.SYNC_INTERVAL_SECONDS, 60) * 1000);
    setInterval(() => ctx.notifier.flush().catch(() => {}), 30_000).unref();
  });
}
