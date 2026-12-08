/**
 * Inbound calls: SignalWire number rings -> ElevenLabs AI receptionist answers.
 *
 * SignalWire (LaML, Twilio-compatible) POSTs here when a client's CallTwin
 * number is called. We ask ElevenLabs to register the call against that
 * client's agent; ElevenLabs returns the LaML/TwiML that streams the call audio
 * to the agent. The agent's own tools save the job ticket to the client's portal.
 *
 * Number -> agent routing:
 *   INBOUND_AGENT_MAP  JSON, e.g. {"+18565943303":"agent_0801m3dq8s8hekkamghz1nx6s4tm"}
 *   INBOUND_DEFAULT_AGENT_ID  used when the dialed number isn't in the map
 */
const express = require("express");
const axios = require("axios");

const router = express.Router();
router.use(express.urlencoded({ extended: false }));

const NEW_ARK_AGENT = "agent_0801m3dq8s8hekkamghz1nx6s4tm";

function agentFor(toNumber) {
  let map = {};
  try { map = JSON.parse(process.env.INBOUND_AGENT_MAP || "{}"); } catch (e) {
    console.error("[inbound] INBOUND_AGENT_MAP is not valid JSON:", e.message);
  }
  const digits = (n) => String(n || "").replace(/\D/g, "").slice(-10);
  for (const [num, agent] of Object.entries(map)) {
    if (digits(num) && digits(num) === digits(toNumber)) return agent;
  }
  return process.env.INBOUND_DEFAULT_AGENT_ID || NEW_ARK_AGENT;
}

const { ownerContact, fallbackXml } = require("./newark");
const xml = (s) => String(s).replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" }[c]));
async function fallback(res, why, to) {
  console.error("[inbound] falling back:", why);
  const oc = await ownerContact().catch(() => null);
  res.type("text/xml").send(fallbackXml(oc && oc.owner_cell, to));
}

const BASE = () => (process.env.PUBLIC_BASE_URL || "https://calltwin.onrender.com").replace(/\/$/, "");
// Ring the client's owner, then take a voicemail that lands in their dashboard.
function clientFallbackXml(c, callerId) {
  const vm = `<Say voice="Polly.Matthew">Thanks for calling ${xml(/^new ark/i.test(c.businessName) ? "New, Ark Plumbing, Heating and Air Conditioning" : c.businessName)}. Please leave your name, number, and what you need after the tone, and we will call you right back.</Say>` +
    `<Record maxLength="180" timeout="60" finishOnKey="#" trim="do-not-trim" playBeep="true" action="${xml(BASE() + "/api/clients/voicemail?c=" + c._id)}" method="POST" /><Hangup/>`;
  // If the owner's cell IS the forwarded business line, dialing it would loop back here, so go straight to voicemail.
  const d10 = (n) => String(n || "").replace(/\D/g, "").slice(-10);
  const lines = [c.businessPhone, ...(c.forwardedLines || [])].map(d10);
  const loops = !!d10(c.ownerCell) && lines.includes(d10(c.ownerCell));
  // statusCallback tells CallTwin when the owner picks up, so only calls nobody answered become "missed call" alerts.
  const cb = xml(BASE() + "/api/clients/owner-answered?c=" + c._id);
  const dial = c.ownerCell && !loops ? `<Dial timeout="20" answerOnBridge="true" callerId="${xml(callerId)}"><Number statusCallbackEvent="answered" statusCallback="${cb}" statusCallbackMethod="POST">${xml(c.ownerCell)}</Number></Dial>` : "";
  return `<?xml version="1.0" encoding="UTF-8"?><Response>${dial}${vm}</Response>`;
}

// When each call was handed to the AI, so after-dial can tell a real conversation from an instant drop.
const aiHandoffs = new Map(); // CallSid -> ms timestamp
function markHandoff(sid) {
  if (!sid) return;
  for (const [k, t] of aiHandoffs) if (Date.now() - t > 2 * 3600e3) aiHandoffs.delete(k);
  aiHandoffs.set(sid, Date.now());
}
/**
 * True when the AI leg "completed" without ever talking to the caller: it picked up and dropped the
 * call at once (e.g. the voice provider is out of credits or down). Those calls must NOT be hung up;
 * they go on to ring the owner and take a voicemail.
 */
