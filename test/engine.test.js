import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createContext } from '../src/core/context.js';
import { createTransport } from '../src/core/email/transports.js';

const quiet = { info() {}, error() {} };

function setup(opts = {}) {
  const transport = createTransport({ EMAIL_TRANSPORT: 'memory' });
  const ctx = createContext({ appName: 'AgentMatch Test', publicUrl: 'https://am.test', transport, log: quiet, ...opts });
  const { store, engine } = ctx;
  const us = store.createSource({ name: 'Long Island MLS', country: 'US', currency: 'USD' });
  const uk = store.createSource({ name: 'London Exchange', country: 'GB', currency: 'GBP', areaUnit: 'sqm' });
  const buyer = engine.ingestAgent(uk.id, { memberKey: 'B1', firstName: 'Bea', lastName: 'Buyer', email: 'bea@uk.example', phone: '+44 20 1', officeKey: 'UKO', officeName: 'Thames Estates', country: 'GB' });
  const lister = engine.ingestAgent(us.id, { memberKey: 'L1', firstName: 'Lou', lastName: 'Lister', email: 'lou@us.example', phone: '+1 631 555 0100', officeKey: 'USO', officeName: 'North Shore Realty', country: 'US' });
  const listing = {
    listingKey: 'H1', mlsNumber: 'LI100', agentKey: 'L1', status: 'Active', address: '27 Sound View Dr', city: 'Huntington',
    state: 'NY', postalCode: '11743', country: 'US', price: 900000, currency: 'USD', beds: 4, baths: 3, areaSqm: 260,
    propertyType: 'Residential', propertySubType: 'Single Family Residence', features: ['pool'],
  };
  const search = {
    searchKey: 'S1', agentKey: 'B1', name: 'Smith family relocation',
    criteria: { locations: [{ country: 'US', city: 'Huntington' }], price: { max: 750000, currency: 'GBP' }, bedsMin: 4, mustHave: ['pool'] },
  };
  return { ctx, transport, store, engine, us, uk, buyer, lister, listing, search };
}

