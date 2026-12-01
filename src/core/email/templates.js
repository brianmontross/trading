// Email bodies for a new match.
//
// Free (every buyer's agent): "potential match" with the home, the rating,
// what the buyer is looking for, and the listing agent's contact details.
// AgentMatch Pro adds the full matched/didn't-match breakdown and an estimated
// value, "your listing matched a buyer" emails to listing agents, and For Sale
// By Owner matches with the seller's contact details.
//
// The buyer search's *name* is never sent to the listing agent because agents
// often put their client's name in it.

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

function valuationHtml(v, l) {
  if (!v) return '';
  const diff = v.vsAsking == null ? '' : Math.abs(v.vsAsking) < 0.02 ? 'in line with the asking price'
    : `asking price is ${(Math.abs(v.vsAsking) * 100).toFixed(1)}% ${v.vsAsking > 0 ? 'above' : 'below'} this estimate`;
  return `<table cellpadding="0" cellspacing="0" style="width:100%;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;margin:16px 0">
    <tr><td style="padding:14px 16px;font:14px/1.5 Arial,sans-serif;color:#0f172a">
      <div style="font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:#15803d">Estimated value</div>
      <div style="font-size:20px;font-weight:bold">${esc(formatMoney(v.estimate, v.currency))}</div>
      <div>Range ${esc(formatMoney(v.low, v.currency))} – ${esc(formatMoney(v.high, v.currency))} · ${esc(v.confidence)} confidence · ${v.comps} comparable homes</div>
      ${diff ? `<div style="color:#475569">${esc(l.kind === 'fsbo' ? 'Owner' : 'Listing')} ${esc(diff)}</div>` : ''}
    </td></tr></table>`;
}

function valuationText(v) {
  if (!v) return 'ESTIMATED VALUE: not enough comparable homes nearby';
  return `ESTIMATED VALUE: ${formatMoney(v.estimate, v.currency)} (range ${formatMoney(v.low, v.currency)} – ${formatMoney(v.high, v.currency)}, ${v.confidence} confidence, ${v.comps} comparables)`;
}

function sellerBlockHtml(seller) {
  return `<table cellpadding="0" cellspacing="0" style="width:100%;background:#fff7ed;border:1px solid #fed7aa;border-radius:8px;margin:16px 0">
    <tr><td style="padding:14px 16px;font:14px/1.5 Arial,sans-serif;color:#0f172a">
      <div style="font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:#c2410c">Seller (for sale by owner)</div>
      <div style="font-size:16px;font-weight:bold">${esc(seller.name)}</div>
      ${seller.email ? `<div>Email: <a href="mailto:${esc(seller.email)}">${esc(seller.email)}</a></div>` : ''}
      ${seller.phone ? `<div>Phone: <a href="tel:${esc(seller.phone.replace(/[^+\d]/g, ''))}">${esc(seller.phone)}</a></div>` : ''}
      <div style="color:#64748b">The owner agreed to be contacted by buyer's agents. There is no listing agent.</div>
    </td></tr></table>`;
}

