/**
 * Mail relay for the HSW365 Sales Autopilot (repo HSW365/iRUN, engine/sales.py).
 *
 * iRun runs on GitHub Actions but has no Gmail login of its own, so it sends and reads mail through the mailbox
 * this server already uses for CallTwin alerts (GMAIL_USER + GMAIL_APP_PASSWORD).
 *
 *   POST /api/relay/send    { to, subject, html, text, inReplyTo }  -> { ok, messageId }
 *   GET  /api/relay/inbox?days=3                                     -> { messages: [{ messageId, from, subject, date, text }] }
 *   GET  /api/relay/health                                           -> { ready, user }
 *   POST /api/relay/lookup | /call | /chat  (iRun Calls, see below)
 *
 * Auth: header x-relay-token must equal env RELAY_TOKEN. Without RELAY_TOKEN set, every call is refused.
 * Two narrower keys for the other HSW365 apps: RELAY_APP_KEY may only use /send, /ai and /health; RELAY_AI_KEY only /ai, /stt and /tts.
 * RELAY_APP_KEY never emails NEWARK_OWNER_EMAIL or anyone in MAIL_BLOCK (comma separated).
 */
const express = require("express");
const crypto = require("crypto");

const router = express.Router();
router.use(express.json({ limit: "512kb" }));

const env = (k) => String(process.env[k] || "").trim();
const user = () => env("GMAIL_USER") || env("SMTP_USER");
const pass = () => (env("GMAIL_APP_PASSWORD") || env("SMTP_PASS")).replace(/\s+/g, "");

router.use((req, res, next) => {
  const got = Buffer.from(String(req.get("x-relay-token") || ""));
  const is = (k) => { const w = Buffer.from(env(k)); return w.length > 0 && w.length === got.length && crypto.timingSafeEqual(w, got); };
  if (!env("RELAY_TOKEN") && !env("RELAY_APP_KEY") && !env("RELAY_AI_KEY")) return res.status(503).json({ error: "relay off" });
  if (is("RELAY_TOKEN")) return next();
  const path = req.path.replace(/\/+$/, "");
  if (is("RELAY_APP_KEY") && ["/send", "/ai", "/stt", "/tts", "/health"].includes(path)) { req.appKey = true; return next(); }
  if (is("RELAY_AI_KEY") && ["/ai", "/stt", "/tts"].includes(path)) return next();
  res.status(401).json({ error: "unauthorized" });
});

let transport = null, transportKey = "";
function smtp() {
  const key = user() + "|" + pass().length;
  if (!transport || transportKey !== key) {
    transport = require("nodemailer").createTransport({
      host: env("SMTP_HOST") || "smtp.gmail.com", port: Number(env("SMTP_PORT") || 465), secure: true,
      auth: { user: user(), pass: pass() }, connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 30000,
    });
    transportKey = key;
  }
  return transport;
}

router.get("/health", (req, res) => res.json({ ready: !!(user() && pass()), user: user() }));

router.post("/send", async (req, res) => {
  const { to, subject, html, text, inReplyTo, fromName } = req.body || {};
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(to || "")) || !subject || !(html || text)) {
    return res.status(400).json({ error: "to, subject and html or text are required" });
  }
  const blocked = (env("NEWARK_OWNER_EMAIL") + "," + env("MAIL_BLOCK")).toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);
  if (req.appKey && blocked.includes(String(to).trim().toLowerCase())) return res.status(422).json({ error: "this address is on the do-not-email list", kind: "blocked" });
  if (!user() || !pass()) return res.status(503).json({ error: "mailbox not configured on the server" });
  try {
    const headers = { "List-Unsubscribe": `<mailto:${user()}?subject=unsubscribe>` };
    const info = await smtp().sendMail({
      from: { name: String(fromName || "Elvin Torres Sr. | HSW365 Media").slice(0, 80), address: user() },
      to: String(to).trim(), subject: String(subject).replace(/[\r\n]+/g, " ").slice(0, 200),
      text: text ? String(text).slice(0, 50000) : undefined, html: html ? String(html).slice(0, 200000) : undefined,
      inReplyTo: inReplyTo || undefined, references: inReplyTo || undefined, headers,
    });
    res.json({ ok: true, messageId: info.messageId });
  } catch (e) {
    const code = e.responseCode || 0;
    // 5xx about the recipient = bad address; anything else = mailbox/server problem the caller should stop on.
    const kind = code >= 550 && code < 560 && /recipient|user|mailbox|address/i.test(String(e.response || "")) ? "recipient" : "server";
    console.error("[relay] send failed:", code, String(e.message).slice(0, 200));
    res.status(kind === "recipient" ? 422 : 502).json({ error: String(e.response || e.message).slice(0, 300), kind });
  }
});

