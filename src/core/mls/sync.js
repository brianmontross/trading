// Keeps each connected MLS in sync: agents first (so listings and searches can
// reference them), then listings, then saved searches. Uses
// ModificationTimestamp cursors so each poll only pulls what changed. MLS push
// webhooks call `syncSource` right away, so new data is matched within
// seconds instead of waiting for the next poll.

import { ResoClient, mapMember, mapProperty, mapSavedSearch } from './reso.js';

export class SyncService {
  /**
   * @param {object} o
   * @param {(source:object, record:object, mapped:object) => boolean} [o.accept]
   *   filter hook (the Brokerage Edition uses it to keep only its own agents).
   * @param {(source:object) => object} [o.memberOptions] extra upsert options per source.
   */
  constructor({ store, engine, log = console, clientFactory = (cfg) => new ResoClient(cfg), rosterMode = false, onSynced }) {
    this.store = store;
    this.engine = engine;
    this.log = log;
    this.clientFactory = clientFactory;
    this.rosterMode = rosterMode;
    this.onSynced = onSynced;
    this.running = new Map();
    this.timer = null;
  }

  client(source) {
    return this.clientFactory(source.config);
  }

  /** Concurrent calls for the same source share one run. */
  syncSource(sourceId, opts = {}) {
    if (this.running.has(sourceId)) return this.running.get(sourceId);
    const p = this.#run(sourceId, opts).finally(() => this.running.delete(sourceId));
    this.running.set(sourceId, p);
    return p;
  }

  async #run(sourceId, { full = false } = {}) {
    const source = this.store.getSource(sourceId);
    if (!source || source.kind !== 'reso') throw new Error('Only RESO sources can be synced');
    if (full) this.store.resetCursors(sourceId);
    const client = this.client(source);
    const officeKeys = this.rosterMode ? source.config.officeKeys || [] : undefined;
    const stats = { agents: 0, listings: 0, searches: 0, matches: 0, errors: [] };

    const step = async (resource, iterable, handle) => {
      let cursor = this.store.getCursor(sourceId, resource);
      try {
        for await (const rec of iterable(cursor)) {
          try {
            handle(rec);
          } catch (err) {
            stats.errors.push(`${resource} ${rec.ListingKey || rec.SavedSearchKey || rec.MemberKey}: ${err.message}`);
          }
          if (rec.ModificationTimestamp && (!cursor || rec.ModificationTimestamp > cursor)) cursor = rec.ModificationTimestamp;
        }
      } finally {
        if (cursor) this.store.setCursor(sourceId, resource, cursor);
      }
    };

    try {
      if (this.rosterMode && !officeKeys.length) {
        // No office IDs: the company adds its agents one by one from the MLS directory.
      } else {
        await step('Member', (since) => client.members({ since, officeKeys }), (rec) => {
          this.engine.ingestAgent(sourceId, mapMember(rec, source), this.rosterMode ? { inRoster: true } : undefined);
          stats.agents++;
        });
      }

      const roster = this.rosterMode ? this.rosterKeys(sourceId) : null;
      if (roster && !roster.size) {
        // Nobody on the roster yet: don't pull the whole MLS just to discard it.
        this.store.updateSource(sourceId, { lastSyncAt: new Date().toISOString(), lastError: null });
        return stats;
      }
      await step('Property', (since) => client.properties({ since, officeKeys, agentKeys: roster ? [...roster] : undefined }), (rec) => {
        const l = mapProperty(rec, source);
        if (roster && !roster.has(String(l.agentKey))) return;
        stats.matches += this.engine.ingestListing(sourceId, l).matches.length;
        stats.listings++;
      });

      await step('SavedSearch', (since) => client.savedSearches({ since, memberKeys: roster ? [...roster] : undefined }), (rec) => {
        const s = mapSavedSearch(rec, source);
        if (roster && !roster.has(String(s.agentKey))) return;
        stats.matches += this.engine.ingestSearch(sourceId, s).matches.length;
        stats.searches++;
      });

      this.store.updateSource(sourceId, { lastSyncAt: new Date().toISOString(), lastError: stats.errors[0] ?? null });
    } catch (err) {
      this.store.updateSource(sourceId, { lastError: err.message });
      throw err;
    }
    this.log.info?.(`[sync] ${source.name}: ${stats.agents} agents, ${stats.listings} listings, ${stats.searches} searches, ${stats.matches} matches`);
    this.onSynced?.(source, stats);
    return stats;
  }

  rosterKeys(sourceId) {
    return new Set(this.store.listAgents({ sourceId, roster: true, limit: 1e9 }).map((a) => a.memberKey));
  }

  async syncAll() {
    const results = {};
    for (const s of this.store.listSources()) {
      if (s.kind !== 'reso' || s.status !== 'active') continue;
      try {
        results[s.id] = await this.syncSource(s.id);
      } catch (err) {
        results[s.id] = { error: err.message };
        this.log.error?.(`[sync] ${s.name} failed: ${err.message}`);
      }
    }
    return results;
  }

  start(intervalMs = 60_000) {
    this.stop();
    const tick = () => this.syncAll().finally(() => { if (this.timer) this.timer = setTimeout(tick, intervalMs); });
    this.timer = setTimeout(tick, 0);
  }

  stop() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
