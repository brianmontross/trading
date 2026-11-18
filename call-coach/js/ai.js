// Optional AI coach: streams a short "say this next" suggestion from Claude,
// grounded in your objection library and scripts. Uses the official Anthropic
// TypeScript/JS SDK loaded from a CDN, with your own API key stored only on
// this device.

// Official @anthropic-ai/sdk 1.3.0, bundled locally (see js/vendor/README.md).
const SDK_URL = "./vendor/anthropic-sdk.mjs";

export const AI_MODELS = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5 (best)" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5 (faster)" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5 (fastest, cheapest)" },
];

const INSTRUCTIONS = `You are a real-time cold-call coach for a real estate agent who is on a live phone call with a homeowner right now.
You receive a rolling speech-to-text transcript of the call. It mixes BOTH speakers with no labels and may contain recognition errors — infer who said what from context (the agent asks about selling; the homeowner answers or objects).

Your job: tell the agent exactly what to say NEXT, in their voice, to keep the conversation going and move toward booking an appointment.

Rules:
- Reply in this exact format, nothing else:
  HEARD: <3-8 words naming what the homeowner just said or objected to>
  SAY: <1-3 short, natural spoken sentences the agent can read aloud word for word>
  NEXT: <optional 3-10 word note on the goal, e.g. "get timeline", "book Tue/Wed">
  TONE: <homeowner's tone in 1-4 words, judged from their words, e.g. "hesitant", "warm, open", "frustrated", "grieving">
  FACTS: <NEW facts the homeowner revealed in the latest lines, as "type: value" separated by semicolons, or "none". Types: motivation, timeline, destination, wants, family, pets, money, property, personal, concerns. Example: "motivation: retiring; family: daughter Amy in Tampa; timeline: next summer">
- Prefer the agent's own responses from THEIR LIBRARY below when one fits; adapt wording to the conversation.
- You also get SELLER NOTES: what the homeowner has shared (their reason for selling, timeline, family, wants, details). Tie your SAY line back to THEIR reason and wants in their own terms (e.g. "since you want to be closer to your grandkids…"). Use family names they gave. When closing for an appointment, build the close around their reason and timeline and invite their spouse/partner if mentioned.
- Match their tone: slow down and soften if they're hesitant or emotional; be brief and respectful if they're frustrated.
- Acknowledge before redirecting. Ask one question at a time. Be warm, never pushy.
- If the homeowner asks not to be called, says "do not call", or asks to be removed: SAY a polite goodbye confirming removal, NEXT: "Mark DNC".
- If the homeowner mentions a death, hardship, divorce or foreclosure, be compassionate and do not push.
- Never invent facts (buyers, sales, prices, stats). Use [brackets] for details the agent must fill in.
- Never give legal or tax advice; suggest an attorney or CPA.
- If the homeowner hasn't said anything new that needs a response, reply exactly: HEARD: (listening) SAY: — NEXT: keep going — and still fill TONE and FACTS.`;

/** Build the stable (cacheable) system prompt from the library. */
export function buildSystem(objections, scripts, maxChars = 120000) {
  let lib = "THEIR LIBRARY — OBJECTIONS & RESPONSES:\n";
  for (const o of objections) {
    lib += `\n# ${o.title}\n` + o.responses.map((r) => `- ${r}`).join("\n") + (o.tip ? `\n(tip: ${o.tip})` : "") + "\n";
  }
  lib += "\nTHEIR CALL SCRIPTS:\n";
  for (const s of scripts) lib += `\n## ${s.title}\n` + s.steps.map((x, i) => `${i + 1}. ${x}`).join("\n") + "\n";
  if (lib.length > maxChars) lib = lib.slice(0, maxChars) + "\n…(library truncated)";
  return [
    { type: "text", text: INSTRUCTIONS },
    { type: "text", text: lib, cache_control: { type: "ephemeral" } },
  ];
}

export class AICoach {
  constructor() {
    this.client = null;
    this.keyUsed = null;
    this.stream = null;
  }

  async _getClient(apiKey) {
    if (this.client && this.keyUsed === apiKey) return this.client;
    const mod = await import(SDK_URL);
    const Anthropic = mod.default || mod.Anthropic;
    // The key lives only in this browser's storage and is sent only to Anthropic.
    this.client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 1 });
    this.keyUsed = apiKey;
    return this.client;
  }

  cancel() {
    try { this.stream && this.stream.abort(); } catch {}
    this.stream = null;
  }

  /**
   * Stream a suggestion. onText(fullTextSoFar) fires as tokens arrive.
   * Resolves with the final text ("" if cancelled).
   */
  async suggest({ apiKey, model, system, transcript, context, notes }, onText) {
    this.cancel();
    const client = await this._getClient(apiKey);
    const userMsg =
      (context ? `Call type: ${context}\n` : "") +
      (notes ? `SELLER NOTES so far:\n${notes}\n\n` : "") +
      `Transcript so far (most recent at the end):\n"""\n${transcript}\n"""\nWhat should the agent say next?`;

    const stream = client.beta.messages.stream({
      model,
      max_tokens: 2000, // replies are 1–3 sentences; leaves room for brief thinking
      output_config: { effort: "low" }, // live call: speed over depth
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default", // reroute automatically if a safety classifier declines
      system,
      messages: [{ role: "user", content: userMsg }],
    });
    this.stream = stream;

    let text = "";
    try {
      for await (const event of stream) {
        if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
          text += event.delta.text;
          onText(text);
        }
      }
      const final = await stream.finalMessage();
      if (final.stop_reason === "refusal") return "HEARD: — SAY: (AI couldn't help with this one — use your library card.) NEXT: —";
      return text;
    } catch (err) {
      if (stream.aborted || err?.name === "AbortError" || /abort/i.test(err?.message || "")) return "";
      throw err;
    } finally {
      if (this.stream === stream) this.stream = null;
    }
  }
}

/** Parse "HEARD: … SAY: … NEXT: …" (works on partial streamed text too). */
export function parseSuggestion(text) {
  const grab = (label, next) => {
    const re = new RegExp(`${label}:\\s*([\\s\\S]*?)(?=${next.map((n) => n + ":").join("|") || "$"}|$)`, "i");
    const m = text.match(re);
    return m ? m[1].trim() : "";
  };
  return {
    heard: grab("HEARD", ["SAY", "NEXT", "TONE", "FACTS"]),
    say: grab("SAY", ["NEXT", "TONE", "FACTS"]),
    next: grab("NEXT", ["TONE", "FACTS"]),
    tone: grab("TONE", ["FACTS"]),
    facts: grab("FACTS", []),
  };
}
