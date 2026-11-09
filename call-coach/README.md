# Call Coach — live objection handler for prospecting calls

Call Coach runs next to your batch dialer on an iPad, iPhone or computer. It listens to the call through the microphone and shows the best response in large text when a homeowner raises an objection. It also has a step-by-step script panel and a searchable objection library. Your own scripts and objections are added on top of the built-in ones.

```
┌────────────── iPad on a stand next to your dialer ─────────────┐
│ ● End call 3:12   [Expired Listing ▾]                ⧉  📚  ⚙  │
│ ┌ SAY THIS · AGENTS & LOYALTY ───────── 1/2 ┐ ┌ SCRIPT  3/7 ─┐ │
│ │ "I already have an agent"                │ │ What do you  │ │
│ │ Great — that's important to have. Are    │ │ think kept it│ │
│ │ you under a signed agreement, or more of │ │ from selling?│ │
│ │ a relationship?                          │ └──────────────┘ │
│ └──────────────────────────────────────────┘ ┌ TRANSCRIPT ──┐ │
│ ┌ AI COACH ────────────────────────────────┐ │ …            │ │
└────────────────────────────────────────────────────────────────┘
```

## What it does

- **Listens live** using the device's built-in speech recognition: Safari on iPhone/iPad, Chrome or Edge on a computer.
- **Shows responses in real time.** About 50 objection categories (brush-offs, timing, commission, Zillow, FSBO, expireds, cash offers, pre-foreclosure, probate, landlords, appointment setting), each with alternate answers. Tap ◀ ▶ to cycle through them and 📌 to pin one.
- **Scripts** for Expired, FSBO, Circle/Just Sold, Absentee, Pre-foreclosure and Follow-up. Imported scripts show up in the same menu, marked ★.
- **Imports your material.** Pick .txt, .md, .docx, .csv or .json files on the device, or paste text. On your computer, `tools/collect_scripts.py` scans your folders and gathers every script and objection file into one file you import.
- **Optional AI coach (Claude).** It reads the live transcript and suggests what to say next, based on your library. You need your own Anthropic API key.
- **Stays on top.** You can add it to your home screen as a full-screen app, use it in iPad Split View or Slide Over next to the dialer, or use the ⧉ pop-out on a desktop. The pop-out is an always-on-top mini window in Chrome and Edge.
- **Seller notes, filled in automatically.** As the homeowner talks, the notes panel records:
  - **Why they'd sell:** relocation, downsizing, retirement, divorce, inheritance, money pressure, closer to family, tired landlord, and more.
  - **Timeline**, **where they're moving**, and **wants and needs** for the next home.
  - **Family members** with names and ages, and **pets**.
  - **Money:** what they owe and what they want.
  - **Property** details, **personal** details, and **concerns**.
  - **Tone** and a **motivation score** from 0 to 10.
  - Tap ✕ to remove anything wrong, or add your own notes. Hold a finger on a note to see the exact words it came from.
- **Responses tied to their reason.** Under every objection response, a "Tie it to their why" line connects back to what they told you, for example: *"Linda, you told me you want to be closer to your grandkids in Raleigh next spring…"*. When they're going through something hard (death, divorce, health, money trouble), the wording turns gentle and drops the timeline pressure.
- **🎯 Close button** builds an appointment close from their reason, timeline and wants, and invites their spouse by name.
- **🗂 Past calls:** every call's notes and transcript are saved on the device. Tap **Use for callback** to load a homeowner's notes before you call them back, so the coach remembers them.
- **Call summary** when the call ends: the seller notes, the objections that came up and the full transcript, ready to copy into your CRM.
- **About tone:** it is judged from the *words* people use (hesitant, frustrated, urgent, emotional, open, skeptical), not from the sound of their voice. The phone's built-in speech recognition only provides text. With the AI coach on, Claude also reads tone and picks up details the built-in rules miss; those show up marked "AI".
- Keyboard shortcuts: `C` shows the close, `Space` starts or ends a call, `← →` cycle responses, `↑ ↓` move through the script, `P` pins the card, `/` opens search.

## How to set it up with your dialer

A phone can't let one app listen in on another app's phone call; iOS and Android block that. So Call Coach hears the call through the room:

