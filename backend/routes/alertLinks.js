// Pages behind the buttons in owner alert emails. Many mail apps do nothing on a tel: link or a raw
// SignalWire recording address, so the email links to these ordinary web pages instead.
const router = require("express").Router();
const crypto = require("crypto");

const secret = () => process.env.JWT_SECRET || process.env.SIGNALWIRE_API_TOKEN || "";
const base = () => (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || "").replace(/\/+$/, "");
const sign = (v) => crypto.createHmac("sha256", secret()).update("alert:" + v).digest("hex").slice(0, 32);
const valid = (v, s) => !!secret() && typeof s === "string" && s.length === 32 && crypto.timingSafeEqual(Buffer.from(sign(v)), Buffer.from(s.padEnd(32).slice(0, 32), "latin1"));
const isRecording = (u) => /^https:\/\/[a-z0-9-]+\.signalwire\.com\/[\w\-./]+$/i.test(u);
const pretty = (t) => t.replace(/^1(?=\d{10}$)/, "").replace(/(\d{3})(\d{3})(\d{4})/, "($1) $2-$3");

const callLink = (tel) => (base() && secret() ? `${base()}/a/call/${tel}` : `tel:${tel}`);
const listenLink = (url) => (base() && secret() && isRecording(url)
  ? `${base()}/a/listen?u=${encodeURIComponent(url)}&s=${sign(url)}` : url);

