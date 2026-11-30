// Claude-powered steps:
//   1. researchListing  – pulls public info on the address/MLS # with web search
//                          (sale & permit history, schools, neighborhood) and
//                          merges it with the MLS sheet into structured facts.
//   2. analyzeTour      – looks at frames from the walkthrough video, splits it
//                          into rooms with start/end times, places each fact in
//                          the right room and writes the agent's voice-over.
//   3. rewriteScripts   – rewrites scripts after the agent edits rooms/times.
//
// Needs ANTHROPIC_API_KEY on the server.
import Anthropic from "@anthropic-ai/sdk";
import { betaJSONSchemaOutputFormat } from "@anthropic-ai/sdk/helpers/beta/json-schema";
import { wordBudget } from "./validate.js";

export const MODEL = process.env.CLAUDE_MODEL || "claude-opus-5-5";
// Server-side refusal fallback: if the model declines, the API re-runs the
// request on a fallback model inside the same call.
const FALLBACK = { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" };

let client = null;
export function aiConfigured() {
  return !!process.env.ANTHROPIC_API_KEY;
}
function getClient() {
  if (!aiConfigured()) throw new HttpishError(503, "AI is not set up yet. Add ANTHROPIC_API_KEY to the server's environment.");
  if (!client) client = new Anthropic();
  return client;
}

export class HttpishError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const VOICE_RULES = `Voice-over rules (the listing agent reads these aloud while the video plays):
- First person, as the listing agent talking to one visitor walking beside them: warm, relaxed, conversational, like a real open house. Short spoken sentences. Contractions are good.
- Point out what the visitor is SEEING in that part of the video ("as we step into the kitchen, look at…") and weave in the facts that belong to that room.
- Only use facts from the LISTING FACTS or what is clearly visible in the frames. Never invent numbers, brands, ages, upgrades, or history. If a detail is uncertain, leave it out.
- Fair Housing: describe the property, never the people. Do not say who the home is "perfect for" (families, couples, singles, retirees, kids), do not mention religion, race, national origin, disability, familial status, or describe a neighborhood as "safe", "exclusive", or "desirable". "Close to parks and schools" style location facts are fine.
- No headings, stage directions, emojis or bracketed notes in the script itself — just the words to say.`;

// ---------------------------------------------------------------- research

const FACTS_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "facts", "highlights", "history", "neighborhood", "sources"],
  properties: {
    summary: { type: "string", description: "2-3 sentence plain description of the home." },
    facts: {
      type: "object",
      additionalProperties: false,
      required: ["price", "beds", "baths", "sqft", "yearBuilt", "lot", "propertyType", "taxes", "hoa", "heatingCooling", "parking", "schools"],
      properties: {
        price: { type: "string" }, beds: { type: "string" }, baths: { type: "string" },
        sqft: { type: "string" }, yearBuilt: { type: "string" }, lot: { type: "string" },
        propertyType: { type: "string" }, taxes: { type: "string" }, hoa: { type: "string" },
        heatingCooling: { type: "string" }, parking: { type: "string" }, schools: { type: "string" },
      },
    },
    highlights: {
      type: "array",
      description: "Feature facts, each tagged with the room/area where it belongs.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["area", "detail"],
        properties: {
          area: { type: "string", description: "e.g. Kitchen, Primary Bedroom, Exterior, Basement, Whole Home" },
          detail: { type: "string" },
        },
      },
    },
    history: { type: "array", items: { type: "string" }, description: "Sale history, renovations/permits, origin of the home or development — dated where possible." },
    neighborhood: { type: "array", items: { type: "string" }, description: "Nearby amenities, commute, parks, schools (facts only)." },
    sources: { type: "array", items: { type: "string" }, description: "URLs or names of sources used." },
  },
};

/**
 * @param {{address:string, mls?:string, mlsText?:string, pasted?:string}} input
 */