router.get("/inbox", async (req, res) => {
  if (!user() || !pass()) return res.status(503).json({ error: "mailbox not configured on the server" });
  const days = Math.min(Math.max(Number(req.query.days) || 3, 1), 14);
  const { ImapFlow } = require("imapflow");
  const { simpleParser } = require("mailparser");
  const client = new ImapFlow({ host: env("IMAP_HOST") || "imap.gmail.com", port: 993, secure: true,
    auth: { user: user(), pass: pass() }, logger: false });
  const out = [];
  try {
    await client.connect();
    const lock = await client.getMailboxLock("INBOX");
    try {
      const since = new Date(Date.now() - days * 864e5);
      const uids = await client.search({ since }, { uid: true });
      for (const uid of (uids || []).slice(-300)) {
        const msg = await client.fetchOne(uid, { source: true }, { uid: true });
        if (!msg || !msg.source) continue;
        const p = await simpleParser(msg.source);
        out.push({
          messageId: p.messageId || "", from: (p.from && p.from.value && p.from.value[0] && p.from.value[0].address) || "",
          subject: p.subject || "", date: p.date ? p.date.toISOString() : "",
          text: String(p.text || (p.html ? String(p.html).replace(/<[^>]+>/g, " ") : "")).slice(0, 8000),
        });
      }
    } finally { lock.release(); }
    await client.logout();
    res.json({ messages: out });
  } catch (e) {
    try { await client.logout(); } catch (_) {}
    console.error("[relay] inbox failed:", String(e.message).slice(0, 200));
    res.status(502).json({ error: String(e.message).slice(0, 300) });
  }
});

/* ---------------- iRun Calls (AI sales caller in HSW365/iRUN) ----------------
 * iRun runs its caller on GitHub Actions and a Supabase function; it uses this server's SignalWire login and
 * AI provider so no second set of keys is needed.
 *   POST /api/relay/lookup { phone }                 -> { linetype }   carrier check (landline / wireless / voip)
 *   POST /api/relay/call   { to, url, statusUrl }    -> { sid }        outbound call from the iRun line only,
 *                                                                       answered by the iRun voice function only
 *   POST /api/relay/chat   { system, messages }      -> { text }       one reply from this server's AI provider
 */
