import assert from "node:assert/strict";
import http from "node:http";
import { after, before, test } from "node:test";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://postgres@127.0.0.1:5432/vibehost_test";
Object.assign(process.env, { BASE_URL: "http://localhost:3987", SITES_DOMAIN: "sites.test", SECRETS_KEY: "k".repeat(40), WA_API: "http://127.0.0.1:3986" });
const { pool, migrate, one, q } = await import("../src/db.js");
const { createApp } = await import("../src/app.js");
const W = await import("../src/waba.js"), C = await import("../src/wa-chat.js"), { config } = await import("../src/config.js");

const APP = "947d28b8-459b-4dfe-9d4c-0ac8c6c245c9", SECRET = "secret-" + "a".repeat(30);
let tokens = 0, valid = "", fail: { status: number; message: string } | null = null, n = 0;
const sent: Record<string, any>[] = [];
const tpl = (id: string, o = {}) => ({ id, elementName: id, category: "UTILITY", status: "APPROVED", languageCode: "ru", templateType: "TEXT", data: "Здравствуйте, {{1}}!", ...o });
const list = [tpl("t_two", { data: "{{1}} {{2}}" }), tpl("t_video", { templateType: "VIDEO" }), tpl("t_text"), tpl("t_date", { data: "{{1}}, {{2}} до {{3}}" }), tpl("t_wait", { status: "PENDING" }), tpl("t_ad", { category: "MARKETING" }), tpl("t_three", { data: "{{1}} {{2}} {{3}}" })];
const PNG = Buffer.from("89504e470d0a1a0a", "hex");
const gup = http.createServer((req, res) => {
  if (req.url === "/media/1") return void res.writeHead(200, { "content-type": "image/png" }).end(PNG);
  let b = ""; req.on("data", (d) => (b += d)).on("end", () => {
    const say = (s: number, d: unknown) => res.writeHead(s, { "content-type": "application/json" }).end(JSON.stringify(d));
    if (req.url === `/wa/app/${APP}/auth/app-token`) { if (req.headers["x-customer-secret"] !== SECRET) return say(401, { status: "error", message: "Invalid secret" }); valid = `jwt${++tokens}`; return say(200, { token: valid, expiresAt: Date.now() + 86400_000 }); }
    if (!valid || req.headers.authorization !== `Bearer ${valid}`) return say(401, { status: "error", message: "Authentication Failed" });
    if (req.method === "GET") return say(200, { status: "success", templates: list });
    if (fail) return say(fail.status, { status: "error", message: fail.message });
    const f = Object.fromEntries(new URLSearchParams(b)) as Record<string, any>; for (const k of ["template", "message"]) if (f[k]) f[k] = JSON.parse(f[k]);
    sent.push({ path: req.url, ...f }); say(202, { status: "submitted", messageId: `gs-${++n}` });
  });
});
const base = "http://localhost:3987"; let server: http.Server, cookie = "";
const post = (path: string, d: Record<string, string>, c = cookie) => fetch(base + path, { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded", origin: base, cookie: c }, body: new URLSearchParams(d) });
const signup = (phone: string, wa = true) => post("/signup", { name: "Айша", email: `w${Math.random()}@mail.kz`, phone, password: "qwerty12345", terms: "1", ...(wa ? { wa: "1" } : {}) }, "");
const page = async (path: string) => (await fetch(base + path, { headers: { cookie } })).text();
const wait = async (f: () => Promise<boolean> | boolean) => { for (let i = 0; i < 60; i++) { if (await f()) return; await new Promise((r) => setTimeout(r, 50)); } assert.fail("күту уақыты бітті"); };
const status = async (phone: string, kind = "welcome") => (await one<{ status: string }>("select status from wa_messages where phone = $1 and kind = $2", [phone, kind]))?.status;
const hook = async (d: unknown, key?: string) => fetch(key ? `${base}/waba/hook/${key}` : (await W.wabaView()).keys?.hook ?? `${base}/waba/hook/x`, { method: "POST", body: JSON.stringify(d) });
const event = (type: string, id: string, payload = {}) => ({ version: 2, type: "message-event", payload: { id: "wamid.x", gsId: id, type, payload } });
const msg = (id: string, source: string, text: string) => ({ version: 2, type: "message", payload: { id, source, type: "text", payload: { text } } });
const keys = { app_id: APP, app: "Tapcloud", source: "+1 555 426-3831", secret: SECRET };
/** Тест күннің кез келген сағатында өтуі керек. */
const rules = { on: "1", from: "0", to: "24", day: "200", gap: "24", week: "3", auto: "1", auto_text: "Ответим вам здесь", h_no_claude: "24", h_no_site: "48", h_trial_end: "48", h_paid_end: "72", h_ended: "3", on_welcome: "1", tpl_welcome: "t_video" };

before(async () => {
  await q("drop schema public cascade; create schema public"); await migrate();
  await new Promise<void>((r) => gup.listen(3986, r)); server = createApp().listen(3987);
  const r = await signup("77010000001", false); cookie = r.headers.get("set-cookie")!.split(";")[0]!;
  await q("update users set is_admin = true");
});
after(async () => { server.close(); server.closeAllConnections(); gup.close(); gup.closeAllConnections(); await pool.end(); });

test("WhatsApp: қосылмаған кезде ештеңе жіберілмейді, белгі де көрінбейді", async () => {
  assert.doesNotMatch(await (await fetch(base + "/signup")).text(), /name="wa"/); assert.match(await page("/admin?tab=wa"), /ещё не подключён/);
  assert.equal((await signup("77010000002", false)).status, 303); assert.equal(await status("77010000002"), undefined);
  assert.equal((await hook({}, "x")).status, 404); assert.equal((await post("/admin/wa/rules", rules)).status, 400); await post("/admin/wa/otp", { verify: "" });
});
test("WhatsApp: кілт тексеріліп, шифрланып сақталады, бетке шықпайды", async () => {
  const plain = (await signup("77010000003", false)).headers.get("set-cookie")!.split(";")[0]!;
  for (const u of ["/admin/wa", "/admin/wa/rules", "/admin/wa/campaign", "/admin/wa/test"]) assert.equal((await post(u, keys, plain)).status, 404);
  assert.equal((await post("/admin/wa", { ...keys, secret: "wrong-secret" })).status, 400); assert.equal((await W.wabaView()).keys, null);
  assert.equal((await post("/admin/wa", keys)).status, 303); assert.equal(W.wabaOn(), false, "қосқыш басылмайынша жібермейді");
  assert.doesNotMatch((await one<{ value: string }>("select value from settings where key = 'waba'"))!.value, /secret|jwt/);
  const html = (await page("/admin?tab=wa&v=keys")) + (await page("/admin?tab=wa")); assert.match(await page("/admin?tab=wa&v=tpl"), /t_video/); assert.ok(!html.includes(SECRET) && !html.includes(valid));
  assert.equal((await post("/admin/wa", { ...keys, secret: "" })).status, 303, "бос қалса, ескі кілт сақталады");
  assert.equal(tokens, 1, "токен артық сұралмайды");
  await W.loadWaba(); assert.equal((await W.wabaView()).keys?.source, "15554263831");
});
test("WhatsApp: ережелер тексеріледі", async () => {
  for (const bad of [{ tpl_welcome: "" }, { tpl_welcome: "t_date" }, { tpl_welcome: "t_three" }, { from: "20", to: "10" }, { day: "0" }]) assert.equal((await post("/admin/wa/rules", { ...rules, ...bad })).status, 400, JSON.stringify(bad));
  assert.equal((await post("/admin/wa/rules", { ...rules, tpl_welcome: "t_wait" })).status, 303); assert.equal(W.welcomeOn(), false, "мақұлданбаған үлгімен белгі көрінбейді");
  assert.equal((await post("/admin/wa/rules", rules)).status, 303); assert.equal(W.wabaOn(), true); await W.loadWaba(); assert.equal(W.wabaOn(), true);
});
test("WhatsApp: нұсқаулық келіскенге ғана, бір нөмірге бір рет", async () => {
  assert.match(await (await fetch(base + "/signup")).text(), /name="wa"/);
  await signup("77011111111", false); await signup("8 701 222 22 22"); await wait(async () => (await status("77012222222")) === "sent");
  assert.equal(await status("77011111111"), undefined); assert.equal(sent.length, 1);
  assert.equal(sent[0]!.destination, "77012222222"); assert.equal(sent[0]!["src.name"], "Tapcloud"); assert.deepEqual(sent[0]!.template, { id: "t_video", params: ["Айша"] }); assert.match(sent[0]!.message.video.link, /instruction-ru\.mp4$/);
  await signup("77012222222"); await new Promise((r) => setTimeout(r, 200)); assert.equal(sent.length, 1);
});
test("WhatsApp: қатеде тіркелу бұзылмайды, токен ескірсе жаңарады", async () => {
  fail = { status: 500, message: "boom" }; assert.equal((await signup("77013333333")).status, 303);
  await wait(async () => (await one<{ error: string }>("select error from wa_messages where phone = '77013333333'"))?.error === "boom"); assert.equal(await status("77013333333"), "queued");
  fail = null; valid = "ескірді"; await q("update wa_messages set send_at = now() where status = 'queued'"); await W.flushWaba(); assert.equal(await status("77013333333"), "sent"); assert.equal(tokens, 2);
  fail = { status: 400, message: "Invalid Destination" }; await signup("77014444444"); await wait(async () => (await status("77014444444")) === "failed"); fail = null;
  assert.match(await page("/admin?tab=wa&v=rules"), /Invalid Destination/);
});
test("WhatsApp: күй, жауап, «Стоп» пен «Старт», бөтен адрес", async () => {
  const id = (await one<{ wamid: string }>("select wamid from wa_messages where phone = '77012222222'"))!.wamid;
  assert.equal((await hook(event("read", id), "a".repeat(32))).status, 404); assert.equal(await status("77012222222"), "sent");
  await hook(event("read", id)); await hook(event("delivered", id)); assert.equal(await status("77012222222"), "read", "кеш келген күй кері қайтармайды");
  const other = (await one<{ wamid: string }>("select wamid from wa_messages where phone = '77013333333'"))!.wamid;
  await hook({ entry: [{ changes: [{ value: { statuses: [{ id: "wamid.y", gs_id: other, status: "delivered" }] } }] }] }); assert.equal(await status("77013333333"), "delivered", "Meta пішімі");
  assert.equal((await hook({ type: "platform-event", payload: { type: "connectivity-check" } })).status, 200); assert.equal((await hook([])).status, 200); assert.equal((await hook(null)).status, 200);
  sent.length = 0;
  await hook(msg("in1", "77012222222", "Көмек керек <b>")); await hook(msg("in1", "77012222222", "Көмек керек <b>")); await wait(() => sent.length === 1); assert.match(sent[0]!.message.text, /Ответим вам здесь/); assert.equal(sent[0]!.path, "/wa/api/v1/msg");
  assert.match(await page("/admin?tab=wa&phone=77012222222"), /Көмек керек &(lt|#60);b/);
  await hook(msg("in2", "77015555555", "Стоп")); await signup("77015555555"); assert.equal(await status("77015555555"), undefined, "бас тартқанға жазбаймыз");
  assert.equal((await W.preview("all", "t_text")).names.length, (await W.preview("all", "t_text")).people);
  await hook(msg("in3", "77015555555", "Старт")); assert.equal(await one("select 1 from wa_stops"), undefined);
});
test("WhatsApp: автоматты ережелер кімге, қашан, қанша рет", async () => {
  await wait(async () => !(await one("select 1 from wa_log where status = 'sending'")) && !!(await one("select 1 from wa_log where body like 'Готово%'")));
  await q("delete from wa_messages"); await q("delete from users where not is_admin and not system"); sent.length = 0;
  const add = async (phone: string, o: { h?: number; ok?: boolean; claude?: number; trial?: number } = {}) => (await one<{ id: string }>(`insert into users (email, name, phone, password_hash, trial_ends_at, created_at, wa_ok_at) values ($1, 'Нұр', $1, 'x', now() + make_interval(hours => $2::int), now() - make_interval(hours => $3::int), $4) returning id`, [phone, o.trial ?? 140, o.h ?? 0, o.ok === false ? null : new Date()]))!.id;
  await add("77020000001", { h: 30 }); await q("insert into users (email, name, phone, password_hash, trial_ends_at, created_at, wa_ok_at) select '2', name, phone, 'x', trial_ends_at, created_at, wa_ok_at from users where phone = '77020000001'"); await add("77020000002", { h: 30, ok: false }); await add("77020000003", { h: 5 }); await add("77020000004", { h: 500 });
  const c = await add("77020000005", { h: 90 }); await q("insert into audit (user_id, action, created_at) values ($1, 'Claude подключён', now() - interval '50 hours')", [c]);
  const live = async (id: string, slug: string) => { const p = (await one<{ id: string }>("insert into projects (user_id, slug, title) values ($1,$2,$2) returning id", [id, slug]))!.id; const v = (await one<{ id: string }>("insert into versions (project_id, number) values ($1, 1) returning id", [p]))!.id; await q("update projects set active_version_id = $1 where id = $2", [v, p]); };
  await live(await add("77020000006", { h: 10, trial: 20 }), "aigerim"); await add("77020000007", { h: 10, trial: 20 });
  await live(await add("77020000008", { h: 170, trial: -5 }), "toqtady"); await live(await add("77020000009", { h: 900, trial: -500 }), "eski");
  const paid = await add("77020000010", { h: 900, trial: -500 }); await q("update users set plan = 'start', paid_until = now() + interval '30 days' where id = $1", [paid]); await q("insert into payments (user_id, months, amount_kzt, paid_until, plan) values ($1, 1, 1, now() + interval '30 days', 'start')", [paid]);
  await post("/admin/wa/rules", { ...rules, on_no_claude: "1", tpl_no_claude: "t_text", on_no_site: "1", tpl_no_site: "t_text", on_trial_end: "1", tpl_trial_end: "t_date", on_ended: "1", tpl_ended: "t_two", on_paid_ok: "1", tpl_paid_ok: "t_two" });
  const all = async () => (await q<{ x: string }>("select phone || ' ' || split_part(kind, ':', 1) as x from wa_messages order by 1")).map((r) => r.x);
  await W.applyRules(); await W.applyRules();
  assert.deepEqual(await all(), ["77020000001 no_claude", "77020000005 no_site", "77020000006 trial_end", "77020000008 ended", "77020000010 paid_ok"]);
  await W.flushWaba(); assert.equal(sent.length, 5);
  const vars = (p: string) => sent.find((x) => x.destination === p)!.template.params; assert.equal(vars("77020000006")[1], "https://aigerim.sites.test"); assert.match(vars("77020000006")[2], /^\d\d\.\d\d\.\d{4}$/); assert.deepEqual(vars("77020000008"), ["Нұр", "https://toqtady.sites.test"]); assert.match(vars("77020000010")[1], /^\d\d\.\d\d\.\d{4}$/);
  // Екінші себеп пайда болса да, үзіліс бітпейінше жазбаймыз.
  const soon = (await one<{ id: string }>("update users set trial_ends_at = now() + interval '10 hours' where phone = '77020000001' and email = '2' returning id"))!.id; await live(soon, "eki"); await W.applyRules(); assert.equal((await all()).filter((x) => /trial_end/.test(x)).length, 1);
  await q("update wa_messages set created_at = now() - interval '25 hours'"); await W.applyRules(); assert.equal((await all()).filter((x) => /trial_end/.test(x)).length, 2);
});
test("WhatsApp: түнде рассылка күтеді, нұсқаулық кетеді; тәуліктік шек", async () => {
  const h = (new Date().getUTCHours() + 5) % 24, from = h < 12 ? h + 2 : 0; sent.length = 0;
  await post("/admin/wa/rules", { ...rules, from: String(from), to: String(from + 1), on_paid_ok: "" });
  await W.flushWaba(); assert.equal(sent.length, 0); await signup("77030000001"); await wait(() => sent.length === 1);
  await post("/admin/wa/rules", { ...rules, day: "1" }); await signup("77030000002"); await new Promise((r) => setTimeout(r, 200)); assert.equal(await status("77030000002"), "queued");
  await post("/admin/wa/rules", rules); await W.flushWaba(); assert.equal(await status("77030000002"), "sent");
});
test("WhatsApp: қолмен рассылка", async () => {
  await q("delete from wa_messages"); sent.length = 0;
  const p = await W.preview("all", "t_ad"); assert.ok(p.people > 3 && p.cost > p.people * 0.06);
  assert.match(await page("/admin?tab=wa&v=send&to=all&tpl=t_ad"), new RegExp(`Получат ${p.people} `)); assert.match(await page("/admin?tab=wa&v=send&to=__proto__&tpl=t_ad"), /Выберите, кому отправить/);
  const [a, b] = await Promise.all([post("/admin/wa/campaign", { to: "all", tpl: "t_ad" }), post("/admin/wa/campaign", { to: "all", tpl: "t_ad" })]);
  assert.deepEqual([a.status, b.status].sort(), [303, 400], "екі рет басу екі рассылка емес"); await wait(() => sent.length === p.people);
  assert.equal((await W.preview("all", "t_ad")).people, 0); assert.equal((await post("/admin/wa/campaign", { to: "all", tpl: "t_ad" })).status, 400);
  assert.equal(new Set(sent.map((x) => x.destination)).size, p.people); assert.equal((await W.wabaView()).camps.length, 1);
});
const ask = (path: string, d: Record<string, string> | Buffer) => fetch(base + path, { method: "POST", headers: { accept: "application/json", origin: base, cookie, "content-type": d instanceof Buffer ? "application/octet-stream" : "application/x-www-form-urlencoded" }, body: d instanceof Buffer ? new Uint8Array(d) : new URLSearchParams(d as Record<string, string>) });
test("WhatsApp чаты: жауап, терезе, файл, оқылғаны, үлгі", async () => {
  const P = "77050000001"; await signup(P, false); await q("delete from wa_log"); await q("delete from wa_chats"); sent.length = 0;
  const err = async (r: Response) => { assert.equal(r.status, 400); return ((await r.json()) as { error: string }).error; };
  assert.match(await err(await ask("/admin/wa/chat", { phone: P, text: "Сәлем" })), /24 часов/); assert.match(await err(await ask("/admin/wa/chat/tpl", { phone: P, tpl: "t_text" })), /не соглашался/);
  await hook(msg("c1", P, "Сайт ашылмайды https://a.kz/x?y=1")); await wait(() => sent.length === 1); await hook(msg("c2", P, "Тағы сұрақ")); assert.equal(sent.length, 1, "автожауап бір рет"); assert.match(await page("/admin?tab=wa&f=wait"), /Тағы сұрақ/);
  assert.equal(await C.unread(), 1); let h = await page(`/admin?tab=wa&phone=${P}`); assert.match(h, /href="https:\/\/a\.kz\/x\?y=1"/); assert.match(h, /data-unread hidden/); assert.match(h, /<em>2<\/em>/);
  const first = (await one<{ id: string }>("select id from wa_log where mid = 'c1'"))!.id;
  assert.equal((await ask("/admin/wa/chat", { phone: P, text: "Қазір қараймын", quote: first })).status, 200);
  assert.deepEqual(sent[1]!.message, { type: "text", text: "Қазір қараймын", previewUrl: false, context: { msgId: "c1" } }); assert.equal(await C.unread(), 0);
  const mid = (await one<{ mid: string }>("select mid from wa_log where by_id is not null"))!.mid; await hook(event("read", mid)); await hook(event("delivered", mid)); assert.equal((await one<{ status: string }>("select status from wa_log where mid = $1", [mid]))!.status, "read");
  // Файл екі жаққа да: клиенттікі тек админге, біздікі WhatsApp алып кететіндей ашық.
  await hook({ type: "message", payload: { id: "c3", source: P, type: "image", payload: { url: "http://127.0.0.1:3986/media/1", contentType: "image/png", caption: "Міне" }, sender: { name: "Нұр" } } });
  await wait(async () => !!(await one("select 1 from wa_log where mid = 'c3' and file is not null"))); const his = (await one<{ file: string }>("select file from wa_log where mid = 'c3'"))!.file;
  assert.equal((await fetch(`${base}/waba/file/${his}`)).status, 404); const got = await fetch(`${base}/waba/file/${his}`, { headers: { cookie, range: "bytes=0-3" } }); assert.equal(got.status, 206); assert.equal((await got.arrayBuffer()).byteLength, 4);
  await hook({ type: "message", payload: { id: "c4", source: P, type: "file", payload: { url: "http://169.254.169.254/x", contentType: "text/html", name: "a.html" } } }); await new Promise((r) => setTimeout(r, 100)); assert.equal((await one<{ file: string | null }>("select file from wa_log where mid = 'c4'"))!.file, null, "бөтен адрестен жүктемейді");
  sent.length = 0; assert.equal((await ask(`/admin/wa/chat/file?phone=${P}&name=${encodeURIComponent("Шот №1.pdf")}&caption=`, Buffer.from("%PDF"))).status, 200);
  assert.equal(sent[0]!.message.type, "file"); assert.equal(sent[0]!.message.filename, "Шот _1.pdf"); const f = await fetch(sent[0]!.message.url); assert.equal(f.status, 200); assert.match(f.headers.get("content-disposition")!, /^attachment/);
  assert.match(await err(await ask(`/admin/wa/chat/file?phone=${P}&name=x.html`, Buffer.from("<script>"))), /не принимает/);
  fail = { status: 400, message: "boom" }; assert.match(await err(await ask("/admin/wa/chat", { phone: P, text: "қате" })), /boom/); fail = null; assert.match(await page(`/admin?tab=wa&phone=${P}`), /class="er">boom/);
  // 24 сағат өтсе, тек үлгі: айнымалылары клиенттің өз дерегі.
  await q("update wa_chats set last_in = now() - interval '25 hours'"); assert.match(await err(await ask("/admin/wa/chat", { phone: P, text: "кеш" })), /24 часов/); sent.length = 0;
  assert.equal((await ask("/admin/wa/chat/tpl", { phone: P, tpl: "t_text" })).status, 200); assert.deepEqual(sent[0]!.template.params, ["Айша"]); assert.match(await page(`/admin?tab=wa&phone=${P}`), /Здравствуйте, Айша!/);
  await ask("/admin/wa/unread", { phone: P }); assert.match(await page("/admin?tab=wa&f=unread"), new RegExp(P)); await ask("/admin/wa/read", { phone: P }); assert.doesNotMatch(await page("/admin?tab=wa&f=unread"), new RegExp(P));
  assert.match(await page("/admin?tab=wa&q=7705000"), new RegExp(P)); await hook(msg("c5", P, "Стоп")); assert.match(await err(await ask("/admin/wa/chat/tpl", { phone: P, tpl: "t_text" })), /Стоп/);
  const plain = (await signup("77050000002", false)).headers.get("set-cookie")!.split(";")[0]!; for (const u of ["/admin/wa/chat", "/admin/wa/chat/tpl", "/admin/wa/chat/file", "/admin/wa/read", "/admin/wa/quick"]) assert.equal((await post(u, { phone: P, text: "x" }, plain)).status, 404);
  await post("/admin/wa/quick", { quick: "Бір, {имя}\n\nЕкі" }); assert.deepEqual(W.quickReplies(), ["Бір, {имя}", "Екі"]);
});
test("Нөмірді растау: код, басқа нөмір, ескі код, бір нөмір бір аккаунт", async () => {
  await post("/admin/wa/rules", rules); await post("/admin/wa/otp", { verify: "1", way: "code" }); sent.length = 0;
  const r = await signup("77060000001"); assert.equal(r.headers.get("location"), "/verify"); const me = r.headers.get("set-cookie")!.split(";")[0]!, see = async (p: string, c = me) => (await fetch(base + p, { headers: { cookie: c, "accept-language": "ru" } })).text();
  assert.equal(await status("77060000001"), "queued", "видео чатпен кетуі мүмкін, сондықтан үлгі күтеді");
  const h = await see("/verify?next=//evil.kz"), code = /%D0%9A%D0%BE%D0%B4%3A%20([A-Z0-9]{4}-[A-Z0-9]{4})/.exec(h)![1]!; assert.match(h, /wa\.me\/15554263831/); assert.match(h, /<svg viewBox="0 0 \d+ \d+"/); assert.doesNotMatch(h, /evil/); assert.ok((await see("/verify")).includes(code), "код бет жаңарғанда өзгермейді");
  assert.match(await see("/dashboard"), /Подтвердите номер в WhatsApp/); assert.doesNotMatch(await see("/dashboard", `${me}; vlater=1`), /Подтвердите номер в WhatsApp/);
  await hook(msg("v0", "77060000001", "Подтверждаю номер. Код: AAAA-BBBB")); await wait(() => sent.length === 1); assert.match(sent[0]!.message.text, /устарел/);
  // Басқа нөмірден жіберсе, аккаунтқа сол жазылады.
  await hook(msg("v1", "77060000009", `Подтверждаю номер. Код: ${code.toLowerCase()}`)); await wait(() => sent.length === 2);
  assert.equal(sent[1]!.message.type, "video"); assert.match(sent[1]!.message.url, /instruction-ru\.mp4$/); assert.match(sent[1]!.message.caption, /w0\*\*\*@mail\.kz/); assert.equal((await fetch(sent[1]!.message.url)).status, 200);
  assert.equal((await one<{ n: number }>("select count(*)::int n from users where phone = '77060000009' and phone_ok_at is not null"))!.n, 1); assert.equal(await status("77060000001"), undefined, "екінші видео кетпейді"); assert.equal((await one<{ unread: number }>("select unread from wa_chats where phone = '77060000009'"))!.unread, 0);
  assert.match(await see("/verify"), /Номер подтверждён/); assert.doesNotMatch(await see("/dashboard"), /Подтвердите номер в WhatsApp/); await hook(msg("v2", "77060000009", `Код: ${code}`)); await wait(() => sent.length === 3); assert.match(sent[2]!.message.text, /устарел/);
  const again = await signup("77060000009"); assert.equal(again.status, 400); assert.match(await again.text(), /уже подтверждён в другом аккаунте/);
  const two = (await signup("77060000002", false)).headers.get("set-cookie")!.split(";")[0]!, c2 = /%D0%9A%D0%BE%D0%B4%3A%20([A-Z0-9]{4}-[A-Z0-9]{4})/.exec(await see("/verify", two))![1]!;
  await hook(msg("v3", "77060000009", `Нөмірімді растаймын. Код: ${c2}`)); await wait(() => sent.length === 4); assert.match(sent[3]!.message.text, /басқа аккаунтта расталған/);
  const id = (await one<{ id: string }>("select id from users where phone = '77060000002'"))!.id, V = await import("../src/verify.js"); assert.equal(await V.needsPhone(id), false);
  await post("/admin/wa/otp", { verify: "1", way: "chat", must: "1" }); await post("/admin/wa/rules", rules); assert.equal(V.verifyOn(), true); assert.equal(await V.needsPhone(id), true); await hook(msg("v4", "77060000002", `Нөмірімді растаймын. Код: ${c2}`)); await wait(() => sent.length === 5); assert.match(sent[4]!.message.url, /connect-kk\.mp4$/); assert.equal(await V.needsPhone(id), false);
  assert.equal((await fetch(base + "/verify", { headers: { cookie: two }, redirect: "manual" })).status, 200);
  assert.match(await page("/admin?tab=wa&v=otp"), /Выключить OTP/); await post("/admin/wa/otp", { verify: "" }); assert.equal(V.verifyOn(), false); assert.match(await page("/admin?tab=wa&v=otp"), /Включить OTP/); assert.equal((await signup("77060000003", false)).headers.get("location"), "/connect");
});
test("OTP кодпен: жіберу, қате, шек, басқа нөмір, жетпеген код", async () => {
  await post("/admin/wa/otp", { verify: "1", way: "code" }); assert.match(await page("/admin?tab=wa&v=otp"), /Коды пока не отправляются/);
  list.push(tpl("t_code", { category: "AUTHENTICATION", data: "{{1}} is your verification code." })); await post("/admin/wa/sync", {}); assert.doesNotMatch(await page("/admin?tab=wa&v=otp"), /Коды пока не отправляются/); assert.doesNotMatch(await page("/admin?tab=wa&v=rules"), /t_code/);
  sent.length = 0; const r = await signup("+7 (707) 000-00-01"); assert.equal(r.headers.get("location"), "/verify"); const me = r.headers.get("set-cookie")!.split(";")[0]!, see = async () => (await fetch(base + "/verify", { headers: { cookie: me, "accept-language": "ru" } })).text();
  assert.equal(sent.length, 1); assert.equal(sent[0]!.destination, "77070000001"); const code = sent[0]!.template.params[0]; assert.match(code, /^\d{6}$/); assert.deepEqual(sent[0]!.template.params, [code, code]);
  let h = await see(); assert.match(h, /Введите код/); assert.match(h, /\+7 707 000 00 01/); assert.ok(!h.includes(code)); assert.doesNotMatch(JSON.stringify(await q("select * from wa_codes")), new RegExp(code));
  const go = (path: string, d: Record<string, string>) => post(path, d, me), wrong = String((Number(code) + 1) % 1e6).padStart(6, "0");
  assert.equal((await go("/verify/send", {})).status, 400, "минутына бір код"); assert.equal(sent.length, 1);
  for (let i = 0; i < 5; i++) assert.match(await (await go("/verify/code", { code: wrong })).text(), /Неверный код/); assert.match(await (await go("/verify/code", { code })).text(), /больше не действует/, "бес қатеден кейін дұрыс код та өтпейді");
  // Нөмірін қате жазған екен: сол бетте түзейді, код жаңа нөмірге кетеді.
  await q("update wa_codes set at = at - interval '2 minutes'"); assert.match(await (await go("/verify/phone", { phone: "+7 707 000" })).text(), /не хватает цифр/);
  assert.equal((await go("/verify/phone", { phone: "8 707 000 00 02" })).status, 303); assert.equal(sent.length, 2); assert.equal(sent[1]!.destination, "77070000002");
  const mid = (await one<{ mid: string }>("select mid from wa_codes order by id desc limit 1"))!.mid; await hook(event("failed", mid, { code: 1006, reason: "not on whatsapp" })); assert.match(await see(), /Код не дошёл/);
  assert.equal((await go("/verify/send", {})).status, 303, "жетпесе, күттірмей қайта жібереді"); const last = sent[2]!.template.params[0]; assert.equal(await status("77070000002"), "queued");
  const ok = await go("/verify/code", { code: `${last.slice(0, 3)} ${last.slice(3)}`, next: "//evil.kz" }); assert.equal(ok.status, 303); assert.equal(ok.headers.get("location"), "/verify?next=%2Fdashboard"); assert.match(await see(), /Номер подтверждён/); await wait(async () => (await status("77070000002")) === "sent");
  assert.equal((await signup("77070000002", false)).status, 400); fail = { status: 500, message: "boom" }; assert.equal((await signup("77070000005", false)).status, 303, "Gupshup істемесе де тіркеледі"); fail = null;
  // Қымбат бағытқа код кетпейді: ол адам хабар жіберіп растайды.
  sent.length = 0; const far = await signup("+44 7911 123456", false); assert.equal(sent.length, 0); assert.match(await (await fetch(base + "/verify", { headers: { cookie: far.headers.get("set-cookie")!.split(";")[0]!, "accept-language": "ru" } })).text(), /Отправьте нам готовое сообщение/);
  await post("/admin/wa/otp", { verify: "" });
});
test("WhatsApp: келісімді кабинеттен өзгертеді, ажыратқанда бәрі тоқтайды", async () => {
  const me = (await signup("77040000001", false)).headers.get("set-cookie")!.split(";")[0]!, ok = async () => (await one<{ ok: boolean }>("select wa_ok_at is not null ok from users where phone = '77040000001'"))!.ok;
  assert.equal(await ok(), false); assert.equal((await post("/account/whatsapp", { on: "1" }, me)).status, 303); assert.equal(await ok(), true); await post("/account/whatsapp", {}, me); assert.equal(await ok(), false);
  assert.equal((await post("/admin/wa/off", {})).status, 303); assert.equal(W.wabaOn(), false); assert.equal((await W.wabaView()).keys, null);
});
