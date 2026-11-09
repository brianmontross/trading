import test from "node:test";
import assert from "node:assert/strict";
import {
  newProfile, observe, factsOf, primaryMotivation, currentTone, motivationScore,
  bridgeFor, closeLine, summarize, mergeAIFacts, removeFact, detectTone,
} from "../js/profile.js";

const vals = (p, type) => factsOf(p, type).map((f) => f.value);

function call(lines) {
  const p = newProfile();
  lines.forEach((l, i) => observe(p, l, i * 1000));
  return p;
}

test("captures reason, timeline, destination, family and wants", () => {
  const p = call([
    "Well my husband Tom got transferred so we're moving to Charlotte",
    "we need to be out by June",
    "we have two kids and my daughter Emma is 12",
    "we really want a one-story with a bigger yard",
  ]);
  assert.deepEqual(vals(p, "motivation"), ["Job / relocation"]);
  assert.ok(vals(p, "timeline").includes("by june"));
  assert.deepEqual(vals(p, "destination"), ["Charlotte"]);
  const fam = vals(p, "family");
  assert.ok(fam.includes("husband Tom"), fam);
  assert.ok(fam.includes("daughter Emma (12)"), fam);
  assert.ok(fam.includes("two kids"), fam);
  assert.match(vals(p, "wants")[0], /one-story with a bigger yard/);
});

test("money, property, personal, pets, concerns", () => {
  const p = call([
    "we still owe about $180,000 on it",
    "it's a 3 bedroom 2 bath, we put a new roof on last year",
    "we've lived here 22 years",
    "I'm a nurse and my wife works at the school",
    "our dog Max would need a yard",
    "I'm worried about finding something we can afford",
  ]);
  assert.ok(vals(p, "money").some((v) => /Owes \$180,000/.test(v)));
  const prop = vals(p, "property");
  assert.ok(prop.includes("3 bed") && prop.includes("2 bath") && prop.includes("new roof"), prop);
  assert.ok(prop.includes("lived there 22 years"));
  assert.ok(vals(p, "personal").includes("nurse"));
  assert.ok(vals(p, "pets").includes("dog Max"));
  assert.match(vals(p, "concerns")[0], /finding something we can afford/);
});

test("agent's own questions are not recorded as facts", () => {
  const p = call(["Are you thinking of moving to Florida?", "Do you have kids?"]);
  assert.equal(p.facts.length, 0);
});

test("duplicate mentions merge and count", () => {
  const p = call(["my wife", "my wife Linda is on board"]);
  const fam = factsOf(p, "family");
  assert.equal(fam.length, 1);
  assert.equal(fam[0].value, "wife Linda");
});

test("tone detection", () => {
  assert.equal(detectTone("I don't know, maybe, I guess"), "hesitant");
  assert.equal(detectTone("stop calling me this is ridiculous"), "frustrated");
  assert.equal(detectTone("we need to sell asap"), "urgent");
  assert.equal(detectTone("the weather is nice"), null);
  const p = call(["sounds good", "sure that would be great"]);
  assert.equal(currentTone(p).key, "open");
});

test("motivation score rises with reason + near timeline", () => {
  const cold = call(["we're not sure about anything"]);
  const hot = call(["I got a new job so we need to sell asap", "we're moving to Denver", "we want a 4 bedroom"]);
  assert.ok(motivationScore(hot) >= 7, String(motivationScore(hot)));
  assert.ok(motivationScore(cold) <= 1);
});

test("bridge ties objections to the seller's reason; close is personalized", () => {
  const p = call(["the kids are grown and the house is too much house for us", "probably next spring", "my wife Carol wants a condo"]);
  p.contact.name = "Bob Smith";
  assert.equal(primaryMotivation(p).key, "downsizing");
  const timing = bridgeFor({ category: "timing" }, p);
  assert.match(timing, /^Bob, you told me you want to move into something smaller and easier next spring/);
  assert.equal(bridgeFor({ category: "brushoff" }, p), null);
  const close = closeLine(p);
  assert.match(close, /Bob, you told me you want to move into something smaller and easier next spring/);
  assert.match(close, /Carol to be there too/);
});

test("sensitive reasons get gentle wording, no timeline pressure", () => {
  const p = call(["my mother passed away in March and we inherited the house", "we want it sold in two months"]);
  const b = bridgeFor({ category: "timing" }, p);
  assert.match(b, /no pressure/);
  assert.doesNotMatch(b, /two months/);
  assert.match(closeLine(p), /no pressure/);
});

test("two reasons combine; we'd-like wants captured", () => {
  const p = call([
    "my husband Tom just retired and we want to be closer to our grandkids in Raleigh",
    "the house is too much house for us now",
    "we'd like a one-story with less yard",
  ]);
  assert.equal(primaryMotivation(p).key, "retirement");
  assert.match(closeLine(p), /enjoy retirement the way you've planned in Raleigh and be closer to your family/);
  assert.match(vals(p, "wants")[0], /one-story with less yard/);
});

test("no reason yet → no bridge, generic close", () => {
  const p = newProfile();
  assert.equal(bridgeFor({ category: "timing" }, p), null);
  assert.match(closeLine(p), /20-minute visit/);
});

test("AI facts merge, summary, removal", () => {
  const p = newProfile();
  const added = mergeAIFacts(p, "motivation: retiring; family: grandkids in Tampa; timeline: next summer; wants: none");
  assert.equal(added.length, 3);
  assert.equal(primaryMotivation(p).key, "retirement");
  const s = summarize(p);
  assert.match(s, /Why they'd sell: Retirement/);
  assert.match(s, /Family: grandkids in Tampa/);
  removeFact(p, added[1].id);
  assert.equal(factsOf(p, "family").length, 0);
  // unknown motivation from AI still yields a usable bridge
  const q = newProfile();
  mergeAIFacts(q, "motivation: wants to travel");
  assert.match(bridgeFor({ category: "timing" }, q), /make this next move happen/);
});
