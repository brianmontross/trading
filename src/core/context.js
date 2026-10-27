import { openDb } from './db.js';
import { Store } from './store.js';
import { MatchEngine, Entitlements } from './engine.js';
import { Notifier } from './email/notifier.js';
import { createTransport } from './email/transports.js';
import { SyncService } from './mls/sync.js';

/** Wires up storage, matching, email and MLS sync for one app instance. */
export function createContext({
  dbFile = ':memory:', appName, publicUrl, scope = 'global', requireSubscription = false,
  rosterMode = false, transport, clientFactory, log = console, onMatch, onChange,
} = {}) {
  const db = openDb(dbFile);
  const store = new Store(db);
  const notifier = new Notifier({ store, transport: transport || createTransport(), publicUrl, appName, log });
  const entitlements = new Entitlements({ store, requireSubscription });
  const engine = new MatchEngine({ store, notifier, entitlements, scope, log, onMatch, onChange });
  const sync = new SyncService({ store, engine, log, rosterMode, ...(clientFactory ? { clientFactory } : {}) });
  return { db, store, notifier, entitlements, engine, sync, appName, publicUrl, scope, log };
}

export function envBool(v, d = false) {
  if (v == null || v === '') return d;
  return /^(1|true|yes|on)$/i.test(v);
}
