# AgentMatch

Two connected platforms that match real estate buyer searches to listings and email both agents the moment a match is found.

| | **AgentMatch Global Network** | **AgentMatch Brokerage Edition** (sister platform) |
|---|---|---|
| Who it's for | Every MLS, worldwide | One real estate company |
| Data | Every agent, listing and buyer saved search from every connected MLS | The company's agents (found on its MLS by office ID or one by one), plus their listings and searches |
| Who gets matched | Any buyer's agent ↔ any listing agent, across MLSs and countries | Only the company's own agents with each other |
| Link to the other app | Gives each brokerage an API key | Optional "share with the global network" switch, so the company's agents are *also* matched worldwide |
| Runs at | `http://localhost:4000` | `http://localhost:4001` |

## What happens on a match

1. A listing or a buyer search is created or changed: from an MLS sync, an MLS webhook, a brokerage, or the dashboard.
2. It's scored against every buyer search (or listing) in scope right away, in the same request.
3. Every match that clears the search's minimum score (default 75) sends **two emails right away**:
   - **To the buyer's agent:** the home, a **score out of 100 with a 1–5 star rating**, a table of **what matched, what partly matched and what didn't** (with reasons such as "4.8% over budget" or "1 bedroom short"), and the **listing agent's contact details** (name, brokerage, email, phone, MLS).
   - **To the listing agent:** "your home matched a potential buyer", with the **buyer's agent's contact details**, what the buyer is looking for, and how the home compares. The buyer search's name is never sent to the listing agent, because agents often put their client's name in it.
4. Each match is emailed only once. Failed sends are retried, and each email has a one-click unsubscribe link.

### How the score works

Two things have to match before a home counts at all: **location** (country, state, county, city, postal code or a radius around a point) and **status** (Active or Coming Soon by default). After that, each criterion the buyer set adds to the score by weight:

| Criterion | Weight | Partial credit for a near miss |
|---|---|---|
| Location | 20 | (must match) |
| Price | 25 | up to 10% over budget / 15% under the minimum |
| Property type | 15 | — |
| Bedrooms | 10 | one short = half credit |
| Bathrooms | 8 | half or one bath short |
| Living area | 8 | up to 15% smaller / 25% larger |
| Must-have features | 6 | share of features present |
| Year built | 4 | up to 5 years older |
| Lot size | 4 | up to 20% smaller |

Ratings: 90+ Excellent ★★★★★ · 80+ Strong ★★★★ · 70+ Good ★★★ · 60+ Fair ★★ · below that Weak ★. Nice-to-have features never lower the score; they show up as a bonus. If a listing is missing a field, that criterion shows as "not listed" with half credit, not as a miss.

To compare homes across countries:
- **Prices** are converted between currencies. For example, a London buyer's £500k budget is checked against a €600k Marbella villa.
- **Areas** are compared in either sq ft or m², whichever each side uses.

## Business model: who the service runs for

On the Global Network (`REQUIRE_SUBSCRIPTION=true`, the default), a match is processed when **the buyer's agent or the listing agent is covered by a plan**. When either side is covered, both agents get the email. A plan can cover:

- one agent,
- an office or brokerage on an MLS (`"<sourceId>:<officeKey>"`), or
- everyone in a company that runs the **Brokerage Edition**. Linking a Brokerage Edition install creates this automatically.

The same agent is often registered on several MLSs. A plan on any of their profiles (matched by email) covers all of them. Plans are managed under **Plans & brokerages** or with `POST /api/subscriptions`; point your billing provider's webhook (Stripe, for example) at that endpoint. The Brokerage Edition has no per-agent plans: the company's license covers everyone on its roster.

## Quick start (Node 22.13+, no dependencies)

```bash
npm run demo          # 4 mock MLSs + both apps, preloaded
npm run demo:new-listing   # in a second terminal: watch a new listing match and email live
npm test              # 36 tests: scoring, OData parsing, engine, end-to-end over HTTP
```

The demo starts four mock RESO MLSs:

- Long Island, NY (USD, sq ft)
- London (GBP, m²)
- Toronto (CAD)
- Costa del Sol, Spain (EUR)

Some buyers are searching in another country, so you'll see cross-border matches. The demo also runs **Harbor Light Real Estate** on the Brokerage Edition, linked to the network. Emails are written to `data/demo-outbox/` and appear in each app's **Emails** tab. All contact details in the demo are fictional (`.example` domains and 555 phone numbers).

Running the apps on their own:

```bash
npm run start:global      # PORT=4000 DB_FILE=data/global.db
npm run start:brokerage   # PORT=4001 DB_FILE=data/brokerage.db COMPANY_NAME="Your Realty"
npm run start:mock-mls    # optional local test MLSs on 4101-4104
```

## Configuration

