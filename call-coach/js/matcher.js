// Matching engine: finds which objection(s) the live transcript is hitting.
// Pure functions — no DOM — so it runs in the browser and in Node tests.

const STOPWORDS = new Set(
  ("a an and are as at be but by for from has have i im is it its me my of on or our so " +
    "that the their them then there they this to was we were what when with you your just " +
    "do does did am will would can could should yeah yes ok okay um uh like well oh").split(" ")
);

const CONTRACTIONS = [
  [/\bdon'?t\b/g, "dont"], [/\bcan'?t\b/g, "cant"], [/\bwon'?t\b/g, "wont"],
  [/\bi'?m\b/g, "im"], [/\bit'?s\b/g, "its"], [/\bwe'?re\b/g, "were"],
  [/\bthey'?re\b/g, "theyre"], [/\byou'?re\b/g, "youre"], [/\bdidn'?t\b/g, "didnt"],
  [/\bdoesn'?t\b/g, "doesnt"], [/\bhaven'?t\b/g, "havent"], [/\bisn'?t\b/g, "isnt"],
  [/\bwhat'?s\b/g, "whats"], [/\bthat'?s\b/g, "thats"], [/\bhow'?d\b/g, "howd"],
  [/\bwe'?ll\b/g, "well"], [/\bi'?ll\b/g, "ill"], [/\bi'?ve\b/g, "ive"],
  [/\bnothing'?s\b/g, "nothings"], [/\bmarket'?s\b/g, "markets"],
];

export function normalize(text) {
  let t = String(text || "").toLowerCase().replace(/[’‘`]/g, "'");
  for (const [re, rep] of CONTRACTIONS) t = t.replace(re, rep);
  return t.replace(/'s\b/g, "s").replace(/[^a-z0-9%\s]/g, " ").replace(/\s+/g, " ").trim();
}

export function tokens(text) {
  return normalize(text).split(" ").filter(Boolean);
}

export function contentTokens(text) {
  return tokens(text).filter((w) => !STOPWORDS.has(w) && w.length > 1);
}

// Light stemming so "selling"/"sell"/"sells" and "agents"/"agent" match.
export function stem(w) {
  if (w.length > 5 && w.endsWith("ing")) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith("ed")) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
}

// Precompute normalized triggers for each library entry.
export function prepare(objections) {
  return objections.map((o) => {
    const triggerList = (o.triggers && o.triggers.length ? o.triggers : [o.title]).map((t) => {
      const norm = normalize(t);
      const content = contentTokens(t).map(stem);
      return { norm, content };
    });
    return { ...o, _triggers: triggerList };
  });
}

// Score one trigger against the window of recent speech.
// Exact phrase = strong; most content words present (any order) = partial.
function scoreTrigger(trig, windowNorm, windowStems) {
  if (!trig.norm) return 0;
  const wordCount = trig.norm.split(" ").length;
  if ((" " + windowNorm + " ").includes(" " + trig.norm + " ")) {
    return 4 + wordCount * 1.5;
  }
  if (trig.content.length >= 2) {
    const hits = trig.content.filter((w) => windowStems.has(w)).length;
    const ratio = hits / trig.content.length;
    if (ratio >= 0.99) return 1 + trig.content.length * 1.2; // all words, any order
    if (ratio >= 0.66 && trig.content.length >= 3) return 1 + hits * 0.8;
  }
  return 0;
}

/**
 * Find the best-matching objections for a piece of transcript.
 * @param {string} text recent transcript (last ~30 words works best)
 * @param {Array} prepared output of prepare()
 * @param {{limit?:number, minScore?:number, category?:string}} opts
 * @returns {Array<{item, score}>} sorted best first
 */
export function match(text, prepared, opts = {}) {
  const { limit = 3, minScore = 4, category = null } = opts;
  const windowNorm = normalize(text);
  if (!windowNorm) return [];
  const windowStems = new Set(contentTokens(text).map(stem));
  const results = [];
  for (const item of prepared) {
    let best = 0, total = 0;
    for (const trig of item._triggers) {
      const s = scoreTrigger(trig, windowNorm, windowStems);
      if (s > 0) { total += s; if (s > best) best = s; }
    }
    if (best === 0) continue;
    // best trigger dominates; extra triggers add a small bonus
    let score = best + Math.min(3, (total - best) * 0.25);
    if (category && item.category === category) score += 1.5;
    if (score >= minScore) results.push({ item, score });
  }
  results.sort((a, b) => b.score - a.score);
  return results.slice(0, limit);
}

/** Free-text search for the manual search box (looser than live matching). */
export function search(query, prepared, limit = 12) {
  const q = contentTokens(query).map(stem);
  if (!q.length) return [];
  const out = [];
  for (const item of prepared) {
    const hay = new Set(
      contentTokens([item.title, ...(item.triggers || []), ...(item.responses || []), item.category].join(" ")).map(stem)
    );
    const hits = q.filter((w) => hay.has(w) || [...hay].some((h) => h.startsWith(w) && w.length >= 3)).length;
    if (hits) out.push({ item, score: hits / q.length + (normalize(item.title).includes(normalize(query)) ? 1 : 0) });
  }
  out.sort((a, b) => b.score - a.score);
  return out.slice(0, limit);
}

/** Keep the last N words of a transcript — the live matching window. */
export function tail(text, n = 30) {
  const parts = String(text || "").trim().split(/\s+/);
  return parts.slice(-n).join(" ");
}