const IRUN_VOICE = "https://lsxdlmrjrcivxwgfkpop.supabase.co/functions/v1/irun-voice?";
const IRUN_FROM = () => env("IRUN_CALL_FROM") || "+18882067491";
const swSpace = () => (env("SIGNALWIRE_SPACE") || env("SIGNALWIRE_SPACE_URL")).replace(/^https?:\/\//, "").replace(/\/+$/, "");
const swAuth = () => ({ username: env("SIGNALWIRE_PROJECT_ID"), password: env("SIGNALWIRE_API_TOKEN") });
const e164 = (raw) => { let d = String(raw || "").replace(/\D/g, ""); if (d.length === 11 && d[0] === "1") d = d.slice(1); return d.length === 10 && /^[2-9]\d{2}[2-9]/.test(d) ? "+1" + d : null; };
let irunCalls = []; // timestamps, to cap the dial rate

router.post("/lookup", async (req, res) => {
  const phone = e164((req.body || {}).phone);
  if (!phone) return res.status(400).json({ error: "bad phone" });
  if (!swSpace() || !env("SIGNALWIRE_PROJECT_ID") || !env("SIGNALWIRE_API_TOKEN")) return res.status(503).json({ error: "SignalWire not configured" });
  try {
    const axios = require("axios");
    const r = await axios.get(`https://${swSpace()}/api/relay/rest/lookup/phone_number/${encodeURIComponent(phone)}`,
      { params: { include: "carrier" }, auth: swAuth(), timeout: 20000 });
    res.json({ linetype: String((r.data && r.data.carrier && r.data.carrier.linetype) || "").toLowerCase() || "unknown" });
  } catch (e) {
    const st = (e.response && e.response.status) || 502;
    console.error("[relay] lookup failed:", st, String(e.message).slice(0, 160));
    res.status(st === 401 || st === 403 ? 502 : st).json({ error: "lookup failed", status: st });
  }
});

router.post("/call", async (req, res) => {
  const b = req.body || {};
  const to = e164(b.to), url = String(b.url || ""), statusUrl = String(b.statusUrl || "");
  if (!to) return res.status(400).json({ error: "bad number" });
  if (!url.startsWith(IRUN_VOICE) || (statusUrl && !statusUrl.startsWith(IRUN_VOICE))) return res.status(400).json({ error: "calls may only be answered by the iRun voice function" });
  const now = Date.now();
  irunCalls = irunCalls.filter((t) => now - t < 3600e3);
  if (irunCalls.length >= Number(env("IRUN_CALLS_PER_HOUR") || 60)) return res.status(429).json({ error: "hourly call cap reached" });
  try {
    const { RestClient } = require("@signalwire/compatibility-api");
    const sw = RestClient(env("SIGNALWIRE_PROJECT_ID"), env("SIGNALWIRE_API_TOKEN"), { signalwireSpaceUrl: swSpace() });
    const call = await sw.calls.create({
      // Async machine detection: Maya greets the moment a person picks up (no dead air), and an answering
      // machine is reported to the status URL so the iRun function can end that call.
      to, from: IRUN_FROM(), url, method: "POST", timeout: 25, machineDetection: "Enable",
      ...(statusUrl ? { asyncAmd: "true", asyncAmdStatusCallback: statusUrl + "&amd=1", asyncAmdStatusCallbackMethod: "POST" } : {}),
      ...(statusUrl ? { statusCallback: statusUrl, statusCallbackMethod: "POST", statusCallbackEvent: ["completed"] } : {}),
    });
    irunCalls.push(now);
    res.json({ sid: call.sid });
  } catch (e) {
    console.error("[relay] call failed:", String(e.message).slice(0, 200));
    res.status(502).json({ error: String(e.message).slice(0, 200) });
  }
});

// Read-only: what iRun's calls cost (SignalWire's own price per call), for the owner's call log.
router.post("/call-costs", async (req, res) => {
  const sids = (Array.isArray((req.body || {}).sids) ? req.body.sids : []).filter((x) => /^[\w-]{10,64}$/.test(String(x))).slice(0, 100);
  try {
    const { RestClient } = require("@signalwire/compatibility-api");
    const sw = RestClient(env("SIGNALWIRE_PROJECT_ID"), env("SIGNALWIRE_API_TOKEN"), { signalwireSpaceUrl: swSpace() });
    const out = [];
    for (const sid of sids) {
      try {
        const c = await sw.calls(sid).fetch();
        if (c.from !== IRUN_FROM()) continue; // only calls from the iRun line
        out.push({ sid, status: c.status, duration: Number(c.duration || 0), price: c.price == null ? null : Math.abs(Number(c.price)), unit: c.priceUnit || "USD" });
      } catch (e) { out.push({ sid, error: String(e.message).slice(0, 80) }); }
    }
    res.json({ calls: out });
  } catch (e) {
    res.status(502).json({ error: String(e.message).slice(0, 200) });
  }
});

router.post("/chat", async (req, res) => {
  const b = req.body || {};
  const base = env("CHAT_BASE_URL").replace(/\/+$/, ""), model = env("CHAT_MODEL").split(",").map((s) => s.trim()).filter(Boolean)[0];
  if (!base || !model) return res.status(503).json({ error: "no AI provider" });
  const messages = Array.isArray(b.messages) ? b.messages.slice(-24).map((m) => ({ role: m && m.role === "assistant" ? "assistant" : "user", content: String((m && m.content) || "").slice(0, 2000) })) : [];
  try {
    const axios = require("axios");
    const r = await axios.post(`${base}/chat/completions`, {
      model, max_tokens: Math.min(Number(b.max_tokens) || 300, 600), temperature: 0.5,
      messages: [{ role: "system", content: String(b.system || "").slice(0, 12000) }, ...messages],
    }, { headers: { "content-type": "application/json", ...(env("CHAT_API_KEY") ? { Authorization: `Bearer ${env("CHAT_API_KEY")}` } : {}) }, timeout: Math.min(Number(b.timeout_ms) || 8000, 15000) });
    res.json({ text: String((r.data.choices && r.data.choices[0] && r.data.choices[0].message && r.data.choices[0].message.content) || "").trim(), model });
  } catch (e) {
    console.error("[relay] chat failed:", (e.response && e.response.status) || "", String(e.message).slice(0, 160));
    res.status(502).json({ error: "ai failed" });
  }
});

/* POST /api/relay/ai { system, messages, max_tokens, json, temperature } -> { text }
 * Longer answers for the HSW365 apps (Promo Engine, Truth Be Told). Capped so these apps can never use up the AI allowance
 * that answers customers' calls and chats: AI_APPS_PER_MINUTE (default 10) and AI_APPS_PER_DAY (default 400). */
let aiUses = [];
/* One camera picture with the question: { image: "data:image/jpeg;base64,..." , system_seen, system_unseen }. A model that can see answers
 * first; if none can, the normal models answer without the picture and are told so. Pictures are never saved or logged. */
const SEEING = ["qwen/qwen3.8-27b", "qwen/qwen3.6-27b", "meta-models/muse-spark-open", "meta-llama/llama-4-maverick-17b-128e-instruct", "meta-llama/llama-4-scout-17b-16e-instruct"];
let seeing = { at: 0, list: [] };
async function seeingModels(base) {
  if (env("VISION_MODEL")) return env("VISION_MODEL").split(",").map((s) => s.trim()).filter(Boolean);
  if (Date.now() - seeing.at < 36e5) return seeing.list;
  seeing.at = Date.now() - 33e5; // after a failed look-up, try again in 5 minutes
  try {
    const r = await fetch(`${base}/models`, { headers: env("CHAT_API_KEY") ? { Authorization: `Bearer ${env("CHAT_API_KEY")}` } : {}, signal: AbortSignal.timeout(4000) });
    if (r.ok) { const have = new Set(((await r.json()).data || []).map((m) => m.id)); seeing = { at: Date.now(), list: SEEING.filter((m) => have.has(m)) }; console.log("[relay] models that can see:", seeing.list.join(", ") || "none"); }
  } catch (e) { console.error("[relay] model list failed:", String(e.message).slice(0, 120)); }
  return seeing.list;
}
router.post("/ai", async (req, res) => {
  const b = req.body || {}, now = Date.now();
  const base = env("CHAT_BASE_URL").replace(/\/+$/, ""), models = env("CHAT_MODEL").split(",").map((s) => s.trim()).filter(Boolean);
  if (!base || !models.length) return res.status(503).json({ error: "no AI provider" });
  const messages = Array.isArray(b.messages) ? b.messages.slice(-26).map((m) => ({ role: m && m.role === "assistant" ? "assistant" : "user", content: String((m && m.content) || "").slice(0, 60000) })).filter((m) => m.content) : [];
  if (!messages.length) return res.status(400).json({ error: "messages required" });
  aiUses = aiUses.filter((t) => now - t < 864e5);
  if (aiUses.length >= Number(env("AI_APPS_PER_DAY") || 400) || aiUses.filter((t) => now - t < 6e4).length >= Number(env("AI_APPS_PER_MINUTE") || 10)) return res.status(429).json({ error: "The AI is busy. Try again in a minute." });
  aiUses.push(now);
  const axios = require("axios"), end = now + Math.min(Math.max(Number(b.timeout_ms) || 45000, 3000), 60000);
  let status = 502;
  const image = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]{100,280000}$/.test(String(b.image || "")) ? b.image : null, last = messages[messages.length - 1];
  if (image && last.role === "user") for (const model of (await seeingModels(base)).slice(0, 2)) {
    const left = Math.min(end - Date.now() - 4000, 9000);
    if (left < 1500) break;
    try {
      const r = await axios.post(`${base}/chat/completions`, {
        model, max_tokens: Math.min(Number(b.max_tokens) || 1000, 6000), temperature: 0.7, ...(/qwen/.test(model) ? { reasoning_effort: "none" } : {}),
        messages: [{ role: "system", content: String(b.system || "").slice(0, 40000) + String(b.system_seen || "").slice(0, 3000) }, ...messages.slice(0, -1),
          { role: "user", content: [{ type: "text", text: last.content }, { type: "image_url", image_url: { url: image } }] }],
      }, { headers: { "content-type": "application/json", ...(env("CHAT_API_KEY") ? { Authorization: `Bearer ${env("CHAT_API_KEY")}` } : {}) }, timeout: left });
      const c = r.data && r.data.choices && r.data.choices[0], text = String((c && c.message && c.message.content) || "").replace(/<think>[\s\S]*?(<\/think>|$)/g, "").trim();
      if (text) return res.json({ text, model, seen: true });
    } catch (e) { console.error("[relay] seeing failed:", model, (e.response && e.response.status) || "", String((e.response && e.response.data && e.response.data.error && e.response.data.error.message) || e.message).slice(0, 200)); }
  }
  if (b.system_unseen) b.system = String(b.system || "") + String(b.system_unseen).slice(0, 3000);
  for (const model of models) {
    const left = end - Date.now();
    if (left < 1500) break;
    try {
      const r = await axios.post(`${base}/chat/completions`, {
        model, max_tokens: Math.min(Number(b.max_tokens) || 1000, 6000), temperature: Math.max(0, Math.min(1.2, Number(b.temperature == null ? 0.7 : b.temperature) || 0)),
        ...(env("CHAT_REASONING_EFFORT") ? { reasoning_effort: env("CHAT_REASONING_EFFORT") } : {}),
        ...(b.json ? { response_format: { type: "json_object" } } : {}),
        messages: [...(b.system ? [{ role: "system", content: String(b.system).slice(0, 40000) }] : []), ...messages],
      }, { headers: { "content-type": "application/json", ...(env("CHAT_API_KEY") ? { Authorization: `Bearer ${env("CHAT_API_KEY")}` } : {}) }, timeout: left });
      const c = r.data && r.data.choices && r.data.choices[0], text = String((c && c.message && c.message.content) || "").trim();
      if (text) return res.json({ text, model });
    } catch (e) {
      const st = e.response && e.response.status;
      if (st === 429) status = 429;
      console.error("[relay] ai failed:", model, st || "", String((e.response && e.response.data && e.response.data.error && e.response.data.error.message) || e.message).slice(0, 160));
    }
  }
  res.status(status).json({ error: status === 429 ? "The AI is busy. Try again in a minute." : "The AI did not answer. Try again." });
});

