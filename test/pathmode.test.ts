import assert from "node:assert/strict";
import http from "node:http";
import { after, before, test } from "node:test";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://postgres@127.0.0.1:5432/vibehost_test";
Object.assign(process.env, { BASE_URL: "http://localhost:3998", SITES_DOMAIN: "sites.test", SITES_PATH_MODE: "true", CLIENT_IP_HEADER: "cf-connecting-ip", SERVER_IN_KZ: "false", SECRETS_KEY: "k".repeat(40) });
const { pool, migrate } = await import("../src/db.js");
const { createApp } = await import("../src/app.js");
const P = await import("../src/projects.js");
const U = await import("../src/users.js");
let server: http.Server;
before(async () => { await pool.query("drop schema public cascade; create schema public"); await migrate(); server = createApp().listen(3998); });
after(async () => { server.close(); server.closeAllConnections(); await pool.end(); });
const get = (path: string, headers: Record<string, string> = {}) => new Promise<{ status: number; body: string; loc: string | undefined; h: http.IncomingHttpHeaders }>((ok, bad) => {
  http.get({ port: 3998, host: "127.0.0.1", path, headers: { host: "sites.test", ...headers } }, (r) => { let b = ""; r.on("data", (d) => (b += d)); r.on("end", () => ok({ status: r.statusCode!, body: b, loc: r.headers.location, h: r.headers })); }).on("error", bad);
});

test("сайттар бір доменде жол арқылы ашылады", async () => {
  const u = await U.createUser({ email: "p@test.kz", name: "Т", phone: "87011234567", password: "password1" });
  await P.createProject(u.id, "gul", "Гүл");
  await P.writeFiles(u.id, "gul", ["index.html", "css/a.css", "about/index.html"].map((path) => ({ path, data: Buffer.from(path) })));
  await P.deploy(u.id, "gul");
  assert.equal((await get("/gul/")).body, "index.html");
  assert.equal((await get("/gul")).loc, "/gul/");
  assert.equal((await get("/gul/css/a.css")).body, "css/a.css");
  assert.equal((await get("/gul/about")).loc, "./about/");
  assert.equal((await get("/joq/")).status, 404);
  assert.equal((await get("/")).loc, "http://localhost:3998");
  assert.equal((await get("/css/a.css", { referer: "http://sites.test/gul/" })).loc, "/gul/css/a.css");
  assert.equal((await get("/a.css", { referer: "http://sites.test/gul/" })).loc, "/gul/a.css");
  assert.equal((await get("/a.css", { referer: "http://evil.test/gul/" })).loc, "http://localhost:3998");
  const home = await get("/", { host: "localhost:3998" });
  assert.ok(!home.body.includes("Сервер в Казахстане") && !home.body.includes("Франкфурт"));
});

test("Cloudflare артында бір адам екі рет кірсе, бір адам болып саналады", async () => {
  const { flushVisits, visits } = await import("../src/stats.js");
  const { one } = await import("../src/db.js");
  const id = (await one("select id from projects where slug='gul'")).id;
  const h = (ip: string, hop: string) => ({ "user-agent": "Mozilla/5.0", "cf-connecting-ip": ip, "x-forwarded-for": `${ip}, ${hop}` });
  await get("/gul/", h("5.5.5.5", "10.0.0.1")); await get("/gul/", h("5.5.5.5", "10.0.0.2")); await get("/gul/", h("6.6.6.6", "10.0.0.1"));
  await flushVisits();
  assert.deepEqual((await visits(id)).days.at(-1)!.people, 2);
});

test("айнымалылар «Про» тарифінсіз де сақталады", async () => {
  const S = await import("../src/services.js");
  const u = await U.createUser({ email: "env@test.kz", name: "Т", phone: "87011234568", password: "password1" });
  const p = await P.createProject(u.id, "kilt", "Кілт");
  assert.deepEqual(await S.saveEnv(u.id, "kilt", { set: [["BOT_TOKEN", "123:abc"]], remove: [], file: "" }), ["BOT_TOKEN"]);
  assert.equal(await S.readEnv(p.id, "BOT_TOKEN"), "123:abc");
  const { rows } = await pool.query("select value from project_env where project_id = $1", [p.id]);
  assert.ok(!rows[0].value.includes("123:abc") && !Buffer.from(rows[0].value, "base64").toString("latin1").includes("123:abc"));
});