// New Ark: one tap rings the owner's cell, then connects the customer showing the business line.
const LINE = "+18882067491";
const ownerCell = () => "+1" + String(process.env.NEWARK_OWNER_CELL || "2013498663").replace(/\D/g, "").slice(-10);
const bridgeLink = (tel) => {
  if (!base() || !secret()) return `tel:${tel}`;
  const e = Math.floor(Date.now() / 1000) + 14 * 86400;
  return `${base()}/a/bridge/${tel}?e=${e}&s=${sign(`bridge:${tel}:${e}`)}`;
};
const lastRing = new Map();
const bridgeOk = (req) => {
  const { tel } = req.params, { e, s } = req.query;
  return /^\d{10,11}$/.test(tel) && Number(e) > Date.now() / 1000 && valid(`bridge:${tel}:${e}`, s);
};
const dialCustomer = async (to, url) => {
  const space = String(process.env.SIGNALWIRE_SPACE || process.env.SIGNALWIRE_SPACE_URL || "").replace(/^https?:\/\//, "").replace(/\/$/, "");
  const id = process.env.SIGNALWIRE_PROJECT_ID, token = process.env.SIGNALWIRE_API_TOKEN;
  const r = await fetch(`https://${space}/api/laml/2010-04-01/Accounts/${id}/Calls.json`, {
    method: "POST", signal: AbortSignal.timeout(15000),
    headers: { Authorization: "Basic " + Buffer.from(`${id}:${token}`).toString("base64"), "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ To: to, From: LINE, Url: url, Method: "POST" })
  });
  if (!r.ok) throw new Error(`SignalWire ${r.status}`);
};

const page = (title, inner) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title></head>
<body style="margin:0;padding:40px 20px;font-family:system-ui,sans-serif;text-align:center;background:#0f172a;color:#fff"><h1 style="font-size:26px">${title}</h1>${inner}</body></html>`;

router.get("/call/:tel", (req, res) => {
  const tel = req.params.tel;
  if (!/^\d{10,11}$/.test(tel)) return res.status(404).send("Not found");
  res.send(page(pretty(tel), `<a href="tel:${tel}" style="display:block;max-width:420px;margin:30px auto;padding:28px;border-radius:14px;background:#16a34a;color:#fff;font-size:28px;font-weight:700;text-decoration:none">CALL NOW</a><p>Or dial ${pretty(tel)} on your phone.</p>`));
});

// A button (POST) places the call, so mail scanners that open links never ring anyone.
const button = (label) => `<form method="post"><button style="display:block;width:100%;max-width:420px;margin:30px auto;padding:28px;border:0;border-radius:14px;background:#16a34a;color:#fff;font-size:28px;font-weight:700">${label}</button></form>`;
const expired = (res, tel) => res.status(404).send(page("Link expired", /^\d{10,11}$/.test(tel) ? `<p>Dial ${pretty(tel)} from your phone.</p>` : ""));

router.get("/bridge/:tel", (req, res) => {
  if (!bridgeOk(req)) return expired(res, req.params.tel);
  res.send(page(pretty(req.params.tel), button("CALL BACK") + "<p>Your phone will ring. Answer and press 1.</p>"));
});

router.post("/bridge/:tel", async (req, res) => {
  const { tel } = req.params;
  if (!bridgeOk(req)) return expired(res, tel);
  if (Date.now() - (lastRing.get(tel) || 0) < 45000) return res.send(page("Calling you now", "<p>Answer your phone and press 1.</p>"));
  lastRing.set(tel, Date.now());
  try {
    await dialCustomer(ownerCell(), `${base()}/a/answer/${tel}?e=${req.query.e}&s=${req.query.s}`);
    res.send(page("Calling you now", "<p>Answer your phone and press 1.</p>"));
  } catch (err) {
    lastRing.delete(tel);
    console.error("[alert bridge]", err.message);
    res.status(502).send(page("Call did not go through", `<p>Dial ${pretty(tel)} from your phone.</p>`));
  }
});

// Press 1 first, so a voicemail box answering the owner's cell never gets connected to the customer.
router.post("/answer/:tel", (req, res) => {
  res.type("text/xml");
  if (!bridgeOk(req)) return res.send("<Response><Hangup/></Response>");
  const next = `${base()}/a/connect/${req.params.tel}?e=${req.query.e}&amp;s=${req.query.s}`;
  res.send(`<Response><Gather numDigits="1" timeout="8" action="${next}" method="POST"><Say>New, Ark call back. Press 1 to connect.</Say><Pause length="2"/><Say>Press 1 to connect.</Say></Gather><Hangup/></Response>`);
});

router.post("/connect/:tel", require("express").urlencoded({ extended: false }), (req, res) => {
  res.type("text/xml");
  if (!bridgeOk(req) || (req.body || {}).Digits !== "1") return res.send("<Response><Hangup/></Response>");
  res.send(`<Response><Say>Connecting.</Say><Dial callerId="${LINE}" timeout="30">+1${req.params.tel.slice(-10)}</Dial></Response>`);
});

router.get("/listen", (req, res) => {
  const { u, s } = req.query;
  if (typeof u !== "string" || !isRecording(u) || !valid(u, s)) return res.status(404).send("Not found");
  res.send(page("Voicemail", `<audio controls autoplay preload="auto" style="width:100%;max-width:420px;margin-top:30px" src="audio?u=${encodeURIComponent(u)}&amp;s=${s}"></audio><p>Press the play button.</p>`));
});

router.get("/audio", async (req, res) => {
  const { u, s } = req.query;
  if (typeof u !== "string" || !isRecording(u) || !valid(u, s)) return res.status(404).send("Not found");
  const id = process.env.SIGNALWIRE_PROJECT_ID, token = process.env.SIGNALWIRE_API_TOKEN;
  try {
    // SignalWire RecordingUrl may be returned as "...wav.mp3". That suffixed URL can 403,
    // while the underlying "...wav" URL works. Mirror voicemailNotes.download's fallback.
    const urls = [u, /\.wav\.mp3$/i.test(u) ? u.replace(/\.mp3$/i, "") : null].filter(Boolean);
    const headers = id && token
      ? [{}, { Authorization: "Basic " + Buffer.from(`${id}:${token}`).toString("base64") }]
      : [{}];
    let recording = null;
    for (const candidate of urls) {
      for (const h of headers) {
        const r = await fetch(candidate, { headers: h, signal: AbortSignal.timeout(20000) });
        if (r.ok) { recording = r; break; }
      }
      if (recording) break;
    }
    if (!recording) return res.status(502).send("Recording unavailable");
    const buf = Buffer.from(await recording.arrayBuffer());
    if (!buf.length) return res.status(502).send("Recording unavailable");
    const contentType = buf.subarray(0, 4).toString() === "RIFF" ? "audio/wav" : "audio/mpeg";
    res.set({ "Content-Type": contentType, "Accept-Ranges": "bytes", "Cache-Control": "private, max-age=3600" });
    const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || "");
    if (m && Number(m[1]) < buf.length) {
      const start = Number(m[1]), end = Math.min(m[2] ? Number(m[2]) : buf.length - 1, buf.length - 1);
      res.status(206).set("Content-Range", `bytes ${start}-${end}/${buf.length}`);
      return res.send(buf.subarray(start, end + 1));
    }
    res.send(buf);
  } catch (e) {
    console.error("[alert audio]", e.message);
    res.status(502).send("Recording unavailable");
  }
});

module.exports = { router, callLink, listenLink, bridgeLink };
