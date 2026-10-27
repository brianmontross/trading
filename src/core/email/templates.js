// Email bodies for a new match. The buyer's agent gets the listing, the score
// breakdown and the listing agent's contact details; the listing agent gets the
// buyer agent's contact details and what the buyer is looking for. The buyer
// search's *name* is never sent to the listing agent because agents often put
// their client's name in it.

import { formatMoney, formatArea } from '../units.js';
import { starString, describeLocation } from '../matching.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const STATUS_STYLE = {
  match: { icon: '✔', color: '#15803d', text: 'Matched' },
  partial: { icon: '◐', color: '#b45309', text: 'Partial' },
  unknown: { icon: '?', color: '#6b7280', text: 'Not listed' },
  miss: { icon: '✘', color: '#b91c1c', text: "Didn't match" },
};

function addressLine(l) {
  return [l.address, l.city, l.state, l.postalCode, l.country].filter(Boolean).join(', ');
}

function contactBlockHtml(title, a) {
  if (!a) return '';
  return `<table cellpadding="0" cellspacing="0" style="width:100%;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;margin:16px 0">
    <tr><td style="padding:14px 16px;font:14px/1.5 Arial,sans-serif;color:#0f172a">
      <div style="font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:#64748b">${esc(title)}</div>
      <div style="font-size:16px;font-weight:bold">${esc(a.name)}</div>
      ${a.officeName ? `<div>${esc(a.officeName)}</div>` : ''}
      ${a.email ? `<div>Email: <a href="mailto:${esc(a.email)}">${esc(a.email)}</a></div>` : ''}
      ${a.phone ? `<div>Phone: <a href="tel:${esc(a.phone.replace(/[^+\d]/g, ''))}">${esc(a.phone)}</a></div>` : ''}
      <div style="color:#64748b">${esc(a.sourceName)}${a.mlsId ? ` · MLS ID ${esc(a.mlsId)}` : ''}${a.country ? ` · ${esc(a.country)}` : ''}</div>
    </td></tr></table>`;
}

function contactBlockText(title, a) {
  if (!a) return '';
  return [`${title.toUpperCase()}`, a.name, a.officeName, a.email && `Email: ${a.email}`, a.phone && `Phone: ${a.phone}`,
    `${a.sourceName}${a.mlsId ? ` · MLS ID ${a.mlsId}` : ''}`].filter(Boolean).join('\n');
}

function criteriaTableHtml(rows) {
  const body = rows.map((r) => {
    const s = STATUS_STYLE[r.status];
    return `<tr>
      <td style="padding:8px;border-bottom:1px solid #e2e8f0;color:${s.color};font-weight:bold;white-space:nowrap">${s.icon} ${s.text}</td>
      <td style="padding:8px;border-bottom:1px solid #e2e8f0;font-weight:bold">${esc(r.label)}</td>
      <td style="padding:8px;border-bottom:1px solid #e2e8f0">${esc(r.wanted)}</td>
      <td style="padding:8px;border-bottom:1px solid #e2e8f0">${esc(r.actual)}${r.note ? `<div style="color:#64748b;font-size:12px">${esc(r.note)}</div>` : ''}</td>
    </tr>`;
  }).join('');
  return `<table cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;font:13px/1.4 Arial,sans-serif;color:#0f172a">
    <tr style="background:#f1f5f9;text-align:left"><th style="padding:8px">Result</th><th style="padding:8px">Criterion</th><th style="padding:8px">Buyer wants</th><th style="padding:8px">This home</th></tr>
    ${body}</table>`;
}

function criteriaText(rows) {
  return rows.map((r) => `  ${STATUS_STYLE[r.status].icon} ${r.label}: wants ${r.wanted} | home: ${r.actual}${r.note ? ` (${r.note})` : ''}`).join('\n');
}

// Living area in the unit the buyer searched in, or both units when unspecified.
function areaText(sqm, unit) {
  if (sqm == null) return 'n/a';
  return unit ? formatArea(sqm, unit) : `${formatArea(sqm, 'sqft')} (${formatArea(sqm, 'sqm')})`;
}

