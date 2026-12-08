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

const page = (title, inner) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title></head>
<body style="margin:0;padding:40px 20px;font-family:system-ui,sans-serif;text-align:center;background:#0f172a;color:#fff"><h1 style="font-size:26px">${title}</h1>${inner}</body></html>`;

router.get("/call/:tel", (req, res) => {
  const tel = req.params.tel;
  if (!/^\d{10,11}$/.test(tel)) return res.status(404).send("Not found");
  res.send(page(pretty(tel), `<a href="tel:${tel}" style="display:block;max-width:420px;margin:30px auto;padding:28px;border-radius:14px;background:#16a34a;color:#fff;font-size:28px;font-weight:700;text-decoration:none">CALL NOW</a><p>Or dial ${pretty(tel)} on your phone.</p>`));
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
    let r = await fetch(u, { signal: AbortSignal.timeout(20000) });
    if (!r.ok && id && token) r = await fetch(u, { headers: { Authorization: "Basic " + Buffer.from(`${id}:${token}`).toString("base64") }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) return res.status(502).send("Recording unavailable");
    const buf = Buffer.from(await r.arrayBuffer());
    res.set({ "Content-Type": "audio/mpeg", "Accept-Ranges": "bytes", "Cache-Control": "private, max-age=3600" });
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

module.exports = { router, callLink, listenLink };
