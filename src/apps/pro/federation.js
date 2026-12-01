// Link from an AgentMatch Pro account to the Global Network. When it is on,
// the account's agents, listings and buyer searches are pushed (only what
// changed). That marks the agents as Pro on the network, so they get the paid
// emails there, and matches them against every other agent in the world.

const hostOf = (url) => { try { return new URL(url).host.toLowerCase(); } catch { return null; } };

export class Federation {
  constructor(ctx) {
    this.ctx = ctx;
    this.timer = null;
    this.inflight = null;
  }

  get company() {
    return this.ctx.store.getSetting('company', {});
  }

  get enabled() {
    const c = this.company;
    return !!(c.shareToGlobal && c.globalUrl && c.globalApiKey);
  }

  /** Debounced push, called whenever local data changes. */
  schedule(delayMs = 1500) {
    if (!this.enabled) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.push().catch((e) => this.ctx.log.error?.(`[federation] ${e.message}`)), delayMs);
    this.timer.unref?.();
  }

  async request(path, init = {}) {
    const c = this.company;
    const res = await fetch(`${c.globalUrl.replace(/\/$/, '')}${path}`, {
      ...init,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${c.globalApiKey}`, ...(init.headers || {}) },
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(`Global network ${res.status}: ${body.error || 'request failed'}`);
      err.status = res.status === 404 ? 404 : 502;
      throw err;
    }
    return body;
  }

  payload(since) {
    const { db, store } = this.ctx;
    const sources = new Map(store.listSources().map((s) => [s.id, s]));
    const ns = (sourceId, key) => `${sourceId}:${key}`;
    const origin = (sourceId, key) => {
      const s = sources.get(sourceId);
      return s?.kind === 'reso' ? { mlsHost: hostOf(s.config.baseUrl), key } : undefined;
    };
    const cond = since ? 'AND x.updated_at > ?' : '';
    const args = since ? [since] : [];

    const agents = db.prepare(`SELECT x.* FROM agents x WHERE x.in_roster=1 ${cond}`).all(...args).map((a) => ({
      memberKey: ns(a.source_id, a.member_key), mlsId: a.mls_id, firstName: a.first_name, lastName: a.last_name,
      email: a.email, phone: a.phone, officeKey: a.office_key, officeName: a.office_name || this.company.name, country: a.country,
    }));

    const listings = db.prepare(`SELECT x.id, x.source_id, x.listing_key, a.source_id AS a_source, a.member_key
      FROM listings x JOIN agents a ON a.id=x.agent_id WHERE a.in_roster=1 ${cond}`).all(...args).map((r) => {
      const l = store.getListing(r.id);
      const { id, sourceId, sourceName, agentId, agentName, updatedAt, ...rest } = l;
      return { ...rest, listingKey: ns(r.source_id, r.listing_key), agentKey: ns(r.a_source, r.member_key), origin: origin(r.source_id, r.listing_key) };
    });

    const searches = db.prepare(`SELECT x.id, x.source_id, x.search_key, a.source_id AS a_source, a.member_key
      FROM searches x JOIN agents a ON a.id=x.agent_id WHERE a.in_roster=1 ${cond}`).all(...args).map((r) => {
      const s = store.getSearch(r.id);
      return {
        searchKey: ns(r.source_id, r.search_key), agentKey: ns(r.a_source, r.member_key), name: s.name,
        criteria: s.criteria, minScore: s.minScore, active: s.active, origin: origin(r.source_id, r.search_key),
      };
    });
    return { agents, listings, searches };
  }

  async push({ full = false } = {}) {
    if (!this.enabled) return { skipped: 'Sharing to the global network is off' };
    if (this.inflight) return this.inflight;
    this.inflight = (async () => {
      const startedAt = new Date().toISOString();
      const since = full ? null : this.ctx.store.getSetting('federation.lastPushAt');
      const p = this.payload(since);
      const result = { agents: 0, listings: 0, searches: 0, skipped: 0, matches: 0, errors: [] };
      // Agents first so listings/searches can reference them; batches keep requests small.
      for (const [kind, items] of [['agents', p.agents], ['listings', p.listings], ['searches', p.searches]]) {
        for (let i = 0; i < items.length; i += 500) {
          const r = await this.request('/api/federation/push', { method: 'POST', body: JSON.stringify({ [kind]: items.slice(i, i + 500) }) });
          for (const k of Object.keys(result)) result[k] = Array.isArray(result[k]) ? result[k].concat(r[k] || []) : result[k] + (r[k] || 0);
        }
      }
      this.ctx.store.setSetting('federation.lastPushAt', startedAt);
      this.ctx.store.setSetting('federation.lastResult', { at: startedAt, ...result });
      return result;
    })().finally(() => { this.inflight = null; });
    return this.inflight;
  }

  networkMatches() {
    if (!this.enabled) return Promise.resolve([]);
    return this.request('/api/federation/matches');
  }
}
