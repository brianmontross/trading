// Scores a listing against a buyer search's criteria.
//
// Location and listing status are gates: if they fail there is no match at
// all (otherwise every agent on earth would be emailed about every home).
// Everything else is weighted and can be a full match, a partial match (a
// near miss, e.g. 4% over budget) or a miss, so the agents get an honest
// "what matched and what didn't" breakdown instead of a yes/no.

import { FxTable, formatMoney, formatArea, haversineKm, toSqm, normalizeAreaUnit } from './units.js';

export const DEFAULT_STATUSES = ['Active', 'Coming Soon'];
export const DEFAULT_MIN_SCORE = 75;

export const WEIGHTS = {
  location: 20,
  price: 25,
  propertyType: 15,
  beds: 10,
  baths: 8,
  area: 8,
  mustHave: 6,
  yearBuilt: 4,
  lot: 4,
};

export const FEATURE_LABELS = {
  pool: 'Pool', garage: 'Garage', waterfront: 'Waterfront', fireplace: 'Fireplace',
  view: 'View', basement: 'Basement', cooling: 'Central air / cooling', elevator: 'Elevator',
  balcony: 'Balcony / terrace', garden: 'Garden / yard', parking: 'Parking', newConstruction: 'New construction',
};

const norm = (v) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
const normPostal = (v) => String(v ?? '').toUpperCase().replace(/\s+/g, '');

export function ratingFor(score) {
  if (score >= 90) return { stars: 5, label: 'Excellent' };
  if (score >= 80) return { stars: 4, label: 'Strong' };
  if (score >= 70) return { stars: 3, label: 'Good' };
  if (score >= 60) return { stars: 2, label: 'Fair' };
  return { stars: 1, label: 'Weak' };
}

export const starString = (n) => '★'.repeat(n) + '☆'.repeat(5 - n);

function locationEntryMatches(loc, listing) {
  let specified = 0;
  for (const field of ['country', 'state', 'county', 'city']) {
    if (loc[field]) {
      specified++;
      if (norm(loc[field]) !== norm(listing[field])) return false;
    }
  }
  if (loc.postalCode) {
    specified++;
    const want = normPostal(loc.postalCode);
    const have = normPostal(listing.postalCode);
    // Allow outward-code / prefix matches such as UK "SW1A" or US ZIP+4.
    if (!have || !(have === want || have.startsWith(want))) return false;
  }
  return specified > 0;
}

export function describeLocation(criteria) {
  const parts = (criteria.locations || []).map((l) =>
    [l.postalCode, l.city, l.county, l.state, l.country].filter(Boolean).join(', '));
  if (criteria.geo) parts.push(`within ${criteria.geo.radiusKm} km of ${criteria.geo.lat.toFixed(3)}, ${criteria.geo.lng.toFixed(3)}`);
  return parts.join(' | ') || 'n/a';
}

// Linear credit: full inside the range, decaying to zero `tolerance` (fraction)
// beyond it.
function toleranceCredit(actual, bound, tolerance) {
  const diff = Math.abs(actual - bound) / Math.max(Math.abs(bound), 1e-9);
  return diff >= tolerance ? 0 : 1 - diff / tolerance;
}

function result(status, credit, wanted, actual, note) {
  return { status, credit, wanted, actual, note };
}

