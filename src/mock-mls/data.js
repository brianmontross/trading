// Deterministic demo data in RESO Data Dictionary shape (Member, Property,
// SavedSearch) for the mock MLSs.

import { REGIONS, FIRST_NAMES, LAST_NAMES, FEATURES, CROSS_BORDER } from './regions.js';
import { FxTable, SQFT_PER_SQM } from '../core/units.js';

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PREFIX = { longisland: 'LI', london: 'LDN', toronto: 'TOR', costadelsol: 'CDS' };
const SMALL = /condo|flat|apartment/i;
const YN = { pool: 'PoolPrivateYN', garage: 'GarageYN', waterfront: 'WaterfrontYN', fireplace: 'FireplaceYN', view: 'ViewYN', basement: 'BasementYN', cooling: 'CoolingYN' };
const MID = /town|terraced/i;

export function generateAll({ seed = 2026, agentsPerOffice = 6, listingsPerRegion = 70, searchesPerRegion = 36 } = {}) {
  const r = rng(seed);
  const pick = (arr) => arr[Math.floor(r() * arr.length)];
  const between = (a, b) => a + r() * (b - a);
  const chance = (p) => r() < p;
  const fx = new FxTable();
  let clock = Date.parse('2026-10-01T12:00:00Z');
  const ts = () => new Date((clock += 1000)).toISOString();

  const out = {};
  for (const [key, region] of Object.entries(REGIONS)) {
    const p = PREFIX[key];
    const members = [];
    let n = 0;
    for (const office of region.offices) {
      for (let i = 0; i < agentsPerOffice; i++) {
        n++;
        const first = pick(FIRST_NAMES);
        const last = pick(LAST_NAMES);
        members.push({
          MemberKey: `${p}-M${String(n).padStart(4, '0')}`,
          MemberMlsId: `${p}${1000 + n}`,
          MemberFirstName: first, MemberLastName: last, MemberFullName: `${first} ${last}`,
          MemberEmail: `${first}.${last}${n}@${office.domain}`.toLowerCase(),
          MemberPreferredPhone: `${region.phone}${String(100 + n).padStart(4, '0')}`,
          OfficeKey: office.key, OfficeName: office.name, MemberStatus: 'Active', MemberCountry: region.country,
          ModificationTimestamp: ts(),
        });
      }
    }

    const properties = [];
    for (let i = 1; i <= listingsPerRegion; i++) {
      const agent = pick(members);
      const c = pick(region.cities);
      const roll = r();
      let acc = 0;
      const [type, sub] = region.types.find(([, , w]) => (acc += w) >= roll) || region.types[0];
      const sqm = Math.round(SMALL.test(sub) ? between(50, 140) : MID.test(sub) ? between(100, 210) : between(140, 420));
      const price = Math.round((sqm * c.ppsqm * between(0.85, 1.2)) / 5000) * 5000;
      const beds = Math.max(1, Math.min(7, Math.round(sqm / 38 + between(-0.6, 0.6))));
      const baths = Math.max(1, beds - (chance(0.5) ? 1 : 0));
      const status = (() => { const s = r(); return s < 0.85 ? 'Active' : s < 0.9 ? 'Coming Soon' : s < 0.97 ? 'Pending' : 'Closed'; })();
      const features = FEATURES.filter((f) => chance(f === 'waterfront' ? 0.12 : f === 'pool' ? (key === 'costadelsol' ? 0.6 : 0.2) : 0.35));
      const lk = `${p}-L${String(i).padStart(5, '0')}`;
      const imperial = region.areaUnit === 'sqft';
      properties.push({
        ListingKey: lk, ListingId: `${p}${300000 + i}`, ListAgentKey: agent.MemberKey, ListOfficeKey: agent.OfficeKey,
        StandardStatus: status,
        UnparsedAddress: key === 'costadelsol' ? `${pick(region.streets)} ${Math.floor(between(1, 120))}` : `${Math.floor(between(1, 400))} ${pick(region.streets)}`,
        City: c.city, CountyOrParish: c.county, StateOrProvince: region.state,
        PostalCode: key === 'london' ? `${c.postalCode} ${Math.floor(between(1, 9))}${pick(['AB', 'DX', 'HQ', 'JT', 'PL'])}` : key === 'toronto' ? `${c.postalCode} ${Math.floor(between(1, 9))}A${Math.floor(between(1, 9))}` : c.postalCode,
        Country: region.country,
        Latitude: +(c.lat + between(-0.02, 0.02)).toFixed(5), Longitude: +(c.lng + between(-0.03, 0.03)).toFixed(5),
        ListPrice: price, CurrencyCode: region.currency,
        BedroomsTotal: beds, BathroomsTotalInteger: baths,
        LivingArea: imperial ? Math.round(sqm * SQFT_PER_SQM) : sqm, LivingAreaUnits: imperial ? 'Square Feet' : 'Square Meters',
        ...(SMALL.test(sub) ? {} : imperial ? { LotSizeSquareFeet: Math.round(sqm * between(2, 6) * SQFT_PER_SQM) } : { LotSizeArea: Math.round(sqm * between(1.5, 5)), LotSizeUnits: 'Square Meters' }),
        PropertyType: type, PropertySubType: sub,
        YearBuilt: Math.floor(key === 'costadelsol' ? between(1975, 2025) : between(1900, 2025)),
        ...Object.fromEntries(FEATURES.map((f) => [YN[f], features.includes(f)])),
        Media: [{ MediaCategory: 'Photo', MediaURL: `https://picsum.photos/seed/${lk}/640/400` }],
        PublicRemarks: `${beds} bedroom ${sub.toLowerCase()} in ${c.city}.`,
        ModificationTimestamp: ts(),
      });
    }
    out[key] = { region, Member: members, Property: properties, SavedSearch: [] };
  }

  // ----- buyer saved searches, built around real listings so matches exist -----
  let sk = 0;
  const makeSearch = (fromKey, toKey) => {
    const from = out[fromKey];
    const to = out[toKey];
    const target = pick(to.Property.filter((x) => x.StandardStatus === 'Active'));
    const agent = pick(from.Member);
    const fromRegion = from.region;
    const toRegion = to.region;
    const crossBorder = fromKey !== toKey;
    const priceInBuyerCcy = fx.convert(target.ListPrice, toRegion.currency, fromRegion.currency);
    const roundTo = priceInBuyerCcy > 1e6 ? 50000 : 10000;
    const max = Math.round((priceInBuyerCcy * between(0.93, 1.3)) / roundTo) * roundTo;
    const beds = Math.max(1, target.BedroomsTotal - (chance(0.35) ? 1 : 0) + (chance(0.1) ? 1 : 0));
    const city2 = chance(0.5) ? pick(toRegion.cities).city : null;
    const cities = [...new Set([target.City, city2].filter(Boolean))];
    const sqmTarget = target.LivingAreaUnits === 'Square Feet' ? target.LivingArea / SQFT_PER_SQM : target.LivingArea;
    const buyer = pick(LAST_NAMES);
    sk++;
    const name = `${buyer} – ${beds}BR ${cities.join('/')}${crossBorder ? ` (${toRegion.country})` : ''}`;
    let SearchQueryType = 'OData';
    let SearchQuery;
    if (!crossBorder && chance(0.12)) {
      const c = toRegion.cities.find((x) => x.city === target.City);
      SearchQueryType = 'AgentMatch';
      SearchQuery = JSON.stringify({
        geo: { lat: c.lat, lng: c.lng, radiusKm: Math.round(between(5, 15)) },
        price: { max, currency: fromRegion.currency }, bedsMin: beds, niceToHave: ['pool', 'view'],
      });
    } else {
      const parts = [];
      if (crossBorder) parts.push(`Country eq '${toRegion.country}'`);
      parts.push(cities.length > 1 ? `(${cities.map((c) => `City eq '${c.replace(/'/g, "''")}'`).join(' or ')})` : `City eq '${cities[0].replace(/'/g, "''")}'`);
      parts.push(`ListPrice le ${max}`);
      if (chance(0.5)) parts.push(`ListPrice ge ${Math.round((max * 0.55) / roundTo) * roundTo}`);
      parts.push(`BedroomsTotal ge ${beds}`);
      if (chance(0.5)) parts.push(`BathroomsTotalInteger ge ${target.BathroomsTotalInteger}`);
      if (chance(0.4)) parts.push(`PropertySubType eq '${target.PropertySubType}'`);
      if (chance(0.3)) {
        const fromSqm = Math.round(sqmTarget * between(0.85, 1.0));
        parts.push(`LivingArea ge ${fromRegion.areaUnit === 'sqft' ? Math.round((fromSqm * SQFT_PER_SQM) / 50) * 50 : fromSqm}`);
      }
      const has = FEATURES.filter((f) => target[YN[f]]);
      if (has.length && chance(0.35)) parts.push(`${YN[pick(has)]} eq true`);
      if (chance(0.12)) parts.push(`YearBuilt ge ${target.YearBuilt + Math.floor(between(-3, 4))}`);
      SearchQuery = parts.join(' and ');
    }
    from.SavedSearch.push({
      SavedSearchKey: `${PREFIX[fromKey]}-S${String(sk).padStart(5, '0')}`,
      MemberKey: agent.MemberKey, SavedSearchName: name, SavedSearchStatus: 'Active',
      SearchQueryType, SearchQuery, ModificationTimestamp: ts(),
    });
  };

  for (const key of Object.keys(REGIONS)) for (let i = 0; i < searchesPerRegion; i++) makeSearch(key, key);
  for (const { from, to, count } of CROSS_BORDER) for (let i = 0; i < count; i++) makeSearch(from, to);
  return out;
}
