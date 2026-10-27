// RESO Web API (OData) client and field mappers.
//
// RESO is the data standard used by most North American MLSs and a growing
// number elsewhere. MLSs that don't speak RESO can be connected by writing a
// connector with the same three async generators (members, properties,
// savedSearches) that yields records in RESO Data Dictionary shape.

import { toSqm } from '../units.js';
import { filterToCriteria } from './odata.js';

const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const anyOf = (field, values) => (values?.length ? `(${values.map((v) => `${field} eq ${q(v)}`).join(' or ')})` : null);
const joinAnd = (...parts) => parts.filter(Boolean).join(' and ') || undefined;

export class ResoClient {
  /**
   * @param {object} cfg baseUrl (…/odata), and either token, or tokenUrl + clientId + clientSecret (+ scope)
   */
  constructor(cfg, { fetchImpl = globalThis.fetch } = {}) {
    if (!cfg?.baseUrl) throw new Error('RESO source needs a baseUrl');
    this.cfg = { pageSize: 200, ...cfg, baseUrl: cfg.baseUrl.replace(/\/$/, '') };
    this.fetch = fetchImpl;
    this.accessToken = cfg.token || null;
    this.tokenExpires = cfg.token ? Infinity : 0;
  }

  async token() {
    if (this.accessToken && Date.now() < this.tokenExpires) return this.accessToken;
    if (!this.cfg.tokenUrl) return null;
    const body = new URLSearchParams({ grant_type: 'client_credentials', client_id: this.cfg.clientId, client_secret: this.cfg.clientSecret });
    if (this.cfg.scope) body.set('scope', this.cfg.scope);
    const res = await this.fetch(this.cfg.tokenUrl, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body });
    if (!res.ok) throw new Error(`OAuth token request failed: ${res.status}`);
    const j = await res.json();
    this.accessToken = j.access_token;
    this.tokenExpires = Date.now() + ((j.expires_in || 3600) - 60) * 1000;
    return this.accessToken;
  }

  async get(url) {
    const token = await this.token();
    const res = await this.fetch(url, { headers: { accept: 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) } });
    if (!res.ok) throw new Error(`MLS request failed ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return res.json();
  }

  /** Yields every record of a resource, following @odata.nextLink paging. */
  async *query(resource, { filter, orderby, select, top } = {}) {
    const params = new URLSearchParams();
    if (filter) params.set('$filter', filter);
    if (orderby) params.set('$orderby', orderby);
    if (select) params.set('$select', select);
    params.set('$top', String(top || this.cfg.pageSize));
    let url = `${this.cfg.baseUrl}/${resource}?${params}`;
    while (url) {
      const page = await this.get(url);
      for (const rec of page.value || []) yield rec;
      url = page['@odata.nextLink'] || null;
    }
  }

  // `ge`, not `gt`: records sharing the cursor's timestamp are not skipped;
  // re-sent unchanged records are dropped by the store's content hash.
  since(ts) { return ts ? `ModificationTimestamp ge ${ts}` : null; }

  members({ since, officeKeys } = {}) {
    return this.query('Member', { filter: joinAnd(this.since(since), anyOf('OfficeKey', officeKeys)), orderby: 'ModificationTimestamp asc' });
  }

  properties({ since, officeKeys, agentKeys } = {}) {
    const scope = [anyOf('ListOfficeKey', officeKeys), agentKeys?.length <= 100 ? anyOf('ListAgentKey', agentKeys) : null].filter(Boolean);
    return this.query('Property', {
      filter: joinAnd(this.since(since), scope.length > 1 ? `(${scope.join(' or ')})` : scope[0]),
      orderby: 'ModificationTimestamp asc',
    });
  }

  savedSearches({ since, memberKeys } = {}) {
    return this.query(this.cfg.savedSearchResource || 'SavedSearch', {
      filter: joinAnd(this.since(since), memberKeys && memberKeys.length <= 50 ? anyOf('MemberKey', memberKeys) : null),
      orderby: 'ModificationTimestamp asc',
    });
  }

  /** Agent directory lookup (used by the Brokerage Edition to find its agents). */
  async searchMembers(text, { limit = 25 } = {}) {
    const t = String(text || '').trim();
    const filter = t
      ? `contains(MemberFullName, ${q(t)}) or contains(MemberEmail, ${q(t)}) or contains(OfficeName, ${q(t)}) or MemberMlsId eq ${q(t)}`
      : undefined;
    const out = [];
    for await (const rec of this.query('Member', { filter, top: limit })) {
      out.push(rec);
      if (out.length >= limit) break;
    }
    return out;
  }
}

// ---------- mappers ----------
export function mapMember(r, source) {
  return {
    memberKey: r.MemberKey,
    mlsId: r.MemberMlsId,
    firstName: r.MemberFirstName ?? r.MemberFullName?.split(' ')[0],
    lastName: r.MemberLastName ?? r.MemberFullName?.split(' ').slice(1).join(' '),
    email: r.MemberEmail,
    phone: r.MemberPreferredPhone || r.MemberMobilePhone || r.MemberDirectPhone || r.MemberOfficePhone,
    officeKey: r.OfficeKey,
    officeName: r.OfficeName,
    country: r.MemberCountry || source.country,
    status: r.MemberStatus || 'Active',
    modifiedAt: r.ModificationTimestamp,
  };
}

const YN_FEATURES = {
  PoolPrivateYN: 'pool', GarageYN: 'garage', AttachedGarageYN: 'garage', WaterfrontYN: 'waterfront',
  FireplaceYN: 'fireplace', ViewYN: 'view', CoolingYN: 'cooling', BasementYN: 'basement',
  NewConstructionYN: 'newConstruction',
};

export function mapProperty(r, source) {
  const features = new Set();
  for (const [field, f] of Object.entries(YN_FEATURES)) if (r[field] === true) features.add(f);
  if (Array.isArray(r.Basement) && r.Basement.length && !r.Basement.includes('None')) features.add('basement');
  if (Array.isArray(r.Cooling) && r.Cooling.some((c) => /central|air/i.test(c))) features.add('cooling');
  if (Array.isArray(r.Features)) r.Features.forEach((f) => features.add(f));
  const unit = r.LivingAreaUnits || source.areaUnit;
  const lot = r.LotSizeSquareFeet != null ? toSqm(r.LotSizeSquareFeet, 'sqft')
    : r.LotSizeAcres != null ? toSqm(r.LotSizeAcres, 'acres')
      : toSqm(r.LotSizeArea, r.LotSizeUnits || source.areaUnit);
  const baths = r.BathroomsTotalDecimal ?? r.BathroomsTotalInteger
    ?? (r.BathroomsFull != null ? r.BathroomsFull + (r.BathroomsHalf || 0) * 0.5 : null);
  return {
    listingKey: r.ListingKey,
    mlsNumber: r.ListingId,
    agentKey: r.ListAgentKey,
    status: r.StandardStatus || r.MlsStatus,
    address: r.UnparsedAddress || [r.StreetNumber, r.StreetName, r.StreetSuffix].filter(Boolean).join(' '),
    city: r.City, county: r.CountyOrParish, state: r.StateOrProvince, postalCode: r.PostalCode,
    country: r.Country || source.country,
    lat: r.Latitude ?? null, lng: r.Longitude ?? null,
    price: r.ListPrice ?? null,
    currency: r.ListPriceCurrencyCode || r.CurrencyCode || source.currency,
    beds: r.BedroomsTotal ?? null,
    baths,
    areaSqm: toSqm(r.LivingArea, unit),
    lotSqm: lot,
    propertyType: r.PropertyType, propertySubType: r.PropertySubType,
    yearBuilt: r.YearBuilt ?? null,
    features: [...features],
    photoUrl: r.Media?.find((m) => m.MediaCategory === 'Photo' || /image/.test(m.MimeType || ''))?.MediaURL ?? r.Media?.[0]?.MediaURL ?? null,
    url: r.ListingURL || r.VirtualTourURLUnbranded || null,
    remarks: r.PublicRemarks ? String(r.PublicRemarks).slice(0, 2000) : null,
    modifiedAt: r.ModificationTimestamp,
  };
}

/**
 * RESO SavedSearch: SearchQuery holds the buyer's criteria. OData filters are
 * translated; SearchQueryType "AgentMatch" (or "JSON") carries criteria as JSON.
 */
export function mapSavedSearch(r, source) {
  const type = String(r.SearchQueryType || 'OData').toLowerCase();
  let criteria = null;
  let parseError = null;
  try {
    if (type === 'agentmatch' || type === 'json') {
      criteria = typeof r.SearchQuery === 'string' ? JSON.parse(r.SearchQuery) : r.SearchQuery;
    } else if (type === 'odata') {
      criteria = filterToCriteria(r.SearchQuery, { country: source.country, currency: source.currency, areaUnit: source.areaUnit }).criteria;
    } else {
      parseError = `Unsupported SearchQueryType "${r.SearchQueryType}"`;
    }
  } catch (err) {
    parseError = `Could not read search query: ${err.message}`;
  }
  return {
    searchKey: r.SavedSearchKey,
    agentKey: r.MemberKey,
    name: r.SavedSearchName || r.SavedSearchDescription || null,
    criteria,
    parseError,
    rawQuery: typeof r.SearchQuery === 'string' ? r.SearchQuery : JSON.stringify(r.SearchQuery),
    minScore: r.AgentMatchMinScore ?? undefined,
    active: r.SavedSearchStatus ? /active/i.test(r.SavedSearchStatus) : true,
    modifiedAt: r.ModificationTimestamp,
  };
}
