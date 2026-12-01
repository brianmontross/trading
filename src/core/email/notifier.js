import { buyerAgentEmail, freeBuyerAgentEmail, listingAgentEmail, fsboBuyerAgentEmail } from './templates.js';

export const EMAIL_KINDS = {
  buyer_agent: "Buyer's agent (free)",
  buyer_agent_pro: "Buyer's agent (Pro)",
  listing_agent: 'Listing agent (Pro)',
  fsbo_buyer_agent: "Buyer's agent – FSBO (Pro)",
};

/**
 * Decides who is emailed about a match, records the emails in the outbox and
 * sends them right away. Failed sends stay in the outbox and are retried by
 * `flush()`.
 *
 *   MLS listing, buyer's agent     free "potential match" email, or the full Pro email
 *   MLS listing, listing agent     Pro only: "your listing matched a buyer"
 *   For sale by owner              Pro buyer's agents only, with seller contact details
 */
export class Notifier {
  constructor({ store, transport, entitlements, valuer, publicUrl = 'http://localhost:4000', upgradeUrl, appName = 'AgentMatch', log = console }) {
    this.store = store;
    this.transport = transport;
    this.entitlements = entitlements;
    this.valuer = valuer;
    this.publicUrl = publicUrl.replace(/\/$/, '');
    this.upgradeUrl = upgradeUrl || `${this.publicUrl}/pro.html`;
    this.appName = appName;
    this.log = log;
  }

  get ctx() {
    return { appName: this.appName, publicUrl: this.publicUrl, upgradeUrl: this.upgradeUrl };
  }

  isPro(agent) {
    return this.entitlements ? this.entitlements.covers(agent) : true;
  }

  /** @returns {Promise<number[]>} outbox ids that were created */
  async notifyMatch(matchId) {
    const m = this.store.getMatch(matchId);
    if (!m?.buyerAgent) return [];
    const buyerPro = this.isPro(m.buyerAgent);
    const jobs = [];
    if (m.listing.kind === 'fsbo') {
      // Seller details are a Pro feature. Leave the match un-notified so it is
      // sent if the agent upgrades later.
      if (!buyerPro || !m.listing.seller) return [];
      jobs.push(['fsbo_buyer_agent', m.buyerAgent, fsboBuyerAgentEmail]);
    } else {
      if (!m.listingAgent) return [];
      const listingPro = this.isPro(m.listingAgent);
      m.listingAgentNotified = listingPro;
      jobs.push(buyerPro ? ['buyer_agent_pro', m.buyerAgent, buyerAgentEmail] : ['buyer_agent', m.buyerAgent, freeBuyerAgentEmail]);
      if (listingPro) jobs.push(['listing_agent', m.listingAgent, listingAgentEmail]);
    }
    if (jobs.some(([kind]) => kind !== 'buyer_agent')) m.valuation = this.valuer?.estimate(m.listing) ?? null;

    const ids = [];
    for (const [kind, agent, build] of jobs) {
      const { subject, html, text } = build(this.ctx, m);
      const unsub = `${this.publicUrl}/unsubscribe?t=${encodeURIComponent(agent.unsubscribeToken)}`;
      const skip = !agent.email ? 'no email on file' : agent.optedOut ? 'agent unsubscribed' : null;
      const id = this.store.insertOutbox({
        matchId, kind, to: agent.email || '(none)', toName: agent.name, subject, html, text,
        headers: { 'List-Unsubscribe': `<${unsub}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
        status: skip ? 'skipped' : 'pending',
      });
      if (id == null) continue; // already emailed about this match
      if (skip) this.store.updateOutbox(id, { status: 'skipped', error: skip });
      else ids.push(id);
    }
    this.store.markNotified(matchId);
    await Promise.all(ids.map((id) => this.deliver(id)));
    return ids;
  }

  async deliver(outboxId) {
    const e = this.store.getOutbox(outboxId);
    if (!e || e.status === 'sent' || e.status === 'skipped') return;
    try {
      const r = await this.transport.send({ to: e.to_email, toName: e.to_name, subject: e.subject, html: e.html, text: e.text, headers: e.headers, kind: e.kind });
      this.store.updateOutbox(outboxId, { status: 'sent', providerId: r?.id ?? null, attempt: true });
    } catch (err) {
      this.store.updateOutbox(outboxId, { status: 'failed', error: String(err.message || err), attempt: true });
      this.log.error?.(`[notifier] email ${outboxId} failed: ${err.message}`);
    }
  }

  /** Retry pending/failed emails. */
  async flush() {
    for (const id of this.store.retryableOutbox()) await this.deliver(id);
  }
}