const CHECKS = {
  price(c, l, { fx }) {
    const p = c.price;
    if (!p || (p.min == null && p.max == null)) return undefined;
    const cur = p.currency || l.currency || 'USD';
    const wanted = p.min != null && p.max != null
      ? `${formatMoney(p.min, cur)} – ${formatMoney(p.max, cur)}`
      : p.max != null ? `up to ${formatMoney(p.max, cur)}` : `from ${formatMoney(p.min, cur)}`;
    if (l.price == null) return result('unknown', 0.5, wanted, 'not listed');
    const price = fx.convert(l.price, l.currency, cur);
    if (price == null) return result('unknown', 0.5, wanted, formatMoney(l.price, l.currency), `no FX rate for ${l.currency}→${cur}`);
    const actual = (l.currency || cur) !== cur
      ? `${formatMoney(l.price, l.currency)} (≈ ${formatMoney(price, cur)})`
      : formatMoney(price, cur);
    if (p.max != null && price > p.max) {
      const credit = toleranceCredit(price, p.max, 0.1);
      const pct = (((price - p.max) / p.max) * 100).toFixed(1);
      return result(credit > 0 ? 'partial' : 'miss', credit, wanted, actual, `${pct}% over budget`);
    }
    if (p.min != null && price < p.min) {
      const credit = toleranceCredit(price, p.min, 0.15);
      const pct = (((p.min - price) / p.min) * 100).toFixed(1);
      return result(credit > 0 ? 'partial' : 'miss', credit, wanted, actual, `${pct}% under minimum`);
    }
    return result('match', 1, wanted, actual);
  },

  propertyType(c, l) {
    if (!c.propertyTypes?.length) return undefined;
    const wanted = c.propertyTypes.join(' / ');
    const have = [l.propertyType, l.propertySubType].filter(Boolean);
    if (!have.length) return result('unknown', 0.5, wanted, 'not listed');
    const ok = c.propertyTypes.some((t) => have.some((h) => norm(h) === norm(t)));
    return ok ? result('match', 1, wanted, have.join(' / ')) : result('miss', 0, wanted, have.join(' / '));
  },

  beds(c, l) {
    if (c.bedsMin == null) return undefined;
    const wanted = `${c.bedsMin}+ beds`;
    if (l.beds == null) return result('unknown', 0.5, wanted, 'not listed');
    if (l.beds >= c.bedsMin) return result('match', 1, wanted, `${l.beds} beds`);
    const short = c.bedsMin - l.beds;
    return short === 1
      ? result('partial', 0.5, wanted, `${l.beds} beds`, '1 bedroom short')
      : result('miss', 0, wanted, `${l.beds} beds`, `${short} bedrooms short`);
  },

  baths(c, l) {
    if (c.bathsMin == null) return undefined;
    const wanted = `${c.bathsMin}+ baths`;
    if (l.baths == null) return result('unknown', 0.5, wanted, 'not listed');
    if (l.baths >= c.bathsMin) return result('match', 1, wanted, `${l.baths} baths`);
    const short = c.bathsMin - l.baths;
    if (short <= 0.5) return result('partial', 0.6, wanted, `${l.baths} baths`, 'half bath short');
    if (short <= 1) return result('partial', 0.3, wanted, `${l.baths} baths`, '1 bath short');
    return result('miss', 0, wanted, `${l.baths} baths`, `${short} baths short`);
  },

  area(c, l) {
    const a = c.area;
    if (!a || (a.min == null && a.max == null)) return undefined;
    const unit = normalizeAreaUnit(a.unit);
    const min = a.min != null ? toSqm(a.min, unit) : null;
    const max = a.max != null ? toSqm(a.max, unit) : null;
    const wanted = min != null && max != null ? `${formatArea(min, unit)} – ${formatArea(max, unit)}`
      : min != null ? `${formatArea(min, unit)}+` : `up to ${formatArea(max, unit)}`;
    if (l.areaSqm == null) return result('unknown', 0.5, wanted, 'not listed');
    const actual = formatArea(l.areaSqm, unit);
    if (min != null && l.areaSqm < min) {
      const credit = toleranceCredit(l.areaSqm, min, 0.15);
      return result(credit > 0 ? 'partial' : 'miss', credit, wanted, actual, 'smaller than wanted');
    }
    if (max != null && l.areaSqm > max) {
      const credit = toleranceCredit(l.areaSqm, max, 0.25);
      return result(credit > 0 ? 'partial' : 'miss', credit, wanted, actual, 'larger than wanted');
    }
    return result('match', 1, wanted, actual);
  },

  mustHave(c, l) {
    if (!c.mustHave?.length) return undefined;
    const have = new Set((l.features || []).map(norm));
    const got = c.mustHave.filter((f) => have.has(norm(f)));
    const missing = c.mustHave.filter((f) => !have.has(norm(f)));
    const label = (f) => FEATURE_LABELS[f] || f;
    const credit = got.length / c.mustHave.length;
    const status = credit === 1 ? 'match' : credit > 0 ? 'partial' : 'miss';
    return result(status, credit, c.mustHave.map(label).join(', '),
      got.length ? got.map(label).join(', ') : 'none',
      missing.length ? `missing: ${missing.map(label).join(', ')}` : undefined);
  },

  yearBuilt(c, l) {
    if (c.yearBuiltMin == null) return undefined;
    const wanted = `built ${c.yearBuiltMin} or later`;
    if (l.yearBuilt == null) return result('unknown', 0.5, wanted, 'not listed');
    if (l.yearBuilt >= c.yearBuiltMin) return result('match', 1, wanted, `built ${l.yearBuilt}`);
    const gap = c.yearBuiltMin - l.yearBuilt;
    return gap <= 5
      ? result('partial', 1 - gap / 6, wanted, `built ${l.yearBuilt}`, `${gap} years older`)
      : result('miss', 0, wanted, `built ${l.yearBuilt}`, `${gap} years older`);
  },

  lot(c, l) {
    if (!c.lot || c.lot.min == null) return undefined;
    const unit = normalizeAreaUnit(c.lot.unit);
    const min = toSqm(c.lot.min, unit);
    const wanted = `lot ${formatArea(min, unit)}+`;
    if (l.lotSqm == null) return result('unknown', 0.5, wanted, 'not listed');
    const actual = `lot ${formatArea(l.lotSqm, unit)}`;
    if (l.lotSqm >= min) return result('match', 1, wanted, actual);
    const credit = toleranceCredit(l.lotSqm, min, 0.2);
    return result(credit > 0 ? 'partial' : 'miss', credit, wanted, actual, 'smaller lot');
  },
};

