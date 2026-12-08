const test = require("node:test");
const assert = require("node:assert");
const express = require("express");
Object.assign(process.env, { JWT_SECRET: "s", PUBLIC_URL: "https://ct.test", SIGNALWIRE_PROJECT_ID: "pid", SIGNALWIRE_API_TOKEN: "tok", SIGNALWIRE_SPACE: "x.signalwire.com" });
const { router, bridgeLink } = require("../routes/alertLinks");

test("one tap rings the owner, press 1 connects from the business line", async (t) => {
  const app = express(); app.use("/a", router);
  const server = app.listen(0); t.after(() => server.close());
  const real = global.fetch, placed = [];
  global.fetch = async (u, o) => (String(u).includes("signalwire.com") ? (placed.push(o.body), { ok: true }) : real(u, o));
  t.after(() => { global.fetch = real; });
  const local = (u) => u.replace("https://ct.test", `http://127.0.0.1:${server.address().port}`);
  const link = local(bridgeLink("9738016801"));
  await real(link);
  assert.strictEqual(placed.length, 0);
  assert.strictEqual((await real(link.replace("9738016801", "9005551234"), { method: "POST" })).status, 404);
  await real(link, { method: "POST" });
  await real(link, { method: "POST" });
  assert.strictEqual(placed.length, 1);
  assert.strictEqual(placed[0].get("To"), "+12013498663");
  assert.strictEqual(placed[0].get("From"), "+18882067491");
  const connect = link.replace("/bridge/", "/connect/");
  const send = (d) => real(connect, { method: "POST", body: new URLSearchParams({ Digits: d }) }).then((r) => r.text());
  assert.match(await send("1"), /callerId="\+18882067491"[^>]*>\+19738016801</);
  assert.doesNotMatch(await send("2"), /Dial/);
});
