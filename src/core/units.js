// Unit and currency normalization so listings and searches from any country
// can be compared: areas are stored in square meters, prices keep their own
// currency and are converted at comparison time.

export const SQFT_PER_SQM = 10.7639;
const SQM_PER_ACRE = 4046.8564;
const SQM_PER_HECTARE = 10000;

export function normalizeAreaUnit(unit) {
  const u = String(unit ?? '').toLowerCase().trim();
  if (!u) return 'sqft';
  if (/acre/.test(u)) return 'acres';
  if (/hectare|^ha$/.test(u)) return 'hectares';
  if (/feet|foot|ft/.test(u)) return 'sqft';
  if (/met|sqm|m2|m²/.test(u)) return 'sqm';
  return 'sqft';
}

export function toSqm(value, unit) {
  if (value == null || value === '' || Number.isNaN(Number(value))) return null;
  const v = Number(value);
  switch (normalizeAreaUnit(unit)) {
    case 'sqm': return v;
    case 'acres': return v * SQM_PER_ACRE;
    case 'hectares': return v * SQM_PER_HECTARE;
    default: return v / SQFT_PER_SQM;
  }
}

export function fromSqm(sqm, unit) {
  if (sqm == null) return null;
  switch (normalizeAreaUnit(unit)) {
    case 'sqm': return sqm;
    case 'acres': return sqm / SQM_PER_ACRE;
    case 'hectares': return sqm / SQM_PER_HECTARE;
    default: return sqm * SQFT_PER_SQM;
  }
}

export function formatArea(sqm, unit = 'sqft') {
  if (sqm == null) return 'n/a';
  const u = normalizeAreaUnit(unit);
  const v = fromSqm(sqm, u);
  const label = { sqft: 'sq ft', sqm: 'm²', acres: 'acres', hectares: 'ha' }[u];
  const digits = u === 'acres' || u === 'hectares' ? 2 : 0;
  return `${v.toLocaleString('en-US', { maximumFractionDigits: digits })} ${label}`;
}

// Approximate rates to USD. Override in production with a live feed via the
// FX_RATES env var (JSON, e.g. {"EUR":1.09}) or FxTable#setRates.
export const DEFAULT_RATES_TO_USD = {
  USD: 1, CAD: 0.72, MXN: 0.054, GBP: 1.29, EUR: 1.08, CHF: 1.13, SEK: 0.094,
  NOK: 0.092, DKK: 0.145, PLN: 0.25, AUD: 0.65, NZD: 0.6, JPY: 0.0066,
  CNY: 0.14, HKD: 0.128, SGD: 0.75, INR: 0.012, AED: 0.272, ZAR: 0.055,
  BRL: 0.18, ILS: 0.27, THB: 0.029, PHP: 0.017,
};

export class FxTable {
  constructor(rates = DEFAULT_RATES_TO_USD) {
    this.rates = { ...rates };
    if (process.env.FX_RATES) {
      try { Object.assign(this.rates, JSON.parse(process.env.FX_RATES)); } catch { /* ignore bad env */ }
    }
  }
  setRates(rates) { Object.assign(this.rates, rates); }
  convert(amount, from, to) {
    if (amount == null) return null;
    const f = (from || 'USD').toUpperCase();
    const t = (to || 'USD').toUpperCase();
    if (f === t) return Number(amount);
    const rf = this.rates[f];
    const rt = this.rates[t];
    if (!rf || !rt) return null;
    return (Number(amount) * rf) / rt;
  }
}

export function formatMoney(amount, currency = 'USD') {
  if (amount == null) return 'n/a';
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 0 }).format(amount);
  } catch {
    return `${currency} ${Math.round(amount).toLocaleString('en-US')}`;
  }
}

export function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
