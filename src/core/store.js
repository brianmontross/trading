import { createHash, randomBytes } from 'node:crypto';
import { tx } from './db.js';
import { criteriaCountries, DEFAULT_MIN_SCORE } from './matching.js';

const json = (v, fallback) => {
  if (v == null) return fallback;
  try { return JSON.parse(v); } catch { return fallback; }
};
const hash = (obj) => createHash('sha256').update(JSON.stringify(obj)).digest('hex').slice(0, 32);
export const sha256 = (s) => createHash('sha256').update(String(s)).digest('hex');
const nowIso = () => new Date().toISOString();
const plain = (row) => (row ? { ...row } : row);

function hydrateSource(r) {
  if (!r) return null;
  return {
    id: r.id, name: r.name, kind: r.kind, country: r.country, currency: r.currency,
    areaUnit: r.area_unit, config: json(r.config, {}), status: r.status,
    lastSyncAt: r.last_sync_at, lastError: r.last_error, createdAt: r.created_at,
  };
}

function hydrateAgent(r) {
  if (!r) return null;
  return {
    id: r.id, sourceId: r.source_id, sourceName: r.source_name, sourceKind: r.source_kind,
    memberKey: r.member_key, mlsId: r.mls_id,
    firstName: r.first_name, lastName: r.last_name,
    name: [r.first_name, r.last_name].filter(Boolean).join(' ') || r.member_key,
    email: r.email, phone: r.phone, officeKey: r.office_key, officeName: r.office_name,
    country: r.country, status: r.status, inRoster: !!r.in_roster, optedOut: !!r.opted_out,
    unsubscribeToken: r.unsubscribe_token, updatedAt: r.updated_at,
  };
}

function hydrateListing(r) {
  if (!r) return null;
  return {
    id: r.id, sourceId: r.source_id, sourceName: r.source_name, listingKey: r.listing_key,
    mlsNumber: r.mls_number, agentId: r.agent_id, status: r.status,
    address: r.address, city: r.city, county: r.county, state: r.state,
    postalCode: r.postal_code, country: r.country, lat: r.lat, lng: r.lng,
    price: r.price, currency: r.currency, beds: r.beds, baths: r.baths,
    areaSqm: r.area_sqm, lotSqm: r.lot_sqm, propertyType: r.property_type,
    propertySubType: r.property_sub_type, yearBuilt: r.year_built,
    features: json(r.features, []), photoUrl: r.photo_url, url: r.url, remarks: r.remarks,
    modifiedAt: r.modified_at, updatedAt: r.updated_at,
    kind: r.kind || 'mls',
    seller: r.kind === 'fsbo' ? { name: r.seller_name, email: r.seller_email, phone: r.seller_phone } : null,
    agentName: r.agent_first != null || r.agent_last != null ? [r.agent_first, r.agent_last].filter(Boolean).join(' ') : undefined,
  };
}

function hydrateSearch(r) {
  if (!r) return null;
  return {
    id: r.id, sourceId: r.source_id, sourceName: r.source_name, searchKey: r.search_key,
    agentId: r.agent_id, name: r.name, criteria: json(r.criteria, {}),
    minScore: r.min_score, active: !!r.active, rawQuery: r.raw_query, parseError: r.parse_error,
    modifiedAt: r.modified_at, updatedAt: r.updated_at,
    agentName: r.agent_first != null || r.agent_last != null ? [r.agent_first, r.agent_last].filter(Boolean).join(' ') : undefined,
  };
}

const LISTING_FIELDS = ['mlsNumber', 'status', 'address', 'city', 'county', 'state', 'postalCode', 'country',
  'lat', 'lng', 'price', 'currency', 'beds', 'baths', 'areaSqm', 'lotSqm', 'propertyType',
  'propertySubType', 'yearBuilt', 'features', 'photoUrl', 'url', 'remarks', 'agentId',
  'kind', 'sellerName', 'sellerEmail', 'sellerPhone'];

export class Store {
  constructor(db) {
    this.db = db;
  }

  // ---------- sources ----------
  createSource({ name, kind = 'reso', country = null, currency = 'USD', areaUnit = 'sqft', config = {} }) {
    if (!name) throw new Error('Source name is required');
    const r = this.db.prepare(`INSERT INTO sources (name, kind, country, currency, area_unit, config)
      VALUES (?, ?, ?, ?, ?, ?)`).run(name, kind, country?.toUpperCase() ?? null, currency.toUpperCase(), areaUnit, JSON.stringify(config));
    return this.getSource(Number(r.lastInsertRowid));
  }

