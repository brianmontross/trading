import { openDb } from './db.js';
import { Store } from './store.js';
import { MatchEngine, Entitlements } from './engine.js';
import { Notifier } from './email/notifier.js';
import { createTransport } from './email/transports.js';
import { SyncService } from './mls/sync.js';
import { Valuer } from './valuation.js';
import { FxTable } from './units.js';

/** Wires up storage, matching, valuation, email and MLS sync for one app instance. */
export function createContext({
  dbFile = ':memory:', appName, publicUrl, upgradeUrl, scope = 'global', requireSubscription = false,
  rosterMode = false, transport, clientFactory, log = console, onMatch, onChange,
} = {}) {
  const db = openDb(dbFile);
  const store = new Store(db);
  const fx = new FxTable();
  const entitlements = new Entitlements({ store, requireSubscription });
  const valuer = new Valuer({ store, fx });
  const notifier = new Notifier({ store, transport: transport || createTransport(), entitlements, valuer, publicUrl, upgradeUrl, appName, log });
  const engine = new MatchEngine({ store, notifier, entitlements, scope, fx, log, onMatch, onChange });
  const sync = new SyncService({ store, engine, log, rosterMode, ...(clientFactory ? { clientFactory } : {}) });
  return { db, store, notifier, entitlements, valuer, engine, sync, appName, publicUrl, scope, log };
}

export function envBool(v, d = false) {
  if (v == null || v === '') return d;
  return /^(1|true|yes|on)$/i.test(v);
}