test('a new listing matching a buyer search emails both agents immediately', async () => {
  const { transport, engine, us, uk, listing, search, store } = setup();
  engine.ingestSearch(uk.id, search);
  const { matches } = engine.ingestListing(us.id, listing);
  await engine.idle();

  assert.equal(matches.length, 1);
  assert.equal(transport.sent.length, 2);
  const toBuyer = transport.sent.find((m) => m.kind === 'buyer_agent_pro');
  const toLister = transport.sent.find((m) => m.kind === 'listing_agent');

  assert.equal(toBuyer.to, 'bea@uk.example');
  assert.match(toBuyer.subject, /New match \d+\/100/);
  assert.match(toBuyer.text, /lou@us\.example/); // listing agent contact
  assert.match(toBuyer.text, /\+1 631 555 0100/);
  assert.match(toBuyer.text, /WHAT MATCHED AND WHAT DIDN'T/);
  assert.match(toBuyer.text, /≈ £/); // price converted into the buyer's currency
  assert.match(toBuyer.headers['List-Unsubscribe'], /^<https:\/\/am\.test\/unsubscribe\?t=/);

  assert.equal(toLister.to, 'lou@us.example');
  assert.match(toLister.subject, /matched a buyer/);
  assert.match(toLister.text, /bea@uk\.example/); // buyer's agent contact
  assert.match(toLister.html, /Thames Estates/);
  assert.doesNotMatch(toLister.text + toLister.html, /Smith family/); // client name stays private

  const m = store.getMatch(matches[0].id);
  assert.ok(m.notifiedAt);
  assert.equal(store.stats().crossBorderMatches, 1);
});

test('the same match is never emailed twice, even when the listing changes', async () => {
  const { transport, engine, us, uk, listing, search } = setup();
  engine.ingestSearch(uk.id, search);
  engine.ingestListing(us.id, listing);
  engine.ingestListing(us.id, listing); // unchanged re-sync
  engine.ingestListing(us.id, { ...listing, price: 880000 }); // price cut
  await engine.idle();
  assert.equal(transport.sent.length, 2);
});

test('search-first and listing-first both match', async () => {
  const a = setup();
  a.engine.ingestListing(a.us.id, a.listing);
  assert.equal(a.engine.ingestSearch(a.uk.id, a.search).matches.length, 1);
});

test('a listing that drops below the threshold deactivates the match', () => {
  const { engine, us, uk, listing, search, store } = setup();
  engine.ingestSearch(uk.id, search);
  engine.ingestListing(us.id, listing);
  engine.ingestListing(us.id, { ...listing, price: 2_000_000, features: [] });
  assert.equal(store.listMatches().length, 0);
});

test('agents are not matched with themselves', () => {
  const { engine, us, listing, search } = setup();
  engine.ingestListing(us.id, listing);
  assert.equal(engine.ingestSearch(us.id, { ...search, agentKey: 'L1' }).matches.length, 0);
});

test('unsubscribed agents are skipped but the other agent is still emailed', async () => {
  const { engine, us, uk, listing, search, store, transport, buyer } = setup();
  store.optOutByToken(store.getAgent(buyer).unsubscribeToken);
  engine.ingestSearch(uk.id, search);
  engine.ingestListing(us.id, listing);
  await engine.idle();
  assert.deepEqual(transport.sent.map((m) => m.kind), ['listing_agent']);
  assert.equal(store.listOutbox().find((e) => e.kind === 'buyer_agent_pro').status, 'skipped');
});

test('free tier: every buyer agent gets a potential-match email with the listing agent; listing agents need Pro', async () => {
  const { engine, us, uk, listing, search, transport } = setup({ requireSubscription: true });
  engine.ingestSearch(uk.id, search);
  assert.equal(engine.ingestListing(us.id, listing).matches.length, 1);
  await engine.idle();
  assert.deepEqual(transport.sent.map((m) => m.kind), ['buyer_agent']);
  const e = transport.sent[0];
  assert.equal(e.to, 'bea@uk.example');
  assert.match(e.subject, /^Potential match for your buyer/);
  assert.match(e.text, /lou@us\.example/); // listing agent contact
  assert.match(e.text, /WHAT YOUR BUYER IS LOOKING FOR/);
  assert.match(e.text, /AgentMatch Pro/); // upgrade offer
  assert.doesNotMatch(e.text, /ESTIMATED VALUE|WHAT MATCHED AND WHAT DIDN'T/); // Pro-only content
});

test('Pro listing agent also gets "your listing matched a buyer"', async () => {
  const { engine, us, uk, listing, search, store, transport } = setup({ requireSubscription: true });
  store.addSubscription({ scope: 'office', ref: `${us.id}:USO` });
  engine.ingestSearch(uk.id, search);
  engine.ingestListing(us.id, listing);
  await engine.idle();
  assert.deepEqual(transport.sent.map((m) => m.kind).sort(), ['buyer_agent', 'listing_agent']);
  assert.match(transport.sent.find((m) => m.kind === 'listing_agent').text, /bea@uk\.example/);
});

test('Pro buyer agent gets the full breakdown and the estimated value', async () => {
  const { engine, us, uk, listing, search, store, transport, buyer } = setup({ requireSubscription: true });
  store.addSubscription({ scope: 'agent', ref: buyer });
  for (let i = 0; i < 5; i++) {
    engine.ingestListing(us.id, { ...listing, listingKey: `C${i}`, status: 'Closed', price: 800000 + i * 20000, areaSqm: 250 + i * 5 });
  }
  engine.ingestSearch(uk.id, search);
  engine.ingestListing(us.id, listing);
  await engine.idle();
  const e = transport.sent.find((m) => m.kind === 'buyer_agent_pro');
  assert.match(e.text, /WHAT MATCHED AND WHAT DIDN'T/);
  assert.match(e.text, /ESTIMATED VALUE: \$\d/);
});

test('for-sale-by-owner homes go only to Pro buyer agents, with the seller details', async () => {
  const { engine, uk, listing, search, store, transport, buyer } = setup({ requireSubscription: true });
  const fsbo = store.createSource({ name: 'For Sale By Owner', kind: 'fsbo' });
  engine.ingestSearch(uk.id, search);
  const owner = { ...listing, listingKey: 'F1', agentKey: undefined, kind: 'fsbo', sellerName: 'Olive Owner', sellerEmail: 'olive@home.example', sellerPhone: '+1 631 555 0199' };
  const { matches } = engine.ingestListing(fsbo.id, owner);
  await engine.idle();
  assert.equal(matches.length, 1);
  assert.equal(transport.sent.length, 0); // free agent: nothing, seller details are Pro
  assert.equal(store.getMatch(matches[0].id).notifiedAt, null);

  store.addSubscription({ scope: 'agent', ref: buyer });
  engine.rematchAll(); // after upgrading, held FSBO matches are sent
  await engine.idle();
  assert.deepEqual(transport.sent.map((m) => m.kind), ['fsbo_buyer_agent']);
  const e = transport.sent[0];
  assert.match(e.subject, /^For sale by owner match/);
  assert.match(e.text, /Olive Owner/);
  assert.match(e.text, /olive@home\.example/);
  assert.match(e.text, /\+1 631 555 0199/);
});

test('organization scope never includes for-sale-by-owner homes', () => {
  const { engine, uk, listing, search, store } = setup({ scope: 'organization' });
  const fsbo = store.createSource({ name: 'FSBO', kind: 'fsbo' });
  engine.ingestSearch(uk.id, search);
  const owner = { ...listing, listingKey: 'F2', agentKey: undefined, kind: 'fsbo', sellerName: 'O', sellerEmail: 'o@x.example' };
  assert.equal(engine.ingestListing(fsbo.id, owner).matches.length, 0);
});

test('a plan bought on one MLS profile covers the same agent on another MLS', async () => {
  const { engine, us, uk, listing, search, store, transport } = setup({ requireSubscription: true });
  const other = store.createSource({ name: 'Other MLS', country: 'US' });
  const twin = engine.ingestAgent(other.id, { memberKey: 'X9', firstName: 'Bea', lastName: 'Buyer', email: 'BEA@uk.example' });
  store.addSubscription({ scope: 'agent', ref: twin });
  engine.ingestSearch(uk.id, search);
  engine.ingestListing(us.id, listing);
  await engine.idle();
  assert.deepEqual(transport.sent.map((m) => m.kind), ['buyer_agent_pro']);
});

test('organization scope only pairs agents on the company roster', () => {
  const { engine, us, uk, listing, search, store, buyer, lister } = setup({ scope: 'organization' });
  engine.ingestSearch(uk.id, search);
  assert.equal(engine.ingestListing(us.id, listing).matches.length, 0);
  store.setRoster(buyer, true);
  store.setRoster(lister, true);
  assert.equal(engine.rematchAll(), 1);
});

test('failed emails are kept and retried', async () => {
  let fail = true;
  const sent = [];
  const transport = { async send(m) { if (fail) throw new Error('SMTP down'); sent.push(m); return { id: 'x' }; } };
  const { engine, us, uk, listing, search, store, ctx } = setup({ transport });
  engine.ingestSearch(uk.id, search);
  engine.ingestListing(us.id, listing);
  await engine.idle();
  assert.equal(store.listOutbox({ status: 'failed' }).length, 2);
  fail = false;
  await ctx.notifier.flush();
  assert.equal(sent.length, 2);
  assert.equal(store.listOutbox({ status: 'sent' }).length, 2);
});

test('unparseable searches are stored inactive with the error', () => {
  const { engine, uk } = setup();
  const r = engine.ingestSearch(uk.id, { searchKey: 'S9', agentKey: 'B1', criteria: null, parseError: 'bad query' });
  assert.equal(r.parseError, 'bad query');
  assert.equal(r.matches.length, 0);
});
