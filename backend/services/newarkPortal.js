/**
 * New Ark client portal, stored in CallTwin's own MongoDB (it used to be a separate hosted function).
 *
 *   publicInfo()                 what the website shows: business line and how to pay
 *   handle(body, { ip })         website and owner-page requests: lead, pay, claim, reset, login, update, status, test_alert
 *   hook(body)                   trusted calls from this server: owner_contact, billing_update, or a phone job to save
 *
 * Env: NEWARK_SETUP_CODE   needed to turn the owner page on the first time and to reset its PIN (unset = both refused)
 *      NEWARK_OWNER_CELL / NEWARK_OWNER_EMAIL   used until the owner has saved his own details
 */
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const { Settings, Lead, Payment } = require("../models/NewArk");

const LINE = "888-206-7491";
const LEAD_STATUS = ["new", "contacted", "booked", "done", "lost"], PAY_STATUS = ["pending", "received", "refunded"];
const FIELDS = ["business_name", "owner_name", "owner_email", "owner_cell", "business_phone", "payout_method", "zelle_handle", "cashapp_tag", "stripe_link"];
const digits = (s) => String(s || "").replace(/\D/g, "");
const clip = (s, n) => String(s === undefined || s === null || typeof s === "object" ? "" : s).trim().slice(0, n);
const fail = (error, status = 400, more = {}) => ({ ok: false, error, httpStatus: status, ...more });
const code = (p) => p + "-" + Array.from(crypto.randomBytes(6), (b) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[b % 32]).join("");
const env = (k) => String(process.env[k] || "").trim();

const settings = () => Settings.findById("newark").lean();

