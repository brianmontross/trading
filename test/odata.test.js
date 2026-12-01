import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFilter, evaluateFilter, filterToCriteria } from '../src/core/mls/odata.js';
import { mapSavedSearch, mapProperty } from '../src/core/mls/reso.js';

test('evaluates OData filters', () => {
  const rec = { City: 'Huntington', ListPrice: 800000, BedroomsTotal: 4, PoolPrivateYN: true, ModificationTimestamp: '2026-10-02T00:00:00Z', MemberFullName: "Pat O'Neil" };
  const t = (f) => evaluateFilter(parseFilter(f), rec);
  assert.ok(t("City eq 'Huntington' and ListPrice le 900000"));
  assert.ok(t("(City eq 'Northport' or City eq 'Huntington') and BedroomsTotal ge 4"));
  assert.ok(!t('not (PoolPrivateYN eq true)'));
  assert.ok(t("City in ('Babylon', 'Huntington')"));
  assert.ok(t('ModificationTimestamp gt 2026-10-01T12:00:00Z'));
  assert.ok(!t('ModificationTimestamp gt 2026-10-03T00:00:00.000Z'));
  assert.ok(t("contains(MemberFullName, 'o''neil')"));
});

test('rejects malformed filters', () => {
  assert.throws(() => parseFilter("City eq 'Huntington"), /Unterminated/);
  assert.throws(() => parseFilter('City eq'), /end of filter/);
});

test('translates a saved search into criteria', () => {
  const { criteria, ignored } = filterToCriteria(
    "(City eq 'Huntington' or City eq 'Northport') and StateOrProvince eq 'NY' and ListPrice ge 500000 and ListPrice le 900000 and BedroomsTotal gt 2 and BathroomsTotalInteger ge 2 and PoolPrivateYN eq true and PropertySubType in ('Single Family Residence', 'Townhouse') and LivingArea ge 2000 and geo.distance(Coordinates, geography'POINT(-73 40)') le 5",
    { country: 'US', currency: 'USD', areaUnit: 'sqft' },
  );
  assert.deepEqual(criteria.locations, [
    { country: 'US', state: 'NY', city: 'Huntington' },
    { country: 'US', state: 'NY', city: 'Northport' },
  ]);
  assert.deepEqual(criteria.price, { currency: 'USD', min: 500000, max: 900000 });
  assert.equal(criteria.bedsMin, 3);
  assert.equal(criteria.bathsMin, 2);
  assert.deepEqual(criteria.mustHave, ['pool']);
  assert.deepEqual(criteria.propertyTypes, ['Single Family Residence', 'Townhouse']);
  assert.deepEqual(criteria.area, { unit: 'sqft', min: 2000 });
  assert.equal(ignored.length, 1); // the geo.distance clause
});

test('cross-border saved search keeps the target country', () => {
  const { criteria } = filterToCriteria("Country eq 'ES' and City eq 'Marbella' and ListPrice le 600000", { country: 'GB', currency: 'GBP' });
  assert.deepEqual(criteria.locations, [{ country: 'ES', city: 'Marbella' }]);
  assert.equal(criteria.price.currency, 'GBP');
});

test('mapSavedSearch handles JSON queries and bad queries', () => {
  const src = { country: 'US', currency: 'USD', areaUnit: 'sqft' };
  const ok = mapSavedSearch({ SavedSearchKey: 'S1', MemberKey: 'M1', SearchQueryType: 'AgentMatch', SearchQuery: '{"geo":{"lat":1,"lng":2,"radiusKm":5}}' }, src);
  assert.equal(ok.criteria.geo.radiusKm, 5);
  const bad = mapSavedSearch({ SavedSearchKey: 'S2', MemberKey: 'M1', SearchQuery: "City eq 'x" }, src);
  assert.match(bad.parseError, /Could not read/);
  const dmql = mapSavedSearch({ SavedSearchKey: 'S3', MemberKey: 'M1', SearchQueryType: 'DMQL2', SearchQuery: '(City=Foo)' }, src);
  assert.match(dmql.parseError, /Unsupported/);
});

test('mapProperty normalizes units and features', () => {
  const l = mapProperty({
    ListingKey: 'L1', ListAgentKey: 'M1', StandardStatus: 'Active', City: 'Islington', LivingArea: 100, LivingAreaUnits: 'Square Meters',
    LotSizeAcres: 1, BathroomsFull: 2, BathroomsHalf: 1, PoolPrivateYN: true, Cooling: ['Central Air'], ListPrice: 500000,
  }, { country: 'GB', currency: 'GBP', areaUnit: 'sqm' });
  assert.equal(l.areaSqm, 100);
  assert.equal(Math.round(l.lotSqm), 4047);
  assert.equal(l.baths, 2.5);
  assert.equal(l.currency, 'GBP');
  assert.deepEqual(l.features.sort(), ['cooling', 'pool']);
});
