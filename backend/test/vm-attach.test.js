const test = require("node:test");
const assert = require("node:assert");

test("recording downloads for attaching, using the project login when required", async (t) => {
  Object.assign(process.env, { SIGNALWIRE_PROJECT_ID: "pid", SIGNALWIRE_API_TOKEN: "tok" });
  const real = global.fetch; t.after(() => { global.fetch = real; });
  global.fetch = async (u, o) => (o.headers.Authorization
    ? { ok: true, arrayBuffer: async () => new Uint8Array(2000).buffer }
    : { ok: false });
  const buf = await require("../services/voicemailNotes").download("https://x.signalwire.com/r.mp3");
  assert.strictEqual(buf.length, 2000);
});