function aiDroppedCall(p) {
  const st = String(p.DialCallStatus || "").toLowerCase();
  if (st !== "completed" && st !== "answered") return false;
  const dur = p.DialCallDuration === undefined || p.DialCallDuration === "" ? NaN : Number(p.DialCallDuration);
  const t0 = aiHandoffs.get(p.CallSid);
  const elapsed = t0 ? Date.now() - t0 : NaN;
  if (!Number.isNaN(elapsed)) return elapsed < 3000;   // handed off, rang, "answered" and ended in under 3s
  if (!Number.isNaN(dur)) return dur <= 1;             // no timestamp (server restarted mid-call): trust the carrier's duration
  return false;
}

// Lines with no AI on the phone: the call rings the owner's cell, then takes a voicemail.
// New Ark's line is text-only (no AI receptionist on calls). VOICE_AI_OFF_NUMBERS overrides the list.
const voiceAiOff = (to) => String(process.env.VOICE_AI_OFF_NUMBERS === undefined ? "8565943303" : process.env.VOICE_AI_OFF_NUMBERS)
  .split(",").map((n) => n.replace(/\D/g, "").slice(-10)).filter(Boolean).includes(String(to || "").replace(/\D/g, "").slice(-10));

// Every call that goes to "ring the owner, then voicemail" is logged as a possible missed call right away.
// It is cleared if the owner answers, upgraded if the caller leaves a voicemail, and otherwise emailed as a missed call.
function trackMissed(c, sid, from) {
  if (!sid) return;
  require("./clients").trackMissedCall(c, sid, from).catch((e) => console.error("[inbound] missed-call log:", e.message));
}

async function handleClientCall(c, from, to, res, sid) {
  if (voiceAiOff(to) || !c.inService() || !c.aiEnabled || !c.elPhoneId) {
    console.log(`[inbound] client ${c.businessName}: ring owner (inService=${c.inService()} ai=${c.aiEnabled} sip=${!!c.elPhoneId})`);
    trackMissed(c, sid, from);
    return res.type("text/xml").send(clientFallbackXml(c, to));
  }
  const d10 = String(to).replace(/\D/g, "").slice(-10);
  const sip = `sip:+1${d10}@sip.rtc.elevenlabs.io:5060;transport=tcp`;
  console.log(`[inbound] client ${c.businessName}: SIP -> ${sip}`);
  const after = clientFallbackXml(c, to).replace(/^<\?xml[^>]*>\s*<Response>/, "").replace(/<\/Response>\s*$/, "");
  return res.type("text/xml").send(`<?xml version="1.0" encoding="UTF-8"?><Response><Dial answerOnBridge="true" timeout="30" callerId="${xml(from || to)}" action="${xml(BASE() + "/api/inbound/after-dial?c=" + c._id)}" method="POST"><Sip>${xml(sip)}</Sip></Dial>${after}</Response>`);
}

