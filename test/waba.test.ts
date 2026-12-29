import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import http from "node:http";
import { after, before, test } from "node:test";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://postgres@127.0.0.1:5432/vibehost_test";
Object.assign(process.env, { BASE_URL: "http://localhost:3987", SITES_DOMAIN: "sites.test", SECRETS_KEY: "k".repeat(40), META_API: "http://127.0.0.1:3986" });
const { pool, migrate, one, q } = await import("../src/db.js");
const { createApp } = await import("../src/app.js");
const U = await import("../src/users.js"), W = await import("../src/waba.js"), { config } = await import("../src/config.js");

const SECRET = "a".repeat(32), TOKEN = "EAAtest" + "x".repeat(40), sent: any[] = [];
let fail: { status: number; code: number } | null = null, n = 0;
const meta = http.createServer((req, res) => {
  let b = ""; req.on("data", (d) => (b += d)).on("end", () => {
    const say = (s: number, d: unknown) => res.writeHead(s, { "content-type": "application/json" }).end(JSON.stringify(d));
    if (req.headers.authorization !== `Bearer ${TOKEN}`) return say(401, { error: { code: 190, message: "Invalid token" } });
    if (req.method === "GET") return say(200, { display_phone_number: "+7 700 000 00 00", verified_name: "TapCloud" });
    if (fail) return say(fail.status, { error: { code: fail.code, message: "boom" } });
    sent.push(JSON.parse(b)); say(200, { messages: [{ id: `wamid.${++n}` }] });
  });
});
const base = "http://localhost:3987"; let server: http.Server, cookie = "";
const post = (path: string, d: Record<string, string>, c = "") => fetch(base + path, { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded", origin: base, cookie: c }, body: new URLSearchParams(d) });
const signup = (phone: string, wa = true) => post("/signup", { name: "Айша", email: `w${Math.random()}@mail.kz`, phone, password: "qwerty12345", terms: "1", ...(wa ? { wa: "1" } : {}) });
const wait = async (f: () => Promise<boolean> | boolean) => { for (let i = 0; i < 60; i++) { if (await f()) return; await new Promise((r) => setTimeout(r, 50)); } assert.fail("күту уақыты бітті"); };
const status = async (phone: string) => (await one<{ status: string }>("select status from wa_messages where phone = $1", [phone]))?.status;
const hook = (value: unknown, secret = SECRET) => { const body = JSON.stringify({ entry: [{ changes: [{ value: { metadata: { phone_number_id: "123456789" }, ...(value as object) } }] }] }); return fetch(base + "/waba/webhook", { method: "POST", headers: { "x-hub-signature-256": "sha256=" + createHmac("sha256", secret).update(body).digest("hex") }, body }); };
const keys = { phone_id: "123456789", token: TOKEN, secret: SECRET, template: "tapcloud_instruction", lang: "ru", on: "1" };

before(async () => {
  await q("drop schema public cascade; create schema public"); await migrate();
  await new Promise<void>((r) => meta.listen(3986, r)); server = createApp().listen(3987);
  const r = await signup("77010000001", false); cookie = r.headers.get("set-cookie")!.split(";")[0]!;
  await q("update users set is_admin = true");
});
after(async () => { server.close(); server.closeAllConnections(); meta.close(); meta.closeAllConnections(); await pool.end(); });

test("WhatsApp: кілтсіз ештеңе жіберілмейді, белгі де көрінбейді", async () => {
  assert.doesNotMatch(await (await fetch(base + "/signup")).text(), /name="wa"/);
  assert.equal((await signup("77010000002")).status, 303); assert.equal(await status("77010000002"), undefined);
  assert.equal((await hook({})).status, 404); assert.equal((await fetch(base + "/waba/webhook?hub.mode=subscribe&hub.verify_token=&hub.challenge=1")).status, 403);
});
test("WhatsApp: кілттер тексеріліп, шифрланып сақталады, бетке шықпайды", async () => {
  const plain = await signup("77010000003", false);
  assert.equal((await post("/admin/waba", keys, plain.headers.get("set-cookie")!.split(";")[0])).status, 404);
  assert.equal((await post("/admin/waba", { ...keys, token: "EAAwrong" + "y".repeat(40) }, cookie)).status, 400); assert.equal(W.wabaOn(), false);
  assert.equal((await post("/admin/waba", keys, cookie)).status, 303); assert.equal(W.wabaOn(), true);
  assert.doesNotMatch((await one<{ value: string }>("select value from settings where key = 'waba'"))!.value, /EAAtest/);
  const html = await (await fetch(base + "/admin?tab=setup", { headers: { cookie } })).text();
  assert.match(html, /Включена/); assert.ok(!html.includes(TOKEN) && !html.includes(SECRET));
  assert.equal((await post("/admin/waba", { ...keys, token: "", secret: "" }, cookie)).status, 303, "бос қалса, ескі кілт сақталады");
  const v = (await W.wabaView())!.verify;
  assert.equal(await (await fetch(`${base}/waba/webhook?hub.mode=subscribe&hub.verify_token=${v}&hub.challenge=42`)).text(), "42");
});
test("WhatsApp: белгі қойғанға ғана, бір нөмірге бір рет", async () => {
  assert.match(await (await fetch(base + "/signup")).text(), /name="wa"/);
  await signup("77011111111", false); await signup("8 701 222 22 22"); await wait(async () => (await status("77012222222")) === "sent");
  assert.equal(await status("77011111111"), undefined); assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "77012222222"); assert.equal(sent[0].template.components[1].parameters[0].text, "Айша"); assert.match(sent[0].template.components[0].parameters[0].video.link, /instruction-ru\.mp4$/);
  assert.equal((await fetch(base + "/assets/video/instruction-ru.mp4")).status, 200);
  await signup("77012222222"); await new Promise((r) => setTimeout(r, 200)); assert.equal(sent.length, 1);
});
test("WhatsApp: Meta қатесінде тіркелу бұзылмайды, қайта жібереді не себебін жазады", async () => {
  fail = { status: 500, code: 131000 }; assert.equal((await signup("77013333333")).status, 303);
  await wait(async () => (await one<{ error: string }>("select error from wa_messages where phone = '77013333333'"))?.error !== ""); assert.equal(await status("77013333333"), "queued");
  fail = null; await q("update wa_messages set send_at = now() where status = 'queued'"); await W.flushWaba(); assert.equal(await status("77013333333"), "sent");
  fail = { status: 400, code: 132001 }; await signup("77014444444"); await wait(async () => (await status("77014444444")) === "failed"); fail = null;
  assert.match(await (await fetch(base + "/admin?tab=setup", { headers: { cookie } })).text(), /132001 boom/);
});
test("WhatsApp: күй, жауап, «Стоп», жалған қолтаңба", async () => {
  const id = (await one<{ wamid: string }>("select wamid from wa_messages where phone = '77012222222'"))!.wamid;
  assert.equal((await hook({ statuses: [{ id, status: "read" }] }, "b".repeat(32))).status, 401); assert.equal(await status("77012222222"), "sent");
  await hook({ statuses: [{ id, status: "read" }] }); await hook({ statuses: [{ id, status: "delivered" }] }); assert.equal(await status("77012222222"), "read", "кеш келген күй кері қайтармайды");
  config.whatsapp = "77770000000"; sent.length = 0;
  const m = { messages: [{ id: "in1", from: "77012222222", type: "text", text: { body: "Көмек керек <b>" } }] };
  assert.equal((await hook(m)).status, 200); await hook(m); assert.equal(sent.length, 1); assert.match(sent[0].text.body, /wa\.me\/77770000000/);
  assert.ok(await one("select 1 from audit where action = 'написал в WhatsApp' and detail like 'Көмек керек%'"));
  await hook({ messages: [{ id: "in2", from: "77015555555", type: "text", text: { body: "Стоп" } }] });
  await signup("77015555555"); assert.equal(await status("77015555555"), undefined, "бас тартқанға жазбаймыз");
  assert.equal((await post("/admin/waba/off", {}, cookie)).status, 303); assert.equal(W.wabaOn(), false);
});