export async function researchListing({ address, mls, mlsText, pasted }) {
  const c = getClient();
  const known = [
    `Address: ${address}`,
    mls ? `MLS #: ${mls}` : "",
    mlsText ? `\nMLS FEED DATA:\n${mlsText}` : "",
    pasted ? `\nLISTING SHEET / NOTES FROM THE AGENT:\n${pasted}` : "",
  ].filter(Boolean).join("\n");

  // Step 1: web research (public listing sites, county records, news).
  const ask = `You are a research assistant for a real estate listing agent preparing a virtual open house.
Research this property on the public web: listing details, prior sales (dates and prices), permits or renovations, year built and builder/development history, lot, taxes, HOA, school assignments, and nearby amenities. Prefer the MLS data and agent notes below when they conflict with websites. Report what you found as concise notes with the source for each item. Say "not found" rather than guessing.

${known}`;
  let notes = "";
  let webOk = true;
  try {
    // Server-side search runs its own loop; on pause_turn we resend the
    // conversation so far and it resumes where it stopped.
    let assistant = [];
    let resp;
    for (let i = 0; i < 4; i++) {
      const messages = [{ role: "user", content: ask }];
      if (assistant.length) messages.push({ role: "assistant", content: assistant });
      resp = await c.beta.messages.create({
        model: MODEL,
        max_tokens: 16000,
        output_config: { effort: "medium" },
        tools: [{ type: "web_search_20260209", name: "web_search", max_uses: 8 }],
        messages,
        ...FALLBACK,
      });
      assistant = assistant.concat(resp.content);
      if (resp.stop_reason !== "pause_turn") break;
    }
    if (resp.stop_reason === "refusal") throw new Error("refused");
    notes = assistant.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new HttpishError(503, "The Anthropic API key on the server was rejected.");
    console.warn("web research step failed, continuing with MLS data only:", e.message);
    webOk = false;
  }

  // Step 2: structure everything into facts tagged by room.
  const resp = await c.beta.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    output_config: { effort: "medium", format: betaJSONSchemaOutputFormat(FACTS_SCHEMA) },
    messages: [{
      role: "user",
      content: `Organize everything known about this listing into structured facts for a virtual open house tour.
Use "" for unknown fact fields. Tag every feature highlight with the room/area where a visitor would see it. MLS data and agent notes win over web research when they conflict. Do not invent anything.

${known}

WEB RESEARCH NOTES:
${notes || "(none available)"}`,
    }],
    ...FALLBACK,
  });
  if (resp.stop_reason === "refusal" || !resp.parsed_output) {
    throw new HttpishError(502, "The AI couldn't organize the listing facts. Try again, or fill them in by hand.");
  }
  return { ...resp.parsed_output, webResearch: webOk, researchedAt: new Date().toISOString() };
}

// ---------------------------------------------------------------- tour analysis

const SEGMENTS_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["segments"],
  properties: {
    segments: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["start", "end", "room", "details", "script"],
        properties: {
          start: { type: "number", description: "seconds" },
          end: { type: "number", description: "seconds" },
          room: { type: "string", description: "Short room/area label shown on screen, e.g. 'Kitchen'" },
          details: { type: "array", items: { type: "string" }, description: "2-5 short on-screen bullet facts for this room" },
          script: { type: "string", description: "What the agent says during this segment" },
        },
      },
    },
  },
};

function listingContext(listing, agent) {
  const r = listing.research || {};
  const f = { ...(r.facts || {}), ...pickFacts(listing) };
  const lines = [
    `Address: ${listing.address}`,
    listing.mls ? `MLS #: ${listing.mls}` : "",
    ...Object.entries(f).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`),
    r.summary ? `Summary: ${r.summary}` : "",
    listing.description ? `Agent's description: ${listing.description}` : "",
    r.highlights?.length ? "Feature highlights by area:\n" + r.highlights.map((h) => `- [${h.area}] ${h.detail}`).join("\n") : "",
    r.history?.length ? "History:\n" + r.history.map((h) => `- ${h}`).join("\n") : "",
    r.neighborhood?.length ? "Neighborhood:\n" + r.neighborhood.map((h) => `- ${h}`).join("\n") : "",
  ];
  const who = agent ? `Listing agent: ${agent.name || "the agent"}${agent.company ? ` of ${agent.company}` : ""}` : "";
  return `LISTING FACTS:\n${lines.filter(Boolean).join("\n")}\n${who}`;
}

function pickFacts(l) {
  const out = {};
  for (const k of ["price", "beds", "baths", "sqft", "yearBuilt", "lot"]) if (l[k]) out[k] = String(l[k]);
  return out;
}

/**
 * @param {object} listing
 * @param {object} agent
 * @param {{t:number, data:string}[]} frames base64 JPEG frames
 * @param {number} duration seconds
 */
