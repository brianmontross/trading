# Online Open House

A virtual open house you can post online. Visitors meet you at the front door, sign in like they would at a real open house, and you walk them through the home on video with your own voice. They can then call or text you, or send an offer with their pre-approval and proof of funds.

## What a visitor sees

1. **Front door.** A full-screen photo of you at the front door, with the address, price and an **🚪 Enter here** button.
2. **Sign-in sheet.** They enter first name, last name, email, phone, and whether they're working with an agent. If they answer yes, more fields open for the agent's name, company and phone.
3. **Your intro video.** "Hi, I'm Brian with … *(glance at the sign-in sheet)* … nice to meet you, —" and **"Nice to meet you, Sarah!"** pops up on screen at the moment you pause. Then "Let's begin."
4. **The walkthrough.** Your home video plays while your recorded voice-over plays for each room, so every line lands in the right spot. If you talk longer than the camera stays in a room, the video holds on that frame until you finish. The room name, on-screen facts for that room, captions, and room-by-room chapters are shown.
5. **Thank you.** You turn to the camera: "Thank you for coming to our open house," with **"Thank you for coming, Sarah!"** on screen.
6. **Schedule a walkthrough.** A separate video, with your cell number on screen and **Call** / **Text** buttons.
7. **Make an offer.** A separate video, with your email on screen and a **Make an offer** button. That button is also always at the bottom of the screen.
8. **Offer form.** It asks for:
   - Buyer names exactly as on the pre-approval, current address, email and phone
   - Financing type, lender and pre-approved amount
   - Offer price and total down payment, split into the deposit on contract and the balance at closing (calculated automatically)
   - Contingencies: inspection, appraisal, and seller concession *(max 3.5%)*
   - A checkbox for working with an agent, which opens fields for the agent's name, company, email and phone
   - An "anything else you'd like the agent to know" box
   - Uploads for the **pre-approval** and **proof of funds** *(12 months' worth of bank statements, showing the deposit)*

## What you (the agent) do

Sign in at `/admin`.

**My profile & videos** (one time): add your headshot, company, cell and email. Record the 4 short videos (intro, thank-you, schedule, offer) with your camera right in the browser, or upload them. Suggested lines are shown. For the intro and thank-you, press **⏱ Set name moment** at your pause so the visitor's name appears right there.

**For each listing:**

1. **Home details.** Enter the address and MLS #, and paste the MLS sheet if you have it. Then press **✨ Pull listing info & history**. The AI reads the MLS data, searches the public web (sale history, permits, schools, neighborhood), and organizes the features by room. Review what it found; you can remove or add items.
2. **Walkthrough video.** Upload it, and choose whether the video's own sound is muted, low or full.
3. **Rooms & script.** Press **✨ Detect rooms & write script**. The AI watches frames from your video, marks where each room starts, puts each fact and bit of history in the right room, and writes your voice-over. Each script is sized to how long the camera stays in that room (about 2.3 words per second), and a word counter turns amber or red if a script runs long. You can edit anything, move room start times (**⏱ Use current time**), add or remove rooms, or ask it to rewrite a room ("more upbeat", "mention the new roof").
4. **Record your voice-over.** A teleprompter: the video plays while your script lights up at a comfortable pace and you read it. Record the whole tour in one go, or redo single rooms, then preview it exactly as visitors will hear it.
5. **Door photo & publish.** Upload the photo of you at the door, go through the checklist, and publish.
6. **Share on social.** Upload a home photo and your photo. The app makes a wide image (Facebook, LinkedIn, X, texts) and a square one (Instagram), plus a caption and share buttons. The wide image also shows automatically when the link is pasted anywhere. Anyone who taps it lands at your front door.

**Visitors** lists every sign-in, how far each person got (met you, toured, finished, opened the offer form, sent an offer), and a CSV export. **Offers** shows every offer with downloadable documents, a status, and private notes. **Team** (admin only) lets you add agents; each agent sees only their own listings.

## Put it online

The app is one small Node.js server. It stores listings, videos and offers on disk, so it needs a host with a **persistent disk**.

**Render (easiest):** push this repo to GitHub, then on render.com choose **New → Blueprint** and pick the repo. It reads `render.yaml` at the repo root (Starter plan + 20 GB disk). In the Render dashboard, set:

- `ANTHROPIC_API_KEY`: your key from console.anthropic.com, needed for the AI features
- `PUBLIC_URL`: your web address, e.g. `https://openhouse.yourname.com`. Add a custom domain in Render.
- `SIGNUP_CODE` (optional): lets other agents create their own accounts

Open `https://your-app/admin`. The **first account created becomes the admin.**

**Any server with Docker** (DigitalOcean, Lightsail, a VPS):

```bash
cd open-house
docker build -t open-house .
docker run -d -p 80:3000 -v open-house-data:/data \
  -e ANTHROPIC_API_KEY=... -e PUBLIC_URL=https://openhouse.example.com open-house
```

Put HTTPS in front of it (Caddy, Cloudflare, or your host's load balancer). Browsers only allow camera and microphone recording over HTTPS (or on localhost).

**On your own computer:**

```bash
cd open-house
npm install
cp .env.example .env    # add your ANTHROPIC_API_KEY
npm start               # http://localhost:3000/admin
```

### Optional settings (`.env.example`)

| Setting | What it does |
|---|---|
| `RESEND_API_KEY` + `NOTIFY_FROM` | Emails you the moment someone signs in or sends an offer (resend.com). |
| `RESO_API_URL` + `RESO_TOKEN` | Pulls listing data straight from your MLS through its RESO Web API feed (Bridge, Trestle, Spark, MLS Grid…). Ask your MLS for API access. Without it, paste the MLS sheet. |
| `CLAUDE_MODEL` | AI model (default `claude-opus-5-5`). |
| `DATA_DIR` | Where data is stored (default `./data`). Back this folder up. |

## Good to know

- **Saying each visitor's name.** A pre-recorded video can't say every visitor's name in your voice. Instead you pause naturally, and their name pops up on screen at that exact moment ("Nice to meet you, Sarah!"). Voice cloning could be added later if you want the name spoken.
- **Check AI output.** The AI only uses facts from your MLS data, your notes and public sources, and the script rules follow Fair Housing (it describes the property, never who it's "perfect for"). Still, review every fact and script before publishing, since web sources can be outdated.
- **Video formats.** MP4 (H.264) plays everywhere. iPhone HEVC `.mov` files play on Apple devices, but Chrome may not be able to read them for room detection; use Safari or export as MP4. Voice-overs are recorded as MP4/AAC when the browser supports it, so they play on iPhones.
- **Privacy.** Pre-approval letters and bank statements are stored outside the public folder. Only the listing agent (and admins) can download them, after signing in.
- **Scale.** Data is kept in a JSON file plus files on disk. That's fine for one agent team, up to hundreds of listings and thousands of visitors. For a large brokerage, move it to a database and cloud storage (S3).

## Tests

```bash
npm test
```

These cover form validation (seller concession cap, deposit + closing = down payment, agent fields) and the full API flow: sign up, create a listing, upload media, publish, visitor sign-in, offer with document upload, private document download, CSV export, and CSRF protection.