async function handleInbound(req, res) {
  const p = { ...req.query, ...req.body };
  const from = p.From || "";
  const to = p.To || process.env.SIGNALWIRE_PHONE_NUMBER || "";
  // A call that has already ended is a status ping, not a new call: nothing to route.
  if (/^(completed|busy|failed|no-answer|canceled)$/i.test(String(p.CallStatus || ""))) return res.type("text/xml").send(`<?xml version="1.0" encoding="UTF-8"?><Response/>`);
  // New Ark business line (908 forwards here): same CallTwin voicemail as the 888 number, never Joe's phone.
  if (String(to).replace(/\D/g, "").slice(-10) === "8565943303") return res.type("text/xml").send(`<?xml version="1.0" encoding="UTF-8"?><Response><Redirect method="POST">${xml(BASE() + "/api/newark/cover")}</Redirect></Response>`);
  markHandoff(p.CallSid);
  // CallTwin Sign-Up Line: hand to the sign-up agent; if it can't connect, ring HSW365, then voicemail.
  try {
    if (await require("../services/signupLine").isSignupLine(to)) {
      const d10 = String(to).replace(/\D/g, "").slice(-10);
      console.log(`[inbound] sign-up line call from ${from}`);
      return res.type("text/xml").send(`<?xml version="1.0" encoding="UTF-8"?><Response><Dial answerOnBridge="true" timeout="30" callerId="${xml(from || to)}" action="${xml(BASE() + "/api/inbound/after-dial?s=1")}" method="POST"><Sip>${xml(`sip:+1${d10}@sip.rtc.elevenlabs.io:5060;transport=tcp`)}</Sip></Dial></Response>`);
    }
  } catch (e) { console.error("[inbound] signup line:", e.message); }
  try {
    const c = await require("./clients").clientForNumber(to);
    if (c) return handleClientCall(c, from, to, res, p.CallSid);
  } catch (e) { console.error("[inbound] client lookup:", e.message); }
  if (voiceAiOff(to)) return fallback(res, "no AI on this line: ring the owner, then voicemail", to);
  const agentId = agentFor(to);
  const apiKey = process.env.ELEVENLABS_API_KEY;
  console.log(`[inbound] call ${p.CallSid || "?"} from ${from} to ${to} -> ${agentId}`);
  if (!apiKey) return fallback(res, "ELEVENLABS_API_KEY not set", to);
  if (agentId === NEW_ARK_AGENT) {
    const oc = await ownerContact().catch(() => null);
    if (oc && oc.ai_enabled === false) return fallback(res, "owner switched AI off", to);
  }
  // Preferred path: hand the call to ElevenLabs over SIP (number is registered there as a SIP trunk
  // and assigned to the agent). More reliable than media streams on SignalWire.
  const digits10 = String(to).replace(/\D/g, "").slice(-10);
  const sipNumbers = String(process.env.INBOUND_SIP_NUMBERS || "8565943303").split(",").map((n) => n.replace(/\D/g, "").slice(-10));
  if (process.env.INBOUND_MODE !== "stream" && sipNumbers.includes(digits10)) {
    const sip = `sip:+1${digits10}@sip.rtc.elevenlabs.io:5060;transport=tcp`;
    const oc = await ownerContact().catch(() => null);
    const after = fallbackXml(oc && oc.owner_cell, to).replace(/^<\?xml[^>]*>\s*<Response>/, "").replace(/<\/Response>\s*$/, "");
    console.log(`[inbound] SIP -> ${sip}`);
    const base = (process.env.PUBLIC_BASE_URL || "https://calltwin.onrender.com").replace(/\/$/, "");
    return res.type("text/xml").send(
      `<?xml version="1.0" encoding="UTF-8"?><Response><Dial answerOnBridge="true" timeout="30" callerId="${xml(from || to)}" action="${xml(base + "/api/inbound/after-dial")}" method="POST"><Sip>${xml(sip)}</Sip></Dial>${after}</Response>`
    );
  }

  try {
    const r = await axios.post(
      "https://api.elevenlabs.io/v1/convai/twilio/register-call",
      { agent_id: agentId, from_number: from, to_number: to, direction: "inbound" },
      { headers: { "xi-api-key": apiKey, "Content-Type": "application/json" }, timeout: 8000, responseType: "text" }
    );
    const twiml = typeof r.data === "string" ? r.data : String(r.data);
    if (!twiml.includes("<Response")) return fallback(res, "unexpected register-call body: " + twiml.slice(0, 200), to);
    res.type("text/xml").send(twiml);
  } catch (e) {
    const detail = e.response ? `${e.response.status} ${String(e.response.data).slice(0, 300)}` : e.message;
    fallback(res, "register-call failed: " + detail, to);
  }
}

router.post("/voice", handleInbound);
// After the SIP leg ends: hang up if Marcus handled it, otherwise fall back to owner cell + voicemail.
router.post("/after-dial", async (req, res) => {
  const p = { ...req.query, ...req.body };
  const st = String(p.DialCallStatus || "").toLowerCase();
  const dropped = aiDroppedCall(p);
  aiHandoffs.delete(p.CallSid);
  console.log(`[inbound] after-dial ${p.CallSid || "?"}: ${st}${dropped ? " (AI dropped the call at once -> ringing the owner, then voicemail)" : ""}`);
  if (!dropped && (st === "completed" || st === "answered")) return res.type("text/xml").send(`<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>`);
  if (p.s) { // sign-up line: AI couldn't connect -> ring HSW365, then take a voicemail
    const admin = "+1" + String(process.env.CALLTWIN_ADMIN_CELL || "8567968081").replace(/\D/g, "").slice(-10);
    return res.type("text/xml").send(`<?xml version="1.0" encoding="UTF-8"?><Response><Dial timeout="25" callerId="${xml(p.To || "")}">${xml(admin)}</Dial><Say voice="Polly.Matthew">Thanks for calling CallTwin. Leave your name, business and number after the tone and we will call you right back.</Say><Record maxLength="120" timeout="60" finishOnKey="#" trim="do-not-trim" playBeep="true" action="${xml(BASE() + "/api/inbound/signup-voicemail")}" method="POST" /><Hangup/></Response>`);
  }
  if (p.c) {
    const c = await require("../models/Client").findById(p.c).catch(() => null);
    if (c) { trackMissed(c, p.CallSid, p.From); return res.type("text/xml").send(clientFallbackXml(c, p.To || "")); }
  }
  await fallback(res, "SIP leg " + (dropped ? "dropped at once" : st || "failed"), p.To || "");
});
router.get("/voice", handleInbound);
router.post("/signup-voicemail", async (req, res) => {
  const p = { ...req.query, ...req.body };
  res.type("text/xml").send(`<?xml version="1.0" encoding="UTF-8"?><Response><Say voice="Polly.Matthew">Got it. We will call you back shortly. Goodbye.</Say><Hangup/></Response>`);
  if (!p.RecordingUrl) return;
  try {
    const admin = "+1" + String(process.env.CALLTWIN_ADMIN_CELL || "8567968081").replace(/\D/g, "").slice(-10);
    const { sendSms, smsReady } = require("./newark");
    if (smsReady()) await sendSms(admin, `CallTwin sign-up line voicemail from ${p.From || "unknown"} (${p.RecordingDuration || "?"}s): ${p.RecordingUrl}.mp3`);
  } catch (e) { console.error("[inbound] signup voicemail:", e.message); }
});