| Variable | Default | |
|---|---|---|
| `PORT`, `DB_FILE`, `PUBLIC_URL` | 4000/4001, `data/*.db`, `http://localhost:PORT` | `PUBLIC_URL` is used to build unsubscribe links |
| `ADMIN_TOKEN` | *(none)* | When set, the dashboard and `/api/*` require `Authorization: Bearer <token>`. **Set it in production.** |
| `REQUIRE_SUBSCRIPTION` | `true` (global) | Set `false` to match every agent |
| `SYNC_INTERVAL_SECONDS` | 60 | How often to poll each MLS for changes (webhooks are instant) |
| `EMAIL_TRANSPORT` | `console` | `sendgrid` (`SENDGRID_API_KEY`), `postmark` (`POSTMARK_TOKEN`), `resend` (`RESEND_API_KEY`), `smtp` (`SMTP_URL`, needs `npm i nodemailer`), `file` (`EMAIL_OUTBOX_DIR`) |
| `EMAIL_FROM` | `AgentMatch <matches@agentmatch.local>` | Use a domain with SPF/DKIM/DMARC set up |
| `FX_RATES` | built-in approximations | JSON of rates to USD, e.g. `{"EUR":1.09}`. Feed live rates in production |

## Connecting a real MLS

Add the MLS under **MLS connections**. You need its RESO Web API root URL (`…/odata`) and either a bearer token or OAuth2 client credentials. The connector reads three RESO resources:

- **`Member`**: every registered agent, with name, email, phone and office.
- **`Property`**: listings, mapped from RESO Data Dictionary fields (`ListPrice`, `BedroomsTotal`, `LivingArea` + `LivingAreaUnits`, `PoolPrivateYN`, …).
- **`SavedSearch`**: buyer searches. OData queries in `SearchQuery` are translated into criteria (`City`, `PostalCode`, `ListPrice`, `BedroomsTotal`, `PropertySubType`, `…YN` features, `Country` for cross-border searches, and more). Clauses the translator doesn't know are skipped and listed. A search that can't be read at all is saved inactive with its error showing in the dashboard. `SearchQueryType: "AgentMatch"` takes criteria as JSON.

Sync is incremental, keyed on `ModificationTimestamp`. For instant matching, have the MLS (or its vendor) call `POST /api/sources/:id/webhook`, which is shown on the connections page. The webhook works two ways:

- **Ping:** an empty body starts an incremental pull. No secret is needed.
- **Push:** a body of `{ "resource": "Property", "records": [...] }` is ingested directly. This requires the connection's webhook secret in the `x-webhook-secret` header.

MLSs outside North America often aren't on RESO. To connect one, write a connector with the same `members` / `properties` / `savedSearches` async generators in `src/core/mls/reso.js` that yields records in RESO shape. The rest of the system doesn't change.

## How the two apps work together

```
  MLS A ─┐                                     ┌─► email buyer's agent
  MLS B ─┼─► Global Network ─► match engine ───┤
  MLS C ─┘        ▲                            └─► email listing agent
                  │ /api/federation/push (API key)
  Company MLS ─► Brokerage Edition ─► match engine (company agents only) ─► emails
```

**Matching inside the company.** The Brokerage Edition matches the company's agents with each other and sends those emails itself.

**Sharing with the network.** When sharing is on, it pushes only what changed (agents, then listings, then searches). The Global Network then matches the company's agents against everyone else.

**No duplicate emails.** The network skips matches where both sides come from the same company, because the Brokerage Edition already handled them. It also skips pushed listings and searches from an MLS the network already reads directly. On the Brokerage Edition, **Network matches** shows the cross-company matches the network found for the company's agents.

## Code map

```
src/core/matching.js        scoring: gates, weights, partial credit, ratings
src/core/engine.js          ingest → match → notify; who's covered by a plan; company-only matching
src/core/store.js, db.js    SQLite (node:sqlite) storage
src/core/email/             email templates, notifier (outbox + retry), delivery transports
src/core/mls/reso.js        RESO Web API client + field mapping
src/core/mls/odata.js       OData $filter parser (saved-search translation, mock MLS)
src/core/mls/sync.js        incremental MLS sync
src/core/api.js             HTTP API shared by both apps
src/apps/global/            Global Network server (plans, brokerage API keys, federation API)
src/apps/brokerage/         Brokerage Edition server (roster, MLS directory, link to the network)
src/ui/                     dashboard (one page that adapts to whichever app serves it)
src/mock-mls/               mock RESO MLS servers + demo data
```

## Before going live

- **MLS data licenses.** Each MLS has to license its agent roster, listings and saved searches to you, usually as a vendor or IDX/VOW agreement. Most MLSs treat saved searches and agent contact data as confidential and limit how they can be used, especially across MLSs. Get each MLS's written approval for this use. Don't scrape.
- **Email law.** Match emails go to agents who may never have signed up. Unsubscribe links and `List-Unsubscribe` headers are included, but you still need a lawful basis to email them: CAN-SPAM (US), CASL (Canada, which requires consent first), and GDPR/PECR (UK/EU). The safest launch is to email only agents covered by a plan (or whose MLS opted them in), and to send everyone else an invitation first.
- **Scale.** SQLite with a country prefilter handles a few hundred thousand listings and searches. For worldwide volume, move storage to Postgres + PostGIS, run matching in a job queue, and send email through a provider with bounce and complaint webhooks.
- **Duplicate listings.** The same home can appear on two overlapping MLSs. Merging duplicates (address + geo + price) is not implemented yet.
