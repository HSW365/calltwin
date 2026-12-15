/**
 * Shared owner sign in for every HSW365 app: PIN only.
 *
 * The email-code sign in that lived here is off. Owners sign in with the PIN tab
 * (owner-login.js), which the owner-pin service checks.
 *   POST /api/owner/code, /api/owner/verify   410: PIN only
 *   GET  /api/owner/me                        still answers for a token issued before the switch (12 hours)
 */
const express = require("express");
const jwt = require("jsonwebtoken");

const router = express.Router();
router.use(express.json());

const owners = () => String(process.env.OWNER_EMAILS || "hsw365media@gmail.com,hoodstarent365@gmail.com")
  .split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
const secret = () => process.env.JWT_SECRET || process.env.CALLTWIN_ADMIN_KEY || "";

router.use((req, res, next) => {
  const o = req.get("origin");
  if (o) { res.set("Access-Control-Allow-Origin", o); res.set("Vary", "Origin"); }
  res.set("Access-Control-Allow-Headers", "content-type, authorization");
  res.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

const norm = (e) => String(e || "").trim().toLowerCase();

const PIN_ONLY = { ok: false, error: "Owner sign in is PIN only now. Use the Owner login tab and enter your PIN." };
router.post("/code", (req, res) => res.status(410).json(PIN_ONLY));
router.post("/verify", (req, res) => res.status(410).json(PIN_ONLY));

router.get("/me", (req, res) => {
  try {
    const t = String(req.get("authorization") || "").replace(/^Bearer\s+/i, "");
    const d = jwt.verify(t, secret());
    if (!d.owner || !owners().includes(norm(d.email))) throw new Error("not owner");
    res.json({ ok: true, email: d.email });
  } catch (_) { res.status(401).json({ ok: false }); }
});

module.exports = { router };