function upgradeHtml(ctx) {
  return `<table cellpadding="0" cellspacing="0" style="width:100%;background:#eff6ff;border:1px solid #bfdbfe;border-radius:8px;margin:16px 0">
    <tr><td style="padding:14px 16px;font:14px/1.5 Arial,sans-serif;color:#0f172a">
      <b>Get the full picture with AgentMatch Pro</b>
      <ul style="margin:6px 0;padding-left:20px">
        <li>The full side-by-side of what matched and what didn't</li>
        <li>Estimated value of every matched home</li>
        <li>For sale by owner homes that match your buyers, with the seller's contact info</li>
        <li>An email whenever one of <i>your</i> listings matches another agent's buyer</li>
      </ul>
      <a href="${esc(ctx.upgradeUrl)}" style="display:inline-block;background:#2563eb;color:#fff;text-decoration:none;border-radius:6px;padding:8px 14px">See plans for agents and companies</a>
    </td></tr></table>`;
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
    Matches and value estimates are automated; verify all details with the listing agent or seller.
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
    ${valuationHtml(m.valuation, l)}
    ${m.bonus?.length ? `<p style="margin:0 0 12px;color:#15803d">Bonus – also has: ${esc(m.bonus.join(', '))}</p>` : ''}
    <h3 style="font:bold 15px Arial,sans-serif;margin:20px 0 8px">What matched and what didn't</h3>
    ${criteriaTableHtml(m.criteria)}
    ${contactBlockHtml('Listing agent', m.listingAgent)}
    ${m.listingAgentNotified ? `<p style="margin:0;color:#475569">We've also let the listing agent know they have a potential buyer, with your contact details.</p>` : ''}`;
  const text = [
    `Hi ${m.buyerAgent.firstName || m.buyerAgent.name},`, '',
    `A home just matched your buyer search "${m.search.name || 'Saved search'}".`, '',
    `MATCH SCORE: ${m.score}/100 – ${m.label} ${starString(m.stars)}`, '',
    `${formatMoney(l.price, l.currency)} – ${addressLine(l)}`,
    `${l.beds ?? '?'} bd · ${l.baths ?? '?'} ba · ${areaText(l.areaSqm, unit)} · ${l.propertySubType || l.propertyType || ''}`,
    `${l.sourceName}${l.mlsNumber ? ` · MLS# ${l.mlsNumber}` : ''}${l.url ? ` · ${l.url}` : ''}`, '',
    valuationText(m.valuation), '',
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
    ${valuationHtml(m.valuation, l)}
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
    valuationText(m.valuation), '',
    'WHAT THEIR BUYER IS LOOKING FOR', ...m.criteria.map((r) => `  - ${r.label}: ${r.wanted}`), '',
    'HOW YOUR LISTING COMPARES', criteriaText(m.criteria), '',
    `Search area: ${describeLocation(c)}`, '',
    `Unsubscribe: ${ctx.publicUrl}/unsubscribe?t=${m.listingAgent.unsubscribeToken}`,
  ].join('\n');
  return { subject, html: shell({ appName: ctx.appName, preheader: `Potential buyer for ${addressLine(l)}`, body, footer: footerHtml(ctx, m.listingAgent) }), text };
}

/** Free tier: every buyer's agent with a matching buyer search gets this. */
export function freeBuyerAgentEmail(ctx, m) {
  const l = m.listing;
  const unit = m.search.criteria?.area?.unit;
  const subject = `Potential match for your buyer: ${[l.address, l.city].filter(Boolean).join(', ')} – ${formatMoney(l.price, l.currency)} (${m.score}/100)`;
  const wants = m.criteria.map((r) => `<li><b>${esc(r.label)}:</b> ${esc(r.wanted)}</li>`).join('');
  const matched = m.criteria.filter((r) => r.status === 'match').map((r) => r.label);
  const notMatched = m.criteria.filter((r) => r.status !== 'match').map((r) => r.label);
  const body = `
    <p style="margin:0 0 12px">Hi ${esc(m.buyerAgent.firstName || m.buyerAgent.name)},</p>
    <p style="margin:0 0 16px">A home on ${esc(l.sourceName)} is a potential match for your buyer search <b>“${esc(m.search.name || 'Saved search')}”</b>.</p>
    ${scoreBadgeHtml(m)}
    <div style="margin:16px 0">${listingFactsHtml(l, unit)}</div>
    ${contactBlockHtml('Listing agent', m.listingAgent)}
    <h3 style="font:bold 15px Arial,sans-serif;margin:20px 0 8px">What your buyer is looking for</h3>
    <ul style="margin:0 0 12px;padding-left:20px">${wants}</ul>
    <p style="margin:0 0 4px"><b style="color:#15803d">Matched:</b> ${esc(matched.join(', ') || 'none')}</p>
    <p style="margin:0 0 4px"><b style="color:#b91c1c">Didn't fully match:</b> ${esc(notMatched.join(', ') || 'nothing – everything matched')}</p>
    ${upgradeHtml(ctx)}`;
  const text = [
    `Hi ${m.buyerAgent.firstName || m.buyerAgent.name},`, '',
    `A home on ${l.sourceName} is a potential match for your buyer search "${m.search.name || 'Saved search'}".`, '',
    `MATCH SCORE: ${m.score}/100 – ${m.label} ${starString(m.stars)}`, '',
    `${formatMoney(l.price, l.currency)} – ${addressLine(l)}`,
    `${l.beds ?? '?'} bd · ${l.baths ?? '?'} ba · ${areaText(l.areaSqm, unit)} · ${l.propertySubType || l.propertyType || ''}`,
    `${l.sourceName}${l.mlsNumber ? ` · MLS# ${l.mlsNumber}` : ''}`, '',
    contactBlockText('Listing agent', m.listingAgent), '',
    'WHAT YOUR BUYER IS LOOKING FOR', ...m.criteria.map((r) => `  - ${r.label}: ${r.wanted}`), '',
    `Matched: ${matched.join(', ') || 'none'}`,
    `Didn't fully match: ${notMatched.join(', ') || 'nothing – everything matched'}`, '',
    `Get the full breakdown, home values and for-sale-by-owner matches with AgentMatch Pro: ${ctx.upgradeUrl}`, '',
    `Unsubscribe: ${ctx.publicUrl}/unsubscribe?t=${m.buyerAgent.unsubscribeToken}`,
  ].join('\n');
  return { subject, html: shell({ appName: ctx.appName, preheader: `Potential match – ${addressLine(l)}`, body, footer: footerHtml(ctx, m.buyerAgent) }), text };
}

