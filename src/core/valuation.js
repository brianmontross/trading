// Estimated home value from comparable homes nearby (a simple comps model).
//
// Each comparable's price per m² is converted to the subject's currency and
// weighted by how similar it is (distance, size, bedrooms, property type).
// The weighted median price per m² times the subject's size is the estimate;
// the spread of the comparables gives the low/high range.
//
// The comparables here are other homes on the network (mostly asking prices).
// For production accuracy, plug in sold-price data or a licensed AVM by
// passing a different `estimate` implementation to the Notifier.

import { FxTable, haversineKm } from './units.js';

const norm = (v) => String(v ?? '').trim().toLowerCase();

function weightedQuantile(items, q) {
  const sorted = [...items].sort((a, b) => a.v - b.v);
  const total = sorted.reduce((s, x) => s + x.w, 0);
  let acc = 0;
  for (const x of sorted) {
    acc += x.w;
    if (acc >= q * total) return x.v;
  }
  return sorted.at(-1).v;
}

export class Valuer {
  constructor({ store, fx = new FxTable(), minComps = 3 }) {
    this.store = store;
    this.fx = fx;
    this.minComps = minComps;
  }

  /**
   * @returns {null | {estimate:number, low:number, high:number, currency:string,
   *   comps:number, confidence:'High'|'Medium'|'Low', vsAsking:number|null}}
   */
  estimate(listing) {
    if (!listing?.areaSqm || !listing.country) return null;
    const currency = listing.currency || 'USD';
    const items = [];
    for (const c of this.store.compsFor(listing)) {
      const ratio = c.areaSqm / listing.areaSqm;
      if (ratio < 0.6 || ratio > 1.6) continue;
      const price = this.fx.convert(c.price, c.currency, currency);
      if (price == null) continue;
      let w = 1;
      if (listing.lat != null && c.lat != null) w /= 1 + haversineKm(listing.lat, listing.lng, c.lat, c.lng);
      w /= 1 + Math.abs(1 - ratio) * 2;
      if (listing.beds != null && c.beds != null) w /= 1 + Math.abs(listing.beds - c.beds) * 0.5;
      if (listing.propertySubType && norm(listing.propertySubType) === norm(c.propertySubType)) w *= 1.5;
      items.push({ v: price / c.areaSqm, w });
    }
    if (items.length < this.minComps) return null;

    const round = (v) => Math.round(v / 1000) * 1000;
    const mid = weightedQuantile(items, 0.5);
    const lowQ = weightedQuantile(items, 0.25);
    const highQ = weightedQuantile(items, 0.75);
    const estimate = round(mid * listing.areaSqm);
    const spread = (highQ - lowQ) / mid;
    const confidence = items.length >= 8 && spread < 0.25 ? 'High' : items.length >= 5 && spread < 0.4 ? 'Medium' : 'Low';
    return {
      estimate,
      low: round(Math.min(lowQ, mid * 0.95) * listing.areaSqm),
      high: round(Math.max(highQ, mid * 1.05) * listing.areaSqm),
      currency,
      comps: items.length,
      confidence,
      vsAsking: listing.price ? (listing.price - estimate) / estimate : null,
    };
  }
}
