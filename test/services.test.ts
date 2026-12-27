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
  assert.equal((await raw("/admin", undefined, { headers: { cookie: admin } })).status, 200);
});

test("Про тарифі жадты өзі береді, төмендегенде жұмыс істеп тұрған сервисті өшірмейді", async () => {
  const U2 = await import("../src/users.js");
  await q("update users set compute_mb = 0");
  const u = await user(0), v = await user(0), a = await user(0);
  await U2.recordPayment(u.id, { plan: "pro", months: 1 }, a.id);
  assert.equal((await one("select compute_mb from users where id = $1", [u.id])).compute_mb, 1024);
  await P.createProject(u.id, "probig", "Pro"); await S.createService(u.id, "probig", { name: "db", type: "postgres" });
  await assert.rejects(U2.recordPayment(u.id, { plan: "business", months: 1 }, a.id), /серверные сервисы/);
  await q("update users set compute_mb = 1024 where id = $1", [a.id]);
  await assert.rejects(U2.recordPayment(v.id, { plan: "pro", months: 1 }, a.id), /не хватает памяти/);
});

test("«Про» пакеттері: бағасы, жады шегі, база орны", async () => {
  const U2 = await import("../src/users.js"), { dbState, GB, MB, usage } = await import("../src/usage.js"), { monthly, priceFor } = await import("../src/plans.js");
  await q("update users set compute_mb = 0, plan = 'trial', paid_until = null, extra_mem = 0, extra_db = 0"); await q("delete from services");
  const u = await user(0), a = await user(0), row = async () => (await one("select * from users where id = $1", [u.id])) as any;
  await assert.rejects(U2.setExtras(u.id, { memory: 1, database: 0 }, a.id), /«Про»/);
  await q("update users set trial_ends_at = now() where id = $1", [u.id]);
  await U2.recordPayment(u.id, { plan: "pro", months: 1 }, a.id);
  await U2.requestExtra(u.id, "memory");
  const days = U2.plan(await row()).daysLeft;
  await U2.setExtras(u.id, { memory: 1, database: 1 }, a.id);
  let r = await row();
  assert.deepEqual([r.compute_mb, r.extra_mem, r.extra_db, r.wants_extra], [2048, 1, 1, null]);
  assert.equal((await one("select amount_kzt from payments where user_id = $1 order by id desc limit 1", [u.id])).amount_kzt, Math.round((14980 * days) / 30));
  assert.equal(monthly("pro", r), 34970); assert.equal(priceFor("pro", 12, r), 349700);
  await assert.rejects(U2.setExtras(u.id, { memory: 2, database: 1 }, a.id), /увеличьте сервер/);
  await U2.recordPayment(u.id, { plan: "pro", months: 1 }, a.id);
  assert.equal((await one("select amount_kzt from payments where user_id = $1 order by id desc limit 1", [u.id])).amount_kzt, 34970, "ұзартқанда пакет те төленеді");
  await P.createProject(u.id, "pack", "P"); await S.createService(u.id, "pack", { name: "db", type: "postgres" });
  assert.equal((await usage(await row())).find((m) => m.key === "db")!.limit, 512 * MB + 5 * GB);
  assert.equal((await usage(await row())).find((m) => m.key === "memory")!.used, 256 * MB);
  assert.deepEqual([dbState(500 * MB, 0, 0), dbState(600 * MB, 88 * MB, 0), dbState(600 * MB, 88 * MB, 1), dbState(6 * GB, 5.5 * GB, 1), dbState(7 * GB, 6.5 * GB, 1)], ["ok", "readonly", "ok", "readonly", "stop"]);
  await q("delete from services");
  await U2.recordPayment(u.id, { plan: "business", months: 1 }, a.id);
  r = await row();
  assert.deepEqual([r.compute_mb, r.extra_mem, r.extra_db], [0, 0, 0]);
});