function listingFactsHtml(l, unit) {
  const facts = [
    l.beds != null && `${l.beds} bd`, l.baths != null && `${l.baths} ba`,
    l.areaSqm != null && areaText(l.areaSqm, unit), l.propertySubType || l.propertyType, l.yearBuilt && `built ${l.yearBuilt}`,
  ].filter(Boolean).join(' · ');
  return `${l.photoUrl ? `<img src="${esc(l.photoUrl)}" alt="" width="560" style="width:100%;max-width:560px;border-radius:8px;display:block;margin-bottom:12px">` : ''}
    <div style="font:bold 20px Arial,sans-serif;color:#0f172a">${esc(formatMoney(l.price, l.currency))}</div>
    <div style="font:15px Arial,sans-serif;color:#0f172a">${esc(addressLine(l))}</div>
    <div style="font:13px Arial,sans-serif;color:#475569;margin-top:4px">${esc(facts)}</div>
    <div style="font:12px Arial,sans-serif;color:#64748b;margin-top:4px">${esc(l.sourceName)}${l.mlsNumber ? ` · MLS# ${esc(l.mlsNumber)}` : ''}${l.url ? ` · <a href="${esc(l.url)}">View listing</a>` : ''}</div>`;
}

function scoreBadgeHtml(m) {
  const color = m.score >= 90 ? '#15803d' : m.score >= 80 ? '#2563eb' : m.score >= 70 ? '#7c3aed' : '#b45309';
  return `<div style="display:inline-block;background:${color};color:#fff;border-radius:999px;padding:6px 14px;font:bold 14px Arial,sans-serif">
    ${m.score}/100 · ${esc(m.label)} <span style="letter-spacing:2px">${starString(m.stars)}</span></div>`;
}

function shell({ appName, preheader, body, footer }) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;background:#eef2f7">
<span style="display:none;max-height:0;overflow:hidden">${esc(preheader)}</span>
<table cellpadding="0" cellspacing="0" style="width:100%;background:#eef2f7"><tr><td align="center" style="padding:24px 12px">
<table cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#fff;border-radius:12px;overflow:hidden">
<tr><td style="background:#0f2a4a;color:#fff;padding:16px 20px;font:bold 18px Arial,sans-serif">${esc(appName)}</td></tr>
<tr><td style="padding:20px;font:14px/1.5 Arial,sans-serif;color:#0f172a">${body}</td></tr>
<tr><td style="padding:14px 20px;background:#f8fafc;font:11px/1.5 Arial,sans-serif;color:#64748b">${footer}</td></tr>
</table></td></tr></table></body></html>`;
}

function footerHtml(ctx, recipient) {
  const unsub = `${ctx.publicUrl}/unsubscribe?t=${encodeURIComponent(recipient.unsubscribeToken)}`;
  return `You receive this because you are a registered agent on ${esc(recipient.sourceName)} and ${esc(ctx.appName)} found a match.
    Matches are automated suggestions; verify all listing details with the listing agent.
    <a href="${esc(unsub)}">Unsubscribe from match emails</a>.`;
}

export function buyerAgentEmail(ctx, m) {
  const l = m.listing;
  const unit = m.search.criteria?.area?.unit;
  const subject = `New match ${m.score}/100 ${starString(m.stars)}: ${[l.address, l.city].filter(Boolean).join(', ')} – ${formatMoney(l.price, l.currency)}`;
  const intro = `A home just matched your buyer search <b>“${esc(m.search.name || 'Saved search')}”</b>.`;
  const body = `
    <p style="margin:0 0 12px">Hi ${esc(m.buyerAgent.firstName || m.buyerAgent.name)},</p>
    <p style="margin:0 0 16px">${intro}</p>
    ${scoreBadgeHtml(m)}
    <div style="margin:16px 0">${listingFactsHtml(l, unit)}</div>
    ${m.bonus?.length ? `<p style="margin:0 0 12px;color:#15803d">Bonus – also has: ${esc(m.bonus.join(', '))}</p>` : ''}
    <h3 style="font:bold 15px Arial,sans-serif;margin:20px 0 8px">What matched and what didn't</h3>
    ${criteriaTableHtml(m.criteria)}
    ${contactBlockHtml('Listing agent', m.listingAgent)}
    <p style="margin:0;color:#475569">We've also let the listing agent know they have a potential buyer, with your contact details.</p>`;
  const text = [
    `Hi ${m.buyerAgent.firstName || m.buyerAgent.name},`, '',
    `A home just matched your buyer search "${m.search.name || 'Saved search'}".`, '',
    `MATCH SCORE: ${m.score}/100 – ${m.label} ${starString(m.stars)}`, '',
    `${formatMoney(l.price, l.currency)} – ${addressLine(l)}`,
    `${l.beds ?? '?'} bd · ${l.baths ?? '?'} ba · ${areaText(l.areaSqm, unit)} · ${l.propertySubType || l.propertyType || ''}`,
    `${l.sourceName}${l.mlsNumber ? ` · MLS# ${l.mlsNumber}` : ''}${l.url ? ` · ${l.url}` : ''}`, '',
    'WHAT MATCHED AND WHAT DIDN\'T', criteriaText(m.criteria), '',
    ...(m.bonus?.length ? [`Bonus – also has: ${m.bonus.join(', ')}`, ''] : []),
    contactBlockText('Listing agent', m.listingAgent), '',
    `Unsubscribe: ${ctx.publicUrl}/unsubscribe?t=${m.buyerAgent.unsubscribeToken}`,
  ].join('\n');
  return { subject, html: shell({ appName: ctx.appName, preheader: `${m.score}/100 match – ${addressLine(l)}`, body, footer: footerHtml(ctx, m.buyerAgent) }), text };
}

