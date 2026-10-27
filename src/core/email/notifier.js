import { buyerAgentEmail, listingAgentEmail } from './templates.js';

/**
 * Turns a match into two emails (buyer's agent + listing agent), records them
 * in the outbox and sends them right away. Failed sends stay in the outbox and
 * are retried by `flush()`.
 */
export class Notifier {
  constructor({ store, transport, publicUrl = 'http://localhost:4000', appName = 'AgentMatch', notifyListingAgent = true, log = console }) {
    this.store = store;
    this.transport = transport;
    this.publicUrl = publicUrl.replace(/\/$/, '');
    this.appName = appName;
    this.notifyListingAgent = notifyListingAgent;
    this.log = log;
  }

  get ctx() {
    return { appName: this.appName, publicUrl: this.publicUrl };
  }

  /** @returns {Promise<number[]>} outbox ids that were created */
  async notifyMatch(matchId, { buyerSide = true } = {}) {
    const m = this.store.getMatch(matchId);
    if (!m || !m.buyerAgent || !m.listingAgent) return [];
    const jobs = [];
    if (buyerSide) jobs.push(['buyer_agent', m.buyerAgent, buyerAgentEmail]);
    if (this.notifyListingAgent) jobs.push(['listing_agent', m.listingAgent, listingAgentEmail]);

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
