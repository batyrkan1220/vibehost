import { parseEnv } from "node:util";
import assert from "node:assert/strict";
import { after, before, test } from "node:test";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://postgres@127.0.0.1:5432/vibehost_test";
Object.assign(process.env, { BASE_URL: "http://localhost:3999", SITES_DOMAIN: "sites.test", COMPOSE_PROFILES: "apps", SECRETS_KEY: "k".repeat(40), SERVER_COMPUTE_MB: "2048", RUNNER_URL: "http://127.0.0.1:1" });

const http = (await import("node:http")).default;
const { pool, q, one, migrate } = await import("../src/db.js");
const { createApp } = await import("../src/app.js");
const { cleanup } = await import("../src/jobs.js");
const { parseCron } = await import("../src/cron.js");
const { open, seal } = await import("../src/secrets.js");
const P = await import("../src/projects.js");
const S = await import("../src/services.js");
const U = await import("../src/users.js");

let server: import("node:http").Server;
before(async () => { await pool.query("drop schema public cascade; create schema public"); await migrate(); server = createApp().listen(3999); });
after(async () => { server.close(); server.closeAllConnections(); await pool.end(); });

let n = 0;
async function user(mb = 1024) {
  const u = await U.createUser({ email: `s${++n}@test.kz`, name: "Т", phone: "87011234567", password: "password1" });
  await q("update users set compute_mb = $1 where id = $2", [mb, u.id]);
  return u;
}
const file = (path: string, data = "x") => ({ path, data: Buffer.from(data) });
const node = { runtime: "node", start: "node server.js" };
const raw = (path: string, host = "localhost:3999", o: { method?: string; headers?: Record<string, string>; body?: string } = {}) => new Promise<{ status: number; body: string; headers: import("node:http").IncomingHttpHeaders }>((ok, bad) => {
  const r = http.request({ port: 3999, host: "127.0.0.1", path, method: o.method ?? "GET", headers: { host, ...o.headers } }, (x) => { let b = ""; x.on("data", (d) => (b += d)); x.on("end", () => ok({ status: x.statusCode!, body: b, headers: x.headers })); });
  r.on("error", bad); r.end(o.body);
});
const post = (path: string, data: Record<string, string>, cookie = "") => raw(path, undefined, { method: "POST", headers: { origin: "http://localhost:3999", cookie, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(data).toString() });
const cookieFor = async (email: string) => (await post("/login", { email, password: "password1" })).headers["set-cookie"]![0]!.split(";")[0]!;

test("cron кестесі Астана уақытымен", () => {
  const at = (s: string) => new Date(s + ":00Z");
  assert.ok(parseCron("0 9 * * *")(at("2026-12-27T04:00")));
  assert.ok(!parseCron("0 9 * * *")(at("2026-12-27T09:00")));
  assert.ok(parseCron("*/15 * * * 7")(at("2026-12-27T04:45")), "жексенбі");
  assert.ok(!parseCron("*/15 * * * 1-5")(at("2026-12-27T04:45")));
  assert.ok(parseCron("30 0 1 * *")(at("2026-12-31T19:30")), "жергілікті күн ауысуы");
  for (const bad of ["* * * * *", "*/2 * * * *", "0,3 * * * *", "0 25 * * *", "0 9 * *", "a b c d e", "0 9 * * * *", "59,1 * * * *", "*/0 * * * *", ""]) assert.throws(() => parseCron(bad), Error, bad);
});

test("құпия мән шифрланады, бұзылса ашылмайды", () => {
  const s = seal("123:бот");
  assert.ok(!s.includes("123") && seal("123:бот") !== s);
  assert.equal(open(s), "123:бот");
  const b = Buffer.from(s, "base64"); b[b.length - 1]! ^= 1;
  assert.throws(() => open(b.toString("base64")));
});

test("жад шегі, рұқсат және қос база", async () => {
  const none = await user(0), u = await user(608);
  await P.createProject(none.id, "none", ""); await P.createProject(u.id, "lim", "");
  await assert.rejects(S.createService(none.id, "none", { name: "db", type: "postgres" }), /подключаются отдельно/);
  await S.createService(u.id, "lim", { name: "db", type: "postgres" });
  await assert.rejects(S.createService(u.id, "lim", { name: "db2", type: "postgres" }), /уже есть/);
  const r = await Promise.allSettled(["a1", "a2", "a3"].map((name) => S.createService(u.id, "lim", { name, type: "web", ...node })));
  assert.equal(r.filter((x) => x.status === "fulfilled").length, 1, "параллель сұрау да шектен аспайды");
  await assert.rejects(S.createService(none.id, "lim", { name: "zz", type: "web", ...node }), /не найден/);
  for (const name of ["a", "A b", "-x", "x-", "a--b", "localhost", "1a"]) await assert.rejects(S.createService(u.id, "lim", { name, type: "web", ...node }), Error, name);
  await assert.rejects(S.createService(u.id, "lim", { name: "ok", type: "web", runtime: "bash", start: "x" }));
  await assert.rejects(S.createService(u.id, "lim", { name: "ok", type: "toString", ...node }));
});

test("серверлік код сайтқа шықпайды, қайтарғанда жоғалмайды", async () => {
  const u = await user();
  await P.createProject(u.id, "leak", "");
  await P.writeFiles(u.id, "leak", [file("index.html", "v1"), file("services/api/server.ts", "secret"), file("services/api/index.html", "secret")]);
  assert.throws(() => P.cleanPath("server.ts"));
  await P.deploy(u.id, "leak");
  for (const p of ["/services/api/server.ts", "/services/api/index.html", "/services/api/", "/services/api"]) assert.equal((await raw(p, "leak.sites.test")).status, 404, p);
  await P.writeFiles(u.id, "leak", [file("index.html", "v2")]); await P.deploy(u.id, "leak");
  await P.rollback(u.id, "leak");
  assert.equal((await P.readDraft((await P.getProject(u.id, "leak")).id, "services/api/server.ts")).toString(), "secret");
});

test("публикация кезегі мен файл көшірмесі", async () => {
  const u = await user();
  await P.createProject(u.id, "dep", "");
  await S.createService(u.id, "dep", { name: "api", type: "web", ...node });
  await assert.rejects(S.deployService(u.id, "dep", "api"), /Нет файлов/);
  assert.equal((await one("select count(*)::int n from builds")).n, 0);
  await P.writeFiles(u.id, "dep", [file("services/api/server.js", "one"), file("services/api2/x.js", "бөтен")]);
  const id = await S.deployService(u.id, "dep", "api");
  assert.deepEqual((await q("select path from build_files where build_id = $1", [id])).map((r) => r.path), ["server.js"]);
  await assert.rejects(S.deployService(u.id, "dep", "api"), /ещё идёт/);
  await P.deleteFiles(u.id, "dep", ["services/api/server.js"]); await cleanup();
  assert.equal((await one("select count(*)::int n from build_files join blobs using (hash) where build_id = $1", [id])).n, 1, "кезектегі код тазаланбайды");
});

test("айнымалылар мен база қосылуы қызметті жаңартады; өшіру із қалдырады", async () => {
  const u = await user(), thief = await user();
  await P.createProject(u.id, "envs", "");
  const s = await S.createService(u.id, "envs", { name: "bot", type: "worker", runtime: "python", start: "python bot.py" });
  const rev = async () => (await one("select config_rev from services where id = $1", [s.id])).config_rev;
  const pid = s.project_id, set = (...a: [string, string][]) => S.saveEnv(u.id, "envs", { set: a, remove: [], file: "" });
  assert.deepEqual(await set(["BOT_TOKEN", " 123:abc\r\n"], ["", ""]), ["BOT_TOKEN"]);
  assert.equal(await rev(), 2);
  assert.ok(!(await one("select value from project_env")).value.includes("abc"));
  assert.equal(await S.readEnv(pid, "BOT_TOKEN"), "123:abc");
  assert.deepEqual(await set(["BOT_TOKEN", "123:abc"]), []);
  assert.equal(await rev(), 2, "өзгермесе, қайта қосылмайды");
  for (const k of ["PATH", "DATABASE_URL", "DOCKER_HOST", "LD_PRELOAD", "a", "A-B", ""]) await assert.rejects(set([k, "x"]), Error, k);
  await assert.rejects(set(["EMPTY", ""]), /значение/);
  await assert.rejects(S.saveEnv(thief.id, "envs", { set: [["X", "y"]], remove: [], file: "" }), /не найден/);
  // .env файлы: платформа атаулары өткізіледі, күрделі мәндер жүктеп алып қайта салғанда өзгермейді
  const file = `# ескерту\nPORT=3000\nDATABASE_URL=x\nexport PAY_KEY="a b#c"\r\nPEM="-----BEGIN\nqq==\n-----END"\n`;
  assert.deepEqual((await S.saveEnv(u.id, "envs", { set: [["JSON", `{"a":"it's"}`]], remove: ["BOT_TOKEN"], file })).sort(), ["BOT_TOKEN", "JSON", "PAY_KEY", "PEM"]);
  assert.equal(await rev(), 3, "бірнеше өзгеріс, бір қайта қосу");
  const all = await S.allEnv(pid);
  assert.deepEqual(all, { JSON: `{"a":"it's"}`, PAY_KEY: "a b#c", PEM: "-----BEGIN\nqq==\n-----END" });
  assert.deepEqual({ ...parseEnv(S.envFile(all)) }, all);
  assert.ok(!(await q("select text from logs where project_id = $1", [pid])).some((r) => /123:abc|a b#c|BEGIN/.test(r.text)), "мәндер логқа түспейді");
  await assert.rejects(set(...Array.from({ length: 48 }, (_, n): [string, string] => [`K${n}`, "1"])), /до 50/);
  await assert.rejects(S.deleteService(thief.id, "envs", "bot"), /не найден/);
  const db = await S.createService(u.id, "envs", { name: "db", type: "postgres" });
  assert.equal(await rev(), 4);
  assert.match(S.databaseUrl(db), /^postgres:\/\/app:[0-9a-f]{40}@db:5432\/app$/);
  await P.deleteProject(u.id, "envs");
  assert.deepEqual((await q("select type from tombstones where service_id in ($1,$2) order by type", [s.id, db.id])).map((r) => r.type), ["postgres", "worker"]);
});

test("сайт пен API бір адресте, іске қосылмаған қызмет түсінікті бет береді", async () => {
  const u = await user();
  await P.createProject(u.id, "mix", "");
  await S.createService(u.id, "mix", { name: "api", type: "web", ...node });
  await S.createService(u.id, "mix", { name: "inner", type: "private", ...node });
  assert.equal((await raw("/", "mix.sites.test")).status, 503);
  await P.writeFiles(u.id, "mix", [file("index.html", "сайт")]); await P.deploy(u.id, "mix");
  assert.equal((await raw("/", "mix.sites.test")).body, "сайт");
  assert.equal((await raw("/api/x", "mix.sites.test")).status, 503);
  assert.equal((await raw("/apix", "mix.sites.test")).status, 404);
  assert.equal((await raw("/", "api--mix.sites.test")).status, 503);
  assert.equal((await raw("/", "inner--mix.sites.test")).status, 404, "private сырттан көрінбейді");
  const tls = async (d: string) => (await raw("/tls-check?domain=" + d, "app:3000")).status;
  assert.deepEqual([await tls("api--mix.sites.test"), await tls("inner--mix.sites.test"), await tls("x--mix.sites.test")], [200, 404, 404]);
  // Нақты қызметтің орнына тыңдаушы: проксидің тақырыптарын тексереміз
  const up = http.createServer((r, w) => { w.setHeader("x-app", "1"); w.end(`${r.method} ${r.url} ${r.headers["x-forwarded-host"]}`); });
  const ok = await new Promise<boolean>((res) => up.once("error", () => res(false)).listen(8080, "127.0.0.1", () => res(true)));
  if (ok) {
    await q("update services set container = '127.0.0.1' where name = 'api' and project_id = (select id from projects where slug = 'mix')");
    const r = await raw("/api/x?y=1", "mix.sites.test", { method: "POST", body: "b" });
    assert.deepEqual([r.status, r.body, r.headers["x-app"]], [200, "POST /api/x?y=1 mix.sites.test", "1"]);
    up.close(); up.closeAllConnections();
    assert.equal((await raw("/api/x", "mix.sites.test")).status, 502);
  }
});

test("панель беттері және админнің жад беруі", async () => {
  const u = await user(1024), a = await user(0);
  await q("update users set is_admin = true where id = $1", [a.id]);
  await P.createProject(u.id, "uix", "Ui");
  const cookie = await cookieFor(u.email), admin = await cookieFor(a.email);
  assert.equal((await post("/projects/uix/services", { type: "cron", name: "job", runtime: "node", start: "node j.js", schedule: "0 9 * * *" }, cookie)).headers.location, "/projects/uix/services/job?ok=service");
  await post("/projects/uix/services", { type: "postgres", name: "db" }, cookie);
  await post("/projects/uix/services/job/env", { key: "TOKEN", value: "<құпия>" }, cookie);
  for (const p of ["/projects/uix", "/projects/uix?tab=services", "/projects/uix/services/job", "/projects/uix/services/db"]) {
    const r = await raw(p, undefined, { headers: { cookie } });
    assert.equal(r.status, 200, p);
    assert.ok(!r.body.includes("құпия") && !/undefined|\[object/.test(r.body), p);
    assert.equal((await raw(p, undefined, { headers: { cookie: admin } })).status, 400, "бөтен адамға ашылмайды");
  }
  assert.equal((await raw("/projects/uix/services/db/backups/..%2f..%2fetc%2fpasswd", undefined, { headers: { cookie } })).status, 400);
  assert.equal((await post("/projects/uix/services/job/delete", { confirm: "db" }, cookie)).status, 400);
  assert.equal((await post(`/admin/users/${u.id}/compute`, { mb: "2048" }, cookie)).status, 404);
  assert.equal((await post(`/admin/users/${u.id}/compute`, { mb: "256" }, admin)).status, 400, "қолданып отырғанынан аз беруге болмайды");
  assert.equal((await post(`/admin/users/${u.id}/compute`, { mb: "8192" }, admin)).status, 400, "сервер жадынан аспайды");
  await q("update users set compute_mb = 0 where id not in ($1,$2)", [u.id, a.id]);
  assert.equal((await post(`/admin/users/${u.id}/compute`, { mb: "2048" }, admin)).status, 303);
  for (const t of ["", "clients", "services", "sites", "money", "log", "setup", "joq"]) { const r = await raw(`/admin?tab=${t}`, undefined, { headers: { cookie: admin } }); assert.equal(r.status, 200, t); assert.ok(!/undefined|\[object|NaN/.test(r.body), t); assert.equal((await raw(`/admin?tab=${t}`, undefined, { headers: { cookie } })).status, 404, t); }
  assert.equal((await post("/admin/selftest", {}, cookie)).status, 404);
});

test("workflow: қадам файлы, кезек, болдырмау, ішкі API", async () => {
  const good = { steps: [{ name: "a", run: "node a.js" }, { name: "b", run: "node b.js", retries: 0, timeout: 600 }] };
  assert.deepEqual(S.parseSteps("\uFEFF" + JSON.stringify(good)), [{ name: "a", run: "node a.js", retries: 3, timeout: 300 }, { name: "b", run: "node b.js", retries: 0, timeout: 600 }]);
  for (const bad of ["", "{}", "[]", "null", '{"steps":[]}', '{"steps":[null]}', '{"steps":[{"name":"a"}]}', '{"steps":[{"name":"a b","run":"x"}]}', '{"steps":[{"name":"a","run":"x\\ny"}]}', '{"steps":[{"name":"a","run":"x","retries":6}]}', '{"steps":[{"name":"a","run":"x","timeout":0}]}', '{"steps":[{"name":"a","run":"x"},{"name":"a","run":"y"}]}', JSON.stringify({ steps: Array.from({ length: 21 }, (_, i) => ({ name: `s${i}`, run: "x" })) })]) assert.throws(() => S.parseSteps(bad), /./, bad);
  await q("update users set compute_mb = 0");
  const u = await user(), thief = await user(), cookie = await cookieFor(u.email);
  await P.createProject(u.id, "flow", ""); await P.createProject(thief.id, "thief", "");
  const w = await S.createService(u.id, "flow", { name: "orders", type: "workflow", runtime: "node" });
  assert.equal(await S.usedMb(u.id), 64);
  await P.writeFiles(u.id, "flow", [file("services/orders/a.js")]);
  await assert.rejects(S.deployService(u.id, "flow", "orders"), /workflow\.json/);
  await P.writeFiles(u.id, "flow", [file("services/orders/workflow.json", JSON.stringify(good))]);
  await S.deployService(u.id, "flow", "orders");
  await assert.rejects(S.startWorkflow(u.id, "flow", "orders", "", "t"), /опубликуйте/);
  await q("update builds set image = 'x:1', status = 'live' where service_id = $1", [w.id]); await q("update services set image = 'x:1', status = 'live' where id = $1", [w.id]);
  assert.equal(await S.startWorkflow(u.id, "flow", "orders", '{ "n": 1 }', "t"), 1);
  await assert.rejects(S.startWorkflow(u.id, "flow", "orders", "{", "t"), /JSON/);
  await assert.rejects(S.startWorkflow(thief.id, "flow", "orders", "", "t"), /не найден/);
  await assert.rejects(S.startWorkflow(u.id, "flow", "orders", JSON.stringify("x".repeat(70_000)), "t"), /64 КБ/);
  // Кестенің бір минуты екі рет кезекке түспейді.
  const at = new Date("2026-12-28T04:00:00Z"), x = await S.getService(await P.getProject(u.id, "flow"), "orders");
  await S.queueWorkflow(x, "null", "расписание", at); await S.queueWorkflow(x, "null", "расписание", at);
  const nums = await Promise.all([1, 2, 3].map(() => S.startWorkflow(u.id, "flow", "orders", "", "t")));
  assert.equal(new Set(nums).size, 3, "қатар қосылса, нөмір қайталанбайды");
  assert.equal((await S.listWorkflowRuns(w.id)).length, 5);
  await S.cancelWorkflow(u.id, "flow", "orders", 1); await assert.rejects(S.cancelWorkflow(u.id, "flow", "orders", 1), /закончился/);
  // Ішкі API: кілтсіз, бөтен кілтпен, сырттан кірмейді.
  const { api, isApi } = await import("../src/api.js"), express = (await import("express")).default, app = express();
  app.use((req, res, next) => (isApi(req) ? void api(req, res, next) : void res.status(418).end()));
  const srv = app.listen(3998); await new Promise((r) => srv.once("listening", r));
  const call = (path: string, o: { method?: string; headers?: Record<string, string>; body?: string } = {}) => new Promise<{ status: number; json: any }>((ok, bad) => { const r = http.request({ host: "127.0.0.1", port: 3998, path, method: o.method ?? "GET", headers: { host: "tapcloud:3000", ...o.headers } }, (m) => { let b = ""; m.on("data", (d) => (b += d)); m.on("end", () => ok({ status: m.statusCode!, json: b ? JSON.parse(b) : null })); }); r.on("error", bad); r.end(o.body); });
  const key = { authorization: `Bearer ${S.apiToken(w.project_id)}` }, other = { authorization: `Bearer ${S.apiToken((await P.getProject(thief.id, "thief")).id)}` };
  try {
    assert.equal((await call("/v1/workflows/orders/runs", { method: "POST" })).status, 401);
    assert.equal((await call("/v1/workflows/orders/runs", { method: "POST", headers: { ...key, "x-forwarded-for": "1.1.1.1" } })).status, 418);
    assert.equal((await call("/v1/workflows/orders/runs", { method: "POST", headers: other })).status, 400, "бөтен жобаның процесі көрінбейді");
    const r = await call("/v1/workflows/orders/runs", { method: "POST", headers: key, body: '{"q":5}' }); assert.deepEqual([r.status, r.json], [202, { run: 6, status: "queued" }]);
    assert.deepEqual((await call("/v1/workflows/orders/runs/6", { headers: key })).json, { run: 6, status: "queued", input: { q: 5 }, output: null, steps: [{ name: "a", status: "pending", attempts: 0 }, { name: "b", status: "pending", attempts: 0 }] });
    for (const n of ["0", "99", "x", "99999999999"]) assert.equal((await call(`/v1/workflows/orders/runs/${n}`, { headers: key })).status, 404, n);
    assert.equal((await call("/v1/workflows/orders/runs", { method: "POST", headers: key, body: "{" })).status, 400);
    await q("update users set blocked = true where id = $1", [u.id]); assert.equal((await call("/v1/workflows/orders/runs/6", { headers: key })).status, 403); await q("update users set blocked = false where id = $1", [u.id]);
  } finally { srv.close(); srv.closeAllConnections(); }
  await q("insert into workflow_steps (run_id, idx, name, status, attempt, log) select id, 0, 'a', 'failed', 2, '<b>қате</b>' from workflow_runs where service_id = $1 and number = 6", [w.id]);
  const b = (await raw("/projects/flow/services/orders", undefined, { headers: { cookie } })).body;
  assert.ok(b.includes("Попыток: 2") && !b.includes("<b>қате</b>") && !/undefined|\[object/.test(b));
  assert.equal((await post("/projects/flow/services/orders/start", { input: '{"z":1}' }, cookie)).status, 303);
  assert.equal((await post("/projects/flow/services/orders/start", { input: "{" }, cookie)).status, 400);
});

test("sandbox: шектер және runner жауабы", async () => {
  await q("update users set compute_mb = 0");
  const u = await user(), cookie = await cookieFor(u.email); await P.createProject(u.id, "sbox", "");
  await assert.rejects(S.createService(u.id, "sbox", { name: "box", type: "sandbox" }), /среду/);
  const x = await S.createService(u.id, "sbox", { name: "box", type: "sandbox", runtime: "python" });
  await assert.rejects(S.deployService(u.id, "sbox", "box"), /запускается сам/);
  for (const i of [{ code: " " }, { code: "a\0" }, { code: "x".repeat(100_001) }, { code: "x", timeout: 61 }, { code: "x", timeout: 0 }, { code: "x", timeout: 1.5 }]) await assert.rejects(S.runSandbox(x, i, "t"), Error, JSON.stringify(i).slice(0, 40));
  await assert.rejects(S.runSandbox(x, { code: "print(1)" }, "t"), /временно недоступна/);
  await q("insert into sandbox_runs (service_id, status, source, code, output, exit_code, ms) values ($1,'ok','панель','print(\"<i>\")','<i>',0,12)", [x.id]);
  const b = (await raw("/projects/sbox/services/box", undefined, { headers: { cookie } })).body;
  assert.ok(b.includes("12 мс") && !b.includes("<i></") && !/undefined|\[object/.test(b));
});

test("тариф жадты өзі береді, орын жетпесе кезекке қояды, сервер үлкейгенде өзі береді", async () => {
  const U2 = await import("../src/users.js"), { config } = await import("../src/config.js");
  await q("update users set compute_mb = 0, plan = 'trial', paid_until = null");
  const u = await user(0), v = await user(0), a = await user(0), row = async (x: any) => (await one("select * from users where id = $1", [x.id])) as any;
  for (const x of [u, v, a]) await q("update users set trial_ends_at = now() where id = $1", [x.id]);
  await U2.recordPayment(u.id, { plan: "start", months: 1 }, a.id);
  assert.equal((await row(u)).compute_mb, 1024); assert.equal(await U2.freeMemory(), config.serverComputeMb - 1024);
  // Екінші клиентке «Про» жады сыймайды: төлем өтеді, сайттар жұмыс істейді, жад кезекте.
  await U2.recordPayment(v.id, { plan: "pro", months: 1 }, a.id);
  assert.equal((await row(v)).compute_mb, 0); assert.equal(U2.waitsMemory(await row(v)), true); assert.equal(U2.waitsMemory(await row(u)), false);
  assert.equal(await U2.grantWaiting(), 0);
  const was = config.serverComputeMb; (config as any).serverComputeMb = 1024 + 4096;
  try { assert.deepEqual(await Promise.all([U2.grantWaiting(), U2.grantWaiting()]).then((x) => x.sort()), [0, 1]); assert.equal((await row(v)).compute_mb, 4096); assert.equal(await U2.freeMemory(), 0); } finally { (config as any).serverComputeMb = was; }
  // Көп жад алып тұрғанда төмен тарифке түспейді; босатса, жад дәл «Старттікі» болады.
  await P.createProject(v.id, "probig", "Pro"); for (const n of ["a1", "b1", "c1", "d1", "e1"]) await S.createService(v.id, "probig", { name: n, type: "web", runtime: "node", start: "node a.js" });
  await assert.rejects(U2.recordPayment(v.id, { plan: "start", months: 1 }, a.id), /больше памяти/);
  await S.deleteService(v.id, "probig", "a1"); await U2.recordPayment(v.id, { plan: "start", months: 1 }, a.id); assert.equal((await row(v)).compute_mb, 1024);
});

test("тариф пакеттері: бағасы, жады шегі, база орны", async () => {
  const U2 = await import("../src/users.js"), { dbState, GB, MB, usage } = await import("../src/usage.js"), { monthly, priceFor } = await import("../src/plans.js");
  await q("update users set compute_mb = 0, plan = 'trial', paid_until = null, extra_mem = 0, extra_db = 0"); await q("delete from services");
  const u = await user(0), a = await user(0), row = async () => (await one("select * from users where id = $1", [u.id])) as any;
  await assert.rejects(U2.setExtras(u.id, { memory: 1, database: 0 }, a.id), /платному тарифу/);
  await q("update users set trial_ends_at = now() where id = $1", [u.id]);
  await U2.recordPayment(u.id, { plan: "start", months: 1 }, a.id);
  await U2.requestExtra(u.id, "memory");
  const days = U2.plan(await row()).daysLeft;
  await U2.setExtras(u.id, { memory: 1, database: 1 }, a.id);
  let r = await row();
  assert.deepEqual([r.compute_mb, r.extra_mem, r.extra_db, r.wants_extra], [2048, 1, 1, null]);
  assert.equal((await one("select amount_kzt from payments where user_id = $1 order by id desc limit 1", [u.id])).amount_kzt, Math.round((9980 * days) / 30));
  assert.equal(monthly("start", r), 19880); assert.equal(priceFor("start", 12, r), 198800);
  await assert.rejects(U2.setExtras(u.id, { memory: 2, database: 1 }, a.id), /увеличьте сервер/);
  await U2.recordPayment(u.id, { plan: "start", months: 1 }, a.id);
  assert.equal((await one("select amount_kzt from payments where user_id = $1 order by id desc limit 1", [u.id])).amount_kzt, 19880, "ұзартқанда пакет те төленеді");
  await P.createProject(u.id, "pack", "P"); await S.createService(u.id, "pack", { name: "db", type: "postgres" });
  assert.equal((await usage(await row())).find((m) => m.key === "db")!.limit, 512 * MB + 5 * GB);
  assert.equal((await usage(await row())).find((m) => m.key === "memory")!.used, 256 * MB);
  assert.deepEqual([dbState(500 * MB, 0, 0), dbState(600 * MB, 88 * MB, 0), dbState(600 * MB, 88 * MB, 1), dbState(6 * GB, 5.5 * GB, 1), dbState(7 * GB, 6.5 * GB, 1)], ["ok", "readonly", "ok", "readonly", "stop"]);
  await q("delete from services");
  await U2.recordPayment(u.id, { plan: "pro", months: 1 }, a.id);
  r = await row();
  assert.deepEqual([r.compute_mb, r.extra_mem, r.extra_db], [2048, 0, 0], "жад кезекте, бұрынғысы тартып алынбайды");
});
