/**
 * New Ark (first CallTwin client) glue between the phone line and the client portal.
 *
 *   POST /api/newark/notify     alert the owner by text (SignalWire SMS) and email together. Auth: x-newark-key header.
 *   POST /api/newark/voicemail  SignalWire <Record> callback -> saves a job ticket in the portal.
 *   POST /api/newark/estimates-access  owner PIN -> private AI Estimates & Proposals workspace link (owner only).
 *   POST /api/newark/proposal/*        owner PIN -> proposal maker: save/list, PDF, email, AI write-up (routes/newarkProposal.js).
 *   helpers used by routes/inbound.js: ownerContact(), fallbackXml()
 *
 * Env: NEWARK_HOOK_KEY (shared with the Supabase "newark" function),
 *      NEWARK_API (defaults to the Supabase function URL),
 *      SIGNALWIRE_PROJECT_ID / SIGNALWIRE_API_TOKEN / SIGNALWIRE_SPACE / SIGNALWIRE_PHONE_NUMBER.
 */
const express = require("express");
const axios = require("axios");

const router = express.Router();
// The proposal maker parses its own bodies (large photo uploads); everything else keeps the small default.
const json = express.json(), form = express.urlencoded({ extended: false });
router.use((req, res, next) => (req.path.startsWith("/proposal") ? next() : json(req, res, next)));
router.use((req, res, next) => (req.path.startsWith("/proposal") ? next() : form(req, res, next)));