  updateSource(id, patch) {
    const cur = this.getSource(id);
    if (!cur) throw new Error('Source not found');
    const next = { ...cur, ...patch, config: { ...cur.config, ...(patch.config || {}) } };
    this.db.prepare(`UPDATE sources SET name=?, country=?, currency=?, area_unit=?, config=?, status=?,
      last_sync_at=?, last_error=? WHERE id=?`).run(next.name, next.country, next.currency, next.areaUnit,
      JSON.stringify(next.config), next.status, next.lastSyncAt ?? null, next.lastError ?? null, id);
    return this.getSource(id);
  }

  getSource(id) { return hydrateSource(this.db.prepare('SELECT * FROM sources WHERE id=?').get(id)); }
  listSources() { return this.db.prepare('SELECT * FROM sources ORDER BY id').all().map(hydrateSource); }
  deleteSource(id) { this.db.prepare('DELETE FROM sources WHERE id=?').run(id); }

  getCursor(sourceId, resource) {
    return this.db.prepare('SELECT cursor FROM sync_state WHERE source_id=? AND resource=?').get(sourceId, resource)?.cursor ?? null;
  }
  setCursor(sourceId, resource, cursor) {
    this.db.prepare(`INSERT INTO sync_state (source_id, resource, cursor) VALUES (?, ?, ?)
      ON CONFLICT(source_id, resource) DO UPDATE SET cursor=excluded.cursor`).run(sourceId, resource, cursor);
  }
  resetCursors(sourceId) { this.db.prepare('DELETE FROM sync_state WHERE source_id=?').run(sourceId); }