// Quick check in a browser: which agent a number routes to, and whether keys are present.
// Inbound TEXTS on a CallTwin number -> forwarded to the owner's cell (default: New Ark / Joe).
// SignalWire: Phone Numbers > the number > Messaging route > cXML Webhook > POST https://calltwin.onrender.com/api/inbound/sms-forward
// Target: env SMS_FORWARD_TO, else the New Ark owner cell, else Joe's cell. The text is sent back out from the number that received it.
async function smsForward(req, res) {
  const b = Object.assign({}, req.query, req.body);
  const e164 = (n) => { const d = String(n || "").replace(/\D/g, ""); return d.length === 10 ? "+1" + d : d.length === 11 && d[0] === "1" ? "+" + d : ""; };
  const oc = await ownerContact().catch(() => null);
  const target = e164(process.env.SMS_FORWARD_TO) || e164(oc && oc.owner_cell) || "+12013498663";
  const from = e164(b.To);
  const text = `Text from ${b.From || "unknown"}: ${String(b.Body || "").trim() || "(no text)"}`.slice(0, 1400);
  console.log("[inbound] sms-forward", b.From, "->", target);
  if (!from || from === target) return res.type("text/xml").send('<?xml version="1.0" encoding="UTF-8"?><Response/>');
  res.type("text/xml").send(`<?xml version="1.0" encoding="UTF-8"?><Response><Message from="${xml(from)}" to="${xml(target)}">${xml(text)}</Message></Response>`);
}
router.post("/sms-forward", smsForward);
router.get("/sms-forward", smsForward);

router.get("/status", async (req, res) => {
  if (req.query.refresh === "1") await ensureInboundRouting().catch(() => {});
  const to = req.query.to || process.env.SIGNALWIRE_PHONE_NUMBER || "";
  res.json({
    number: to,
    agent: agentFor(to),
    elevenlabs_key: !!process.env.ELEVENLABS_API_KEY,
    signalwire: !!(process.env.SIGNALWIRE_PROJECT_ID && process.env.SIGNALWIRE_API_TOKEN && (process.env.SIGNALWIRE_SPACE || process.env.SIGNALWIRE_SPACE_URL)),
    voice_url: (process.env.PUBLIC_BASE_URL || "") + "/api/inbound/voice",
    routing: routingState,
  });
});

/**
 * On boot, point the CallTwin SignalWire number(s) at /api/inbound/voice so
 * inbound calls reach the AI receptionist. Idempotent; never crashes the server.
 */
