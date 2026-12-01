import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/core/db.js';
import { Store } from '../src/core/store.js';
import { Valuer } from '../src/core/valuation.js';
import { FxTable } from '../src/core/units.js';

function setup() {
  const store = new Store(openDb());
  const src = store.createSource({ name: 'MLS', country: 'US' });
  const add = (key, o) => store.getListing(store.upsertListing(src.id, {
    listingKey: key, status: 'Active', city: 'Huntington', country: 'US', lat: 40.87, lng: -73.43,
    currency: 'USD', beds: 4, propertySubType: 'Single Family Residence', ...o,
  }).id);
  return { store, add, valuer: new Valuer({ store, fx: new FxTable({ USD: 1, EUR: 1 }) }) };
}

test('estimates value from comparable homes nearby', () => {
  const { add, valuer } = setup();
  // Comparables at about $4,000 per m².
  for (const [i, sqm] of [200, 210, 190, 220, 205, 195].entries()) add(`C${i}`, { areaSqm: sqm, price: sqm * 4000 });
  const subject = add('S', { areaSqm: 200, price: 880000 });
  const v = valuer.estimate(subject);
  assert.ok(Math.abs(v.estimate - 800000) <= 10000, `estimate ${v.estimate}`);
  assert.ok(v.low <= v.estimate && v.estimate <= v.high);
  assert.equal(v.comps, 6);
  assert.ok(Math.abs(v.vsAsking - 0.1) < 0.02); // asking 10% above estimate
});

test('ignores far-away and very different homes, and returns null without enough comps', () => {
  const { add, valuer } = setup();
  add('far', { areaSqm: 200, price: 200 * 9000, lat: 41.5, lng: -72 });
  add('tiny', { areaSqm: 40, price: 40 * 9000 });
  add('c1', { areaSqm: 200, price: 800000 });
  add('c2', { areaSqm: 210, price: 840000 });
  const subject = add('S', { areaSqm: 200, price: 800000 });
  assert.equal(valuer.estimate(subject), null);
  assert.equal(valuer.estimate({ ...subject, areaSqm: null }), null);
});

test('cityCenter gives rough coordinates from the homes in a city', () => {
  const { store, add } = setup();
  add('a', { lat: 40.86, lng: -73.42 });
  add('b', { lat: 40.88, lng: -73.44 });
  add('c', { lat: 40.87, lng: -73.43 });
  assert.deepEqual(store.cityCenter('huntington', 'us'), { lat: 40.87, lng: -73.43 });
  assert.equal(store.cityCenter('Nowhere', 'US'), null);
});