export function listingAgentEmail(ctx, m) {
  const l = m.listing;
  const c = m.search.criteria || {};
  const unit = c.area?.unit;
  const subject = `Your listing at ${[l.address, l.city].filter(Boolean).join(', ')} matched a buyer (${m.score}/100)`;
  const wants = m.criteria.map((r) => `<li><b>${esc(r.label)}:</b> ${esc(r.wanted)}</li>`).join('');
  const body = `
    <p style="margin:0 0 12px">Hi ${esc(m.listingAgent.firstName || m.listingAgent.name)},</p>
    <p style="margin:0 0 16px">Good news – your listing matched an active buyer search from ${m.buyerAgent.officeName ? `an agent at <b>${esc(m.buyerAgent.officeName)}</b>` : 'another agent'}${m.buyerAgent.sourceName !== l.sourceName ? ` on <b>${esc(m.buyerAgent.sourceName)}</b>` : ''}.</p>
    ${scoreBadgeHtml(m)}
    <div style="margin:16px 0">${listingFactsHtml(l, unit)}</div>
    ${contactBlockHtml("Buyer's agent", m.buyerAgent)}
    <h3 style="font:bold 15px Arial,sans-serif;margin:20px 0 8px">What their buyer is looking for</h3>
    <ul style="margin:0 0 12px;padding-left:20px">${wants}</ul>
    <h3 style="font:bold 15px Arial,sans-serif;margin:20px 0 8px">How your listing compares</h3>
    ${criteriaTableHtml(m.criteria)}
    <p style="margin:12px 0 0;color:#475569">The buyer's agent has been sent your listing and your contact details.</p>`;
  const text = [
    `Hi ${m.listingAgent.firstName || m.listingAgent.name},`, '',
    `Your listing at ${addressLine(l)} matched an active buyer search.`, '',
    `MATCH SCORE: ${m.score}/100 – ${m.label} ${starString(m.stars)}`, '',
    contactBlockText("Buyer's agent", m.buyerAgent), '',
    'WHAT THEIR BUYER IS LOOKING FOR', ...m.criteria.map((r) => `  - ${r.label}: ${r.wanted}`), '',
    'HOW YOUR LISTING COMPARES', criteriaText(m.criteria), '',
    `Search area: ${describeLocation(c)}`, '',
    `Unsubscribe: ${ctx.publicUrl}/unsubscribe?t=${m.listingAgent.unsubscribeToken}`,
  ].join('\n');
  return { subject, html: shell({ appName: ctx.appName, preheader: `Potential buyer for ${addressLine(l)}`, body, footer: footerHtml(ctx, m.listingAgent) }), text };
}