/** Pro: a for-sale-by-owner home matched the buyer, with the seller's contact details. */
export function fsboBuyerAgentEmail(ctx, m) {
  const l = m.listing;
  const unit = m.search.criteria?.area?.unit;
  const subject = `For sale by owner match ${m.score}/100 ${starString(m.stars)}: ${[l.address, l.city].filter(Boolean).join(', ')} – ${formatMoney(l.price, l.currency)}`;
  const body = `
    <p style="margin:0 0 12px">Hi ${esc(m.buyerAgent.firstName || m.buyerAgent.name)},</p>
    <p style="margin:0 0 16px">A home <b>for sale by owner</b> matched your buyer search <b>“${esc(m.search.name || 'Saved search')}”</b>. It isn't on the MLS.</p>
    ${scoreBadgeHtml(m)}
    <div style="margin:16px 0">${listingFactsHtml(l, unit)}</div>
    ${valuationHtml(m.valuation, l)}
    ${sellerBlockHtml(l.seller)}
    ${m.bonus?.length ? `<p style="margin:0 0 12px;color:#15803d">Bonus – also has: ${esc(m.bonus.join(', '))}</p>` : ''}
    <h3 style="font:bold 15px Arial,sans-serif;margin:20px 0 8px">What matched and what didn't</h3>
    ${criteriaTableHtml(m.criteria)}
    <p style="margin:12px 0 0;color:#475569">Tip: agree on your compensation with the seller (or your buyer) before showing the home.</p>`;
  const text = [
    `Hi ${m.buyerAgent.firstName || m.buyerAgent.name},`, '',
    `A home for sale by owner matched your buyer search "${m.search.name || 'Saved search'}". It isn't on the MLS.`, '',
    `MATCH SCORE: ${m.score}/100 – ${m.label} ${starString(m.stars)}`, '',
    `${formatMoney(l.price, l.currency)} – ${addressLine(l)}`,
    `${l.beds ?? '?'} bd · ${l.baths ?? '?'} ba · ${areaText(l.areaSqm, unit)} · ${l.propertySubType || l.propertyType || ''}`, '',
    valuationText(m.valuation), '',
    'SELLER (FOR SALE BY OWNER)', l.seller.name, l.seller.email && `Email: ${l.seller.email}`, l.seller.phone && `Phone: ${l.seller.phone}`,
    'The owner agreed to be contacted by buyer\'s agents.', '',
    'WHAT MATCHED AND WHAT DIDN\'T', criteriaText(m.criteria), '',
    `Unsubscribe: ${ctx.publicUrl}/unsubscribe?t=${m.buyerAgent.unsubscribeToken}`,
  ].filter((x) => x !== undefined && x !== null && x !== false).join('\n');
  return { subject, html: shell({ appName: ctx.appName, preheader: `For sale by owner – ${addressLine(l)}`, body, footer: footerHtml(ctx, m.buyerAgent) }), text };
}