async function publicInfo() {
  const s = (await settings()) || {};
  return {
    ok: true, claimed: !!s.pin_hash, business_name: s.business_name || "New Ark", business_phone: s.business_phone || LINE,
    pay: { preferred: s.payout_method || "zelle", zelle: s.zelle_handle || "", cashapp: s.cashapp_tag || "", stripe: /^https:\/\//.test(s.stripe_link || "") ? s.stripe_link : "" },
  };
}

async function ownerContact() {
  const s = (await settings()) || {};
  return {
    ok: true, business_name: s.business_name || "New Ark", owner_name: s.owner_name || "", ai_enabled: s.ai_enabled !== false, alert_sms: s.alert_sms !== false,
    owner_cell: s.owner_cell || env("NEWARK_OWNER_CELL"), owner_email: s.owner_email || env("NEWARK_OWNER_EMAIL"),
  };
}

// ---------- limits ----------
const tries = new Map();
function count(key, windowMs) {
  const now = Date.now(), list = (tries.get(key) || []).filter((t) => now - t < windowMs);
  tries.set(key, list);
  if (tries.size > 5000) for (const [k, v] of tries) if (!v.length || now - v[v.length - 1] > 36e5) tries.delete(k);
  return list;
}
const over = (key, max, windowMs) => count(key, windowMs).length >= max;
const mark = (key, windowMs) => count(key, windowMs).push(Date.now());
const WIN = 15 * 60e3;

// Wrong PINs are counted per visitor, plus a wider cap on all visitors together so addresses can't be rotated.
async function pinOk(pin, ip) {
  if (over("pin:" + ip, 8, WIN) || over("pin:*", 60, WIN)) return fail("Too many tries. Wait 15 minutes and try again.", 429);
  const s = await settings();
  if (!s || !s.pin_hash) return fail("This page isn't set up yet. Use the Set up tab.", 401);
  if (await bcrypt.compare(clip(pin, 20), s.pin_hash)) return { ok: true, s };
  mark("pin:" + ip, WIN); mark("pin:*", WIN);
  return fail("That PIN isn't right.", 401);
}
function setupCodeOk(given, ip) {
  if (over("code:" + ip, 6, WIN) || over("code:*", 30, WIN)) return fail("Too many tries. Wait 15 minutes and try again.", 429);
  const want = env("NEWARK_SETUP_CODE"), got = clip(given, 60);
  if (!want) return fail("Setup is closed right now. Contact HSW365 Media.", 403, { need_code: true });
  const h = (v) => crypto.createHash("sha256").update(v.toUpperCase()).digest();
  if (got && crypto.timingSafeEqual(h(want), h(got))) return { ok: true };
  if (got) { mark("code:" + ip, WIN); mark("code:*", WIN); }
  return fail(got ? "That setup code isn't right." : "Enter the setup code from HSW365 Media.", 403, { need_code: true });
}

// ---------- saving ----------
async function create(Model, key, prefix, data) {
  for (let i = 0; ; i++) {
    try { return await Model.create({ ...data, [key]: code(prefix) }); }
    catch (e) { if (e.code !== 11000 || !(e.keyPattern || {})[key] || i > 3) throw e; }
  }
}
async function saveLead(b, source) {
  const doc = {
    name: clip(b.name, 120), phone: clip(b.phone, 40), email: clip(b.email, 160), address: clip(b.address, 300), service: clip(b.service, 60) || "Other",
    urgency: clip(b.urgency, 40) || "Within 48 hours", preferred_date: clip(b.preferred_date, 40), details: clip(b.details, 4000), summary: clip(b.summary, 4000), source,
  };
  const conv = clip(b.conversation_id, 120);
  if (conv) {
    doc.conversation_id = conv;
    const had = await Lead.findOne({ conversation_id: conv }).lean();
    if (had) return had;
  }
  return create(Lead, "ticket", "NA", doc);
}

// Text and email the owner about something new. Never throws: the job is already saved.
async function alertOwner(body, needText) {
  const out = { texted: false, emailed: false };
  try {
    const o = await ownerContact(), nk = require("../routes/newark"), d = digits(o.owner_cell).slice(-10);
    const [t, e] = await Promise.all([
      (needText || o.alert_sms) && d.length === 10 && nk.smsReady() ? nk.sendSms("+1" + d, body).then(Boolean).catch((x) => { console.error("[newark portal] text:", x.message); return false; }) : false,
      o.owner_email && !needText ? require("./mailer").alertEmail(o.owner_email, "New Ark", body).catch(() => false) : false,
    ]);
    out.texted = !!t; out.emailed = !!e;
  } catch (e) { console.error("[newark portal] alert:", e.message); }
  return out;
}

const row = (d) => { const { _id, __v, conversation_id, ...r } = d; return { id: String(_id), ...r }; };
const settingsOut = (s) => { const o = { alert_sms: s.alert_sms !== false, ai_enabled: s.ai_enabled !== false }; for (const k of FIELDS) o[k] = s[k] || ""; return o; };
function cleanSettings(x) {
  const o = {};
  for (const k of FIELDS) if (typeof x[k] === "string") o[k] = clip(x[k], 200);
  if (o.stripe_link && !/^https:\/\//.test(o.stripe_link)) o.stripe_link = "";
  if (o.payout_method && !["zelle", "cashapp", "stripe"].includes(o.payout_method)) delete o.payout_method;
  for (const k of ["alert_sms", "ai_enabled"]) if (typeof x[k] === "boolean") o[k] = x[k];
  return o;
}
const badContact = (o) => (o.owner_email !== undefined && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(o.owner_email)) || (o.owner_cell !== undefined && digits(o.owner_cell).length < 10);
const write = (set) => Settings.findByIdAndUpdate("newark", { $set: set }, { upsert: true, new: true, setDefaultsOnInsert: true }).lean();

async function handle(b, { ip = "" } = {}) {
  b = b && typeof b === "object" ? b : {};
  switch (b.a) {
    case "lead": {
      if (clip(b.website, 200)) return { ok: true, ticket: code("NA") }; // hidden field: only bots fill it in
      if (!clip(b.name, 120) || digits(b.phone).length < 10) return fail("Add your name and a 10-digit phone number.");
      if (over("lead:" + ip, 8, WIN)) return fail("That's a lot of requests. Please call us instead.", 429);
      mark("lead:" + ip, WIN);
      const l = await saveLead(b, "website");
      const em = l.urgency === "Emergency";
      await alertOwner([`${em ? "EMERGENCY: " : ""}New Ark website request ${l.ticket}: ${l.name}, ${l.service}`, `When: ${l.urgency}${l.preferred_date ? ", wants " + l.preferred_date : ""}`,
        l.address && `Where: ${l.address}`, l.email && `Email: ${l.email}`, l.details && `Details: ${l.details.slice(0, 600)}`, `Call back: tel:${digits(l.phone).slice(-10)}`].filter(Boolean).join("\n"));
      return { ok: true, ticket: l.ticket };
    }
    case "pay": {
      const amount = Math.round(Number(b.amount) * 100) / 100;
      if (!clip(b.customer_name, 120) || !(amount > 0) || amount > 1e6) return fail("Add your name and the amount you sent.");
      if (over("pay:" + ip, 8, WIN)) return fail("Too many notices. Please call us instead.", 429);
      mark("pay:" + ip, WIN);
      const p = await create(Payment, "receipt", "PAY", {
        customer_name: clip(b.customer_name, 120), customer_phone: clip(b.customer_phone, 40), amount, method: ["zelle", "cashapp", "stripe"].includes(b.method) ? b.method : "zelle", invoice_ref: clip(b.invoice_ref, 80),
      });
      const d = digits(p.customer_phone).slice(-10);
      await alertOwner([`New Ark payment notice ${p.receipt}: ${p.customer_name} says they sent $${amount.toFixed(2)} by ${p.method}`, p.invoice_ref && `Invoice: ${p.invoice_ref}`,
        "Check that the money arrived, then mark it received on your owner page.", d.length === 10 && `Call back: tel:${d}`].filter(Boolean).join("\n"));
      return { ok: true, receipt: p.receipt };
    }
    case "claim": {
      const s = await settings();
      if (s && s.pin_hash) return fail("This page is already set up. Sign in with your PIN.", 409);
      if (!/^\d{6,10}$/.test(String(b.pin || ""))) return fail("Your PIN needs 6 to 10 digits.");
      const o = cleanSettings(b);
      if (!o.owner_name || !o.owner_email || !o.owner_cell || badContact(o)) return fail("Add your name, email and a 10-digit cell.");
      const c = setupCodeOk(b.claim_code, ip); if (!c.ok) return c;
      await write({ ...o, pin_hash: await bcrypt.hash(String(b.pin), 10) });
      const r = await alertOwner("New Ark: your owner page is on. New jobs will be texted to this number.", true);
      return { ok: true, texted: r.texted };
    }
    case "reset": {
      if (!/^\d{6,10}$/.test(String(b.pin || ""))) return fail("Your PIN needs 6 to 10 digits.");
      const c = setupCodeOk(b.claim_code, ip); if (!c.ok) return c;
      await write({ pin_hash: await bcrypt.hash(String(b.pin), 10) });
      return { ok: true };
    }
    case "login": {
      const a = await pinOk(b.pin, ip); if (!a.ok) return a;
      const [leads, payments] = await Promise.all([Lead.find().sort({ created_at: -1 }).limit(300).lean(), Payment.find().sort({ created_at: -1 }).limit(300).lean()]);
      return { ok: true, settings: settingsOut(a.s), leads: leads.map(row), payments: payments.map(row) };
    }
    case "update": {
      const a = await pinOk(b.pin, ip); if (!a.ok) return a;
      const o = cleanSettings(b.settings && typeof b.settings === "object" ? b.settings : {});
      if (badContact(o)) return fail("Check the email and the 10-digit cell.");
      await write(o);
      return { ok: true };
    }
    case "status": {
      const a = await pinOk(b.pin, ip); if (!a.ok) return a;
      const [M, list] = b.table === "leads" ? [Lead, LEAD_STATUS] : b.table === "payments" ? [Payment, PAY_STATUS] : [];
      if (!M || !list.includes(b.status) || !/^[a-f0-9]{24}$/.test(String(b.id || ""))) return fail("That status can't be saved.");
      const d = await M.updateOne({ _id: b.id }, { $set: { status: b.status } });
      return d.matchedCount ? { ok: true } : fail("That one isn't there any more. Tap Refresh.", 404);
    }
    case "test_alert": {
      const a = await pinOk(b.pin, ip); if (!a.ok) return a;
      if (over("test", 5, WIN)) return fail("Too many test texts. Wait a few minutes.", 429);
      mark("test", WIN);
      const r = await alertOwner("New Ark: this is your test text. New jobs will look like this.", true);
      return r.texted ? { ok: true } : fail("The text didn't go out. New jobs still reach you by email.", 502);
    }
    default: return fail("Unknown request.");
  }
}

async function hook(b) {
  if (require("mongoose").connection.readyState !== 1) throw new Error("database not connected"); // fail now, don't queue behind a call
  if (b.a === "owner_contact") return ownerContact();
  if (b.a === "billing_update") { const { a, ...rest } = b; await write({ billing: { ...(((await settings()) || {}).billing || {}), ...rest } }); return { ok: true }; }
  const l = await saveLead(b, b.a === "lead" ? "website" : "phone"); // the caller sends its own alert
  return { ok: true, ticket: l.ticket };
}

module.exports = { publicInfo, ownerContact, handle, hook, _tries: tries };
