import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, normalizeCriteria, ratingFor } from '../src/core/matching.js';
import { toSqm, FxTable } from '../src/core/units.js';

const listing = (o = {}) => ({
  status: 'Active', address: '1 Main St', city: 'Huntington', state: 'NY', postalCode: '11743', country: 'US',
  lat: 40.87, lng: -73.43, price: 800000, currency: 'USD', beds: 4, baths: 3, areaSqm: toSqm(2500, 'sqft'),
  lotSqm: toSqm(10000, 'sqft'), propertyType: 'Residential', propertySubType: 'Single Family Residence',
  yearBuilt: 2000, features: ['pool', 'garage'], ...o,
});

const base = { locations: [{ country: 'US', city: 'Huntington' }], price: { max: 850000, currency: 'USD' }, bedsMin: 4 };

test('perfect match scores 100 / Excellent', () => {
  const r = evaluate({ ...base, bathsMin: 3, mustHave: ['pool'] }, listing());
  assert.equal(r.score, 100);
  assert.equal(r.label, 'Excellent');
  assert.equal(r.stars, 5);
  assert.deepEqual(r.missed, []);
});

test('location and status are gates', () => {
  assert.equal(evaluate(base, listing({ city: 'Northport' })), null);
  assert.equal(evaluate(base, listing({ status: 'Closed' })), null);
  assert.ok(evaluate({ ...base, statuses: ['Pending'] }, listing({ status: 'Pending' })));
});

test('slightly over budget is a partial with an explanation', () => {
  const r = evaluate(base, listing({ price: 892500 })); // 5% over
  const price = r.criteria.find((c) => c.key === 'price');
  assert.equal(price.status, 'partial');
  assert.match(price.note, /5\.0% over budget/);
  assert.ok(price.credit > 0.4 && price.credit < 0.6);
  assert.equal(r.score, 77); // (20 + 25 * 0.5 + 10) / 55
});

test('far over budget is a miss', () => {
  const r = evaluate(base, listing({ price: 1_200_000 }));
  assert.equal(r.criteria.find((c) => c.key === 'price').status, 'miss');
  assert.ok(r.missed.includes('Price'));
});

test('one bedroom short is partial, two is a miss', () => {
  assert.equal(evaluate(base, listing({ beds: 3 })).criteria.find((c) => c.key === 'beds').status, 'partial');
  assert.equal(evaluate(base, listing({ beds: 2 })).criteria.find((c) => c.key === 'beds').status, 'miss');
});

test('missing listing data is reported as unknown, not as a miss', () => {
  const r = evaluate(base, listing({ beds: null }));
  const beds = r.criteria.find((c) => c.key === 'beds');
  assert.equal(beds.status, 'unknown');
  assert.equal(beds.credit, 0.5);
});

test('prices are compared across currencies', () => {
  const fx = new FxTable({ USD: 1, GBP: 1.25, EUR: 1.0 });
  // London buyer with a £500k budget looking in Spain; listing €600k = £480k.
  const c = { locations: [{ country: 'ES', city: 'Marbella' }], price: { max: 500000, currency: 'GBP' } };
  const r = evaluate(c, listing({ country: 'ES', city: 'Marbella', price: 600000, currency: 'EUR' }), { fx });
  const price = r.criteria.find((x) => x.key === 'price');
  assert.equal(price.status, 'match');
  assert.match(price.actual, /€600,000 \(≈ £480,000\)/);
});

test('areas compare across units', () => {
  const c = { ...base, area: { min: 200, unit: 'sqm' } };
  const r = evaluate(c, listing({ areaSqm: toSqm(2300, 'sqft') })); // ~213.7 m²
  assert.equal(r.criteria.find((x) => x.key === 'area').status, 'match');
});

test('postal code prefixes and geo radius match', () => {
  const uk = listing({ country: 'GB', city: 'Islington', postalCode: 'N1 2AB', lat: 51.536, lng: -0.103 });
  assert.ok(evaluate({ locations: [{ country: 'GB', postalCode: 'N1' }] }, uk));
  assert.ok(evaluate({ geo: { lat: 51.53, lng: -0.1, radiusKm: 3 } }, uk));
  assert.equal(evaluate({ geo: { lat: 51.4, lng: -0.3, radiusKm: 3 } }, uk), null);
});

test('must-have features give partial credit and name what is missing', () => {
  const r = evaluate({ ...base, mustHave: ['pool', 'waterfront'] }, listing());
  const f = r.criteria.find((x) => x.key === 'mustHave');
  assert.equal(f.status, 'partial');
  assert.match(f.note, /Waterfront/);
});

test('nice-to-haves are bonus only', () => {
  const r = evaluate({ ...base, niceToHave: ['pool', 'view'] }, listing());
  assert.deepEqual(r.bonus, ['Pool']);
  assert.equal(r.score, 100);
});

test('rating bands', () => {
  assert.equal(ratingFor(95).label, 'Excellent');
  assert.equal(ratingFor(85).label, 'Strong');
  assert.equal(ratingFor(72).label, 'Good');
  assert.equal(ratingFor(61).label, 'Fair');
  assert.equal(ratingFor(10).label, 'Weak');
});

test('normalizeCriteria fills defaults and rejects searches with no location', () => {
  const c = normalizeCriteria({ locations: [{ city: 'Toronto' }], bedsMin: '3', mustHave: 'pool, garage' }, { defaultCountry: 'ca' });
  assert.deepEqual(c.locations, [{ city: 'Toronto', country: 'CA' }]);
  assert.equal(c.bedsMin, 3);
  assert.deepEqual(c.mustHave, ['pool', 'garage']);
  assert.throws(() => normalizeCriteria({ bedsMin: 2 }), /location/);
});