  // ---------- agents ----------
  upsertAgent(sourceId, a, { inRoster } = {}) {
    if (!a.memberKey) throw new Error('Agent memberKey is required');
    const existing = this.db.prepare('SELECT id, in_roster FROM agents WHERE source_id=? AND member_key=?').get(sourceId, String(a.memberKey));
    const roster = inRoster ?? (existing ? existing.in_roster : 0);
    if (existing) {
      this.db.prepare(`UPDATE agents SET mls_id=COALESCE(?, mls_id), first_name=COALESCE(?, first_name),
        last_name=COALESCE(?, last_name), email=COALESCE(?, email), phone=COALESCE(?, phone),
        office_key=COALESCE(?, office_key), office_name=COALESCE(?, office_name), country=COALESCE(?, country),
        status=COALESCE(?, status), in_roster=?, updated_at=? WHERE id=?`).run(
        a.mlsId ?? null, a.firstName ?? null, a.lastName ?? null, a.email?.toLowerCase() ?? null, a.phone ?? null,
        a.officeKey ?? null, a.officeName ?? null, a.country ?? null, a.status ?? null, roster ? 1 : 0, nowIso(), existing.id);
      return existing.id;
    }
    const r = this.db.prepare(`INSERT INTO agents (source_id, member_key, mls_id, first_name, last_name, email, phone,
      office_key, office_name, country, status, in_roster, unsubscribe_token) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      sourceId, String(a.memberKey), a.mlsId ?? null, a.firstName ?? null, a.lastName ?? null, a.email?.toLowerCase() ?? null,
      a.phone ?? null, a.officeKey ?? null, a.officeName ?? null, a.country ?? null, a.status ?? 'Active', roster ? 1 : 0,
      randomBytes(18).toString('base64url'));
    return Number(r.lastInsertRowid);
  }

  agentIdByKey(sourceId, memberKey, { create = true } = {}) {
    if (memberKey == null) return null;
    const row = this.db.prepare('SELECT id FROM agents WHERE source_id=? AND member_key=?').get(sourceId, String(memberKey));
    if (row) return row.id;
    // Placeholder so listings/searches can reference an agent we have not synced yet.
    return create ? this.upsertAgent(sourceId, { memberKey }) : null;
  }

  getAgent(id) {
    return hydrateAgent(this.db.prepare(`SELECT a.*, s.name AS source_name, s.kind AS source_kind
      FROM agents a JOIN sources s ON s.id=a.source_id WHERE a.id=?`).get(id));
  }

  listAgents({ q, sourceId, roster, limit = 100, offset = 0 } = {}) {
    const where = [];
    const args = [];
    if (q) {
      where.push(`(a.first_name || ' ' || a.last_name LIKE ? OR a.email LIKE ? OR a.office_name LIKE ? OR a.member_key = ?)`);
      args.push(`%${q}%`, `%${q}%`, `%${q}%`, q);
    }
    if (sourceId) { where.push('a.source_id=?'); args.push(sourceId); }
    if (roster != null) { where.push('a.in_roster=?'); args.push(roster ? 1 : 0); }
    const sql = `SELECT a.*, s.name AS source_name, s.kind AS source_kind FROM agents a JOIN sources s ON s.id=a.source_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY a.last_name, a.first_name LIMIT ? OFFSET ?`;
    return this.db.prepare(sql).all(...args, limit, offset).map(hydrateAgent);
  }

  agentsByEmail(email) {
    return this.db.prepare(`SELECT a.*, s.name AS source_name, s.kind AS source_kind FROM agents a
      JOIN sources s ON s.id=a.source_id WHERE a.email=?`).all(String(email).toLowerCase()).map(hydrateAgent);
  }

  /** Pro accounts (tenants) that cover an agent, by email across all profiles. */
  tenantSourcesForEmail(email) {
    if (!email) return [];
    return this.db.prepare(`SELECT DISTINCT a.source_id AS id FROM agents a JOIN tenants t ON t.source_id=a.source_id
      WHERE a.email=?`).all(String(email).toLowerCase()).map((r) => r.id);
  }

  setRoster(agentId, inRoster) {
    this.db.prepare('UPDATE agents SET in_roster=? WHERE id=?').run(inRoster ? 1 : 0, agentId);
  }

  setOptOut(agentId, optedOut) {
    this.db.prepare('UPDATE agents SET opted_out=? WHERE id=?').run(optedOut ? 1 : 0, agentId);
  }

  optOutByToken(token) {
    const row = this.db.prepare('SELECT id, email FROM agents WHERE unsubscribe_token=?').get(String(token));
    if (!row) return null;
    // Opt out every profile sharing the address (same agent on several MLSs).
    if (row.email) this.db.prepare('UPDATE agents SET opted_out=1 WHERE email=?').run(row.email);
    else this.setOptOut(row.id, true);
    return this.getAgent(row.id);
  }

  // ---------- listings ----------
  upsertListing(sourceId, l) {
    if (!l.listingKey) throw new Error('listingKey is required');
    const values = {};
    for (const f of LISTING_FIELDS) values[f] = l[f] ?? null;
    values.country = values.country?.toUpperCase() ?? null;
    values.currency = values.currency?.toUpperCase() ?? null;
    values.features = values.features || [];
    values.kind = values.kind === 'fsbo' ? 'fsbo' : 'mls';
    values.sellerEmail = values.sellerEmail?.toLowerCase() ?? null;
    const contentHash = hash(values);
    const existing = this.db.prepare('SELECT id, content_hash FROM listings WHERE source_id=? AND listing_key=?').get(sourceId, String(l.listingKey));
    if (existing && existing.content_hash === contentHash) return { id: existing.id, changed: false };
    const cols = ['mls_number', 'status', 'address', 'city', 'county', 'state', 'postal_code', 'country', 'lat', 'lng',
      'price', 'currency', 'beds', 'baths', 'area_sqm', 'lot_sqm', 'property_type', 'property_sub_type', 'year_built',
      'features', 'photo_url', 'url', 'remarks', 'agent_id', 'kind', 'seller_name', 'seller_email', 'seller_phone'];
    const vals = LISTING_FIELDS.map((f) => (f === 'features' ? JSON.stringify(values.features) : values[f]));
    if (existing) {
      this.db.prepare(`UPDATE listings SET ${cols.map((c) => `${c}=?`).join(', ')}, content_hash=?, modified_at=?, updated_at=? WHERE id=?`)
        .run(...vals, contentHash, l.modifiedAt ?? nowIso(), nowIso(), existing.id);
      return { id: existing.id, changed: true };
    }
    const r = this.db.prepare(`INSERT INTO listings (source_id, listing_key, ${cols.join(', ')}, content_hash, modified_at)
      VALUES (?, ?, ${cols.map(() => '?').join(', ')}, ?, ?)`).run(sourceId, String(l.listingKey), ...vals, contentHash, l.modifiedAt ?? nowIso());
    return { id: Number(r.lastInsertRowid), changed: true };
  }

  getListing(id) {
    return hydrateListing(this.db.prepare(`SELECT l.*, s.name AS source_name, a.first_name AS agent_first, a.last_name AS agent_last
      FROM listings l JOIN sources s ON s.id=l.source_id LEFT JOIN agents a ON a.id=l.agent_id WHERE l.id=?`).get(id));
  }

  listListings({ q, sourceId, agentId, kind, limit = 100, offset = 0 } = {}) {
    const where = [];
    const args = [];
    if (kind) { where.push('l.kind=?'); args.push(kind); }
    if (q) { where.push('(l.address LIKE ? OR l.city LIKE ? OR l.postal_code LIKE ? OR l.mls_number = ?)'); args.push(`%${q}%`, `%${q}%`, `${q}%`, q); }
    if (sourceId) { where.push('l.source_id=?'); args.push(sourceId); }
    if (agentId) { where.push('l.agent_id=?'); args.push(agentId); }
    return this.db.prepare(`SELECT l.*, s.name AS source_name, a.first_name AS agent_first, a.last_name AS agent_last
      FROM listings l JOIN sources s ON s.id=l.source_id LEFT JOIN agents a ON a.id=l.agent_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY l.updated_at DESC, l.id DESC LIMIT ? OFFSET ?`)
      .all(...args, limit, offset).map(hydrateListing);
  }

  /** Listings that could possibly satisfy a search (country or geo bounding box). */
  candidateListings(criteria) {
    const countries = criteriaCountries(criteria);
    const where = [];
    const args = [];
    if (countries.length) { where.push(`l.country IN (${countries.map(() => '?').join(',')})`); args.push(...countries); }
    if (criteria.geo) {
      const { lat, lng, radiusKm } = criteria.geo;
      const dLat = radiusKm / 111;
      const dLng = radiusKm / (111 * Math.max(Math.cos((lat * Math.PI) / 180), 0.01));
      where.push('(l.lat BETWEEN ? AND ? AND l.lng BETWEEN ? AND ?)');
      args.push(lat - dLat, lat + dLat, lng - dLng, lng + dLng);
    }
    if (!where.length) return [];
    return this.db.prepare(`SELECT l.*, s.name AS source_name FROM listings l JOIN sources s ON s.id=l.source_id
      WHERE ${where.join(' OR ')}`).all(...args).map(hydrateListing);
  }

  /** Rough coordinates for a city: the middle of the homes we have there. */
  cityCenter(city, country) {
    const rows = this.db.prepare(`SELECT lat, lng FROM listings WHERE lower(city)=lower(?) AND country=? AND lat IS NOT NULL AND lng IS NOT NULL`)
      .all(String(city ?? ''), String(country ?? '').toUpperCase());
    if (!rows.length) return null;
    const mid = (xs) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)];
    return { lat: mid(rows.map((r) => r.lat)), lng: mid(rows.map((r) => r.lng)) };
  }

  /** Nearby homes with a price and size, used to estimate a home's value. */
  compsFor(listing, { radiusKm = 4 } = {}) {
    const args = [listing.id ?? -1, listing.country];
    let near;
    if (listing.lat != null && listing.lng != null) {
      const dLat = radiusKm / 111;
      const dLng = radiusKm / (111 * Math.max(Math.cos((listing.lat * Math.PI) / 180), 0.01));
      near = 'l.lat BETWEEN ? AND ? AND l.lng BETWEEN ? AND ?';
      args.push(listing.lat - dLat, listing.lat + dLat, listing.lng - dLng, listing.lng + dLng);
    } else {
      near = 'lower(l.city) = lower(?)';
      args.push(listing.city ?? '');
    }
    return this.db.prepare(`SELECT l.* FROM listings l WHERE l.id <> ? AND l.country = ? AND ${near}
      AND l.price > 0 AND l.area_sqm > 0`).all(...args).map(hydrateListing);
  }

  // ---------- searches ----------
  upsertSearch(sourceId, s) {
    if (!s.searchKey) throw new Error('searchKey is required');
    const criteria = s.criteria || {};
    const countries = criteriaCountries(criteria);
    const row = {
      agentId: s.agentId ?? null, name: s.name ?? null, criteria, minScore: s.minScore ?? DEFAULT_MIN_SCORE,
      active: s.active === false ? 0 : 1, rawQuery: s.rawQuery ?? null, parseError: s.parseError ?? null,
    };
    const contentHash = hash(row);
    const existing = this.db.prepare('SELECT id, content_hash FROM searches WHERE source_id=? AND search_key=?').get(sourceId, String(s.searchKey));
    if (existing && existing.content_hash === contentHash) return { id: existing.id, changed: false };
    const args = [row.agentId, row.name, JSON.stringify(criteria), countries.length ? `,${countries.join(',')},` : '',
      criteria.geo ? 1 : 0, row.minScore, row.active, row.rawQuery, row.parseError, contentHash, s.modifiedAt ?? nowIso()];
    if (existing) {
      this.db.prepare(`UPDATE searches SET agent_id=?, name=?, criteria=?, countries=?, has_geo=?, min_score=?, active=?,
        raw_query=?, parse_error=?, content_hash=?, modified_at=?, updated_at=? WHERE id=?`).run(...args, nowIso(), existing.id);
      return { id: existing.id, changed: true };
    }
    const r = this.db.prepare(`INSERT INTO searches (source_id, search_key, agent_id, name, criteria, countries, has_geo,
      min_score, active, raw_query, parse_error, content_hash, modified_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(sourceId, String(s.searchKey), ...args);
    return { id: Number(r.lastInsertRowid), changed: true };
  }

  getSearch(id) {
    return hydrateSearch(this.db.prepare(`SELECT se.*, s.name AS source_name, a.first_name AS agent_first, a.last_name AS agent_last
      FROM searches se JOIN sources s ON s.id=se.source_id LEFT JOIN agents a ON a.id=se.agent_id WHERE se.id=?`).get(id));
  }

  listSearches({ q, sourceId, agentId, limit = 100, offset = 0 } = {}) {
    const where = [];
    const args = [];
    if (q) { where.push('(se.name LIKE ? OR se.criteria LIKE ?)'); args.push(`%${q}%`, `%${q}%`); }
    if (sourceId) { where.push('se.source_id=?'); args.push(sourceId); }
    if (agentId) { where.push('se.agent_id=?'); args.push(agentId); }
    return this.db.prepare(`SELECT se.*, s.name AS source_name, a.first_name AS agent_first, a.last_name AS agent_last
      FROM searches se JOIN sources s ON s.id=se.source_id LEFT JOIN agents a ON a.id=se.agent_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY se.updated_at DESC, se.id DESC LIMIT ? OFFSET ?`)
      .all(...args, limit, offset).map(hydrateSearch);
  }

  /** Active searches that could possibly match a listing in this country. */
  candidateSearches(country) {
    return this.db.prepare(`SELECT se.*, s.name AS source_name FROM searches se JOIN sources s ON s.id=se.source_id
      WHERE se.active=1 AND (se.countries LIKE ? OR se.has_geo=1)`).all(`%,${(country || '').toUpperCase()},%`).map(hydrateSearch);
  }

  // ---------- matches ----------
  upsertMatch(searchId, listingId, result, active) {
    const breakdown = JSON.stringify({ criteria: result.criteria, matched: result.matched, partial: result.partial, missed: result.missed, bonus: result.bonus });
    this.db.prepare(`INSERT INTO matches (search_id, listing_id, score, stars, label, breakdown, active)
      VALUES (?,?,?,?,?,?,?) ON CONFLICT(search_id, listing_id) DO UPDATE SET score=excluded.score, stars=excluded.stars,
      label=excluded.label, breakdown=excluded.breakdown, active=excluded.active, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')`)
      .run(searchId, listingId, result.score, result.stars, result.label, breakdown, active ? 1 : 0);
    return plain(this.db.prepare('SELECT * FROM matches WHERE search_id=? AND listing_id=?').get(searchId, listingId));
  }

  getMatchRow(searchId, listingId) {
    return plain(this.db.prepare('SELECT * FROM matches WHERE search_id=? AND listing_id=?').get(searchId, listingId));
  }

  deactivateMatch(searchId, listingId) {
    this.db.prepare('UPDATE matches SET active=0, updated_at=? WHERE search_id=? AND listing_id=?').run(nowIso(), searchId, listingId);
  }

  markNotified(matchId) {
    this.db.prepare('UPDATE matches SET notified_at=? WHERE id=?').run(nowIso(), matchId);
  }

  getMatch(id) {
    const m = this.db.prepare('SELECT * FROM matches WHERE id=?').get(id);
    if (!m) return null;
    const search = this.getSearch(m.search_id);
    const listing = this.getListing(m.listing_id);
    return {
      id: m.id, score: m.score, stars: m.stars, label: m.label, active: !!m.active,
      createdAt: m.created_at, updatedAt: m.updated_at, notifiedAt: m.notified_at,
      ...json(m.breakdown, {}),
      search, listing,
      buyerAgent: search?.agentId ? this.getAgent(search.agentId) : null,
      listingAgent: listing?.agentId ? this.getAgent(listing.agentId) : null,
    };
  }

  listMatches({ agentId, searchId, listingId, minScore, limit = 100, offset = 0 } = {}) {
    const where = ['m.active=1'];
    const args = [];
    if (agentId) { where.push('(se.agent_id=? OR l.agent_id=?)'); args.push(agentId, agentId); }
    if (searchId) { where.push('m.search_id=?'); args.push(searchId); }
    if (listingId) { where.push('m.listing_id=?'); args.push(listingId); }
    if (minScore) { where.push('m.score>=?'); args.push(minScore); }
    const rows = this.db.prepare(`SELECT m.*, se.name AS search_name, se.agent_id AS buyer_agent_id,
        l.address, l.city, l.country, l.price, l.currency, l.agent_id AS listing_agent_id, l.kind, l.seller_name,
        ba.first_name || ' ' || ba.last_name AS buyer_agent_name, la.first_name || ' ' || la.last_name AS listing_agent_name,
        ss.name AS buyer_source, ls.name AS listing_source
      FROM matches m JOIN searches se ON se.id=m.search_id JOIN listings l ON l.id=m.listing_id
      LEFT JOIN agents ba ON ba.id=se.agent_id LEFT JOIN agents la ON la.id=l.agent_id
      JOIN sources ss ON ss.id=se.source_id JOIN sources ls ON ls.id=l.source_id
      WHERE ${where.join(' AND ')} ORDER BY m.updated_at DESC, m.id DESC LIMIT ? OFFSET ?`).all(...args, limit, offset);
    return rows.map((r) => ({
      id: r.id, score: r.score, stars: r.stars, label: r.label, createdAt: r.created_at, notifiedAt: r.notified_at,
      searchId: r.search_id, searchName: r.search_name, listingId: r.listing_id,
      address: r.address, city: r.city, country: r.country, price: r.price, currency: r.currency,
      buyerAgentId: r.buyer_agent_id, buyerAgentName: r.buyer_agent_name, buyerSource: r.buyer_source,
      listingAgentId: r.listing_agent_id, listingAgentName: r.listing_agent_name, listingSource: r.listing_source,
      kind: r.kind, sellerName: r.seller_name,
    }));
  }

  // ---------- subscriptions ----------
  addSubscription({ scope, ref, plan = 'pro', expiresAt = null }) {
    if (!['agent', 'office', 'source'].includes(scope)) throw new Error('scope must be agent, office or source');
    if (ref == null || ref === '') throw new Error('ref is required');
    const r = this.db.prepare('INSERT INTO subscriptions (scope, ref, plan, expires_at) VALUES (?,?,?,?)').run(scope, String(ref), plan, expiresAt);
    return plain(this.db.prepare('SELECT * FROM subscriptions WHERE id=?').get(Number(r.lastInsertRowid)));
  }
  cancelSubscription(id) { this.db.prepare(`UPDATE subscriptions SET status='canceled' WHERE id=?`).run(id); }
  listSubscriptions() { return this.db.prepare('SELECT * FROM subscriptions ORDER BY id DESC').all().map(plain); }
  hasActiveSubscription(scope, ref) {
    return !!this.db.prepare(`SELECT 1 FROM subscriptions WHERE scope=? AND ref=? AND status='active'
      AND (expires_at IS NULL OR expires_at > ?) LIMIT 1`).get(scope, String(ref), nowIso());
  }

  // ---------- outbox ----------
  insertOutbox(e) {
    const r = this.db.prepare(`INSERT INTO outbox (match_id, kind, to_email, to_name, subject, html, text, headers, status)
      VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(match_id, kind) DO NOTHING`).run(e.matchId ?? null, e.kind, e.to, e.toName ?? null,
      e.subject, e.html, e.text, JSON.stringify(e.headers || {}), e.status || 'pending');
    return r.changes ? Number(r.lastInsertRowid) : null;
  }
  updateOutbox(id, { status, providerId, error, attempt }) {
    this.db.prepare(`UPDATE outbox SET status=?, provider_id=COALESCE(?, provider_id), error=?,
      attempts=attempts + ?, sent_at=CASE WHEN ?='sent' THEN ? ELSE sent_at END WHERE id=?`)
      .run(status, providerId ?? null, error ?? null, attempt ? 1 : 0, status, nowIso(), id);
  }
  getOutbox(id) {
    const r = this.db.prepare('SELECT * FROM outbox WHERE id=?').get(id);
    return r ? { ...r, headers: json(r.headers, {}) } : null;
  }
  listOutbox({ limit = 100, offset = 0, status } = {}) {
    const where = status ? 'WHERE status=?' : '';
    const args = status ? [status] : [];
    return this.db.prepare(`SELECT id, match_id, kind, to_email, to_name, subject, status, attempts, error, created_at, sent_at
      FROM outbox ${where} ORDER BY id DESC LIMIT ? OFFSET ?`).all(...args, limit, offset).map(plain);
  }
  retryableOutbox(maxAttempts = 5) {
    return this.db.prepare(`SELECT id FROM outbox WHERE status IN ('pending','failed') AND attempts < ? ORDER BY id`).all(maxAttempts).map((r) => r.id);
  }

  // ---------- tenants (global network federation) ----------
  createTenant(name) {
    return tx(this.db, () => {
      const source = this.createSource({ name: `${name} (AgentMatch Pro)`, kind: 'federated' });
      const apiKey = `amk_${randomBytes(24).toString('base64url')}`;
      this.db.prepare('INSERT INTO tenants (name, api_key_hash, source_id) VALUES (?,?,?)').run(name, sha256(apiKey), source.id);
      // Every agent on a Pro account gets the paid features.
      this.addSubscription({ scope: 'source', ref: source.id, plan: 'agentmatch-pro' });
      return { name, apiKey, sourceId: source.id };
    });
  }
  tenantByApiKey(apiKey) {
    return plain(this.db.prepare('SELECT * FROM tenants WHERE api_key_hash=?').get(sha256(apiKey || '')));
  }
  listTenants() { return this.db.prepare('SELECT id, name, source_id, created_at FROM tenants ORDER BY id').all().map(plain); }

  // ---------- settings ----------
  getSetting(key, fallback = null) {
    const r = this.db.prepare('SELECT value FROM settings WHERE key=?').get(key);
    return r ? json(r.value, fallback) : fallback;
  }
  setSetting(key, value) {
    this.db.prepare(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`).run(key, JSON.stringify(value));
  }

  stats() {
    const c = (sql) => this.db.prepare(sql).get().n;
    return {
      sources: c('SELECT COUNT(*) n FROM sources'),
      agents: c('SELECT COUNT(*) n FROM agents'),
      rosterAgents: c('SELECT COUNT(*) n FROM agents WHERE in_roster=1'),
      listings: c('SELECT COUNT(*) n FROM listings'),
      activeListings: c(`SELECT COUNT(*) n FROM listings WHERE status IN ('Active','Coming Soon')`),
      fsboListings: c(`SELECT COUNT(*) n FROM listings WHERE kind='fsbo' AND status IN ('Active','Coming Soon')`),
      fsboMatches: c(`SELECT COUNT(*) n FROM matches m JOIN listings l ON l.id=m.listing_id WHERE m.active=1 AND l.kind='fsbo'`),
      searches: c('SELECT COUNT(*) n FROM searches WHERE active=1'),
      matches: c('SELECT COUNT(*) n FROM matches WHERE active=1'),
      matches24h: c(`SELECT COUNT(*) n FROM matches WHERE active=1 AND created_at > strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 day')`),
      emailsSent: c(`SELECT COUNT(*) n FROM outbox WHERE status='sent'`),
      emailsFailed: c(`SELECT COUNT(*) n FROM outbox WHERE status='failed'`),
      crossBorderMatches: c(`SELECT COUNT(*) n FROM matches m JOIN searches se ON se.id=m.search_id JOIN listings l ON l.id=m.listing_id
        JOIN agents a ON a.id=se.agent_id WHERE m.active=1 AND a.country IS NOT NULL AND a.country <> l.country`),
      crossMlsMatches: c(`SELECT COUNT(*) n FROM matches m JOIN searches se ON se.id=m.search_id JOIN listings l ON l.id=m.listing_id
        WHERE m.active=1 AND se.source_id <> l.source_id`),
    };
  }
}
