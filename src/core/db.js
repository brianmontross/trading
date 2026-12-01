import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

// One schema for both apps. The Global Network uses `tenants` for the
// AgentMatch Pro accounts linked to it; AgentMatch Pro uses `agents.in_roster` for its
// internal agent list.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS sources (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'reso',          -- reso | manual | federated
  country TEXT,
  currency TEXT NOT NULL DEFAULT 'USD',
  area_unit TEXT NOT NULL DEFAULT 'sqft',
  config TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'active',
  last_sync_at TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS sync_state (
  source_id INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  resource TEXT NOT NULL,
  cursor TEXT,
  PRIMARY KEY (source_id, resource)
);

CREATE TABLE IF NOT EXISTS agents (
  id INTEGER PRIMARY KEY,
  source_id INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  member_key TEXT NOT NULL,
  mls_id TEXT,
  first_name TEXT,
  last_name TEXT,
  email TEXT,
  phone TEXT,
  office_key TEXT,
  office_name TEXT,
  country TEXT,
  status TEXT NOT NULL DEFAULT 'Active',
  in_roster INTEGER NOT NULL DEFAULT 0,
  opted_out INTEGER NOT NULL DEFAULT 0,
  unsubscribe_token TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (source_id, member_key)
);
CREATE INDEX IF NOT EXISTS agents_email ON agents(email);
CREATE INDEX IF NOT EXISTS agents_office ON agents(source_id, office_key);

CREATE TABLE IF NOT EXISTS listings (
  id INTEGER PRIMARY KEY,
  source_id INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  listing_key TEXT NOT NULL,
  mls_number TEXT,
  agent_id INTEGER REFERENCES agents(id),
  status TEXT,
  address TEXT, city TEXT, county TEXT, state TEXT, postal_code TEXT, country TEXT,
  lat REAL, lng REAL,
  price REAL, currency TEXT,
  beds REAL, baths REAL, area_sqm REAL, lot_sqm REAL,
  property_type TEXT, property_sub_type TEXT, year_built INTEGER,
  features TEXT NOT NULL DEFAULT '[]',
  kind TEXT NOT NULL DEFAULT 'mls',            -- mls | fsbo (for sale by owner)
  seller_name TEXT, seller_email TEXT, seller_phone TEXT,
  photo_url TEXT, url TEXT, remarks TEXT,
  content_hash TEXT,
  modified_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (source_id, listing_key)
);
CREATE INDEX IF NOT EXISTS listings_country ON listings(country, status);

CREATE TABLE IF NOT EXISTS searches (
  id INTEGER PRIMARY KEY,
  source_id INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  search_key TEXT NOT NULL,
  agent_id INTEGER REFERENCES agents(id),
  name TEXT,
  criteria TEXT NOT NULL,
  countries TEXT NOT NULL DEFAULT '',          -- ',US,GB,' for prefiltering
  has_geo INTEGER NOT NULL DEFAULT 0,
  min_score INTEGER NOT NULL DEFAULT 75,
  active INTEGER NOT NULL DEFAULT 1,
  raw_query TEXT,
  parse_error TEXT,
  content_hash TEXT,
  modified_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (source_id, search_key)
);

CREATE TABLE IF NOT EXISTS matches (
  id INTEGER PRIMARY KEY,
  search_id INTEGER NOT NULL REFERENCES searches(id) ON DELETE CASCADE,
  listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  score INTEGER NOT NULL,
  stars INTEGER NOT NULL,
  label TEXT NOT NULL,
  breakdown TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  notified_at TEXT,
  UNIQUE (search_id, listing_id)
);
CREATE INDEX IF NOT EXISTS matches_created ON matches(created_at);

CREATE TABLE IF NOT EXISTS subscriptions (
  id INTEGER PRIMARY KEY,
  scope TEXT NOT NULL CHECK (scope IN ('agent', 'office', 'source')),
  ref TEXT NOT NULL,                           -- agent id | "<sourceId>:<officeKey>" | source id
  plan TEXT NOT NULL DEFAULT 'pro',
  status TEXT NOT NULL DEFAULT 'active',
  expires_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS subscriptions_ref ON subscriptions(scope, ref);

CREATE TABLE IF NOT EXISTS outbox (
  id INTEGER PRIMARY KEY,
  match_id INTEGER REFERENCES matches(id) ON DELETE SET NULL,
  kind TEXT NOT NULL,                          -- buyer_agent | listing_agent
  to_email TEXT NOT NULL,
  to_name TEXT,
  subject TEXT NOT NULL,
  html TEXT NOT NULL,
  text TEXT NOT NULL,
  headers TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending',      -- pending | sent | failed | skipped
  attempts INTEGER NOT NULL DEFAULT 0,
  provider_id TEXT,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  sent_at TEXT,
  UNIQUE (match_id, kind)
);

CREATE TABLE IF NOT EXISTS tenants (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  api_key_hash TEXT NOT NULL UNIQUE,
  source_id INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);
`;

export function openDb(file = ':memory:') {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  migrate(db);
  return db;
}

// Columns added after the first release; CREATE TABLE IF NOT EXISTS won't add
// them to an existing database.
const ADDED_COLUMNS = {
  listings: {
    kind: "TEXT NOT NULL DEFAULT 'mls'", seller_name: 'TEXT', seller_email: 'TEXT', seller_phone: 'TEXT',
  },
};

function migrate(db) {
  for (const [table, cols] of Object.entries(ADDED_COLUMNS)) {
    const have = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
    for (const [col, type] of Object.entries(cols)) {
      if (!have.has(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
    }
  }
}

export function tx(db, fn) {
  db.exec('BEGIN');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
