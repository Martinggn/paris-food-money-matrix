/**
 * POST /api/suggest — forwards a "Suggest a place" submission by email.
 *
 * Runs as a Vercel Serverless Function and sends the email through the
 * Resend API (https://resend.com). Configuration (Vercel → Settings →
 * Environment Variables):
 *   RESEND_API_KEY      Resend API key (required)
 *   SUGGEST_TO_EMAIL    recipient address (required)
 *   SUGGEST_FROM_EMAIL  sender, e.g. "Paris Food Money Matrix <hello@example.com>"
 *                       (optional; defaults to Resend's shared test sender)
 */

const FIELDS = {
  name: { label: "Place", max: 120 },
  location: { label: "Location", max: 160 },
  owner: { label: "Owner", max: 160 },
  source: { label: "Source", max: 500 },
  notes: { label: "Notes", max: 1500 },
  contact: { label: "Contact", max: 160 },
  page: { label: "Sent from", max: 300 },
};

const DEFAULT_FROM = "Paris Food Money Matrix <onboarding@resend.dev>";
const EMAIL_PATTERN = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function parseBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  try {
    return JSON.parse(req.body || "{}");
  } catch {
    return {};
  }
}

/** Trims every field to its maximum length and drops anything unexpected. */
function sanitize(body) {
  const clean = {};
  for (const [key, { max }] of Object.entries(FIELDS)) {
    clean[key] = String(body[key] ?? "").trim().slice(0, max);
  }
  if (clean.source && !/^https?:\/\//i.test(clean.source)) clean.source = "";
  return clean;
}

function buildEmail(data) {
  const rows = Object.entries(FIELDS).filter(([key]) => data[key]);

  const text = rows.map(([key, { label }]) => `${label}: ${data[key]}`).join("\n");

  const html = `
    <div style="font-family:Arial,sans-serif;font-size:15px;color:#0F1B3D">
      <h2 style="margin:0 0 12px">New place suggestion</h2>
      <table cellpadding="6" style="border-collapse:collapse">
        ${rows.map(([key, { label }]) => {
          const value = escapeHtml(data[key]).replace(/\n/g, "<br>");
          const cell = key === "source" || key === "page" ? `<a href="${escapeHtml(data[key])}">${value}</a>` : value;
          return `<tr><td style="color:#6B7894;vertical-align:top">${label}</td><td>${cell}</td></tr>`;
        }).join("")}
      </table>
    </div>`;

  return { text, html };
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }

  const { RESEND_API_KEY, SUGGEST_TO_EMAIL, SUGGEST_FROM_EMAIL } = process.env;
  if (!RESEND_API_KEY || !SUGGEST_TO_EMAIL) {
    return res.status(503).json({ error: "Suggestions are not open yet. Please try again soon." });
  }

  const body = parseBody(req);
  if (body.website) return res.status(200).json({ ok: true }); // honeypot: pretend success

  const data = sanitize(body);
  if (!data.name) return res.status(400).json({ error: "Please enter the name of the place." });

  const { text, html } = buildEmail(data);
  const payload = {
    from: SUGGEST_FROM_EMAIL || DEFAULT_FROM,
    to: [SUGGEST_TO_EMAIL],
    subject: `New suggestion: ${data.name}`,
    text,
    html,
  };
  if (EMAIL_PATTERN.test(data.contact)) payload.reply_to = data.contact;

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      console.error("Resend error", response.status, await response.text());
      return res.status(502).json({ error: "Your suggestion could not be sent. Please try again later." });
    }
  } catch (err) {
    console.error("Resend request failed", err);
    return res.status(502).json({ error: "Your suggestion could not be sent. Please try again later." });
  }

  return res.status(200).json({ ok: true });
};