/* Voice for the HSW365 apps, on the same AI account (OpenAI-style audio endpoints).
 *   POST /api/relay/stt  raw audio, header x-audio-type       -> { text }
 *   POST /api/relay/tts  { text (200 characters or less) }    -> audio/wav
 * Capped by the minute and day, so voicemail notes and customers' calls always keep their share. */
const audioUses = { stt: [], tts: [] };
function audioRoom(kind, perMinute, perDay) {
  const now = Date.now(), list = (audioUses[kind] = audioUses[kind].filter((t) => now - t < 864e5));
  if (list.length >= perDay || list.filter((t) => now - t < 6e4).length >= perMinute) return false;
  list.push(now); return true;
}
const audioBase = () => (env("STT_BASE_URL") || env("CHAT_BASE_URL")).replace(/\/+$/, "");
const audioKey = () => env("STT_API_KEY") || env("CHAT_API_KEY");
const AUDIO_EXT = { "audio/webm": "webm", "audio/mp4": "m4a", "video/mp4": "mp4", "audio/x-m4a": "m4a", "audio/ogg": "ogg", "audio/wav": "wav", "audio/mpeg": "mp3" };

router.post("/stt", express.raw({ type: "application/octet-stream", limit: "2mb" }), async (req, res) => {
  const type = String(req.get("x-audio-type") || "").toLowerCase(), ext = AUDIO_EXT[type];
  if (!ext || !Buffer.isBuffer(req.body) || req.body.length < 100) return res.status(400).json({ error: "audio required" });
  if (!audioBase() || !audioKey()) return res.status(503).json({ error: "no speech provider" });
  if (!audioRoom("stt", Number(env("STT_APPS_PER_MINUTE") || 10), Number(env("STT_APPS_PER_DAY") || 500))) return res.status(429).json({ error: "busy" });
  try {
    const form = new FormData();
    form.append("file", new Blob([req.body], { type }), "voice." + ext);
    form.append("model", env("STT_MODEL") || "whisper-large-v3-turbo");
    form.append("response_format", "json");
    const r = await fetch(`${audioBase()}/audio/transcriptions`, { method: "POST", headers: { Authorization: `Bearer ${audioKey()}` }, body: form, signal: AbortSignal.timeout(20000) });
    if (!r.ok) { console.error("[relay] stt failed:", r.status, (await r.text()).slice(0, 200)); return res.status(r.status === 429 ? 429 : 502).json({ error: "speech failed" }); }
    res.json({ text: String((await r.json()).text || "").trim().slice(0, 5000) });
  } catch (e) { console.error("[relay] stt failed:", String(e.message).slice(0, 160)); res.status(502).json({ error: "speech failed" }); }
});

