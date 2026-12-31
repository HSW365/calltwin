// New Ark portal against a real MongoDB. Runs only when MONGO_TEST_URI is set; no text or email leaves this test.
const test = require("node:test");
const assert = require("node:assert");
const URI = process.env.MONGO_TEST_URI;

test("New Ark portal", { skip: !URI && "MONGO_TEST_URI not set" }, async () => {
  for (const k of ["NEWARK_API", "NEWARK_HOOK_KEY", "GMAIL_USER", "SIGNALWIRE_PROJECT_ID"]) delete process.env[k];
  Object.assign(process.env, { NEWARK_SETUP_CODE: "Test-Code-1", NEWARK_OWNER_CELL: "9085550100", NEWARK_OWNER_EMAIL: "owner@example.com" });
  const mail = [];
  require("../services/voicemailNotes").download = async () => null;
  require("../services/mailer").alertEmail = async (to, biz, body) => { mail.push({ to, body }); return true; };
  const mongoose = require("mongoose"), express = require("express"), request = require("supertest");
  const { router, ownerContact } = require("../routes/newark");
  const portal = require("../services/newarkPortal");
  await assert.rejects(portal.hook({ a: "owner_contact" }), /not connected/);
  await mongoose.connect(URI, { dbName: "newark_test_" + process.pid });
  try {
    await Promise.all(Object.values(require("../models/NewArk")).map((m) => m.init()));
    const app = express(); app.use("/api/newark", router);
    const post = (body, ip = "1.1.1.1") => request(app).post("/api/newark/portal").set("x-forwarded-for", ip).send(body);

    const info = await request(app).get("/api/newark/portal");
    assert.equal(info.body.claimed, false); assert.equal(info.body.business_phone, "888-206-7491"); assert.equal(info.headers["access-control-allow-origin"], "*");
    assert.equal((await request(app).options("/api/newark/portal")).status, 204);
    assert.equal((await ownerContact()).owner_cell, "9085550100");

    // customers
    assert.equal((await post({ a: "lead", name: "X", phone: "123" })).body.ok, false);
    const l = await post({ a: "lead", name: "Ann", phone: "(908) 555-0111", urgency: "Emergency", service: "HVAC", details: "No heat", status: "done" });
    assert.match(l.body.ticket, /^NA-[A-Z2-9]{6}$/);
    assert.equal(mail.length, 1); assert.match(mail[0].body, /^EMERGENCY: New Ark website request NA-.*Ann, HVAC/); assert.match(mail[0].body, /tel:9085550111/);
    assert.equal((await post({ a: "lead", name: "Bot", phone: "9085550111", website: "spam" })).body.ok, true); assert.equal(mail.length, 1);
    assert.equal((await post({ a: "pay", customer_name: "Bob", amount: "-5" })).body.ok, false);
    assert.match((await post({ a: "pay", customer_name: "Bob", amount: "120.50", method: "zelle" })).body.receipt, /^PAY-/);

    // a stranger cannot take the page over
    const claim = { a: "claim", owner_name: "Joe", owner_email: "joe@example.com", owner_cell: "9085550199", business_phone: "888-206-7491", zelle_handle: "pay@example.com", payout_method: "zelle", pin: "123456" };
    const c0 = await post(claim); assert.equal(c0.body.ok, false); assert.equal(c0.body.need_code, true);
    assert.equal((await post({ ...claim, claim_code: "nope" })).body.ok, false);
    assert.equal((await post({ a: "login", pin: "123456" })).body.ok, false);
    assert.equal((await post({ ...claim, claim_code: "test-code-1" })).body.ok, true);
    assert.equal((await post({ ...claim, claim_code: "test-code-1", pin: "999999" })).body.ok, false);
    assert.equal((await ownerContact()).owner_cell, "9085550199");
    assert.equal((await request(app).get("/api/newark/portal")).body.pay.zelle, "pay@example.com");

    // voicemail lands on the owner page once, even if the phone company sends it twice
    const vm = () => request(app).post("/api/newark/voicemail").type("form").send({ RecordingUrl: "https://rec.example/a", RecordingDuration: "12", From: "+19735550123", CallSid: "CA1" });
    await vm(); await new Promise((r) => setTimeout(r, 1500)); await vm(); await new Promise((r) => setTimeout(r, 1500));

    const d = (await post({ a: "login", pin: "123456" })).body;
    assert.equal(d.ok, true); assert.equal(d.leads.length, 2); assert.equal(d.payments.length, 1); assert.equal(JSON.stringify(d).includes("pin_hash"), false);
    const phone = d.leads.find((x) => x.source === "phone"); assert.match(phone.summary, /https:\/\/rec\.example\/a\.mp3/);
    assert.equal(d.leads.find((x) => x.name === "Ann").status, "new"); assert.ok(d.leads[0].created_at);
    assert.equal((await post({ a: "status", pin: "123456", table: "leads", id: phone.id, status: "done" })).body.ok, true);
    assert.equal((await post({ a: "status", pin: "123456", table: "leads", id: phone.id, status: "evil" })).body.ok, false);
    assert.equal((await post({ a: "status", pin: "000000", table: "leads", id: phone.id, status: "new" })).body.ok, false);
    assert.equal((await post({ a: "update", pin: "123456", settings: { owner_name: "Joe H", alert_sms: false, pin_hash: "x", stripe_link: "javascript:1" } })).body.ok, true);
    const s = (await post({ a: "login", pin: "123456" })).body.settings; assert.equal(s.owner_name, "Joe H"); assert.equal(s.stripe_link, ""); assert.equal(s.alert_sms, false);
    assert.equal((await post({ a: "reset", claim_code: "test-code-1", pin: "654321" })).body.ok, true);
    assert.equal((await post({ a: "login", pin: "123456" })).body.ok, false);
    assert.equal((await post({ a: "login", pin: "654321" })).body.ok, true);
    assert.equal((await post({ a: "login", pin: { $ne: 1 } }, "3.3.3.3")).body.ok, false);
    for (let i = 0; i < 8; i++) await post({ a: "login", pin: "111111" }, "2.2.2.2");
    assert.equal((await post({ a: "login", pin: "654321" }, "2.2.2.2")).status, 429);
  } finally { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); }
});
