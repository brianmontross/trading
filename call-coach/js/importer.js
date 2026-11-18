// Turns your own documents (txt / md / csv / json / docx text) into
// objections and scripts the coach can use. Pure functions + a small
// browser-only helper for .docx at the bottom.

import { contentTokens } from "./matcher.js";

const OBJ_LABEL = /^\s*(?:[-*•]\s*)?(?:\d+[.)]\s*)?(objection|obj|o|q|question|seller|homeowner|prospect|lead|client|they say|they said|if they say|customer|owner)\s*[:\-–—]\s*/i;
const RESP_LABEL = /^\s*(?:[-*•]\s*)?(response|resp|rebuttal|r|a|answer|agent|me|you|you say|say|reply|realtor|script)\s*[:\-–—]\s*/i;
const HEADING = /^\s*#{1,6}\s+(.+)$/;
const QUOTED_OBJ = /^\s*(?:[-*•]\s*)?(?:\d+[.)]\s*)?["“](.{4,140})["”]\s*\??\s*$/;

let counter = 0;
const uid = (p) => `${p}-${Date.now().toString(36)}-${(counter++).toString(36)}`;

/** Auto-generate trigger phrases from an objection's wording. */
export function makeTriggers(objectionText) {
  const clean = objectionText.replace(/^["“']|["”']$/g, "").replace(/[?.!]+$/, "").trim();
  const triggers = new Set();
  if (clean.length && clean.split(/\s+/).length <= 10) triggers.add(clean.toLowerCase());
  // split long objections into clauses
  for (const clause of clean.split(/[,;.!?]| but | and /i)) {
    const c = clause.trim();
    if (c.split(/\s+/).length >= 2 && contentTokens(c).length >= 1) triggers.add(c.toLowerCase());
  }
  // key content words as a 2–4 word bag (matched in any order)
  const kw = contentTokens(clean).slice(0, 4);
  if (kw.length >= 2) triggers.add(kw.join(" "));
  return [...triggers].slice(0, 6);
}

function newObjection(title, source) {
  return { id: uid("my"), category: "mine", title: title.trim(), triggers: makeTriggers(title), responses: [], source, custom: true };
}

/**
 * Parse free text (txt/md/docx-extracted) into objections + scripts.
 * Recognised formats (mix freely):
 *   Objection: ...            /  Q: ...  /  Seller: ...  /  "quoted objection"
 *   Response: ...             /  A: ...  /  Me: ...       (multiple allowed)
 *   ## Heading  followed by paragraphs  (heading with "objection"/"rebuttal" context or a quoted heading becomes an objection)
 * Anything that isn't objection/response pairs is kept as a script.
 */
export function parseText(text, source = "imported") {
  const lines = String(text || "").replace(/\r/g, "").split("\n");
  const objections = [];
  const scriptSteps = [];
  let current = null;
  let lastWas = null; // "obj" | "resp"

  const pushCurrent = () => {
    if (current && current.responses.length) objections.push(current);
    else if (current) scriptSteps.push(current.title); // objection with no answer — keep as text
    current = null;
  };

  for (let raw of lines) {
    const line = raw.trim();
    if (!line) { lastWas = lastWas === "resp" ? "gap" : lastWas; continue; }

    let m;
    if ((m = line.match(OBJ_LABEL)) && line.slice(m[0].length).trim()) {
      pushCurrent();
      current = newObjection(line.slice(m[0].length), source);
      lastWas = "obj";
      continue;
    }
    if ((m = line.match(RESP_LABEL)) && line.slice(m[0].length).trim()) {
      if (!current) current = newObjection("(untitled objection)", source);
      current.responses.push(line.slice(m[0].length).trim());
      lastWas = "resp";
      continue;
    }
    if ((m = line.match(HEADING)) || (m = line.match(QUOTED_OBJ))) {
      const title = m[1].trim();
      const isSection = /^(intro|introduction|opening|opener|close|closing|script|notes?|step|part|section|voicemail|objections?|rebuttals?)\b/i.test(title);
      const looksLikeObjection = !isSection && (QUOTED_OBJ.test(line) || /["“”?]/.test(title) || /\b(i|i'm|im|we|we're|my|our|you)\b/i.test(title));
      pushCurrent();
      if (looksLikeObjection) { current = newObjection(title.replace(/^["“]|["”]$/g, ""), source); lastWas = "obj"; }
      else { scriptSteps.push(`— ${title} —`); lastWas = null; }
      continue;
    }
    // continuation line
    if (current && lastWas === "resp") {
      current.responses[current.responses.length - 1] += " " + line;
    } else if (current && lastWas === "obj" && !current.responses.length) {
      // first plain paragraph after an objection heading = its response
      current.responses.push(line);
      lastWas = "resp";
    } else if (current && lastWas === "gap") {
      current.responses.push(line); // another paragraph = alternate response
      lastWas = "resp";
    } else {
      pushCurrent();
      scriptSteps.push(line);
      lastWas = null;
    }
  }
  pushCurrent();

  const scripts = [];
  const meaningful = scriptSteps.filter((s) => s.replace(/[—\s-]/g, "").length > 0);
  if (meaningful.length >= 2) {
    scripts.push({ id: uid("script"), title: source.replace(/\.[a-z0-9]+$/i, ""), steps: meaningful, custom: true, source });
  }
  return { objections, scripts };
}

/** Minimal RFC-4180 CSV parser (handles quotes, commas and newlines in fields). */
export function parseCSVRows(text) {
  const rows = [];
  let row = [], field = "", q = false;
  const s = String(text || "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

/** CSV with a header row. Columns recognised: objection/title, response(s)/rebuttal, category, triggers/keywords. */
export function parseCSV(text, source = "imported.csv") {
  const rows = parseCSVRows(text);
  if (!rows.length) return { objections: [], scripts: [] };
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const col = (...names) => header.findIndex((h) => names.some((n) => h.includes(n)));
  let oi = col("objection", "title", "they say", "question", "seller");
  let ri = col("response", "rebuttal", "answer", "reply", "script", "say");
  const ci = col("category", "type");
  const ti = col("trigger", "keyword");
  let body = rows.slice(1);
  if (oi < 0 || ri < 0) { oi = 0; ri = 1; body = rows; } // no header: assume col1=objection, col2=response
  const objections = [];
  for (const r of body) {
    const title = (r[oi] || "").trim();
    if (!title) continue;
    const responses = r
      .filter((_, i) => i === ri || (i > ri && header[i] && /response|rebuttal|answer|alt/.test(header[i])))
      .flatMap((v) => String(v).split(/\n\s*\n|\s\|\s/))
      .map((v) => v.trim())
      .filter(Boolean);
    if (!responses.length) continue;
    const o = newObjection(title, source);
    o.responses = responses;
    if (ci >= 0 && r[ci]) o.categoryLabel = r[ci].trim();
    if (ti >= 0 && r[ti]) o.triggers = [...new Set([...r[ti].split(/[;|,]/).map((t) => t.trim().toLowerCase()).filter(Boolean), ...o.triggers])];
    objections.push(o);
  }
  return { objections, scripts: [] };
}

/** JSON: our export format, the collector's format, or a plain array of objections. */
export function parseJSON(text, source = "imported.json") {
  const data = JSON.parse(text);
  const out = { objections: [], scripts: [] };
  const addObj = (o) => {
    const title = o.title || o.objection || o.question || o.q;
    let responses = o.responses || o.rebuttals || o.response || o.rebuttal || o.answer || o.a;
    if (!title || !responses) return;
    if (!Array.isArray(responses)) responses = [responses];
    out.objections.push({
      id: o.id && String(o.id).startsWith("my-") ? o.id : uid("my"),
      category: "mine",
      categoryLabel: o.category && o.category !== "mine" ? o.category : o.categoryLabel,
      title: String(title),
      triggers: Array.isArray(o.triggers) && o.triggers.length ? o.triggers : makeTriggers(String(title)),
      responses: responses.map(String),
      tip: o.tip,
      source: o.source || source,
      custom: true,
    });
  };
  if (Array.isArray(data)) data.forEach(addObj);
  else {
    (data.objections || []).forEach(addObj);
    for (const s of data.scripts || []) {
      if (s && s.title && Array.isArray(s.steps)) out.scripts.push({ id: uid("script"), title: s.title, steps: s.steps.map(String), custom: true, source: s.source || source });
    }
    // documents produced by tools/collect_scripts.py
    for (const d of data.documents || []) {
      const r = parseText(d.text || "", d.name || source);
      out.objections.push(...r.objections);
      out.scripts.push(...r.scripts);
    }
  }
  return out;
}

/** Dispatch by file extension. `text` is the file's text content. */
export function parseFile(name, text) {
  const ext = (name.split(".").pop() || "").toLowerCase();
  if (ext === "json") return parseJSON(text, name);
  if (ext === "csv" || ext === "tsv") return parseCSV(ext === "tsv" ? text.replace(/\t/g, ",") : text, name);
  return parseText(text, name);
}

/** Browser only: read a File object (handles .docx via mammoth from CDN). */
export async function readFileInBrowser(file) {
  const ext = (file.name.split(".").pop() || "").toLowerCase();
  if (ext === "docx") {
    if (!window.mammoth) {
      await new Promise((res, rej) => {
        const s = document.createElement("script");
        s.src = "https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js";
        s.onload = res; s.onerror = () => rej(new Error("Couldn't load the .docx reader (are you offline?)"));
        document.head.appendChild(s);
      });
    }
    const { value } = await window.mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
    return parseText(value, file.name);
  }
  if (ext === "pdf" || ext === "doc" || ext === "pages") {
    throw new Error(`${file.name}: .${ext} files can't be read in the browser — run tools/collect_scripts.py on your computer, or save it as .docx/.txt.`);
  }
  return parseFile(file.name, await file.text());
}