export async function analyzeTour(listing, agent, frames, duration) {
  const c = getClient();
  const content = [];
  for (const f of frames) {
    content.push({ type: "text", text: `Frame at ${f.t.toFixed(1)}s` });
    content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: f.data } });
  }
  content.push({
    type: "text",
    text: `These are frames sampled in order from a ${duration.toFixed(1)}-second walkthrough video of the listing below.

Your job:
1. Split the video into consecutive segments, one per room or area the camera moves through (e.g. "Front Exterior", "Entry", "Living Room", "Kitchen", "Primary Bedroom", "Backyard"). Merge brief pass-throughs into the neighbouring segment. Segments must start at 0, run back to back with no gaps or overlaps, and the last one must end at ${duration.toFixed(1)}. Use frame times to place boundaries.
2. For each segment, put the listing facts that belong in that room into "details" (short on-screen bullets) — e.g. kitchen appliances in the Kitchen, roof/siding age in the Exterior, school info and history in an opening or closing exterior segment. Things you can clearly see count too.
3. Write the voice-over "script" for each segment. Fit the length to the segment: about 2.3 spoken words per second of segment (so a 10 s segment gets ~23 words). The first segment should open the tour naturally ("Let's start out front…") and mention the home's story/history if known; the last should wrap up the walkthrough (the agent says thank-you separately afterwards, so don't say goodbye).

${VOICE_RULES}

${listingContext(listing, agent)}`,
  });

  const resp = await c.beta.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    output_config: { effort: "high", format: betaJSONSchemaOutputFormat(SEGMENTS_SCHEMA) },
    messages: [{ role: "user", content }],
    ...FALLBACK,
  });
  if (resp.stop_reason === "refusal" || !resp.parsed_output) {
    throw new HttpishError(502, "The AI couldn't analyze this video. Try again, or add rooms by hand.");
  }
  return normalizeSegments(resp.parsed_output.segments, duration);
}

/** Rewrite scripts for segments the agent has already laid out. */
export async function rewriteScripts(listing, agent, segments, instruction = "", onlyId = null) {
  const c = getClient();
  const list = segments.map((s, i) => {
    const secs = Math.max(1, s.end - s.start);
    return `#${i + 1} id=${s.id} room="${s.room}" ${s.start.toFixed(1)}s–${s.end.toFixed(1)}s (${secs.toFixed(0)} s → about ${wordBudget(secs)} words)
   details: ${(s.details || []).join(" | ") || "(none)"}
   current script: ${s.script || "(none)"}`;
  }).join("\n");
  const target = onlyId ? `Rewrite ONLY the segment with id=${onlyId}; return just that one.` : "Return every segment, in order.";

  const schema = {
    type: "object",
    additionalProperties: false,
    required: ["scripts"],
    properties: {
      scripts: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["id", "details", "script"],
          properties: { id: { type: "string" }, details: { type: "array", items: { type: "string" } }, script: { type: "string" } },
        },
      },
    },
  };

  const resp = await c.beta.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    output_config: { effort: "medium", format: betaJSONSchemaOutputFormat(schema) },
    messages: [{
      role: "user",
      content: `A virtual open house tour video has these room segments. Write the agent's voice-over for each, keeping each one to its word budget so it lines up with the video. Keep or improve the on-screen details (2-5 short bullets) using facts that belong in that room. ${target}
${instruction ? `\nAgent's request: ${instruction}\n` : ""}
SEGMENTS:
${list}

${VOICE_RULES}

${listingContext(listing, agent)}`,
    }],
    ...FALLBACK,
  });
  if (resp.stop_reason === "refusal" || !resp.parsed_output) {
    throw new HttpishError(502, "The AI couldn't write the scripts. Try again.");
  }
  return resp.parsed_output.scripts;
}

/** Clamp, sort and close gaps so segments tile the whole video. */
export function normalizeSegments(segs, duration) {
  const out = (segs || [])
    .map((s) => ({
      room: String(s.room || "Room").slice(0, 60),
      details: (s.details || []).map((d) => String(d).slice(0, 200)).slice(0, 8),
      script: String(s.script || "").slice(0, 3000),
      start: Math.max(0, Math.min(duration, Number(s.start) || 0)),
      end: Math.max(0, Math.min(duration, Number(s.end) || 0)),
    }))
    .sort((a, b) => a.start - b.start)
    .filter((s, i, arr) => i === 0 || s.start > arr[i - 1].start + 0.25);
  if (!out.length) return [{ room: "Tour", details: [], script: "", start: 0, end: duration }];
  out[0].start = 0;
  for (let i = 0; i < out.length; i++) {
    out[i].end = i + 1 < out.length ? out[i + 1].start : duration;
  }
  return out.filter((s) => s.end - s.start >= 0.5 || out.length === 1);
}
