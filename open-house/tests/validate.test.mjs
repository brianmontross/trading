import { test } from "node:test";
import assert from "node:assert/strict";
import { validateOffer, validateRegistration, wordBudget } from "../lib/validate.js";
import { normalizeSegments } from "../lib/ai.js";

const goodOffer = {
  buyers: ["Jane Q Buyer", "John Buyer"],
  address: "1 Elm St, Smithtown NY",
  email: "jane@example.com",
  phone: "631-555-1212",
  offerPrice: "$650,000",
  totalDown: "130,000",
  depositOnContract: "32500",
  contingencies: { inspection: true, appraisal: false, sellerConcession: true, sellerConcessionPct: 3 },
};

test("registration requires name, email and phone; agent fields only when they have one", () => {
  assert.equal(validateRegistration({ firstName: "Sam", lastName: "Lee", email: "s@x.co", phone: "5551234567" }).errors.length, 0);
  const r = validateRegistration({ firstName: "Sam", lastName: "Lee", email: "s@x.co", phone: "5551234567", hasAgent: true });
  assert.equal(r.errors.length, 3);
  assert.ok(validateRegistration({}).errors.length >= 4);
});

test("offer computes balance at closing from down payment minus deposit", () => {
  const { value, errors } = validateOffer(goodOffer);
  assert.deepEqual(errors, []);
  assert.equal(value.offerPrice, 650000);
  assert.equal(value.dueAtClosing, 97500);
  assert.equal(value.contingencies.sellerConcessionPct, 3);
});

test("seller concession is capped at 3.5%", () => {
  const { errors } = validateOffer({ ...goodOffer, contingencies: { sellerConcession: true, sellerConcessionPct: 4 } });
  assert.ok(errors.some((e) => e.includes("3.5%")));
});

test("deposit can't exceed down payment, and mismatched closing balance is flagged", () => {
  assert.ok(validateOffer({ ...goodOffer, depositOnContract: "200000" }).errors.some((e) => e.includes("Deposit")));
  assert.ok(validateOffer({ ...goodOffer, dueAtClosing: "1000" }).errors.some((e) => e.includes("equal")));
});

test("buyer's agent details are required when they have an agent", () => {
  const { errors } = validateOffer({ ...goodOffer, hasAgent: true, agent: { name: "Al" } });
  assert.equal(errors.length, 3);
});

test("segments tile the video with no gaps", () => {
  const out = normalizeSegments([
    { start: 12, end: 20, room: "Kitchen", details: [], script: "" },
    { start: 2, end: 10, room: "Front", details: [], script: "" },
    { start: 30, end: 99, room: "Yard", details: [], script: "" },
  ], 45);
  assert.equal(out[0].start, 0);
  assert.equal(out[0].end, 12);
  assert.equal(out[1].end, 30);
  assert.equal(out.at(-1).end, 45);
});

test("word budget ~2.3 words per second", () => {
  assert.equal(wordBudget(10), 23);
  assert.equal(wordBudget(1), 8);
});