router.post("/tts", async (req, res) => {
  const text = String((req.body || {}).text || "").replace(/\s+/g, " ").trim();
  if (!text || text.length > 200) return res.status(400).json({ error: "1 to 200 characters" });
  if (!audioBase() || !audioKey()) return res.status(503).json({ error: "no speech provider" });
  if (!audioRoom("tts", Number(env("TTS_APPS_PER_MINUTE") || 10), Number(env("TTS_APPS_PER_DAY") || 100))) return res.status(429).json({ error: "busy" });
  try {
    const r = await fetch(`${audioBase()}/audio/speech`, { method: "POST", headers: { "content-type": "application/json", Authorization: `Bearer ${audioKey()}` },
      body: JSON.stringify({ model: env("TTS_MODEL") || "canopylabs/orpheus-v1-english", voice: env("TTS_VOICE") || "daniel", input: text, response_format: "wav" }), signal: AbortSignal.timeout(15000) });
    if (!r.ok) { console.error("[relay] tts failed:", r.status, (await r.text()).slice(0, 240)); return res.status(r.status === 429 ? 429 : 502).json({ error: "voice failed" }); }
    res.set("content-type", "audio/wav").send(Buffer.from(await r.arrayBuffer()));
  } catch (e) { console.error("[relay] tts failed:", String(e.message).slice(0, 160)); res.status(502).json({ error: "voice failed" }); }
});

module.exports = { router };
