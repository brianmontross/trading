// The match engine. Every time a listing or a buyer search is created or
// changed (from an MLS sync, an MLS webhook, a Pro account, a For Sale By Owner
// submission or a manual entry) it is immediately scored against the other
// side, and new qualifying matches are emailed right away (see Notifier for
// who gets which email).

import { evaluate, normalizeCriteria } from './matching.js';
import { FxTable } from './units.js';

/**
 * Decides who gets the paid (AgentMatch Pro) features: the full match
 * breakdown and home value, "your listing matched a buyer" emails, and For
 * Sale By Owner matches with the seller's contact details. An agent is covered
 * by a plan bought for them, for their office, or by their company's Pro
 * account. Every buyer's agent gets the free "potential match" email either
 * way. With requireSubscription=false everyone is covered (the Pro app itself).
 */
export class Entitlements {
  constructor({ store, requireSubscription = false }) {
    this.store = store;
    this.requireSubscription = requireSubscription;
  }

  covers(agent) {
    if (!this.requireSubscription) return true;
    if (!agent) return false;
    // The same person can be registered on several MLSs (and via a federated
    // Pro account); a plan bought on any of those profiles covers all of them.
    const profiles = agent.email ? this.store.agentsByEmail(agent.email) : [agent];
    return profiles.some((a) => this.store.hasActiveSubscription('agent', a.id)
      || (a.officeKey && this.store.hasActiveSubscription('office', `${a.sourceId}:${a.officeKey}`))
      || this.store.hasActiveSubscription('source', a.sourceId));
  }
}

export class MatchEngine {
  /**
   * @param {object} o
   * @param {import('./store.js').Store} o.store
   * @param {import('./email/notifier.js').Notifier} o.notifier
   * @param {'global'|'organization'} [o.scope] 'organization' only pairs agents on the company roster.
   */
  constructor({ store, notifier, entitlements, scope = 'global', fx = new FxTable(), log = console, onMatch, onChange }) {
    this.store = store;
    this.notifier = notifier;
    this.entitlements = entitlements || new Entitlements({ store });
    this.scope = scope;
    this.fx = fx;
    this.log = log;
    this.onMatch = onMatch;
    this.onChange = onChange;
    this.pending = new Set();
  }

  // ---------- ingestion ----------
  ingestAgent(sourceId, agent, opts) {
    const id = this.store.upsertAgent(sourceId, agent, opts);
    this.onChange?.('agent', id);
    return id;
  }

  ingestListing(sourceId, listing) {
    const agentId = listing.agentId ?? this.store.agentIdByKey(sourceId, listing.agentKey);
    const { id, changed } = this.store.upsertListing(sourceId, { ...listing, agentId });
    const matches = changed ? this.matchListing(id) : [];
    if (changed) this.onChange?.('listing', id);
    return { id, changed, matches };
  }

  ingestSearch(sourceId, search) {
    const source = this.store.getSource(sourceId);
    const agentId = search.agentId ?? this.store.agentIdByKey(sourceId, search.agentKey);
    let criteria = search.criteria;
    let parseError = search.parseError ?? null;
    if (criteria && !parseError) {
      try {
        criteria = normalizeCriteria(criteria, { defaultCountry: source?.country, defaultCurrency: source?.currency });
      } catch (err) {
        parseError = err.message;
      }
    }
    const { id, changed } = this.store.upsertSearch(sourceId, {
      ...search, agentId, criteria: criteria || {}, parseError, active: search.active !== false && !parseError,
    });
    const matches = changed ? this.matchSearch(id) : [];
    if (changed) this.onChange?.('search', id);
    return { id, changed, matches, parseError };
  }

  // ---------- matching ----------
  matchListing(listingId) {
    const listing = this.store.getListing(listingId);
    if (!listing) return [];
    const out = [];
    for (const search of this.store.candidateSearches(listing.country)) {
      const m = this.evaluatePair(search, listing);
      if (m) out.push(m);
    }
    return out;
  }

  matchSearch(searchId) {
    const search = this.store.getSearch(searchId);
    if (!search?.active) return [];
    const out = [];
    for (const listing of this.store.candidateListings(search.criteria)) {
      const m = this.evaluatePair(search, listing);
      if (m) out.push(m);
    }
    return out;
  }

  inScope(search, listing, buyerAgent, listingAgent) {
    if (!buyerAgent) return false;
    if (listing.kind === 'fsbo') return this.scope !== 'organization'; // owners sell directly; no listing agent
    if (!listingAgent) return false;
    if (buyerAgent.id === listingAgent.id) return false;
    if (buyerAgent.email && buyerAgent.email === listingAgent.email) return false; // same person on two MLSs
    if (this.scope === 'organization') return buyerAgent.inRoster && listingAgent.inRoster;
    // A company on AgentMatch Pro already matches its own agents with each
    // other; the global network only adds matches across companies.
    if (buyerAgent.sourceKind === 'federated' && search.sourceId === listing.sourceId) return false;
    const companies = new Set(this.store.tenantSourcesForEmail(buyerAgent.email));
    if (companies.size && this.store.tenantSourcesForEmail(listingAgent.email).some((id) => companies.has(id))) return false;
    return true;
  }

  evaluatePair(search, listing) {
    const buyerAgent = search.agentId ? this.store.getAgent(search.agentId) : null;
    const listingAgent = listing.agentId ? this.store.getAgent(listing.agentId) : null;
    if (!this.inScope(search, listing, buyerAgent, listingAgent)) return null;

    const existing = this.store.getMatchRow(search.id, listing.id);
    const result = evaluate(search.criteria, listing, { fx: this.fx });
    if (!result || result.score < search.minScore) {
      if (existing?.active) this.store.deactivateMatch(search.id, listing.id);
      return null;
    }

    const row = this.store.upsertMatch(search.id, listing.id, result, true);
    const isNew = !existing || !existing.active;
    if (!row.notified_at) this.dispatch(row.id);
    if (isNew) this.onMatch?.(row.id);
    return { id: row.id, score: result.score, label: result.label, isNew };
  }

  dispatch(matchId) {
    if (!this.notifier) return;
    const p = this.notifier.notifyMatch(matchId)
      .catch((err) => this.log.error?.(`[engine] notify ${matchId} failed: ${err.message}`))
      .finally(() => this.pending.delete(p));
    this.pending.add(p);
  }

  /** Resolves once every email triggered so far has been attempted. */
  async idle() {
    while (this.pending.size) await Promise.all([...this.pending]);
  }

  /** Re-score everything (e.g. after FX rates or scoring rules change). */
  rematchAll() {
    let n = 0;
    for (const s of this.store.listSearches({ limit: 1e9 })) n += this.matchSearch(s.id).length;
    return n;
  }
}