const NEWARK_API = process.env.NEWARK_API || "https://lsxdlmrjrcivxwgfkpop.supabase.co/functions/v1/newark";
const hookKey = () => process.env.NEWARK_HOOK_KEY || "";
const space = () => (process.env.SIGNALWIRE_SPACE || process.env.SIGNALWIRE_SPACE_URL || "")
  .trim().replace(/^https?:\/\//, "").replace(/\/$/, "");
const e164 = (n) => {
  const d = String(n || "").replace(/\D/g, "");
  if (d.length === 10) return "+1" + d;
  if (d.length === 11 && d.startsWith("1")) return "+" + d;
  return null;
};
const xml = (s) => String(s).replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" }[c]));

let lastSmsError = null;

// Texts go out from SIGNALWIRE_SMS_NUMBER (the verified toll-free line) when set; calls stay on SIGNALWIRE_PHONE_NUMBER.
const smsFrom = () => process.env.SIGNALWIRE_SMS_NUMBER || process.env.SIGNALWIRE_PHONE_NUMBER;

function smsReady() {
  return !!(process.env.SIGNALWIRE_PROJECT_ID && process.env.SIGNALWIRE_API_TOKEN && space() && smsFrom());
}

async function sendSms(to, body) {
  if (!smsReady()) throw new Error("SignalWire SMS not configured");
  const pid = process.env.SIGNALWIRE_PROJECT_ID;
  const url = `https://${space()}/api/laml/2010-04-01/Accounts/${pid}/Messages.json`;
  const form = new URLSearchParams({ From: e164(smsFrom()), To: to, Body: body });
  try {
    const r = await axios.post(url, form.toString(), {
      auth: { username: pid, password: process.env.SIGNALWIRE_API_TOKEN },
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      timeout: 10000,
    });
    return r.data && r.data.sid;
  } catch (e) {
    // Surface SignalWire's own reason (e.g. number not on an approved campaign) instead of a bare status code.
    if (!e.response) throw e;
    const detail = `SignalWire ${e.response.status}: ${JSON.stringify(e.response.data).slice(0, 400)}`;
    lastSmsError = { at: new Date().toISOString(), status: e.response.status, code: e.response.data && e.response.data.code, message: String((e.response.data && e.response.data.message) || "").replace(/\+?\d{10,}/g, "[number]").slice(0, 300) };
    const err = new Error(detail);
    err.response = e.response;
    throw err;
  }
}

// SignalWire accepts a text (returns a sid) before the carrier verdict is known; a number that is not SMS-capable
// or not yet verified only shows up seconds later as status "failed"/"undelivered". Look that verdict up so
// "texted" means delivered-or-in-flight, never a text SignalWire already rejected.
async function smsOutcome(sid) {
  if (!sid || !smsReady()) return { ok: !!sid };
  const wait = Number(process.env.SMS_CONFIRM_MS || 3500);
  await new Promise((r) => setTimeout(r, wait));
  try {
    const pid = process.env.SIGNALWIRE_PROJECT_ID;
    const r = await axios.get(`https://${space()}/api/laml/2010-04-01/Accounts/${pid}/Messages/${sid}.json`, {
      auth: { username: pid, password: process.env.SIGNALWIRE_API_TOKEN }, timeout: 8000,
    });
    const st = String((r.data && r.data.status) || "").toLowerCase();
    if (st === "failed" || st === "undelivered") {
      const code = r.data.error_code || r.data.code || "";
      const msg = String(r.data.error_message || "").slice(0, 160);
      lastSmsError = { at: new Date().toISOString(), status: st, code, message: msg };
      return { ok: false, status: st, code, message: msg };
    }
    return { ok: true, status: st };
  } catch (e) {
    return { ok: true, status: "unknown" }; // can't verify: don't claim a failure we haven't seen
  }
}

// ---- Voice alert: when a text can't be delivered, call the owner and read the alert out loud. ----
const voiceAlerts = new Map(); // token -> { speech, at }  (in-memory; a call fetches its script within seconds)
const sayDigits = (n) => {
  const d = String(n || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return d.length === 10 ? `${d.slice(0, 3).split("").join(" ")}, ${d.slice(3, 6).split("").join(" ")}, ${d.slice(6).split("").join(" ")}` : d.split("").join(" ");
};
async function callAlert(to, speech) {
  if (!smsReady()) throw new Error("SignalWire not configured");
  const num = e164(to);
  if (!num || !speech) throw new Error("callAlert: number and speech required");
  for (const [k, v] of voiceAlerts) if (Date.now() - v.at > 15 * 60000) voiceAlerts.delete(k);
  const t = require("crypto").randomBytes(18).toString("base64url");
  voiceAlerts.set(t, { speech: String(speech).slice(0, 900), at: Date.now() });
  const pid = process.env.SIGNALWIRE_PROJECT_ID;
  const base = (process.env.PUBLIC_BASE_URL || "https://calltwin.onrender.com").replace(/\/$/, "");
  const form = new URLSearchParams({ From: e164(process.env.SIGNALWIRE_PHONE_NUMBER), To: num, Url: `${base}/api/newark/alert-call/${t}`, Method: "POST", Timeout: "30" });
  try {
    const r = await axios.post(`https://${space()}/api/laml/2010-04-01/Accounts/${pid}/Calls.json`, form.toString(), {
      auth: { username: pid, password: process.env.SIGNALWIRE_API_TOKEN },
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      timeout: 10000,
    });
    return r.data && r.data.sid;
  } catch (e) {
    voiceAlerts.delete(t);
    throw new Error(e.response ? `SignalWire ${e.response.status}: ${JSON.stringify(e.response.data).slice(0, 300)}` : e.message);
  }
}
router.all("/alert-call/:t", (req, res) => {
  const a = voiceAlerts.get(req.params.t);
  const speech = a ? a.speech : "You have a new job waiting. Please check your Call Twin portal.";
  res.type("text/xml").send(`<?xml version="1.0" encoding="UTF-8"?><Response><Pause length="1"/><Say voice="Polly.Matthew">${xml(speech)}</Say><Pause length="1"/><Say voice="Polly.Matthew">Here it is one more time. ${xml(speech)}</Say><Pause length="1"/><Say voice="Polly.Matthew">The job is also saved in your portal. Goodbye.</Say><Hangup/></Response>`);
});

// Owner's cell + whether the AI is switched on, from the client portal. Cached 60s.
let cache = { at: 0, data: null };
async function ownerContact() {
  if (!hookKey()) return null;
  if (cache.data && Date.now() - cache.at < 60000) return cache.data;
  // Backup so a caller can still be put through to the owner when the portal lookup fails.
  const backupCell = e164(process.env.NEWARK_OWNER_CELL);
  const backup = backupCell ? { ok: true, owner_cell: backupCell, ai_enabled: true, business_name: "New Ark", backup: true } : null;
  try {
    const r = await axios.post(NEWARK_API, JSON.stringify({ a: "owner_contact", action: "owner_contact" }), {
      headers: { "x-newark-key": hookKey(), "Content-Type": "application/json" }, timeout: 5000,
    });
    // Only a real answer is kept. Anything else (e.g. a "saved" reply) must never be cached as the owner's contact.
    if (r.data && r.data.owner_cell !== undefined) {
      cache = { at: Date.now(), data: r.data };
      return r.data;
    }
    console.error("[newark] owner_contact unexpected reply:", JSON.stringify(r.data).slice(0, 200));
  } catch (e) {
    console.error("[newark] owner_contact failed:", e.message, e.response ? JSON.stringify(e.response.data).slice(0, 200) : "");
  }
  return (cache.data && cache.data.owner_cell !== undefined ? cache.data : null) || backup;
}

function baseUrl() {
  return (process.env.PUBLIC_BASE_URL || "https://calltwin.onrender.com").replace(/\/$/, "");
}

// When the AI can't take the call: ring the owner's cell, then take a voicemail that lands in the portal.
function fallbackXml(ownerCell, callerId) {
  const vm =
    `<Say voice="Polly.Matthew">Thank you for calling New, Ark Plumbing, Heating and Air Conditioning. Please leave your name, your number, the address, and what you need after the tone. We will call you right back.</Say>` +
    `<Record maxLength="180" timeout="60" finishOnKey="#" trim="do-not-trim" playBeep="true" action="${xml(baseUrl() + "/api/newark/voicemail")}" method="POST" />` +
    `<Say voice="Polly.Matthew">Thank you. Goodbye.</Say><Hangup/>`;
  const dial = ownerCell
    ? `<Dial timeout="20" answerOnBridge="true"${callerId ? ` callerId="${xml(callerId)}"` : ""}>${xml(ownerCell)}</Dial>`
    : "";
  return `<?xml version="1.0" encoding="UTF-8"?><Response>${dial}${vm}</Response>`;
}

// ---------- CallTwin subscription for New Ark ($99/mo) ----------
const PLAN_CENTS = Number(process.env.NEWARK_PLAN_CENTS || 9900);
const SITE = (process.env.NEWARK_SITE || "https://newark-ark.onrender.com").replace(/\/$/, "");
let stripe = null;
function getStripe() {
  if (!process.env.STRIPE_SECRET_KEY) throw new Error("Card payments are being set up. Pick Zelle or Cash App for now.");
  if (!stripe) stripe = require("stripe")(process.env.STRIPE_SECRET_KEY);
  return stripe;
}
async function billingUpdate(body) {
  if (!hookKey()) return;
  try { await axios.post(NEWARK_API, JSON.stringify({ a: "billing_update", ...body }), { headers: { "x-newark-key": hookKey(), "Content-Type": "application/json" }, timeout: 8000 }); }
  catch (e) { console.error("[newark] billing_update failed:", e.message); }
}
router.use(["/subscribe", "/confirm"], (req, res, next) => {
  res.set("Access-Control-Allow-Origin", "*");
  res.set("Access-Control-Allow-Headers", "content-type");
  res.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});
router.post("/subscribe", async (req, res) => {
  try {
    const { billing_id, email, name, business } = req.body || {};
    if (!billing_id || !email) return res.status(400).json({ ok: false, error: "Missing signup details." });
    const session = await getStripe().checkout.sessions.create({
      mode: "subscription",
      customer_email: String(email).slice(0, 160),
      line_items: [{
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: PLAN_CENTS,
          recurring: { interval: "month" },
          product_data: { name: "CallTwin Pro - 24/7 AI receptionist", description: "Every business call answered, job tickets texted to you, owner dashboard, hosting and support." },
        },
      }],
      metadata: { client: "newark", billing_id: String(billing_id), name: String(name || "").slice(0, 100), business: String(business || "").slice(0, 100) },
      subscription_data: { metadata: { client: "newark", billing_id: String(billing_id) } },
      success_url: `${SITE}/activate.html?paid=1&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${SITE}/activate.html?canceled=1`,
      allow_promotion_codes: true,
    });
    await billingUpdate({ id: billing_id, stripe_session_id: session.id });
    res.json({ ok: true, url: session.url });
  } catch (e) {
    console.error("[newark] subscribe failed:", e.message);
    res.status(500).json({ ok: false, error: e.message });
  }
});
router.get("/confirm", async (req, res) => {
  try {
    const id = String(req.query.session_id || "");
    if (!id.startsWith("cs_")) return res.status(400).json({ ok: false, error: "Bad session." });
    const s = await getStripe().checkout.sessions.retrieve(id);
    const paid = s.status === "complete" && (s.payment_status === "paid" || s.payment_status === "no_payment_required");
    if (paid) await billingUpdate({ stripe_session_id: id, status: "active", stripe_customer_id: s.customer, stripe_subscription_id: s.subscription });
    res.json({ ok: true, paid, email: s.customer_details && s.customer_details.email });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// Owner alert: text AND email at the same time. Either one landing counts as delivered, so the job reaches
// the owner right away even while the text line is waiting on carrier approval.
router.post("/notify", async (req, res) => {
  if (!hookKey() || req.get("x-newark-key") !== hookKey()) return res.status(401).json({ ok: false, error: "unauthorized" });
  const to = e164(req.body && req.body.to);
  const email = String((req.body && req.body.email) || process.env.NEWARK_OWNER_EMAIL || "").trim();
  const body = String((req.body && req.body.body) || "").slice(0, 1400);
  if ((!to && !email) || !body) return res.status(400).json({ ok: false, error: "to and body required" });
  let smsError = to ? null : "no cell number";
  const [sid, emailed] = await Promise.all([
    to ? sendSms(to, body).catch((e) => { smsError = e.response ? `${e.response.status} ${JSON.stringify(e.response.data).slice(0, 200)}` : e.message; return null; }) : null,
    require("../services/mailer").alertEmail(email, (req.body && req.body.business) || "New Ark", body).catch(() => false),
  ]);
  let smsOk = !!sid;
  if (sid) {
    const o = await smsOutcome(sid);
    if (!o.ok) { smsOk = false; smsError = `${o.status} ${o.code} ${o.message}`.trim(); }
  }
  if (smsError && to) console.error("[newark] sms failed:", smsError);
  // Text and email only: the owner is never phoned with an alert. The job stays saved in the portal.
  if (!smsOk && !emailed) return res.status(502).json({ ok: false, error: smsError || "not delivered" });
  res.json({ ok: true, sid: sid || undefined, texted: smsOk, emailed });
});

// Email check: sends one test message so the mail setup can be confirmed end to end.
// Locked behind MAIL_TEST_KEY (unset = route off).
router.post("/email-test", async (req, res) => {
  const k = process.env.MAIL_TEST_KEY;
  if (!k || req.get("x-test-key") !== k) return res.status(401).json({ ok: false, error: "unauthorized" });
  const m = require("../services/mailer");
  const to = String((req.body && req.body.to) || "").trim();
  // Optional: check which Gmail address the saved app password belongs to (login only, nothing is sent).
  const tryUser = String((req.body && req.body.try_user) || "").trim();
  if (tryUser) {
    const t = require("nodemailer").createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: tryUser, pass: String(process.env.GMAIL_APP_PASSWORD || "").replace(/\s+/g, "") }, connectionTimeout: 10000 });
    try { await t.verify(); return res.json({ ok: true, user: tryUser }); } catch (e) { return res.json({ ok: false, user: tryUser, error: String(e.response || e.message).slice(0, 120) }); }
  }
  const ok = await m.alertEmail(to, "CallTwin", "CallTwin email alerts are on.\nNew job requests will now arrive in this inbox the moment they come in.");
  res.status(ok ? 200 : 502).json({ ok, email: m.status() });
});

router.post("/voicemail", async (req, res) => {
  const p = { ...req.query, ...req.body };
  res.type("text/xml").send(`<?xml version="1.0" encoding="UTF-8"?><Response><Say voice="Polly.Matthew">Got it. We will call you back shortly. Goodbye.</Say><Hangup/></Response>`);
  console.log(`[newark] voicemail received: ${p.RecordingDuration || "?"}s`);
  if (!p.RecordingUrl) return;
  // Email Joe the recording first, so the message reaches him even if the portal save fails.
  try {
    const owner = await ownerContact().catch(() => null);
    const email = String((owner && owner.owner_email) || process.env.NEWARK_OWNER_EMAIL || "joehernandez5556@gmail.com").trim();
    // Put the audio file in the email itself, so one tap plays it with no web page or login.
    const audio = await require("../services/voicemailNotes").download(`${p.RecordingUrl}.mp3`).catch(() => null);
    console.log(`[newark] voicemail audio attached=${!!audio}`);
    await require("../services/mailer").alertEmail(email, "New Ark",
      `New Ark voicemail from ${p.From || "unknown number"} (${p.RecordingDuration || "?"} seconds).\n${audio ? "Tap the audio file attached to this email to hear it.\n" : ""}Listen: ${p.RecordingUrl}.mp3`,
      audio ? { attachments: [audio.subarray(0, 4).toString() === "RIFF" ? { filename: "voicemail.wav", content: audio, contentType: "audio/wav" } : { filename: "voicemail.mp3", content: audio, contentType: "audio/mpeg" }] } : {});
  } catch (e) { console.error("[newark] voicemail email:", e.message); }
  if (!hookKey()) return;
  try {
    // Send a JSON string: the SignalWire library rewrites axios's default encoding, which saved blank rows (500).
    await axios.post(NEWARK_API, JSON.stringify({
      name: "Voicemail caller",
      phone: p.From || "",
      service: "Other",
      urgency: "Within 48 hours",
      summary: `Voicemail (${p.RecordingDuration || "?"}s). Listen: ${p.RecordingUrl}.mp3`,
      details: `Left a voicemail from ${p.From || "unknown number"}. Recording: ${p.RecordingUrl}.mp3`,
      conversation_id: p.CallSid || null,
    }), { headers: { "x-newark-key": hookKey(), "Content-Type": "application/json" }, timeout: 8000 });
  } catch (e) {
    console.error("[newark] voicemail save failed:", e.message);
  }
});

// ---------- Estimates & Proposals: owner only ----------
// The owner's portal PIN is checked against the New Ark portal first; only then is his private
// AI Estimates workspace link handed back. No PIN, no access. Wrong PINs are rate limited per IP.
const SITE_ORIGINS = [/^https:\/\/(www\.)?ark-hvac\.com$/, /^https:\/\/newark-ark\.onrender\.com$/, /^https:\/\/hsw365\.github\.io$/, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/];
const estTries = new Map(); // ip -> [timestamps of failed tries]
function siteCors(req, res, next) {
  const o = req.get("origin") || "";
  if (SITE_ORIGINS.some((r) => r.test(o))) { res.set("Access-Control-Allow-Origin", o); res.set("Vary", "Origin"); }
  res.set("Access-Control-Allow-Headers", "content-type");
  res.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.set("Access-Control-Expose-Headers", "content-disposition");
  res.set("Cache-Control", "no-store");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
}
// Owner-only gate: the owner's portal PIN (body.pin) must check out against the New Ark portal.
// Wrong PINs are locked out per IP: 6 per 15 minutes.
async function ownerPin(req, res, next) {
  const ipAddr = String(req.headers["x-forwarded-for"] || req.ip || "").split(",")[0].trim();
  const now = Date.now();
  const fails = (estTries.get(ipAddr) || []).filter((t) => now - t < 15 * 60000);
  if (fails.length >= 6) return res.status(429).json({ ok: false, error: "Too many tries. Wait 15 minutes and try again." });
  const pin = String((req.body && req.body.pin) || "");
  const fail = (code, error) => { fails.push(now); estTries.set(ipAddr, fails); return res.status(code).json({ ok: false, error }); };
  if (!/^\d{6,10}$/.test(pin)) return fail(401, "Sign in to your owner dashboard first.");
  try {
    const r = await axios.post(NEWARK_API, JSON.stringify({ a: "login", pin }), { headers: { "Content-Type": "application/json" }, timeout: 8000, validateStatus: () => true });
    if (!r.data || r.data.ok !== true) return fail(401, "That PIN isn't right. Sign in again.");
    req.owner = (r.data && r.data.settings) || {};
  } catch (e) {
    console.error("[newark] owner PIN check failed:", e.message);
    return res.status(502).json({ ok: false, error: "Couldn't check your PIN. Try again in a minute." });
  }
  estTries.delete(ipAddr);
  next();
}
router.use("/estimates-access", siteCors);
// SignalWire <Dial action> for the 888 line: if the owner didn't pick up, text him the caller's number.
router.post("/missed-call", async (req, res) => {
  const p = { ...req.query, ...req.body };
  const status = String(p.DialCallStatus || "").toLowerCase();
  res.type("text/xml");
  if (status === "completed" || status === "answered") return res.send("<Response><Hangup/></Response>");
  res.send(`<?xml version="1.0" encoding="UTF-8"?><Response><Say voice="Polly.Matthew">Sorry we missed your call. New, Ark Plumbing, Heating and Air Conditioning will call you right back.</Say><Hangup/></Response>`);
  try {
    const owner = await ownerContact();
    const to = e164((owner && owner.owner_cell) || process.env.NEWARK_OWNER_CELL);
    const email = String((owner && owner.owner_email) || process.env.NEWARK_OWNER_EMAIL || "joehernandez5556@gmail.com").trim();
    if (!to && !email) return console.error("[newark] missed-call: no owner cell or email");
    const d = String(p.From || "").replace(/\D/g, "").slice(-10);
    const caller = d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : (p.From || "unknown number");
    const when = new Date().toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "short", timeStyle: "short" });
    const body = `New Ark missed call: ${caller} at ${when}. Call them back${d.length === 10 ? `: tel:${d}` : "."}`;
    // Text AND email at the same time. Either one landing counts, so Joe still hears about the call while texting awaits carrier approval.
    const [sid, emailed] = await Promise.all([
      to ? sendSms(to, body).catch((e) => { console.error("[newark] missed-call sms:", e.message); return null; }) : null,
      email ? require("../services/mailer").alertEmail(email, "New Ark", body).catch((e) => { console.error("[newark] missed-call email:", e.message); return false; }) : false,
    ]);
    let texted = !!sid;
    if (sid) { const o = await smsOutcome(sid); if (!o.ok) { texted = false; console.error(`[newark] missed-call text FAILED: ${o.status} ${o.code} ${o.message}`); } }
    console.log(`[newark] missed-call alert (${status || "no status"}): texted=${texted} emailed=${!!emailed}`);
  } catch (e) { console.error("[newark] missed-call alert:", e.message); }
});