| Your dialer runs on… | Setup |
|---|---|
| **Computer** (Mojo, PhoneBurner, Vulcan7, REDX, Kixie, etc.) | Play the call through the computer speakers, or a headset turned up a little. Put the iPad or iPhone running Call Coach next to it. *Or* run Call Coach in Chrome on the same computer and use ⧉ to pop it out on top of the dialer. |
| **Phone** | Put the call on speaker and run Call Coach on an iPad or a second phone nearby. |
| **iPad** | Use Split View: the dialer on one side, Call Coach (in Safari) on the other. Use speakerphone so the iPad mic picks up the homeowner. |

The transcript mixes both voices. Matching looks for things homeowners say, so your own lines rarely set it off. If it shows something irrelevant, pin the card you want or search for one.

## Run it

Microphone access requires a web address (https or localhost). Opening the file directly won't work. Pick one option:

1. **GitHub Pages (easiest, free).** In the repo go to Settings → Pages → deploy from branch, folder `/`. Then open `https://<you>.github.io/trading/call-coach/` on the iPad. In Safari, tap Share → **Add to Home Screen**.
2. **Your own computer:** `cd call-coach && python3 -m http.server 8000`, then open `http://localhost:8000`.
3. Any static host (Netlify, Vercel, Cloudflare Pages). It's plain HTML, CSS and JS with no build step.

The first time you tap **Start call**, allow microphone access.

## Bring in your own scripts and objections

**On the iPad or phone:** 📚 Library → **Choose files…** You can also paste text.

**From your computer** (finds scripts in Documents, Desktop, Downloads, OneDrive, Dropbox and iCloud Drive):

```bash
python3 call-coach/tools/collect_scripts.py              # writes my-scripts.json
python3 call-coach/tools/collect_scripts.py --dry-run    # just show what it found
python3 call-coach/tools/collect_scripts.py ~/Dropbox/RE  # specific folders
pip install pypdf                                         # optional: include PDFs
```

Then import `my-scripts.json` in Call Coach. AirDrop or email it to the iPad if that's where you make calls. Nothing is uploaded anywhere. To move your library between devices, use **Export my library**.

**Formats it understands:**

```
Objection: We want to wait until spring
Response: Spring is the busiest season — which is why planning now helps…
Response: (another way to say it)

Q: Why should we pick you?
A: …

## "We're going to rent it out"
That can work! Have you compared renting vs. selling?
```

- **CSV** needs header columns `Objection, Response, Category, Triggers`.
- **JSON** can be an array of `{ "title", "responses": [] }`.
- Anything that isn't an objection/response pair is kept as a script you can step through.

## AI coach (optional)

Go to ⚙ Settings → AI coach. Turn it on and paste an Anthropic API key from console.anthropic.com.

After each thing said on the call, the coach sends the last part of the transcript plus your library to Claude. A suggestion streams back in the format **Heard / Say / Next**.

- **Models:** Opus 5.5 gives the best answers. Haiku 5.5 is the fastest and cheapest. The library part of the prompt is cached, so repeat requests are cheaper.
- **Where the key lives:** only in this browser's storage, and it is sent only to Anthropic. Don't use the AI coach on a shared or public device.
- **SDK:** the official Anthropic JS SDK is bundled in `js/vendor/`.

## Compliance — please read

- **Call-recording and consent laws vary by state.** In two-party-consent states, tell the homeowner if anything is being transcribed. Speech recognition is processed by Apple's or Google's speech service.
- **Personal details** (family, money, health) are stored only in this browser on this device. With the AI coach on, they are also sent to Anthropic to tailor suggestions. Use a passcode on your iPad and delete old calls in 🗂 when you no longer need them.
- **Honor Do-Not-Call.** When a homeowner says "take me off your list", the app shows a reminder to mark them DNC. Scrub your lists against the National DNC Registry and your state's list.
- The built-in responses are written from scratch for this app and are general sales guidance, not legal or tax advice. Edit the `[Your Name]`, `[Brokerage]` and `[Area]` placeholders in Settings.

## Project layout

```
call-coach/
  index.html, css/, icons/, manifest.webmanifest, sw.js   installable web app (works offline)
  js/library.js     built-in objections + scripts (edit freely)
  js/matcher.js     real-time phrase matching
  js/importer.js    parses your txt/md/docx/csv/json files
  js/speech.js      live speech recognition with auto-restart
  js/ai.js          optional Claude suggestions (streaming)
  tools/collect_scripts.py   gathers scripts from your computer
  tests/            node --test call-coach/tests/*.test.mjs
```
