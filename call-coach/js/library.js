// Built-in objection & script library for real estate prospecting calls.
// All responses are original, written in a conversational style meant to be
// read out loud. Every objection has:
//   id, category, title, triggers (phrases a homeowner might say),
//   responses (alternates — tap to cycle), tip (coaching note, optional)
//
// Your own scripts/objections are imported on top of this (see importer.js).

export const CATEGORIES = {
  brushoff: "Brush-offs",
  timing: "Timing",
  agent: "Agents & Loyalty",
  commission: "Commission & Fees",
  price: "Price & Value",
  fsbo: "FSBO",
  expired: "Expired",
  market: "Market Fears",
  trust: "Trust & Skepticism",
  investor: "Cash / Investors",
  distress: "Pre-foreclosure & Hardship",
  probate: "Inherited / Probate",
  landlord: "Landlords & Absentee",
  appointment: "Setting the Appointment",
};

export const OBJECTIONS = [
  // ───────────── Brush-offs ─────────────
  {
    id: "not-interested",
    category: "brushoff",
    title: "\"I'm not interested\"",
    triggers: ["not interested", "no interest", "we're not interested", "im good", "no thank you", "no thanks", "we're good"],
    responses: [
      "Totally fair — most people I call aren't, today. Just so I don't bother you again, is it that you're never planning to move, or just not in the next year or so?",
      "I hear you, and I won't take much of your time. Out of curiosity, if you ever did move, where would you go next?",
      "No problem at all. I'm only asking because a few buyers are looking specifically in your neighborhood — would you be open to hearing a number, even if you're not selling?",
    ],
    tip: "Agree, then ask a soft question. The goal is a conversation, not a 'yes'.",
  },
  {
    id: "how-get-number",
    category: "brushoff",
    title: "\"How did you get my number?\"",
    triggers: ["how did you get my number", "where did you get my number", "how'd you get this number", "who gave you my number", "how did you find me"],
    responses: [
      "Great question — I use a public records and directory service that lists homeowners in the area. If you'd rather I not call, I'll take you off my list right now. Otherwise, can I ask you one quick question about the house?",
      "It comes from a listing-data service tied to property records. I'm happy to remove you — but since I've got you, have you thought at all about what your home's worth right now?",
    ],
    tip: "Be transparent and immediately offer removal. Honor DNC requests every time.",
  },
  {
    id: "do-not-call",
    category: "brushoff",
    title: "\"Take me off your list / Do not call\"",
    triggers: ["take me off", "do not call", "don't call me", "stop calling", "remove me", "put me on the do not call", "never call"],
    responses: [
      "Absolutely, I'm removing you right now. Sorry for the interruption, and have a great day.",
    ],
    tip: "COMPLIANCE: Stop pitching. Mark DNC in your dialer immediately.",
  },
  {
    id: "busy",
    category: "brushoff",
    title: "\"I'm busy / bad time\"",
    triggers: ["i'm busy", "bad time", "can't talk", "in the middle of", "call me back", "not a good time", "i'm at work", "driving right now"],
    responses: [
      "Of course — I'll be quick or I can call back. Is later this afternoon or tomorrow morning better?",
      "No worries. One quick question and I'll let you go: are you thinking about selling in the next year, yes or no?",
    ],
    tip: "Get a specific callback time and put it in your CRM.",
  },
  {
    id: "send-info",
    category: "brushoff",
    title: "\"Just send me something / email me\"",
    triggers: ["send me something", "send me information", "email me", "send it in the mail", "mail me", "text me the info", "send me an email"],
    responses: [
      "Happy to. So I send what actually matters to you — is it more about what the home's worth, or what you'd net after selling?",
      "Sure thing. What I send is a custom value report, and it's way more accurate if I see the inside for 15 minutes. Would Tuesday or Wednesday work for a quick look?",
    ],
    tip: "Agree, then qualify. Get email + a reason to follow up.",
  },
  {
    id: "who-is-this",
    category: "brushoff",
    title: "\"Who is this? / What company?\"",
    triggers: ["who is this", "who are you", "what company", "who are you with", "what's this about", "what is this regarding"],
    responses: [
      "Sorry about that — this is [Your Name] with [Brokerage]. I'm a local agent here in [Area], and I'm calling homeowners about the market near you. Do you have a quick minute?",
    ],
  },
  {
    id: "are-you-robot",
    category: "brushoff",
    title: "\"Is this a robot / sales call?\"",
    triggers: ["is this a robot", "is this a recording", "are you a real person", "is this a sales call", "telemarketer", "is this spam"],
    responses: [
      "Ha — nope, real person, I promise! I'm [Your Name], a local agent. I just had a quick question about your home, if you have a second?",
    ],
  },
  {
    id: "hang-up-threat",
    category: "brushoff",
    title: "Annoyed / hostile homeowner",
    triggers: ["leave me alone", "i'm hanging up", "harassing me", "why do you people keep calling", "you guys keep calling", "so many calls", "sick of calls"],
    responses: [
      "I completely understand — you've probably gotten a ton of calls. I'll make sure you don't hear from me again. Sorry for the bother.",
      "That's fair, and I'm sorry. I'll be the last one — would it help if I gave you one honest piece of advice about all these calls before I go?",
    ],
    tip: "Never argue. De-escalate and exit gracefully; your reputation is local.",
  },

  // ───────────── Timing ─────────────
  {
    id: "not-now",
    category: "timing",
    title: "\"Not selling right now\"",
    triggers: ["not selling right now", "not right now", "not at this time", "maybe later", "not anytime soon", "not ready", "not planning to sell"],
    responses: [
      "Makes sense. When you say not right now — are we talking six months, a year, or more like five years?",
      "That's fine — the best time to plan is before you're ready. If you did sell down the road, what would need to happen first?",
    ],
    tip: "Pin down a timeframe and set a follow-up date.",
  },
  {
    id: "next-year",
    category: "timing",
    title: "\"Maybe next year / in the spring\"",
    triggers: ["next year", "in the spring", "next spring", "after the holidays", "in the summer", "after the kids", "after school ends", "after the new year"],
    responses: [
      "Spring is popular — which is exactly why planning now helps. Sellers who prep in the winter usually hit the market first and get the best buyers. Want to sit down for 20 minutes and map out a timeline?",
      "Great — so what would you want to have done to the house before then? I can tell you which updates actually pay off and which ones to skip.",
    ],
  },
  {
    id: "waiting-rates",
    category: "timing",
    title: "\"Waiting for rates to drop\"",
    triggers: ["waiting for rates", "rates to come down", "interest rates are too high", "rates are high", "when rates drop", "my low rate", "locked in rate", "low interest rate"],
    responses: [
      "A lot of folks are thinking the same thing — which means when rates drop, everyone lists at once and you're competing with all of them. Would it be worth seeing what you'd net today versus waiting?",
      "I get it, nobody wants to give up a great rate. Let's look at the real numbers: what you'd net, what your next payment would be, and whether moving now still makes sense. If it doesn't, I'll tell you.",
    ],
  },
  {
    id: "waiting-market",
    category: "timing",
    title: "\"Waiting for the market to go up\"",
    triggers: ["wait for the market", "prices to go up", "market to get better", "waiting it out", "hold off", "wait and see"],
    responses: [
      "Totally understandable. The tricky part is if prices rise, the home you buy next usually rises too. The real question is the gap between the two — want me to run both sides for you?",
      "Fair. What number would you need to see to feel good about selling? If we know that, I can tell you how close we are today.",
    ],
  },
  {
    id: "need-to-find-home",
    category: "timing",
    title: "\"Need to find a place first\"",
    triggers: ["find a place first", "find somewhere to go", "nowhere to go", "where would i go", "need to buy first", "find another house first", "haven't found"],
    responses: [
      "That's the number one worry I hear, and there are a few ways to handle it — rent-back, contingent offers, or bridge financing. Would it help if I walked you through which one fits your situation?",
      "Smart. Where are you hoping to go next? I can set you up with a search so you see what's out there while we figure out timing.",
    ],
  },
  {
    id: "just-curious",
    category: "timing",
    title: "\"Just curious what it's worth\"",
    triggers: ["just curious", "just wondering what it's worth", "what's my house worth", "what is my home worth", "how much could i get", "how much is it worth"],
    responses: [
      "I love that — honestly, everyone should know their number. Online estimates can be off by tens of thousands. If I could see it for 15 minutes, I'll give you a real range. Does tomorrow or Thursday work better?",
    ],
    tip: "Curiosity is a buying signal. Book the appointment.",
  },

  // ───────────── Agent & loyalty ─────────────
  {
    id: "have-agent",
    category: "agent",
    title: "\"I already have an agent\"",
    triggers: ["already have an agent", "have a realtor", "already working with", "got an agent", "have someone", "working with someone"],
    responses: [
      "Great — that's important to have. Are you under a signed agreement, or more of a relationship? If it's signed, I'll step aside completely.",
      "Good to hear. If they're doing everything you want, stick with them. If you ever want a second opinion on price or strategy, I'm happy to be a resource.",
    ],
    tip: "Never interfere with an active signed listing agreement — ethics rules apply.",
  },
  {
    id: "friend-agent",
    category: "agent",
    title: "\"My friend/family member is an agent\"",
    triggers: ["friend is an agent", "family member is a realtor", "cousin is", "brother in law", "my sister is a realtor", "my daughter is an agent", "my son is an agent", "friend who sells"],
    responses: [
      "That's great — it's nice to have someone you trust. Can I ask, are they full-time and do they sell much in your neighborhood? It's one of the biggest factors in what you'll net.",
      "Totally understand, family comes first. Sometimes it's actually easier to have an outside agent negotiate hard so the relationship stays clean. Either way, I'm happy to give you a second opinion on value.",
    ],
  },
  {
    id: "bad-experience",
    category: "agent",
    title: "\"Had a bad experience with agents\"",
    triggers: ["bad experience", "agents are useless", "last agent did nothing", "realtors don't do anything", "don't trust realtors", "hate realtors", "agents are all the same"],
    responses: [
      "I'm sorry — that happens more than it should. What specifically went wrong? I'd want to make sure that never happens with me.",
      "That's fair, and I'd feel the same way. What would an agent have to do differently for you to feel it was worth it?",
    ],
    tip: "Let them vent. Their complaint is your blueprint.",
  },
  {
    id: "interview-agents",
    category: "agent",
    title: "\"Interviewing several agents\"",
    triggers: ["interviewing agents", "talking to a few agents", "other agents", "meeting with other realtors", "shopping around", "comparing agents"],
    responses: [
      "Smart move. I'd love to be one of them. When are you meeting with the others? I'd like to go last so you can compare everything side by side.",
      "Absolutely, you should. What's the most important thing you're looking for in whoever you pick?",
    ],
  },

  // ───────────── Commission ─────────────
  {
    id: "commission-high",
    category: "commission",
    title: "\"Your commission is too high\"",
    triggers: ["commission is too high", "commission", "too much commission", "fees are too high", "why do you charge", "percent is too much", "cut your commission", "lower your fee"],
    responses: [
      "I understand — it's a real cost. What matters most is what you walk away with. If my marketing and negotiation get you more in your pocket than a cheaper option, is that fair to look at?",
      "Fair question. Let me ask — if two agents both got you the same net, would you care what the fee was? Let's compare net numbers, not percentages.",
      "If an agent can't negotiate their own fee, how hard will they negotiate yours? Let me show you exactly where the money goes.",
    ],
    tip: "Shift from fee to net proceeds. Bring a net sheet to the appointment.",
  },
  {
    id: "discount-broker",
    category: "commission",
    title: "\"A discount broker will do it cheaper\"",
    triggers: ["discount broker", "flat fee", "1 percent", "one percent", "redfin", "cheaper agent", "limited service"],
    responses: [
      "They might be a good fit for some people. The question is what's included — pricing strategy, showings, negotiation, handling inspection issues. Want me to show you a side-by-side?",
      "Totally valid option. Usually the savings disappear in one negotiation. What would you need to see to know which one nets you more?",
    ],
  },
  {
    id: "buyer-agent-fee",
    category: "commission",
    title: "\"Do I have to pay the buyer's agent?\"",
    triggers: ["pay the buyer's agent", "buyer agent commission", "buyer's agent fee", "buyer side", "settlement", "new rules"],
    responses: [
      "Great question — the rules changed and it's now fully negotiable. I'll walk you through the options and what they mean for your net and your buyer pool, so you can decide.",
    ],
    tip: "Stay accurate on current local rules and your brokerage's policy.",
  },

  // ───────────── Price ─────────────
  {
    id: "zillow-says",
    category: "price",
    title: "\"Zillow says it's worth more\"",
    triggers: ["zillow", "zestimate", "online says", "redfin estimate", "website says", "online value", "online estimate"],
    responses: [
      "Online estimates are a good starting point, but they can't see your kitchen, your yard, or your upgrades — they can be off a lot in both directions. Can I take a look and give you a real number?",
      "Have you noticed it changes week to week? Buyers pay based on recent sales in your area and condition. Let me pull the actual comps for you.",
    ],
  },
  {
    id: "want-higher-price",
    category: "price",
    title: "\"I want X (overpriced)\"",
    triggers: ["i want at least", "won't take less than", "need to get", "not taking less", "my price is", "won't sell for less"],
    responses: [
      "I'd love to get you that. Can I ask how you got to that number? Let's look at what the market will support, and if it supports more, even better.",
      "I'd never want you to leave money on the table. Here's what I'd suggest — let me show you the last few sales near you, and we'll decide together.",
    ],
    tip: "Ask what the number is based on — usually it's a need (payoff, next home).",
  },
  {
    id: "neighbor-sold-for",
    category: "price",
    title: "\"My neighbor sold for more\"",
    triggers: ["neighbor sold for", "house down the street sold", "next door sold", "neighbors got"],
    responses: [
      "That's useful to know — do you know what updates they had? I can pull the details on that sale so we compare apples to apples.",
    ],
  },
  {
    id: "need-to-net",
    category: "price",
    title: "\"I need to walk away with X\"",
    triggers: ["walk away with", "need to net", "need to clear", "after paying off", "owe on the house", "my mortgage balance", "pay off my mortgage"],
    responses: [
      "Got it — that's the right way to think about it. Do you know roughly what you owe? I'll do a net sheet so you see exactly what you'd walk away with.",
    ],
  },
  {
    id: "needs-work",
    category: "price",
    title: "\"House needs work\"",
    triggers: ["needs work", "needs repairs", "needs a lot of work", "fixer", "it's dated", "needs updating", "needs a new roof", "outdated"],
    responses: [
      "Plenty of buyers are looking for exactly that. The key is knowing which fixes pay off and which don't. Want me to walk through and give you a quick list?",
      "You don't have to fix everything. Some sellers sell as-is and do fine. I can show you both options side by side.",
    ],
  },

  // ───────────── FSBO ─────────────
  {
    id: "fsbo-save-commission",
    category: "fsbo",
    title: "FSBO: \"We want to save the commission\"",
    triggers: ["save the commission", "sell it ourselves", "selling it myself", "by owner", "don't need an agent", "don't want to pay a realtor", "fsbo"],
    responses: [
      "Totally get it — and good for you for taking it on. Out of curiosity, if you could net the same or more with an agent, would you be open to it?",
      "Makes sense. Are you open to working with an agent who brings a buyer? And how are you handling the paperwork and inspection negotiations?",
      "How long are you planning to try on your own before you'd consider other options?",
    ],
    tip: "Offer value, not pressure. Ask about showings, buyer traffic, and their deadline.",
  },
  {
    id: "fsbo-buyers-coming",
    category: "fsbo",
    title: "FSBO: \"We have lots of interest\"",
    triggers: ["lots of interest", "lots of calls", "people are coming", "showing it this weekend", "getting offers", "already have buyers"],
    responses: [
      "That's great. How many of those are qualified buyers versus curious neighbors and investors? That's usually where by-owner sellers get stuck.",
      "Wonderful. Have any of them made an offer in writing yet? If not, I'd love to show you how I pre-qualify buyers so you don't waste weekends.",
    ],
  },
  {
    id: "fsbo-call-if-needed",
    category: "fsbo",
    title: "FSBO: \"We'll call you if we need you\"",
    triggers: ["call you if we need", "if it doesn't sell", "we'll let you know", "we'll reach out"],
    responses: [
      "Perfect. So you know who you'd be calling, could I stop by for 10 minutes to see the home? That way, if you ever call, I can help you right away.",
    ],
  },

  // ───────────── Expired ─────────────
  {
    id: "expired-why-call",
    category: "expired",
    title: "Expired: \"Everyone is calling me\"",
    triggers: ["everyone is calling", "so many agents calling", "phone's been ringing", "getting a lot of calls", "you're the 10th", "everybody calling"],
    responses: [
      "I'm sorry — I know it's a lot. I'll be quick. Why do you think the home didn't sell?",
      "I can imagine. Of all the agents who called, did anyone actually ask why you were moving in the first place?",
    ],
    tip: "Expireds: ask why it didn't sell and where they were going. Motivation first.",
  },
  {
    id: "expired-taking-off",
    category: "expired",
    title: "Expired: \"Taking it off the market\"",
    triggers: ["taking it off the market", "not going to sell", "decided not to sell", "keeping it", "staying put", "giving up"],
    responses: [
      "Understandable after that experience. When you first listed, where were you planning to move? Is that still the plan?",
      "That makes sense. If you knew it would sell this time, would you still want to move?",
    ],
  },
  {
    id: "expired-relist-same",
    category: "expired",
    title: "Expired: \"Relisting with same agent\"",
    triggers: ["relist with", "same agent", "giving them another shot", "going back to our agent", "relisting"],
    responses: [
      "That's loyal of you. What's going to be different this time? Same price, same marketing, often means the same result.",
      "Fair. Can I ask — what would they need to do differently to get it sold?",
    ],
  },
  {
    id: "expired-price-issue",
    category: "expired",
    title: "Expired: \"The market was bad / no buyers\"",
    triggers: ["no buyers", "nobody came", "no showings", "barely any showings", "market was bad", "didn't get any offers"],
    responses: [
      "Homes are selling in your area right now, so usually it comes down to price, condition, or exposure. Which do you think it was?",
      "Interesting. How many showings did you get? That tells us whether it was a marketing problem or a pricing problem.",
    ],
  },
  {
    id: "expired-agent-blame",
    category: "expired",
    title: "Expired: \"The agent didn't do anything\"",
    triggers: ["agent didn't do anything", "never heard from", "agent never called", "didn't market", "put it on mls and"],
    responses: [
      "I'm sorry, that's frustrating. What would you have wanted them to do? Let me show you exactly what my marketing plan looks like so you can compare.",
    ],
  },

  // ───────────── Market fears ─────────────
  {
    id: "market-crash",
    category: "market",
    title: "\"Market's going to crash\"",
    triggers: ["market's going to crash", "bubble", "market crash", "prices are going to drop", "recession", "housing crash"],
    responses: [
      "I hear that a lot. If you believe prices could drop, that's actually an argument for selling sooner rather than later, right?",
      "Nobody can predict it perfectly — what I can do is show you the local data for the last 12 months so you can make a decision on facts, not headlines.",
    ],
  },
  {
    id: "market-slow",
    category: "market",
    title: "\"Nothing is selling\"",
    triggers: ["nothing is selling", "market is slow", "houses are sitting", "nothing's moving", "slow market"],
    responses: [
      "Some homes are sitting — and the ones priced and prepped right are still selling. I can show you which ones and why.",
    ],
  },

  // ───────────── Trust ─────────────
  {
    id: "do-you-have-buyer",
    category: "trust",
    title: "\"Do you have a buyer?\"",
    triggers: ["do you have a buyer", "have a buyer for", "who is the buyer", "bring me a buyer", "if you have a buyer"],
    responses: [
      "I'm working with buyers looking in your area right now. To see if your home fits, can I ask a couple of questions — how many beds and baths, and any updates?",
      "I might — it depends on the home. If I brought you a buyer at the right price, would you be open to selling?",
    ],
    tip: "Never claim a specific buyer you don't actually have.",
  },
  {
    id: "new-agent",
    category: "trust",
    title: "\"How long have you been doing this?\"",
    triggers: ["how long have you been", "are you new", "how many homes have you sold", "how much experience", "track record"],
    responses: [
      "Great question. [Answer honestly.] And I'm backed by [Brokerage/team], so you get the full team behind every sale. What matters most to you in an agent?",
    ],
  },
  {
    id: "think-about-it",
    category: "trust",
    title: "\"Let me think about it\"",
    triggers: ["think about it", "let me think", "need to think", "sleep on it", "get back to you", "mull it over"],
    responses: [
      "Of course. Usually when someone says that, there's one thing they're unsure about. What's the one thing holding you back?",
      "Absolutely. To help you think it over, what information would make the decision easier?",
    ],
  },
  {
    id: "talk-spouse",
    category: "trust",
    title: "\"Need to talk to my spouse\"",
    triggers: ["talk to my wife", "talk to my husband", "talk to my spouse", "check with my partner", "ask my wife", "ask my husband", "talk it over"],
    responses: [
      "Of course — this is a decision you make together. When are you both usually home? Let's find a time I can meet you both for 20 minutes.",
      "Makes total sense. What do you think their biggest question will be? I'll make sure I have the answer.",
    ],
  },

  // ───────────── Cash / investors ─────────────
  {
    id: "cash-offer",
    category: "investor",
    title: "\"Investors offered me cash\"",
    triggers: ["cash offer", "cash buyer", "we buy houses", "investor offered", "sell for cash", "ibuyer", "opendoor", "offerpad"],
    responses: [
      "Cash can be convenient. Did they show you how their number compares to what it'd sell for on the open market? I can show you both, and you pick what's best.",
      "Speed and certainty matter. I can actually get you multiple cash offers AND show you the open-market number, so you're comparing the full picture.",
    ],
  },
  {
    id: "as-is",
    category: "investor",
    title: "\"I want to sell as-is, no showings\"",
    triggers: ["as is", "as-is", "no showings", "don't want people in my house", "no open houses", "don't want to fix anything"],
    responses: [
      "Totally doable. We can limit showings to qualified buyers only, by appointment, or go the cash route. What matters most — price, speed, or privacy?",
    ],
  },

  // ───────────── Distress ─────────────
  {
    id: "behind-payments",
    category: "distress",
    title: "Pre-foreclosure: \"We're handling it\"",
    triggers: ["handling it", "working with the bank", "loan modification", "talking to the lender", "behind on payments", "foreclosure"],
    responses: [
      "I'm glad you're working on it. I'm not here to pressure you — I just want you to know all your options, including what a sale might net you before anything happens. Would that be helpful to see?",
      "That's good. If the modification doesn't come through, would you want to know what your backup options are, just in case?",
    ],
    tip: "Be compassionate. Never give legal advice — refer to an attorney or HUD-approved counselor.",
  },
  {
    id: "embarrassed",
    category: "distress",
    title: "Hardship / embarrassment",
    triggers: ["going through a divorce", "lost my job", "medical bills", "hard time", "tough time", "rough time", "struggling"],
    responses: [
      "I'm really sorry you're dealing with that. There's no pressure here at all. If it would help to just know your options, I'm happy to put them together for you, no obligation.",
    ],
    tip: "Slow down. Empathy first, business second.",
  },

  // ───────────── Probate ─────────────
  {
    id: "probate-too-soon",
    category: "probate",
    title: "Inherited: \"It's too soon\"",
    triggers: ["passed away", "too soon", "still grieving", "my mother's house", "my father's house", "the estate", "probate", "inherited", "died"],
    responses: [
      "I'm so sorry for your loss. I didn't mean to intrude. Whenever you're ready — even months from now — I'm here to help with anything, including cleaning out or prepping the house.",
      "I understand completely. Is there anything about the property itself that's weighing on you right now — maintenance, taxes, siblings? Sometimes I can just help take that off your plate.",
    ],
    tip: "Lead with condolences. Offer help, don't push a listing.",
  },
  {
    id: "probate-siblings",
    category: "probate",
    title: "Inherited: \"Siblings can't agree\"",
    triggers: ["siblings", "my brother wants", "my sister wants", "family can't agree", "executor", "split it"],
    responses: [
      "That's really common. Sometimes having a neutral, professional opinion on value helps everyone get on the same page. Would that help?",
    ],
  },

  // ───────────── Landlords ─────────────
  {
    id: "tenants-in-place",
    category: "landlord",
    title: "Landlord: \"I have tenants\"",
    triggers: ["have tenants", "tenant", "it's rented", "renting it out", "lease", "rental property"],
    responses: [
      "That's fine — many investors want a home with tenants already in place. How's the property performing for you? Would you consider selling if the numbers made sense?",
      "Got it. Are you happy being a landlord, or is it getting to be more hassle than it's worth?",
    ],
  },
  {
    id: "cash-flow",
    category: "landlord",
    title: "Landlord: \"It cash flows fine\"",
    triggers: ["cash flows", "makes money", "good income", "positive cash flow", "it pays for itself"],
    responses: [
      "That's great. Have you looked at your equity lately? Sometimes selling and redeploying that equity, even through a 1031 exchange, can bring in a lot more. Want me to run the numbers?",
    ],
    tip: "Mention 1031 only generally; refer tax questions to their CPA.",
  },

  // ───────────── Appointment setting ─────────────
  {
    id: "dont-need-meeting",
    category: "appointment",
    title: "\"Don't need to meet, just tell me the price\"",
    triggers: ["just tell me the price", "give me a number", "over the phone", "don't need to come out", "just give me a ballpark"],
    responses: [
      "I can give you a rough range now, but it could be off by a lot without seeing condition and updates. 15 minutes in person and I'll give you a number you can actually plan around. Mornings or evenings better?",
    ],
  },
  {
    id: "what-is-it-going-to-cost",
    category: "appointment",
    title: "\"What's this going to cost me?\"",
    triggers: ["what's this going to cost", "is there a fee", "cost me anything", "is it free", "charge for"],
    responses: [
      "Nothing at all. The home evaluation is completely free, no obligation. Would today at 5 or tomorrow at 10 work?",
    ],
  },
  {
    id: "no-time-meet",
    category: "appointment",
    title: "\"Don't have time to meet\"",
    triggers: ["don't have time", "no time to meet", "schedule is crazy", "too busy to meet", "never home"],
    responses: [
      "Totally get it. I can be in and out in 15 minutes, or do a quick video call. Which is easier?",
    ],
  },
  {
    id: "maybe-later-meet",
    category: "appointment",
    title: "Soft yes — close for the appointment",
    triggers: ["that could work", "i guess we could", "might be open", "could take a look", "i could see", "wouldn't hurt", "sure why not"],
    responses: [
      "Great — let's get something on the calendar. I've got Tuesday at 4 or Wednesday at 6. Which works better?",
    ],
    tip: "Alternate-choice close. Confirm address, email, and who'll be there.",
  },
];