// ---------- Joe's cover line (888) ----------
// The website number. 7 AM - 5 PM it rings Joe's cell, then takes a message; 5 PM - 7 AM it takes the message
// right away without ringing him. Every missed call is emailed to him.
const easternHour = (d = new Date()) => Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", hourCycle: "h23" }).format(d));
const dayShift = (d) => { const h = easternHour(d); return h >= 7 && h < 17; }; // 7 AM to 5 PM Eastern, every day
const last10 = (n) => String(n || "").replace(/\D/g, "").slice(-10);
const ringing = new Map(); // caller -> when we last rang Joe for them

async function coverAlert(owner, from) {
  try {
    const email = String((owner && owner.owner_email) || process.env.NEWARK_OWNER_EMAIL || "joehernandez5556@gmail.com").trim();
    const d = last10(from);
    const caller = d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : (from || "unknown number");
    const when = new Date().toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "short", timeStyle: "short" });
    const sent = await require("../services/mailer").alertEmail(email, "New Ark", `New Ark missed call: ${caller} at ${when}. Call them back${d.length === 10 ? `: tel:${d}` : "."}`);
    console.log(`[newark] cover line missed call: emailed=${!!sent}`);
  } catch (e) { console.error("[newark] cover line alert:", e.message); }
}

router.all("/cover", async (req, res) => {
  const p = { ...req.query, ...req.body };
  res.type("text/xml");
  if (/^(completed|busy|failed|no-answer|canceled)$/i.test(String(p.CallStatus || ""))) return res.send("<Response/>");
  const owner = await ownerContact().catch(() => null);
  const cell = last10((owner && owner.owner_cell) || process.env.NEWARK_OWNER_CELL || "2013498663");
  const caller = last10(p.From);
  // A repeat within a minute means his cell forwarded our own ring back here: take the message, never loop.
  const looped = Date.now() - (ringing.get(caller) || 0) < 60000;
  if (false) { // CallTwin voicemail takes every call; Joe's phone is not rung
    for (const [k, t] of ringing) if (Date.now() - t > 60000) ringing.delete(k);
    ringing.set(caller, Date.now());
    return res.send(`<?xml version="1.0" encoding="UTF-8"?><Response><Dial timeout="18" answerOnBridge="true" callerId="${xml(p.To || "+18882067491")}" action="${xml(baseUrl() + "/api/newark/cover-after")}" method="POST">+1${cell}</Dial></Response>`);
  }
  res.send(fallbackXml(null));
  coverAlert(owner, p.From);
});

