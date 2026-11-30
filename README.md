# trading

- [`call-coach/`](call-coach/) — live objection coach for real estate prospecting calls (runs alongside your batch dialer on iPad/iPhone/desktop).
- [`open-house/`](open-house/) — online open house: agent greets visitors at the door, sign-in sheet, AI-written room-by-room voice-over synced to the walkthrough video, thank-you/schedule/offer videos, offer form with document uploads, and a social share kit.
- **AgentMatch** (`src/`, `scripts/`, `test/`, documented below) — free MLS network that emails buyer agents about matching homes, plus AgentMatch Pro for full match emails, home values and for-sale-by-owner matches.

# AgentMatch

Two connected platforms that match real estate buyers to homes and email agents the moment a match is found.

| | **1. AgentMatch Global Network** (free for agents) | **2. AgentMatch Pro** (paid, for companies or individual agents) |
|---|---|---|
| What it does | Pulls every agent, listing and buyer search from every connected MLS and matches them, across MLSs and countries | Gives the account's agents the paid emails on the network; for companies, also matches their own agents with each other privately |
| Who gets emailed | **Every buyer's agent** whose saved buyer search matches a home: a "potential match" email with the listing agent's contact details and what the buyer is looking for | Agents on the account also get the full breakdown and **estimated home value**, emails when **their listings** match a buyer, and **for sale by owner** matches with the **seller's contact details** |
| How they connect | Gives each Pro account an API key | Links its agents to the network with that key |
| Runs at | `http://localhost:4000` | `http://localhost:4001` |

## Who gets which email

A match happens when a home clears a buyer search's minimum score (default 75). That is checked the moment either side is created or changed: from an MLS sync, an MLS webhook, a Pro account, a for-sale-by-owner submission, or the dashboard.

| Email | Free | Pro |
|---|---|---|
| **To the buyer's agent: potential match.** The home, a score out of 100 with a 1–5 star rating, what the buyer is looking for, which criteria matched and which didn't, and the **listing agent's name, brokerage, email and phone** | ✔ | ✔ |
| …plus the side-by-side table (what the buyer wants vs. what the home has, with reasons such as "4.8% over budget"), and the **estimated value** of the home | | ✔ |
| **To the listing agent: your listing matched a buyer.** The buyer's agent's contact details, what their buyer wants, how the home compares, and its estimated value | | ✔ |
| **For sale by owner match.** A home the owner is selling directly matched the agent's buyer: the **seller's name, email and phone**, the estimated value, and the full breakdown | | ✔ |

Other rules:

- **Searches stay private:** the buyer search's name is never sent to the listing agent, because agents often put their client's name in it.
- **One email per match:** each match is emailed once. Failed sends are retried, and every email has a one-click unsubscribe link.
- **FSBO matches wait for an upgrade:** for-sale-by-owner matches for free agents are held back, not dropped. When the agent upgrades to Pro, they're sent.

### For sale by owner (FSBO)

Owners selling without an agent submit their home on the public page `/sell.html`.

- **Consent:** they must agree that their contact details are shared with buyer's agents.
- **What the owner sees:** right away, an estimated value and how many buyer searches already match.
- **FSBO feeds:** homes from a licensed FSBO data provider can be imported under **For sale by owner** in the dashboard, or with `POST /api/fsbo/import`.
- **Matching:** FSBO homes are matched against every buyer search like any listing. Only Pro buyer's agents receive them.

### Estimated home value

The value comes from comparable homes within about 4 km (or in the same city), each weighted by distance, size, bedrooms and home type. Prices are converted to the home's currency. The result is an estimate, a low–high range, a confidence level, and how the asking price compares to the estimate.

**Limitation:** the comparables are homes on the network, mostly asking prices rather than sold prices. For production, feed in sold-price data or a licensed valuation provider (`src/core/valuation.js`).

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

## Who counts as Pro

On the Global Network (`REQUIRE_SUBSCRIPTION=true`, the default), an agent gets the Pro emails when they're covered by a plan:

- bought for **one agent**,
- bought for an **office** on an MLS (`"<sourceId>:<officeKey>"`), or
- through an **AgentMatch Pro account**, which covers every agent the company or individual adds to it. Creating the account's API key sets this up.

The same agent is often registered on several MLSs. A plan on any of their profiles (matched by email) covers all of them. Plans are managed under **Plans & Pro accounts** or with `POST /api/subscriptions`; point your billing provider's webhook (Stripe, for example) at that endpoint. Set `REQUIRE_SUBSCRIPTION=false` to give everyone the Pro emails.

## Quick start (Node 22.13+, no dependencies)

```bash
npm run demo          # 4 mock MLSs + both apps + FSBO homes, preloaded
npm run demo:new-listing   # in a second terminal: watch a new listing match and email live
npm test              # 44 tests: scoring, valuation, OData parsing, engine, end-to-end over HTTP
```

The demo starts four mock RESO MLSs:

- Long Island, NY (USD, sq ft)
- London (GBP, m²)
- Toronto (CAD)
- Costa del Sol, Spain (EUR)

Some buyers are searching in another country, so you'll see cross-border matches. The demo also includes:

- **Plans:** one office per MLS is on Pro; every other agent is on the free tier.
- **AgentMatch Pro:** Harbor Light Real Estate runs it, linked to the network.
- **FSBO homes:** 16 for-sale-by-owner homes.

Emails are written to `data/demo-outbox/` and appear in each app's **Emails** tab. All contact details in the demo are fictional (`.example` domains and 555 phone numbers).

Running the apps on their own:

```bash
npm run start:global      # PORT=4000 DB_FILE=data/global.db
npm run start:pro         # PORT=4001 DB_FILE=data/pro.db COMPANY_NAME="Your Realty"
npm run start:mock-mls    # optional local test MLSs on 4101-4104
```

## Configuration

| Variable | Default | |
|---|---|---|
| `PORT`, `DB_FILE`, `PUBLIC_URL` | 4000/4001, `data/*.db`, `http://localhost:PORT` | `PUBLIC_URL` is used to build unsubscribe links |
| `UPGRADE_URL` | `PUBLIC_URL/pro.html` | Where the "get AgentMatch Pro" button in free emails points |
| `ADMIN_TOKEN` | *(none)* | When set, the dashboard and `/api/*` require `Authorization: Bearer <token>`. **Set it in production.** |
| `REQUIRE_SUBSCRIPTION` | `true` (global) | Set `false` to give every agent the Pro emails |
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
  MLS A ─┐                                             ┌─► buyer's agent: free potential match, or Pro version
  MLS B ─┼─► Global Network ─► match engine ───────────┼─► listing agent (Pro)
  MLS C ─┘        ▲     ▲                              └─► buyer's agent: FSBO match + seller info (Pro)
                  │     └── owners: /sell.html, FSBO feeds
                  │ /api/federation/push (API key = "these agents are Pro")
  MLS ─► AgentMatch Pro ─► match engine (company's own agents only) ─► emails
```

**Linking makes agents Pro.** A Pro account pushes its agents (and their listings and buyer searches, only what changed) to the network with its API key. That marks those agents as Pro everywhere on the network.

**Matching inside a company.** For company accounts, AgentMatch Pro also matches the company's agents with each other and sends those emails itself.

**No duplicate emails.**
- The network skips matches where both agents belong to the same Pro account, because the Pro app already handled them.
- It also skips pushed listings and searches from an MLS the network already reads directly.

**Network matches tab.** In AgentMatch Pro, this tab shows every network match involving the account's agents, with the full detail: home value, and seller info for FSBO.

## Code map

```
src/core/matching.js        scoring: gates, weights, partial credit, ratings
src/core/engine.js          ingest → match → notify; who's on Pro; company-only matching
src/core/valuation.js       estimated home value from comparable homes
src/core/store.js, db.js    SQLite (node:sqlite) storage
src/core/email/             email templates (free / Pro / listing agent / FSBO), notifier, delivery transports
src/core/mls/reso.js        RESO Web API client + field mapping
src/core/mls/odata.js       OData $filter parser (saved-search translation, mock MLS)
src/core/mls/sync.js        incremental MLS sync
src/core/api.js             HTTP API shared by both apps
src/apps/global/            Global Network server (plans, Pro account keys, FSBO intake, federation API)
src/apps/pro/               AgentMatch Pro server (agents, MLS directory, link to the network)
src/ui/                     dashboard (adapts to whichever app serves it), sell.html (FSBO form), pro.html (plans)
src/mock-mls/               mock RESO MLS servers + demo data
```

## Before going live

- **MLS data licenses.** Each MLS has to license its agent roster, listings and saved searches to you, usually as a vendor or IDX/VOW agreement. Most MLSs treat saved searches and agent contact data as confidential and limit how they can be used, especially across MLSs. Get each MLS's written approval for this use. Don't scrape.
- **Email law.** The free tier emails agents who never signed up. Unsubscribe links and `List-Unsubscribe` headers are included, but you still need a lawful basis to email them: CAN-SPAM (US), CASL (Canada, which requires consent first), and GDPR/PECR (UK/EU). In consent-first countries, send an opt-in invitation first, or have the MLS opt its members in.
- **Seller information.** MLSs don't share homeowners' contact details, so seller info comes only from for-sale-by-owner homes, where the owner agreed to share it. Keep that consent record, honor removal requests, and only import FSBO feeds whose owners agreed to be contacted. Some places restrict sharing personal data across borders (GDPR), and some restrict contacting owners at all.
- **Scale.** SQLite with a country prefilter handles a few hundred thousand listings and searches. For worldwide volume, move storage to Postgres + PostGIS, run matching in a job queue, and send email through a provider with bounce and complaint webhooks.
- **Duplicate listings.** The same home can appear on two overlapping MLSs. Merging duplicates (address + geo + price) is not implemented yet.
