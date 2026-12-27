import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://postgres@127.0.0.1:5432/vibehost_test";
Object.assign(process.env, { BASE_URL: "https://tap.test", SITES_DOMAIN: "tap.test" });
const { pool, migrate } = await import("../src/db.js");
const { createApp } = await import("../src/app.js");
const P = await import("../src/projects.js");
const U = await import("../src/users.js");
let server: http.Server;
before(async () => { await pool.query("drop schema public cascade; create schema public"); await migrate(); server = createApp().listen(0); });
after(async () => { server.close(); server.closeAllConnections(); await pool.end(); });
const get = (host: string, path = "/", o: { method?: string; headers?: Record<string, string>; body?: string } = {}) => new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }>((ok, bad) => {
  const r = http.request({ port: (server.address() as AddressInfo).port, host: "127.0.0.1", path, method: o.method ?? "GET", headers: { host, "x-forwarded-proto": "https", ...o.headers } }, (res) => { let b = ""; res.setEncoding("utf8"); res.on("data", (d) => (b += d)); res.on("end", () => ok({ status: res.statusCode!, headers: res.headers, body: b })); });
  r.on("error", bad); r.end(o.body);
});

test("Бір домен: платформа tap.test, сайттар аты.tap.test, сессия көршіге берілмейді", async () => {
  const u = await U.createUser({ email: "a@test.kz", name: "Тест", phone: "87011234567", password: "password1" });
  await P.createProject(u.id, "gulder", "Гүлдер");
  await P.writeFiles(u.id, "gulder", [{ path: "index.html", data: Buffer.from("<h1>Гүлдер сайты</h1>") }]);
  await P.deploy(u.id, "gulder");
  assert.match((await get("tap.test")).body, /Создавайте в <em><img[^>]*>Claude</);
  assert.match((await get("gulder.tap.test")).body, /Гүлдер сайты/);
  assert.equal((await get("www.tap.test")).headers.location, "https://tap.test/");
  assert.equal((await get("joq.tap.test")).status, 404);
  assert.equal((await get("app", "/tls-check?domain=gulder.tap.test")).status, 200);
  assert.equal((await get("app", "/tls-check?domain=joq.tap.test")).status, 404);
  const login = (origin: string) => get("tap.test", "/login", { method: "POST", headers: { origin, "content-type": "application/x-www-form-urlencoded" }, body: "email=a%40test.kz&password=password1" });
  const sid = (await login("https://tap.test")).headers["set-cookie"]!.find((c) => c.includes("sid"))!;
  assert.match(sid, /^__Host-sid=/); assert.match(sid, /HttpOnly/); assert.ok(!/domain=/i.test(sid));
  assert.equal((await login("https://gulder.tap.test")).status, 403, "көрші сайт платформаға форма жібере алмайды");
  assert.equal((await get("tap.test", "/dashboard", { headers: { cookie: sid.split(";")[0]!.replace("__Host-", "") } })).status, 303, "көрші қойған cookie сессия болмайды");
  for (const s of ["www", "secure", "dashboard", "verify"]) await assert.rejects(P.createProject(u.id, s, "x"), /использовать нельзя/);
  await assert.rejects(P.addDomain(u.id, "gulder", "basqa.tap.test"), /домен самой платформы/);
});

test("Қауіпті баптау іске қосылмайды: http ортақ домен не платформаның субдомені", () => {
  const start = (e: Record<string, string>) => execFileSync(process.execPath, ["--import", "tsx", "-e", "await import('./src/config.ts')"], { env: { ...process.env, ...e }, stdio: "pipe" });
  start({ BASE_URL: "https://tap.test", SITES_DOMAIN: "tap.test" });
  assert.throws(() => start({ BASE_URL: "http://tap.test", SITES_DOMAIN: "tap.test" }));
  assert.throws(() => start({ BASE_URL: "https://tap.test", SITES_DOMAIN: "sites.tap.test" }));
});