// Daytime: Joe's phone rang. Answered = done; otherwise take a message and email him.
router.all("/cover-after", async (req, res) => {
  const p = { ...req.query, ...req.body };
  res.type("text/xml");
  if (/^(completed|answered)$/i.test(String(p.DialCallStatus || ""))) return res.send("<Response><Hangup/></Response>");
  res.send(fallbackXml(null));
  coverAlert(await ownerContact().catch(() => null), p.From);
});

// On boot, point the 888 number's voice calls at /cover. Idempotent; never crashes the server.
let coverState = { done: false };
async function ensureCoverRouting() {
  const id = process.env.SIGNALWIRE_PROJECT_ID, token = process.env.SIGNALWIRE_API_TOKEN;
  const space = String(process.env.SIGNALWIRE_SPACE || process.env.SIGNALWIRE_SPACE_URL || "").trim().replace(/^https?:\/\//, "").replace(/\/$/, "");
  if (!id || !token || !space) { coverState = { done: false, error: "SignalWire env vars missing" }; return; }
  const want = `${baseUrl()}/api/newark/cover`;
  const auth = { username: id, password: token };
  const isCover = (n) => String(n || "").replace(/\D/g, "").endsWith("8882067491");
  try {
    const api = `https://${space}/api/laml/2010-04-01/Accounts/${id}/IncomingPhoneNumbers`;
    const list = await axios.get(`${api}.json?PageSize=100`, { auth, timeout: 10000 }).catch(() => null);
    const rec = list && (list.data.incoming_phone_numbers || []).find((n) => isCover(n.phone_number));
    if (rec) {
      await axios.post(`${api}/${rec.sid}.json`, new URLSearchParams({ VoiceUrl: want, VoiceMethod: "POST" }).toString(),
        { auth, headers: { "Content-Type": "application/x-www-form-urlencoded" }, timeout: 10000 });
    } else {
      const r = await axios.get(`https://${space}/api/relay/rest/phone_numbers?page_size=100`, { auth, timeout: 10000 });
      const rr = (r.data.data || []).find((n) => isCover(n.number));
      if (!rr) throw new Error("888 number not found in this SignalWire project");
      await axios.put(`https://${space}/api/relay/rest/phone_numbers/${rr.id}`,
        { call_handler: "laml_webhooks", call_request_url: want, call_request_method: "POST" }, { auth, timeout: 10000 });
    }
    coverState = { done: true, at: new Date().toISOString() };
  } catch (e) {
    coverState = { done: false, error: e.response ? `${e.response.status} ${JSON.stringify(e.response.data).slice(0, 200)}` : e.message };
  }
  console.log("[newark] cover routing:", JSON.stringify(coverState));
}

router.post("/estimates-access", ownerPin, async (req, res) => {
  try {
    const hit = await require("../estimate/routes").settingsBySite("newark");
    if (!hit) return res.status(404).json({ ok: false, error: "Estimates aren't switched on for New Ark yet. Text (856) 796-8081." });
    const site = (process.env.CALLTWIN_SITE || "https://hsw365.github.io/calltwin").replace(/\/$/, "");
    res.json({ ok: true, url: `${site}/estimate.html?k=${encodeURIComponent(hit.client.portalKey)}` });
  } catch (e) {
    console.error("[newark] estimates-access lookup failed:", e.message);
    res.status(500).json({ ok: false, error: "Something went wrong. Try again." });
  }
});

// Proposal / estimate / invoice maker (owner only): fill-in form -> priced PDF to email, print or fax.
router.use("/proposal", siteCors, require("./newarkProposal")(ownerPin));

// Website chat (text only). Has its own JSON + CORS handling.
router.use("/chat", require("./newarkChat"));

router.get("/status", async (req, res) => {
  const oc = await ownerContact();
  res.json({
    hook_key: !!hookKey(),
    sms_ready: smsReady(),
    last_sms_error: lastSmsError,
    email_ready: require("../services/mailer").emailReady(),
    email: require("../services/mailer").status(),
    newark_owner_email_on_file: !!process.env.NEWARK_OWNER_EMAIL,
    elevenlabs_key: !!process.env.ELEVENLABS_API_KEY,
    chat_ai: process.env.CHAT_BASE_URL && process.env.CHAT_MODEL ? "own" : process.env.ANTHROPIC_API_KEY ? "anthropic" : process.env.OPENAI_API_KEY ? "openai" : "built-in",
    owner_on_file: !!(oc && oc.owner_cell),
    ai_enabled: oc ? oc.ai_enabled : null,
    cover_line: coverState,
    stripe_key: !!process.env.STRIPE_SECRET_KEY,
    // names only, never values: helps spot a secret saved under an unexpected name
    env_names: Object.keys(process.env).filter((k) => /SIGNAL|^SW_|STRIPE|ELEVEN|GMAIL|SMTP|SENDGRID|ALERT_FROM|ESTIMATE_FROM/i.test(k)).sort(),
  });
});

module.exports = { router, ensureCoverRouting, ownerContact, fallbackXml, billingUpdate, sendSms, smsReady, callAlert, sayDigits, dayShift };
