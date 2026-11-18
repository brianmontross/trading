// Seller profile: listens to what the homeowner says and keeps notes on
// WHY they'd sell, their timeline, wants/needs, family, money, property,
// personal details and tone. Pure functions — runs in the browser and Node.
//
// Tone is inferred from the WORDS used (hesitation, frustration, urgency…),
// not from voice pitch — the built-in speech recognizer only provides text.

// ───────────── motivations (the "why") ─────────────
// key → { label, why (finishes "you want to …"), sensitive, re }
export const MOTIVATIONS = {
  relocation:  { label: "Job / relocation", why: "get settled before your move", re: /\b(transferr?ed|relocat(e|ed|ing|ion)|new job|job (offer|transfer)|got a job|company is moving|work is moving|military|stationed|pcs)\b/i },
  downsizing:  { label: "Downsizing / empty nest", why: "move into something smaller and easier", re: /\b(downsiz\w*|too big for (us|me|just)|too much house|empty nest\w*|kids (are|have) (all )?(grown|moved out|gone))\b/i },
  space:       { label: "Growing family / needs space", why: "get your family the space it needs", re: /\b(need (more|a bigger) (room|space|house|home)|outgr[eo]w\w*|(baby|another (kid|baby)) (is )?(on the way|coming)|pregnant|expecting|running out of (room|space))\b/i },
  divorce:     { label: "Divorce / separation", why: "get a fresh start and settle things fairly", sensitive: true, re: /\b(divorc\w*|separat(ed|ing|ion)|splitting up|split up|ex[- ](wife|husband))\b/i },
  inherited:   { label: "Inherited / estate", why: "take care of the house without it becoming a burden", sensitive: true, re: /\b(passed away|died|inherit\w*|the estate|probate|executor|my (late|mother's|father's) (house|home))\b/i },
  retirement:  { label: "Retirement", why: "enjoy retirement the way you've planned", re: /\bretir(e|ed|ing|ement)\b/i },
  financial:   { label: "Financial pressure", why: "protect your equity and get ahead of the payments", sensitive: true, re: /\b(behind on (the )?(payments|mortgage)|can'?t afford|foreclos\w*|lost (my|his|her|our) job|money('s| is) tight|tight on money|bankrupt\w*|medical bills|in debt)\b/i },
  health:      { label: "Health / mobility", why: "find a home that's easier to live in", sensitive: true, re: /\b(the stairs|can'?t do stairs|health (issues|problems|reasons)|surgery|bad (knees?|hips?|back)|wheelchair|mobility|assisted living|nursing home|cancer)\b/i },
  landlord:    { label: "Tired landlord", why: "be done with the tenant headaches", re: /\b((tired|sick) of (being a landlord|the tenants|tenants|renting it)|bad tenants?|tenants? (won'?t pay|stopped paying|trashed)|don'?t want to be a landlord)\b/i },
  family:      { label: "Closer to family", why: "be closer to your family", re: /\b(closer to|be near|move near|be by|live near) (my |our |the )?(kids|family|grandkids|grandchildren|grandbab(y|ies)|daughter|son|parents|mom|mother|dad|father|sister|brother)\b/i },
  schools:     { label: "Schools", why: "get the kids into the schools you want", re: /\b(school district|better schools?|for the schools)\b/i },
  maintenance: { label: "Tired of upkeep", why: "stop spending your weekends on upkeep", re: /\b(too much (work|upkeep|maintenance|yard)|(tired|sick) of (the )?(yard|upkeep|maintenance|repairs|mowing|shoveling))\b/i },
  upgrade:     { label: "Upgrade / move up", why: "get into the home you really want", re: /\b(dream (home|house)|move up|bigger (house|home)|nicer (house|home)|upgrade)\b/i },
  taxes:       { label: "Taxes / cost", why: "lower what you're paying to own a home", re: /\b(taxes are (too |so |really )?(high|crazy|killing)|property tax\w*|cost of living)\b/i },
  equity:      { label: "Cash out equity", why: "put your equity to work", re: /\b(cash out|pull (the |our )?equity|take (the|our) (money|equity))\b/i },
};

const NUM = "(?:\\d+|one|two|three|four|five|six|seven|eight|nine|ten|a couple(?: of)?|a few|several)";
const WORDNUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const RELATIONS = "wife|husband|spouse|partner|fianc[eé]e?|son|daughter|kids|children|boys|girls|baby|mom|mother|dad|father|parents|brother|sister|grandkids|grandchildren|grandson|granddaughter|mother[- ]in[- ]law|father[- ]in[- ]law|in[- ]laws|aunt|uncle|nephew|niece|stepson|stepdaughter|twins";
const NOT_NAME = new Set("Is Are Was And But So Who That Wants Said Says Thinks Has Had Lives Works The A An He She They It We I Just Really Also Will Would Can Could Should Does Did Got Gets Passed Moved Left Retired Doesn't Don't Isn't Not Has".split(" "));

// ───────────── fact extractors ─────────────
// each returns [{type, value}]; `text` is one utterance
function cap(m, i) { return (m[i] || "").trim(); }

const EXTRACTORS = [
  // timeline
  (t) => {
    const out = [];
    const res = [
      /\b(asap|as soon as possible|right away|immediately|right now|yesterday)\b/i,
      new RegExp(`\\b(?:in|within) (?:the next )?(${NUM} (?:days?|weeks?|months?|years?)|a (?:day|week|month|year)|(?:a )?couple (?:of )?(?:weeks|months|years))\\b`, "i"),
      /\b((?:this|next) (?:spring|summer|fall|autumn|winter|year|month|week))\b/i,
      /\b(by (?:january|february|march|april|may|june|july|august|september|october|november|december|the end of the year|summer|spring|fall|christmas|the holidays))\b/i,
      /\b((?:after|before) (?:the holidays|the new year|new year'?s|school (?:ends|starts|is out)|christmas|graduation|the baby))\b/i,
    ];
    for (const re of res) { const m = t.match(re); if (m) out.push({ type: "timeline", value: (m[1] || m[0]).toLowerCase() }); }
    return out;
  },
  // family members, with optional name / age
  (t) => {
    const out = [];
    const re = new RegExp(`\\b(?:my|our) (${RELATIONS})(?:'s name is|,| named| is named|)? ?([A-Z][a-z]+)?(?:[^.!?]{0,20}?\\b(?:is|who'?s|turned|just turned) (\\d{1,2})\\b)?`, "g");
    let m;
    while ((m = re.exec(t))) {
      const rel = m[1].toLowerCase().replace(/ /g, "-");
      let name = cap(m, 2);
      if (NOT_NAME.has(name)) name = "";
      const age = cap(m, 3);
      out.push({ type: "family", value: rel + (name ? ` ${name}` : "") + (age ? ` (${age})` : ""), key: rel });
    }
    // "Linda is my wife" / "this is my husband Tom"
    const re2 = new RegExp(`\\b([A-Z][a-z]+) is my (${RELATIONS})\\b`, "g");
    while ((m = re2.exec(t))) if (!NOT_NAME.has(m[1])) out.push({ type: "family", value: `${m[2].toLowerCase()} ${m[1]}`, key: m[2].toLowerCase() });
    // "we have three kids", "two kids"
    const k = t.match(new RegExp(`\\b(${NUM}) (kids|children|boys|girls|grandkids|grandchildren)\\b`, "i"));
    if (k) out.push({ type: "family", value: `${k[1].toLowerCase()} ${k[2].toLowerCase()}`, key: "count-" + k[2].toLowerCase() });
    // "my 12-year-old"
    const y = t.match(/\bmy (\d{1,2})[- ]year[- ]old( (son|daughter|boy|girl))?\b/i);
    if (y) out.push({ type: "family", value: `${y[3] ? y[3].toLowerCase() : "child"} (${y[1]})`, key: "age-" + y[1] });
    return out;
  },
  // pets
  (t) => {
    const out = [];
    const re = /\b(?:my|our|the) (dogs?|cats?|horses?|puppy|kitten|pets?|chickens)(?:,? named|,)? ?([A-Z][a-z]+)?/g;
    let m;
    while ((m = re.exec(t))) {
      const name = m[2] && !NOT_NAME.has(m[2]) ? ` ${m[2]}` : "";
      out.push({ type: "pets", value: m[1].toLowerCase() + name, key: m[1].toLowerCase() });
    }
    return out;
  },
  // where they're moving
  (t) => {
    const m = t.match(/\b(?:mov(?:e|ing)|relocat\w*|go(?:ing)? back|head(?:ing)?|transferr?(?:ed|ing)?|retir(?:e|ing)) (?:back |down |up |out |over )?(?:to|in) ((?:[A-Z][a-zA-Z.]+)(?: [A-Z][a-zA-Z.]+){0,2})/);
    const n = t.match(/\b(?:closer to|near) (?:my |our )?\w+ (?:in|down in|up in|out in) ((?:[A-Z][a-zA-Z.]+)(?: [A-Z][a-zA-Z.]+){0,2})/);
    const r = m || n;
    return r && !NOT_NAME.has(r[1]) ? [{ type: "destination", value: r[1] }] : [];
  },
  // wants & needs in the next home
  (t) => {
    const m = t.match(/\b(?:we|i)(?:'d|'re|'m| would| are| am)?(?: really)? (?:want|need|like|love|prefer|wish we had|looking for)(?: to have| to get| to find)? ([^.!?]{3,70})/i);
    if (!m) return [];
    const clause = m[1].split(/\b(?:but|because|so that|and then|which)\b/i)[0].trim();
    const FEATURE = /\b(bed(room)?s?|bath(room)?s?|yard|garage|one[- ]story|single[- ]level|ranch|first[- ]floor|pool|smaller|bigger|condo|town ?house|space|office|basement|acres?|land|quiet|school|primary|master|kitchen|no stairs|elevator|55\+|walk|downtown|water|beach|lake|view|cheaper|lower (taxes|payment))\b/i;
    return FEATURE.test(clause) ? [{ type: "wants", value: clause.split(/\s+/).slice(0, 9).join(" ") }] : [];
  },
  // money
  (t) => {
    const out = [];
    const AMT = "(\\$?\\d[\\d,.]*(?:\\s?(?:k|thousand|grand|million|mil))?)";
    const pairs = [
      ["Owes", new RegExp(`\\b(?:still )?(?:owe|owes|owed|payoff(?: is)?|mortgage (?:balance )?is|left on the mortgage)\\D{0,18}?${AMT}`, "i")],
      ["Wants", new RegExp(`\\b(?:want|need|hoping|looking|expect)(?:ing)? (?:to get|to net|for|at least|around)?\\D{0,12}?${AMT}`, "i")],
      ["Paid", new RegExp(`\\b(?:paid|bought (?:it|the house) for)\\D{0,10}?${AMT}`, "i")],
      ["Thinks it's worth", new RegExp(`\\b(?:worth|zillow says|appraised (?:at|for))\\D{0,12}?${AMT}`, "i")],
    ];
    for (const [label, re] of pairs) {
      const m = t.match(re);
      if (m && /\d/.test(m[1]) && (m[1].replace(/\D/g, "").length >= 3 || /k|thousand|grand|mil/i.test(m[1]))) out.push({ type: "money", value: `${label} ${m[1].trim()}`, key: label });
    }
    if (/\b(paid (it )?off|no mortgage|own it (free and clear|outright))\b/i.test(t)) out.push({ type: "money", value: "Owns free & clear", key: "Owes" });
    return out;
  },
  // property
  (t) => {
    const out = [];
    const b = t.match(new RegExp(`\\b(${NUM}) (bed(?:room)?s?)\\b`, "i")); if (b) out.push({ type: "property", value: `${b[1]} bed`, key: "beds" });
    const ba = t.match(new RegExp(`\\b(${NUM}(?:\\.5| and a half)?) (bath(?:room)?s?)\\b`, "i")); if (ba) out.push({ type: "property", value: `${ba[1]} bath`, key: "baths" });
    const up = t.match(/\b(new (?:roof|kitchen|windows|furnace|hvac|ac|siding|floors?|bathroom|deck)|(?:renovated|redid|redone|updated) (?:the )?\w+|finished basement|in-?ground pool|solar panels|needs (?:a lot of )?work|needs a new \w+|fixer)\b/gi);
    if (up) for (const u of up) out.push({ type: "property", value: u.toLowerCase() });
    const y = t.match(new RegExp(`\\b(?:lived|been) (?:here|there|in (?:this|the) house) (?:for )?(${NUM}|over \\d+|almost \\d+) years\\b`, "i"));
    if (y) out.push({ type: "property", value: `lived there ${y[1]} years`, key: "years" });
    return out;
  },
  // personal (job, situation)
  (t) => {
    const out = [];
    const w = t.match(/\bI (?:work|worked) (as|at|for|in) (?:a |an |the )?([^.,!?]{3,40})/i);
    if (w) out.push({ type: "personal", value: `works ${w[1]} ${w[2].trim()}` });
    const j = t.match(/\bI'?m (?:a|an) (nurse|teacher|doctor|contractor|firefighter|cop|police officer|veteran|engineer|realtor|lawyer|attorney|accountant|pilot|electrician|plumber|carpenter|truck driver|business owner|investor|landlord|retired \w+|stay[- ]at[- ]home \w+|student)\b/i);
    if (j) out.push({ type: "personal", value: j[1].toLowerCase() });
    if (/\bI'?m retired\b/i.test(t)) out.push({ type: "personal", value: "retired" });
    return out;
  },
  // concerns / fears
  (t) => {
    const m = t.match(/\b(?:worried|afraid|scared|nervous|concerned|my concern is|the problem is|what worries me is)(?: about| that)? ([^.!?]{3,70})/i);
    return m ? [{ type: "concerns", value: m[1].split(/\s+/).slice(0, 10).join(" ") }] : [];
  },
];

// ───────────── tone ─────────────
export const TONES = {
  open:       { label: "Open / friendly", emoji: "🙂", re: /\b(great|sounds good|love|interested|sure|absolutely|that would be (great|nice|good)|perfect|definitely|why not|yeah that'?s fine|happy to|of course)\b/gi },
  urgent:     { label: "Urgent / motivated", emoji: "⏱️", re: /\b(asap|right away|need to (sell|move|get out)|have to (sell|move)|quickly|fast|as soon as|deadline|running out of time|soon)\b/gi },
  hesitant:   { label: "Hesitant / unsure", emoji: "🤔", re: /\b(i don'?t know|not sure|maybe|i guess|kind of|sort of|we'?ll see|hmm+|probably not|i'?d have to think|depends)\b/gi },
  emotional:  { label: "Emotional / going through a lot", emoji: "💛", re: /\b(passed away|died|divorce|hard time|tough (time|year)|lost|miss (him|her|them)|sick|cancer|struggling|stress(ed|ful)?|overwhelm\w*|hard on (me|us))\b/gi },
  frustrated: { label: "Frustrated / annoyed", emoji: "😤", re: /\b(annoy\w*|frustrat\w*|ridiculous|sick of|tired of|stop calling|waste|hate|angry|enough|leave me alone|so many calls|every day)\b/gi },
  skeptical:  { label: "Skeptical / guarded", emoji: "🧐", re: /\b(scam|how did you get|who is this|prove|don'?t trust|sounds like a sales|what'?s the catch|why should i)\b/gi },
};

export function detectTone(text) {
  let best = null, bestN = 0;
  for (const [key, t] of Object.entries(TONES)) {
    const n = (String(text).match(t.re) || []).length;
    if (n > bestN) { best = key; bestN = n; }
  }
  return best; // null = neutral
}

const QUESTION_START = /^\s*(are|is|do|does|did|would|will|have|has|how|what|when|where|why|who|can|could|should)\b/i;

// ───────────── profile object ─────────────
export function newProfile() {
  return { contact: { name: "", phone: "", address: "" }, facts: [], tones: [], objections: [], started: Date.now() };
}

let seq = 0;
function addFact(profile, f, quote, t, source) {
  const key = f.type + ":" + (f.key || f.value).toLowerCase();
  const existing = profile.facts.find((x) => x._k === key);
  if (existing) {
    existing.count = (existing.count || 1) + 1;
    // a more specific value replaces (e.g. "wife" → "wife Linda")
    if (f.value.length > existing.value.length) existing.value = f.value;
    existing.t = t;
    return false;
  }
  profile.facts.push({ id: "f" + Date.now().toString(36) + (seq++).toString(36), _k: key, type: f.type, value: f.value, quote, t, source, count: 1 });
  return true;
}

/**
 * Read one finished utterance and update the profile.
 * Returns {added: [...facts], tone} — what changed.
 */
export function observe(profile, text, t = 0, source = "auto") {
  const added = [];
  const tone = detectTone(text);
  if (tone) profile.tones.push({ t, tone });
  // The agent's own questions ("are you moving to Florida?") aren't facts about the seller.
  if (!QUESTION_START.test(text) && !/\?\s*$/.test(text)) {
    for (const [key, m] of Object.entries(MOTIVATIONS)) {
      if (m.re.test(text) && addFact(profile, { type: "motivation", value: m.label, key }, text, t, source)) added.push(profile.facts.at(-1));
    }
    for (const ex of EXTRACTORS) for (const f of ex(text)) {
      if (addFact(profile, f, text, t, source)) added.push(profile.facts.at(-1));
    }
  }
  return { added, tone };
}

export function addManual(profile, type, value) {
  addFact(profile, { type, value }, "(added by you)", 0, "manual");
}

export function removeFact(profile, id) {
  profile.facts = profile.facts.filter((f) => f.id !== id);
}

export function factsOf(profile, type) {
  return profile.facts.filter((f) => f.type === type);
}

/** Primary motivation: most mentioned, then most recent. */
export function primaryMotivation(profile) {
  const ms = factsOf(profile, "motivation");
  if (!ms.length) return null;
  ms.sort((a, b) => (b.count - a.count) || (a.t - b.t)); // most repeated, then the first reason they gave
  const known = ms.find((f) => MOTIVATIONS[f._k.slice("motivation:".length)]);
  if (!known) return { key: "other", label: ms[0].value, why: "make this next move happen", fact: ms[0] };
  const key = known._k.slice("motivation:".length);
  return { key, ...MOTIVATIONS[key], fact: known };
}

export function currentTone(profile) {
  const recent = profile.tones.slice(-4);
  if (!recent.length) return null;
  const counts = {};
  recent.forEach((r, i) => (counts[r.tone] = (counts[r.tone] || 0) + 1 + i * 0.3)); // newer weighs more
  const key = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
  return { key, ...TONES[key] };
}

/** 0–10 rough motivation score. */
export function motivationScore(profile) {
  let s = 0;
  const ms = factsOf(profile, "motivation");
  s += Math.min(4, ms.length * 2);
  const tl = factsOf(profile, "timeline").map((f) => f.value).join(" ");
  if (/asap|right away|immediately|right now|days?|weeks?|this month|next month/.test(tl)) s += 3;
  else if (/months?|this (spring|summer|fall|winter|year)|next (spring|summer|fall|winter)|by /.test(tl)) s += 2;
  else if (/years?|next year/.test(tl)) s += 1;
  if (factsOf(profile, "destination").length) s += 1;
  if (factsOf(profile, "wants").length) s += 1;
  const tones = profile.tones.map((x) => x.tone);
  if (tones.includes("urgent")) s += 1;
  if (tones.filter((x) => x === "open").length >= 2) s += 1;
  if (tones.filter((x) => x === "frustrated" || x === "skeptical").length >= 2) s -= 2;
  return Math.max(0, Math.min(10, s));
}

function firstName(profile) {
  return (profile.contact.name || "").trim().split(/\s+/)[0] || "";
}

function timelinePhrase(profile) {
  const tl = factsOf(profile, "timeline").sort((a, b) => b.t - a.t)[0];
  if (!tl) return "";
  const v = tl.value;
  return /^(by|before|after|this|next|in|within)\b/.test(v) ? ` ${v}` : v === "asap" || /right|immediately|soon/.test(v) ? " as soon as possible" : ` within ${v}`;
}

function whyPhrase(p, profile) {
  // primary reason, plus a second one if they gave it ("…and be closer to your family")
  const second = factsOf(profile, "motivation")
    .map((f) => f._k.slice("motivation:".length))
    .filter((k) => k !== p.key && MOTIVATIONS[k] && !MOTIVATIONS[k].sensitive)
    .map((k) => ({ key: k, ...MOTIVATIONS[k] }))[0];
  const parts = [p, second].filter(Boolean);
  const dest = factsOf(profile, "destination").sort((a, b) => b.t - a.t)[0];
  const destIdx = dest ? parts.findIndex((x) => ["relocation", "family", "retirement"].includes(x.key)) : -1;
  return parts.map((x, i) => x.why + (i === destIdx ? ` in ${dest.value}` : "")).join(" and ");
}

/** One line tying an objection back to the seller's own reason. null if we don't know their why yet. */
export function bridgeFor(item, profile) {
  const p = primaryMotivation(profile);
  if (!p) return null;
  const why = whyPhrase(p, profile);
  const tl = p.sensitive ? "" : timelinePhrase(profile);
  const name = firstName(profile);
  const lead = name ? `${name}, you` : "You";
  if (p.sensitive) {
    return `${lead} mentioned what you're going through — there's no pressure. When you're ready, my only goal is to help you ${why}.`;
  }
  switch (item.category) {
    case "timing":
    case "market":
      return `${lead} told me you want to ${why}${tl}. Waiting usually makes that harder — let's at least put a plan together so you're ready.`;
    case "price":
    case "commission":
      return `My job is to put the most money in your pocket so you can ${why}${tl}.`;
    case "agent":
      return `Whoever you choose, make sure they're focused on helping you ${why}${tl}.`;
    case "fsbo":
    case "expired":
      return `The goal is still to ${why}${tl}, right? Let's make sure it actually happens this time.`;
    case "investor":
      return `Let's compare every option and pick the one that best helps you ${why}${tl}.`;
    case "appointment":
      return closeLine(profile);
    case "brushoff":
      return null; // don't lean on personal details when they're trying to get off the phone
    default:
      return `${lead} mentioned you want to ${why}${tl} — what's the one thing that would make you feel good about taking that step?`;
  }
}

/** A personalized appointment close built from everything they've said. */
export function closeLine(profile) {
  const p = primaryMotivation(profile);
  const name = firstName(profile);
  const lead = name ? `${name}, ` : "";
  const fam = factsOf(profile, "family").find((f) => /^(wife|husband|spouse|partner|fianc)/.test(f.value));
  const famName = fam ? (fam.value.split(" ")[1] || "your " + fam.value.split(" ")[0]) : "";
  const together = famName ? ` I'd love for ${famName.replace(/\(.*\)/, "").trim()} to be there too.` : "";
  const wants = factsOf(profile, "wants").sort((a, b) => b.t - a.t)[0];
  if (!p) {
    return `${lead}based on everything you've shared, the best next step is a quick 20-minute visit so I can give you real numbers and a plan. Does [Day] at [Time] or [Day] at [Time] work better?${together}`;
  }
  if (p.sensitive) {
    return `${lead}there's no pressure at all. Would it help if I put all your options together on paper and we went over them for 20 minutes — maybe [Day] at [Time]?${together}`;
  }
  const want = wants ? `, and you're looking for ${wants.value.replace(/^(a|an|the) /i, "a ")}` : "";
  return `${lead}you told me you want to ${whyPhrase(p, profile)}${timelinePhrase(profile)}${want}. Let's sit down for 20 minutes and I'll show you exactly how we get you there. Does [Day] at [Time] or [Day] at [Time] work better?${together}`;
}

export const TYPE_LABELS = {
  motivation: "Why they'd sell",
  timeline: "Timeline",
  destination: "Moving to",
  wants: "Wants / needs",
  family: "Family",
  pets: "Pets",
  money: "Money",
  property: "Property",
  personal: "Personal",
  concerns: "Concerns",
  note: "Notes",
};

/** Plain-text summary for copy/paste into a CRM, and for the AI prompt. */
export function summarize(profile) {
  const lines = [];
  const c = profile.contact;
  if (c.name || c.phone || c.address) lines.push(`Contact: ${[c.name, c.phone, c.address].filter(Boolean).join(" · ")}`);
  const tone = currentTone(profile);
  lines.push(`Motivation score: ${motivationScore(profile)}/10` + (tone ? ` · Tone: ${tone.label}` : ""));
  for (const [type, label] of Object.entries(TYPE_LABELS)) {
    const fs = factsOf(profile, type);
    if (fs.length) lines.push(`${label}: ${fs.map((f) => f.value).join("; ")}`);
  }
  if (profile.objections.length) lines.push(`Objections: ${profile.objections.join("; ")}`);
  return lines.join("\n");
}

/** Merge AI-extracted facts ("type: value; type: value") into the profile. */
export function mergeAIFacts(profile, factsText, t = 0) {
  const added = [];
  for (const part of String(factsText || "").split(/[;\n]/)) {
    const m = part.match(/^\s*(motivation|reason|why|timeline|destination|moving to|wants?|needs?|family|pets?|money|property|personal|concerns?|note)\s*:\s*(.{2,80})$/i);
    if (!m) continue;
    let type = m[1].toLowerCase();
    type = { reason: "motivation", why: "motivation", "moving to": "destination", want: "wants", need: "wants", needs: "wants", pet: "pets", concern: "concerns" }[type] || type;
    const value = m[2].trim().replace(/\.$/, "");
    if (/^(none|unknown|n\/a|-|—)$/i.test(value)) continue;
    let key;
    if (type === "motivation") {
      const hit = Object.entries(MOTIVATIONS).find(([, mm]) => mm.re.test(value) || mm.label.toLowerCase() === value.toLowerCase());
      if (hit) key = hit[0];
    }
    if (addFact(profile, { type, value: key ? MOTIVATIONS[key].label : value, key }, "(AI)", t, "ai")) added.push(profile.facts.at(-1));
  }
  return added;
}
