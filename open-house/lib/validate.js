// Input validation for the public forms (registration and offers).

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function str(v, max = 200) {
  return String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
}

export function text(v, max = 5000) {
  // like str() but keeps line breaks
  return String(v ?? "").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ").trim().slice(0, max);
}

export function phone(v) {
  return str(v, 40);
}

export function isEmail(v) {
  return EMAIL.test(String(v || ""));
}

export function money(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(String(v).replace(/[$,\s]/g, ""));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : NaN;
}

export function digits(v) {
  return String(v || "").replace(/\D/g, "");
}

/** Visitor sign-in, like the sheet on the counter at an open house. */
export function validateRegistration(b) {
  const errors = [];
  const r = {
    firstName: str(b.firstName, 60),
    lastName: str(b.lastName, 60),
    email: str(b.email, 120).toLowerCase(),
    phone: phone(b.phone),
    hasAgent: b.hasAgent === true || b.hasAgent === "yes",
  };
  if (!r.firstName) errors.push("First name is required.");
  if (!r.lastName) errors.push("Last name is required.");
  if (!isEmail(r.email)) errors.push("A valid email is required.");
  if (digits(r.phone).length < 7) errors.push("A valid phone number is required.");
  if (r.hasAgent) {
    r.agentName = str(b.agentName, 100);
    r.agentCompany = str(b.agentCompany, 120);
    r.agentPhone = phone(b.agentPhone);
    if (!r.agentName) errors.push("Your agent's name is required.");
    if (!r.agentCompany) errors.push("Your agent's company is required.");
    if (digits(r.agentPhone).length < 7) errors.push("Your agent's phone number is required.");
  }
  return { value: r, errors };
}

export const MAX_SELLER_CONCESSION_PCT = 3.5;

/** Offer form. Money fields are numbers; deposit + at-closing must equal total down. */
export function validateOffer(b) {
  const errors = [];
  const buyers = (Array.isArray(b.buyers) ? b.buyers : [b.buyers])
    .map((x) => str(x, 100))
    .filter(Boolean)
    .slice(0, 6);

  const o = {
    buyers,
    address: str(b.address, 250),
    email: str(b.email, 120).toLowerCase(),
    phone: phone(b.phone),
    financing: str(b.financing, 40),
    lender: str(b.lender, 120),
    preApprovalAmount: money(b.preApprovalAmount),
    offerPrice: money(b.offerPrice),
    totalDown: money(b.totalDown),
    depositOnContract: money(b.depositOnContract),
    dueAtClosing: money(b.dueAtClosing),
    closingDate: str(b.closingDate, 40),
    hasAgent: b.hasAgent === true || b.hasAgent === "yes",
    contingencies: {
      inspection: !!b.contingencies?.inspection,
      appraisal: !!b.contingencies?.appraisal,
      sellerConcession: !!b.contingencies?.sellerConcession,
      sellerConcessionPct: null,
    },
    notes: text(b.notes, 5000),
  };

  if (!o.buyers.length) errors.push("Enter the buyer name(s) exactly as they appear on the pre-approval.");
  if (!o.address) errors.push("Your current address is required.");
  if (!isEmail(o.email)) errors.push("A valid email is required.");
  if (digits(o.phone).length < 7) errors.push("A valid phone number is required.");

  for (const [k, label] of [
    ["offerPrice", "Offer price"],
    ["totalDown", "Total down payment"],
    ["depositOnContract", "Deposit on contract"],
    ["dueAtClosing", "Amount due at closing"],
    ["preApprovalAmount", "Pre-approval amount"],
  ]) {
    if (Number.isNaN(o[k])) errors.push(`${label} must be a dollar amount.`);
  }
  if (!o.offerPrice) errors.push("Offer price is required.");
  if (o.totalDown === null) errors.push("Total down payment is required.");
  if (o.depositOnContract === null) errors.push("Enter how much will be deposited on contract.");

  if (o.totalDown !== null && o.depositOnContract !== null && !Number.isNaN(o.totalDown) && !Number.isNaN(o.depositOnContract)) {
    if (o.depositOnContract > o.totalDown) errors.push("Deposit on contract can't be more than the total down payment.");
    const remainder = Math.round((o.totalDown - o.depositOnContract) * 100) / 100;
    if (o.dueAtClosing === null) o.dueAtClosing = remainder;
    else if (!Number.isNaN(o.dueAtClosing) && Math.abs(o.dueAtClosing - remainder) > 0.5) {
      errors.push("Deposit on contract plus amount at closing should equal the total down payment.");
    }
  }
  if (o.offerPrice && o.totalDown && o.totalDown > o.offerPrice) errors.push("Down payment can't be more than the offer price.");

  if (o.contingencies.sellerConcession) {
    const pct = Number(b.contingencies?.sellerConcessionPct);
    if (!Number.isFinite(pct) || pct <= 0) errors.push("Enter the seller concession percentage.");
    else if (pct > MAX_SELLER_CONCESSION_PCT) errors.push(`Seller concession can be at most ${MAX_SELLER_CONCESSION_PCT}%.`);
    else o.contingencies.sellerConcessionPct = Math.round(pct * 100) / 100;
  }

  if (o.hasAgent) {
    o.agent = {
      name: str(b.agent?.name, 100),
      company: str(b.agent?.company, 120),
      email: str(b.agent?.email, 120).toLowerCase(),
      phone: phone(b.agent?.phone),
    };
    if (!o.agent.name) errors.push("Your agent's name is required.");
    if (!o.agent.company) errors.push("Your agent's company is required.");
    if (!isEmail(o.agent.email)) errors.push("Your agent's email is required.");
    if (digits(o.agent.phone).length < 7) errors.push("Your agent's phone number is required.");
  }

  return { value: o, errors };
}

/** Roughly how many words fit a stretch of video at a relaxed tour pace (~2.3 words/sec). */
export function wordBudget(seconds) {
  return Math.max(8, Math.round(seconds * 2.3));
}