const LABELS = {
  location: 'Location', price: 'Price', propertyType: 'Property type', beds: 'Bedrooms',
  baths: 'Bathrooms', area: 'Living area', mustHave: 'Must-have features',
  yearBuilt: 'Year built', lot: 'Lot size',
};

function checkLocation(c, l) {
  const wanted = describeLocation(c);
  const actual = [l.postalCode, l.city, l.state, l.country].filter(Boolean).join(', ');
  if ((c.locations || []).some((loc) => locationEntryMatches(loc, l))) {
    return result('match', 1, wanted, actual);
  }
  if (c.geo && l.lat != null && l.lng != null) {
    const km = haversineKm(c.geo.lat, c.geo.lng, l.lat, l.lng);
    if (km <= c.geo.radiusKm) return result('match', 1, wanted, actual, `${km.toFixed(1)} km from center`);
  }
  return null;
}

/**
 * @returns {null | {score:number, stars:number, label:string, criteria:object[],
 *   matched:string[], partial:string[], missed:string[], bonus:string[]}}
 *   null when a gate (location / status) fails.
 */
export function evaluate(criteria, listing, { fx = new FxTable() } = {}) {
  const statuses = criteria.statuses?.length ? criteria.statuses : DEFAULT_STATUSES;
  if (!statuses.some((s) => norm(s) === norm(listing.status))) return null;
  const loc = checkLocation(criteria, listing);
  if (!loc) return null;

  const rows = [{ key: 'location', label: LABELS.location, weight: WEIGHTS.location, ...loc }];
  for (const [key, check] of Object.entries(CHECKS)) {
    const r = check(criteria, listing, { fx });
    if (r) rows.push({ key, label: LABELS[key], weight: WEIGHTS[key], ...r });
  }

  const total = rows.reduce((s, r) => s + r.weight, 0);
  const earned = rows.reduce((s, r) => s + r.weight * r.credit, 0);
  const score = Math.round((earned / total) * 100);
  const { stars, label } = ratingFor(score);

  const have = new Set((listing.features || []).map(norm));
  const bonus = (criteria.niceToHave || []).filter((f) => have.has(norm(f))).map((f) => FEATURE_LABELS[f] || f);

  for (const r of rows) r.credit = Math.round(r.credit * 100) / 100;
  return {
    score, stars, label,
    criteria: rows,
    matched: rows.filter((r) => r.status === 'match').map((r) => r.label),
    partial: rows.filter((r) => r.status === 'partial' || r.status === 'unknown').map((r) => r.label),
    missed: rows.filter((r) => r.status === 'miss').map((r) => r.label),
    bonus,
  };
}

/** Countries a search can match in; used to prefilter candidates in SQL. */
export function criteriaCountries(criteria) {
  const set = new Set((criteria.locations || []).map((l) => (l.country || '').toUpperCase()).filter(Boolean));
  return [...set];
}

/** Validates and normalizes user-supplied criteria. Throws on invalid input. */
export function normalizeCriteria(input, { defaultCountry, defaultCurrency } = {}) {
  const c = { ...input };
  c.locations = (c.locations || []).map((l) => {
    const out = {};
    for (const k of ['country', 'state', 'county', 'city', 'postalCode']) if (l[k]) out[k] = String(l[k]).trim();
    if (!out.country && defaultCountry) out.country = defaultCountry;
    if (out.country) out.country = out.country.toUpperCase();
    return out;
  }).filter((l) => Object.keys(l).length);
  if (!c.locations.length && !c.geo && defaultCountry) c.locations = [{ country: defaultCountry.toUpperCase() }];
  if (!c.locations.length && !c.geo) throw new Error('A search needs at least one location (country, city, postal code) or a geo radius');
  if (c.geo) {
    const { lat, lng, radiusKm } = c.geo;
    if (![lat, lng, radiusKm].every((v) => Number.isFinite(Number(v)))) throw new Error('geo needs numeric lat, lng, radiusKm');
    c.geo = { lat: Number(lat), lng: Number(lng), radiusKm: Number(radiusKm) };
  }
  if (c.price) {
    c.price = { ...c.price, currency: (c.price.currency || defaultCurrency || 'USD').toUpperCase() };
    for (const k of ['min', 'max']) if (c.price[k] != null && c.price[k] !== '') c.price[k] = Number(c.price[k]); else delete c.price[k];
  }
  for (const k of ['bedsMin', 'bathsMin', 'yearBuiltMin']) {
    if (c[k] == null || c[k] === '') delete c[k]; else c[k] = Number(c[k]);
  }
  for (const k of ['propertyTypes', 'mustHave', 'niceToHave', 'statuses']) {
    if (typeof c[k] === 'string') c[k] = c[k].split(',').map((s) => s.trim()).filter(Boolean);
    if (!c[k]?.length) delete c[k];
  }
  return c;
}
