import assert from "node:assert/strict";
import http from "node:http";
import { after, before, test } from "node:test";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://postgres@127.0.0.1:5432/vibehost_test";
Object.assign(process.env, { BASE_URL: "http://localhost:3998", SITES_DOMAIN: "sites.test", SECRETS_KEY: "k".repeat(40) });
const { pool, migrate } = await import("../src/db.js");
const { createApp } = await import("../src/app.js");
const P = await import("../src/projects.js");
const U = await import("../src/users.js");
let server: http.Server;
before(async () => { await pool.query("drop schema public cascade; create schema public"); await migrate(); server = createApp().listen(3998); });
after(async () => { server.close(); server.closeAllConnections(); await pool.end(); });

test("айнымалылар «Про» тарифінсіз де сақталады", async () => {
  const S = await import("../src/services.js");
  const u = await U.createUser({ email: "env@test.kz", name: "Т", phone: "87011234568", password: "password1" });
  const p = await P.createProject(u.id, "kilt", "Кілт");
  assert.deepEqual(await S.saveEnv(u.id, "kilt", { set: [["BOT_TOKEN", "123:abc"]], remove: [], file: "" }), ["BOT_TOKEN"]);
  assert.equal(await S.readEnv(p.id, "BOT_TOKEN"), "123:abc");
  const { rows } = await pool.query("select value from project_env where project_id = $1", [p.id]);
  assert.ok(!rows[0].value.includes("123:abc") && !Buffer.from(rows[0].value, "base64").toString("latin1").includes("123:abc"));
});
