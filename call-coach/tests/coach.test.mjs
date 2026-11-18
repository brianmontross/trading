// Run: node --test call-coach/tests
import test from "node:test";
import assert from "node:assert/strict";
import { OBJECTIONS, SCRIPTS, CATEGORIES } from "../js/library.js";
import { prepare, match, search, normalize } from "../js/matcher.js";
import { parseText, parseCSV, parseJSON, parseFile } from "../js/importer.js";
import { parseSuggestion, buildSystem } from "../js/ai.js";

const lib = prepare(OBJECTIONS);
const top = (text, opts) => match(text, lib, opts)[0]?.item.id;

test("library is well-formed", () => {
  const ids = new Set();
  for (const o of OBJECTIONS) {
    assert.ok(!ids.has(o.id), "duplicate id " + o.id); ids.add(o.id);
    assert.ok(CATEGORIES[o.category], "bad category " + o.category);
    assert.ok(o.responses.length >= 1 && o.triggers.length >= 1, o.id);
  }
  for (const s of SCRIPTS) assert.ok(s.steps.length >= 3, s.id);
});

test("normalize handles contractions and smart quotes", () => {
  assert.equal(normalize("I’m NOT interested!"), "im not interested");
  assert.equal(normalize("We don't need an agent."), "we dont need an agent");
});

test("live phrases map to the right objection", () => {
  const cases = [
    ["yeah no we're not interested thanks", "not-interested"],
    ["how did you get my number anyway", "how-get-number"],
    ["please take me off your list", "do-not-call"],
    ["honestly your commission is too high", "commission-high"],
    ["well zillow says it's worth like 650", "zillow-says"],
    ["we already have an agent we're working with", "have-agent"],
    ["my cousin is a realtor so", "friend-agent"],
    ["I need to talk to my wife first", "talk-spouse"],
    ["we're gonna wait for rates to come down", "waiting-rates"],
    ["we're selling it ourselves to save the commission", "fsbo-save-commission"],
    ["we're taking it off the market for now", "expired-taking-off"],
    ["let me think about it and get back to you", "think-about-it"],
    ["we got a cash offer from an investor", "cash-offer"],
    ["my mother's house, she passed away last month", "probate-too-soon"],
  ];
  for (const [text, id] of cases) assert.equal(top(text), id, `"${text}"`);
});

test("ordinary agent talk does not trigger", () => {
  assert.equal(top("hi this is brian with the local office calling about the neighborhood"), undefined);
  assert.equal(top(""), undefined);
  assert.equal(top("I'm a real estate agent here in town"), undefined);
  assert.equal(top("are you thinking about selling your home this year"), undefined);
  assert.equal(top("maybe"), undefined);
});

test("search finds by keyword", () => {
  const r = search("spouse", lib);
  assert.equal(r[0].item.id, "talk-spouse");
  assert.ok(search("zillow", lib).some((x) => x.item.id === "zillow-says"));
});

test("parseText: labelled objection/response pairs", () => {
  const txt = `Objection: I want to wait until spring
Response: Spring is busy, which is why planning now helps.
Response: What would need to happen before spring?

Q: Why should I pick you?
A: Because I live and work right here.
   And I answer my phone.`;
  const { objections } = parseText(txt, "mine.txt");
  assert.equal(objections.length, 2);
  assert.equal(objections[0].title, "I want to wait until spring");
  assert.equal(objections[0].responses.length, 2);
  assert.match(objections[1].responses[0], /answer my phone/);
  // imported objection is then matchable live
  const m = match("we kind of want to wait until spring", prepare(objections));
  assert.equal(m[0]?.item.title, "I want to wait until spring");
});

test("parseText: markdown headings with quoted objections + script text", () => {
  const md = `# Expired script
Hi, this is Brian with ABC Realty.
Did you still want to sell?

## "We're going to rent it out"
That can work! Have you run the numbers against selling?

Another option is a short-term lease while you decide.`;
  const { objections, scripts } = parseText(md, "expired.md");
  assert.equal(objections.length, 1);
  assert.equal(objections[0].title, "We're going to rent it out");
  assert.equal(objections[0].responses.length, 2);
  assert.equal(scripts.length, 1);
  assert.ok(scripts[0].steps.includes("Did you still want to sell?"));
});

test("parseCSV with header and quoted commas", () => {
  const csv = `Objection,Response,Category
"I'm not ready, maybe later","No problem, when would be better?",Timing
Too busy,Totally get it.,Brush-off`;
  const { objections } = parseCSV(csv);
  assert.equal(objections.length, 2);
  assert.equal(objections[0].title, "I'm not ready, maybe later");
  assert.equal(objections[0].categoryLabel, "Timing");
});

test("parseJSON: collector documents and export round-trip", () => {
  const collected = JSON.stringify({ documents: [{ name: "a.txt", text: "Objection: Too expensive\nResponse: Let's compare net." }] });
  assert.equal(parseJSON(collected).objections.length, 1);
  const exported = JSON.stringify({ objections: [{ title: "X", responses: ["Y"] }], scripts: [{ title: "S", steps: ["a", "b"] }] });
  const r = parseFile("lib.json", exported);
  assert.equal(r.objections[0].responses[0], "Y");
  assert.equal(r.scripts[0].steps.length, 2);
});

test("AI suggestion parsing (partial + complete)", () => {
  assert.deepEqual(parseSuggestion("HEARD: commission\nSAY: Fair question"), { heard: "commission", say: "Fair question", next: "", tone: "", facts: "" });
  const withNotes = parseSuggestion("HEARD: x\nSAY: y\nNEXT: z\nTONE: hesitant\nFACTS: timeline: next spring; family: son Jake");
  assert.equal(withNotes.next, "z");
  assert.equal(withNotes.tone, "hesitant");
  assert.equal(withNotes.facts, "timeline: next spring; family: son Jake");
  const full = parseSuggestion("HEARD: wants to wait\nSAY: Totally fair. When?\nNEXT: get timeline");
  assert.equal(full.next, "get timeline");
  const sys = buildSystem(OBJECTIONS, SCRIPTS);
  assert.equal(sys.length, 2);
  assert.ok(sys[1].cache_control);
});