// Call scripts — step-by-step flows shown in the Script panel.
export const SCRIPTS = [
  {
    id: "expired",
    title: "Expired Listing",
    steps: [
      "Hi, is this [Name]? This is [Your Name] with [Brokerage]. I noticed your home on [Street] came off the market — are you still thinking of selling?",
      "When you first listed, where were you planning to move to?",
      "What do you think kept it from selling?",
      "How many showings did you get? Any offers?",
      "If it sold this time, would you still want to move? What's your timeline?",
      "What would you need your next agent to do differently?",
      "Let's sit down for 20 minutes and I'll show you exactly what I'd change. Does [Day] at [Time] or [Day] at [Time] work better?",
    ],
  },
  {
    id: "fsbo",
    title: "For Sale By Owner",
    steps: [
      "Hi, I'm calling about the home for sale on [Street] — is it still available?",
      "Great! Are you open to working with an agent if they bring you a buyer?",
      "How's it been going so far — how many showings have you had?",
      "Where are you moving to when it sells? What's your timeline?",
      "How long will you try on your own before considering other options?",
      "Would you be open to me stopping by for 10 minutes to see the home? If I have a buyer, I'll know it right away.",
    ],
  },
  {
    id: "circle",
    title: "Circle Prospecting / Just Sold",
    steps: [
      "Hi, this is [Your Name] with [Brokerage]. We just [listed/sold] a home near you on [Street]. Have you heard about it?",
      "We had a lot of interest. Do you know anyone in the area thinking of moving?",
      "How about you — have you thought about selling in the next year or two?",
      "If you did move, where would you go?",
      "Would you like to know what your home might be worth in today's market?",
      "Great — I can stop by for 15 minutes. Is [Day] or [Day] better?",
    ],
  },
  {
    id: "absentee",
    title: "Absentee Owner / Landlord",
    steps: [
      "Hi, this is [Your Name] with [Brokerage]. I'm calling about your property on [Street]. Do you still own it?",
      "Is it currently rented, or vacant?",
      "How's it been as a rental? Any headaches?",
      "Have you ever considered selling it, if the price were right?",
      "What would you want to net to make it worth selling?",
      "Let me put together a quick analysis — can we hop on a 15-minute call [Day]?",
    ],
  },
  {
    id: "preforeclosure",
    title: "Pre-foreclosure (compassionate)",
    steps: [
      "Hi, this is [Your Name], a local agent. I'm reaching out because public notices show some challenges with the property on [Street]. I'm not here to pressure you at all.",
      "I just want to make sure you know all of your options. Have you spoken with anyone yet?",
      "Would it be helpful to know what the home could sell for, so you have a backup plan?",
      "Everything is confidential. Could we meet for 20 minutes so I can walk you through options?",
    ],
  },
  {
    id: "followup",
    title: "Follow-up / Nurture",
    steps: [
      "Hi [Name], it's [Your Name] with [Brokerage]. We talked a while back about your plans for the house — how have things been?",
      "Last time you mentioned [timeline / reason]. Is that still the plan?",
      "The market in your area has [update]. Want me to send you a fresh value report?",
      "When would be a good time to sit down and update the numbers?",
    ],
  },
];
