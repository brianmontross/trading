// Optional email alerts to the agent when someone signs in or sends an offer.
// Uses Resend's HTTP API if RESEND_API_KEY and NOTIFY_FROM are set
// (e.g. NOTIFY_FROM="Open House <alerts@yourdomain.com>"). Otherwise it's a no-op;
// everything is always visible in the dashboard.

export function notifyConfigured() {
  return !!(process.env.RESEND_API_KEY && process.env.NOTIFY_FROM);
}

export async function notifyAgent(to, subject, lines) {
  if (!notifyConfigured() || !to) return;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: process.env.NOTIFY_FROM,
        to: [to],
        subject,
        text: lines.filter(Boolean).join("\n"),
      }),
    });
    if (!res.ok) console.warn("notify: email failed", res.status, await res.text());
  } catch (e) {
    console.warn("notify: email failed", e.message);
  }
}
