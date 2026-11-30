// End-to-end API flow against a real server on a random port with a temp data dir.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oh-test-"));
process.env.DATA_DIR = dir;
process.env.NODE_ENV = "test";
delete process.env.ANTHROPIC_API_KEY;
const { server, db } = await import("../server.js");
let base, cookie = "";

before(async () => {
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); db.flush(); fs.rmSync(dir, { recursive: true, force: true }); });

async function call(method, p, body, extra = {}) {
  const headers = { "X-Requested-With": "openhouse", cookie, ...extra.headers };
  let payload = body;
  if (body !== undefined && !(body instanceof Uint8Array)) { headers["Content-Type"] = "application/json"; payload = JSON.stringify(body); }
  const res = await fetch(base + p, { method, headers, body: payload });
  const sc = res.headers.get("set-cookie");
  if (sc) cookie = sc.split(";")[0];
  const ct = res.headers.get("content-type") || "";
  return { status: res.status, data: ct.includes("json") ? await res.json() : await res.text(), headers: res.headers };
}

test("full open house flow", async () => {
  // first user becomes admin
  let r = await call("POST", "/api/signup", { email: "agent@example.com", password: "password123", name: "Pat Agent" });
  assert.equal(r.status, 200);
  assert.equal(r.data.user.role, "admin");
  assert.equal(r.data.user.passHash, undefined);

  // second signup is closed without a code
  const saved = cookie; cookie = "";
  r = await call("POST", "/api/signup", { email: "x@example.com", password: "password123" });
  assert.equal(r.status, 403);
  cookie = saved;

  r = await call("PUT", "/api/me", { phone: "631-555-0000", company: "Acme Realty", email: "offers@example.com" });
  assert.equal(r.data.user.contactEmail, "offers@example.com");

  // listing
  r = await call("POST", "/api/listings", { address: "12 Oak Lane, Huntington NY", mls: "3550001" });
  const id = r.data.listing.id;
  const slug = r.data.listing.slug;
  assert.match(slug, /^12-oak-lane/);

  // upload a "video" (bytes don't matter to the server) + range request
  const bytes = new Uint8Array(1000).map((_, i) => i % 256);
  r = await call("PUT", "/api/upload?kind=video", bytes, { headers: { "Content-Type": "video/mp4" } });
  assert.equal(r.status, 200);
  const videoUrl = r.data.url;
  const rr = await fetch(base + videoUrl, { headers: { Range: "bytes=10-19" } });
  assert.equal(rr.status, 206);
  assert.equal((await rr.arrayBuffer()).byteLength, 10);

  // bad media type rejected
  r = await call("PUT", "/api/upload?kind=image", bytes, { headers: { "Content-Type": "text/html" } });
  assert.equal(r.status, 415);

  // unpublished listing is hidden from the public
  const anon = await fetch(`${base}/api/public/listings/${slug}`);
  assert.equal(anon.status, 404);

  r = await call("PUT", `/api/listings/${id}`, {
    video: videoUrl, duration: 30, price: "799000", status: "published",
    segments: [{ id: "a", room: "Front", start: 0, end: 10, details: ["New roof 2021"], script: "Welcome!" }, { id: "b", room: "Kitchen", start: 10, end: 30, details: [], script: "Here's the kitchen." }],
  });
  assert.equal(r.data.listing.status, "published");
  assert.equal(r.data.listing.segments.length, 2);

  // AI endpoints explain that a key is needed
  r = await call("POST", `/api/listings/${id}/scripts`, {});
  assert.equal(r.status, 503);

  // public page has social tags
  const page = await (await fetch(`${base}/h/${slug}`)).text();
  assert.match(page, /og:title" content="Virtual Open House · 12 Oak Lane/);

  // visitor registers (no cookie)
  const visitorCookie = cookie; cookie = "";
  r = await call("POST", `/api/public/listings/${slug}/register`, { firstName: "Sam", lastName: "Lee", email: "sam@example.com", phone: "5551112222", hasAgent: false });
  assert.equal(r.status, 200);
  const { leadId, token } = r.data;
  r = await call("POST", `/api/public/leads/${leadId}/event`, { token, type: "finished" });
  assert.equal(r.status, 200);

  // public listing exposes agent contact but no private fields
  r = await call("GET", `/api/public/listings/${slug}`);
  assert.equal(r.data.listing.agent.email, "offers@example.com");
  assert.equal(r.data.listing.agent.passHash, undefined);
  assert.equal(r.data.listing.agentId, undefined);

  // offer + document upload
  r = await call("POST", `/api/public/listings/${slug}/offers`, {
    buyers: ["Sam Lee"], address: "9 Pine Rd", email: "sam@example.com", phone: "5551112222",
    offerPrice: "780000", totalDown: "156000", depositOnContract: "39000",
    contingencies: { inspection: true, sellerConcession: true, sellerConcessionPct: 2 },
    leadId, leadToken: token,
  });
  assert.equal(r.status, 200);
  const { offerId, uploadToken } = r.data;
  r = await call("PUT", `/api/public/offers/${offerId}/files?token=${uploadToken}&kind=funds&name=bank.pdf`, bytes, { headers: { "Content-Type": "application/pdf" } });
  assert.equal(r.status, 200);
  r = await call("PUT", `/api/public/offers/${offerId}/files?token=wrong&kind=funds&name=bank.pdf`, bytes, { headers: { "Content-Type": "application/pdf" } });
  assert.equal(r.status, 404);
  r = await call("POST", `/api/public/offers/${offerId}/submit`, { token: uploadToken });
  assert.equal(r.status, 200);

  // documents are private
  const fileId = (await call("GET", "/api/offers")).status; // anonymous
  assert.equal(fileId, 401);

  // agent sees lead and offer
  cookie = visitorCookie;
  r = await call("GET", "/api/leads");
  assert.equal(r.data.leads.length, 1);
  assert.equal(r.data.leads[0].furthest, "offer_sent");
  assert.equal(r.data.leads[0].token, undefined);
  r = await call("GET", "/api/offers");
  assert.equal(r.data.offers.length, 1);
  const offer = r.data.offers[0];
  assert.equal(offer.dueAtClosing, 117000);
  assert.equal(offer.uploadToken, undefined);
  const doc = await fetch(`${base}/api/offers/${offer.id}/files/${offer.files[0].id}`, { headers: { cookie } });
  assert.equal(doc.status, 200);
  assert.match(doc.headers.get("content-disposition"), /bank\.pdf/);

  r = await call("GET", "/api/leads.csv");
  assert.match(r.data, /Sam/);

  // mutating without the custom header is refused (CSRF guard)
  const noHdr = await fetch(`${base}/api/listings/${id}`, { method: "DELETE", headers: { cookie } });
  assert.equal(noHdr.status, 403);
});