let routingState = { done: false };
async function ensureInboundRouting() {
  const projectId = process.env.SIGNALWIRE_PROJECT_ID;
  const token = process.env.SIGNALWIRE_API_TOKEN;
  const space = (process.env.SIGNALWIRE_SPACE || process.env.SIGNALWIRE_SPACE_URL || "").trim().replace(/^https?:\/\//, "").replace(/\/$/, "");
  const base = (process.env.PUBLIC_BASE_URL || "https://calltwin.onrender.com").replace(/\/$/, "");
  if (!projectId || !token || !space) { routingState = { done: false, error: "SignalWire env vars missing" }; return; }

  let numbers = [];
  try { numbers = Object.keys(JSON.parse(process.env.INBOUND_AGENT_MAP || "{}")); } catch (_) {}
  if (process.env.SIGNALWIRE_PHONE_NUMBER) numbers.push(process.env.SIGNALWIRE_PHONE_NUMBER);
  if (!numbers.length) numbers.push("+18565943303");
  const want = `${base}/api/inbound/voice`;
  const api = `https://${space}/api/laml/2010-04-01/Accounts/${projectId}/IncomingPhoneNumbers`;
  const auth = { username: projectId, password: token };
  const results = [];

  // List every number in the project once and match by last 10 digits (filters differ between accounts).
  let owned = [];
  try {
    let url = `${api}.json?PageSize=100`;
    for (let page = 0; url && page < 10; page++) {
      const r = await axios.get(url.startsWith("http") ? url : `https://${space}${url}`, { auth, timeout: 10000 });
      owned = owned.concat(r.data.incoming_phone_numbers || []);
      url = r.data.next_page_uri || null;
    }
  } catch (e) {
    const detail = e.response ? `${e.response.status} ${JSON.stringify(e.response.data).slice(0, 200)}` : e.message;
    routingState = { done: false, at: new Date().toISOString(), error: "list numbers failed: " + detail };
    console.log("[inbound] routing:", JSON.stringify(routingState));
    return;
  }
  const last10 = (n) => String(n || "").replace(/\D/g, "").slice(-10);
  // Newer SignalWire spaces keep numbers in the Relay REST API; check it too.
  let relay = [];
  try {
    const r = await axios.get(`https://${space}/api/relay/rest/phone_numbers?page_size=100`, { auth, timeout: 10000 });
    relay = r.data.data || [];
  } catch (e) {
    console.log("[inbound] relay list failed:", e.response ? e.response.status : e.message);
  }
  for (const raw of [...new Set(numbers.map(last10))]) {
    const e164 = "+1" + raw;
    const rec = owned.find((n) => last10(n.phone_number) === raw);
    if (!rec) {
      const rr = relay.find((n) => last10(n.number) === raw);
      // Not a SignalWire number: it's the client's own carrier line (e.g. a client's office line),
      // call-forwarded at their carrier to a CallTwin number. Nothing to point here — not an error.
      if (!rr) { results.push({ number: e164, ok: true, forwarded: true, note: "external carrier line; forward it to a CallTwin number" }); continue; }
      try {
        if (rr.call_handler === "laml_webhooks" && rr.call_request_url === want) { results.push({ number: e164, ok: true, changed: false, api: "relay" }); continue; }
        await axios.put(`https://${space}/api/relay/rest/phone_numbers/${rr.id}`,
          { call_handler: "laml_webhooks", call_request_url: want, call_request_method: "POST" },
          { auth, headers: { "Content-Type": "application/json" }, timeout: 10000 });
        results.push({ number: e164, ok: true, changed: true, api: "relay", was: rr.call_handler || null });
      } catch (e) {
        const detail = e.response ? `${e.response.status} ${JSON.stringify(e.response.data).slice(0, 200)}` : e.message;
        results.push({ number: e164, ok: false, api: "relay", error: detail });
      }
      continue;
    }
    try {
      if (rec.voice_url === want && (rec.voice_method || "POST").toUpperCase() === "POST") {
        results.push({ number: e164, ok: true, changed: false }); continue;
      }
      await axios.post(`${api}/${rec.sid}.json`, new URLSearchParams({ VoiceUrl: want, VoiceMethod: "POST" }).toString(),
        { auth, headers: { "Content-Type": "application/x-www-form-urlencoded" }, timeout: 10000 });
      results.push({ number: e164, ok: true, changed: true, was: rec.voice_url || null });
    } catch (e) {
      const detail = e.response ? `${e.response.status} ${JSON.stringify(e.response.data).slice(0, 200)}` : e.message;
      results.push({ number: e164, ok: false, error: detail });
    }
  }
  const ownedList = [...new Set(owned.map((n) => n.phone_number).concat(relay.map((n) => n.number)))];
  routingState = { done: results.some((r) => r.ok && !r.forwarded), at: new Date().toISOString(), voice_url: want, results, owned: ownedList };
  const bad = results.filter((r) => !r.ok);
  (bad.length ? console.error : console.log)("[inbound] routing:", JSON.stringify(routingState));
}

module.exports = { router, ensureInboundRouting, aiDroppedCall, markHandoff };
