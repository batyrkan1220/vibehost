/**
 * Платформаның өзін-өзі тексеруі: уақытша жобада тоғыз жүйені шынымен іске қосып, жұмысын сырттан тексереді де, бәрін өшіреді.
 * Нәтижесі «Статус» пен админ бетте тұрады, сондықтан ондағы белгілер уәде емес, соңғы тексерудің қорытындысы.
 */
import http from "node:http";
import { randomBytes } from "node:crypto";
import { config } from "./config.js";
import { one, q } from "./db.js";
import * as P from "./projects.js";
import * as S from "./services.js";

export const CHECKS = ["static", "web", "private", "worker", "cron", "workflow", "postgres", "keyvalue", "sandbox"] as const;
export type CheckId = (typeof CHECKS)[number];
export interface SelfTest { at: string; finished: string | null; checks: Partial<Record<CheckId, { ok: boolean; note: string; ms: number }>> }

const KEY = "selftest";
export async function lastTest(): Promise<SelfTest | null> {
  const r = await one("select value from settings where key = $1", [KEY]);
  return r ? (JSON.parse(r.value) as SelfTest) : null;
}
/** Аяқталған соңғы тексеру: жаңасы жүріп жатқанда да көрініп тұрады. */
export async function lastDone(): Promise<SelfTest | null> {
  const r = await one("select value from settings where key = $1", [KEY + "_done"]);
  return r ? (JSON.parse(r.value) as SelfTest) : null;
}
/** Соңғы 20 тексерудің қысқаша тарихы. */
export interface TestLog { at: string; ok: number; total: number }
export async function testLog(): Promise<TestLog[]> {
  const r = await one("select value from settings where key = $1", [KEY + "_log"]);
  return r ? (JSON.parse(r.value) as TestLog[]) : [];
}
const put = (key: string, t: unknown) => q("insert into settings (key, value) values ($1,$2) on conflict (key) do update set value = excluded.value", [key, JSON.stringify(t)]);

const REDIS = `
const net = require("node:net");
module.exports = (...cmds) => new Promise((ok, bad) => {
  const u = new URL(process.env.REDIS_URL), s = net.connect(+u.port, u.hostname); let out = "";
  const send = (a) => s.write("*" + a.length + "\\r\\n" + a.map((x) => "$" + Buffer.byteLength(x) + "\\r\\n" + x + "\\r\\n").join(""));
  s.setTimeout(5000, () => s.destroy(new Error("redis timeout"))); s.on("error", bad); s.on("close", () => ok(out)); s.on("data", (d) => { out += d; });
  send(["AUTH", u.password]); for (const c of cmds) send(c); send(["QUIT"]);
});`;
const FILES: Record<string, string> = {
  "index.html": "<!doctype html><title>selftest</title><p>static-ok",
  "services/api/package.json": JSON.stringify({ name: "api", private: true, dependencies: { pg: "^8.13.0" } }),
  "services/api/redis.js": REDIS,
  "services/api/server.js": `
const http = require("node:http"), { Client } = require("pg"), redis = require("./redis.js");
const call = async (path, o) => { const r = await fetch(process.env.TAPCLOUD_API + path, { ...o, headers: { authorization: "Bearer " + process.env.TAPCLOUD_TOKEN, "content-type": "application/json" } }); return r.json(); };
const checks = {
  web: async () => "ok",
  postgres: async () => { const c = new Client({ connectionString: process.env.DATABASE_URL }); await c.connect(); try { await c.query("create table if not exists t (id serial primary key, v text)"); await c.query("insert into t (v) values ($1)", ["қазақша"]); return (await c.query("select v from t order by id desc limit 1")).rows[0].v === "қазақша" ? "ok" : "bad"; } finally { await c.end(); } },
  keyvalue: async () => (await redis(["SET", "k", "v42"], ["GET", "k"])).includes("v42") ? "ok" : "bad",
  private: async () => (await (await fetch("http://inner:8080/")).text()) === "inner-ok" ? "ok" : "bad",
  worker: async () => /beat-\\d/.test(await redis(["GET", "worker"])) ? "ok" : "wait",
  cron: async () => (await redis(["GET", "cron"])).includes("cron-ok") ? "ok" : "wait",
  "workflow-start": async () => String((await call("/v1/workflows/flow/runs", { method: "POST", body: JSON.stringify({ n: 20 }) })).run),
  sandbox: async () => { const r = await call("/v1/sandboxes/box/run", { method: "POST", body: JSON.stringify({ code: "console.log(6 * 7)", timeout: 20 }) }); return r.ok && r.stdout.trim() === "42" ? "ok" : JSON.stringify(r); },
};
http.createServer(async (req, res) => {
  const [, , name, arg] = req.url.split("/");
  try {
    if (name === "workflow") return res.end(JSON.stringify(await call("/v1/workflows/flow/runs/" + arg)));
    res.end(checks[name] ? await checks[name]() : "api-ok");
  } catch (e) { res.statusCode = 500; res.end(String(e.message)); }
}).listen(process.env.PORT, "0.0.0.0");`,
  "services/inner/server.js": `require("node:http").createServer((_q, r) => r.end("inner-ok")).listen(process.env.PORT, "0.0.0.0");`,
  "services/beat/redis.js": REDIS,
  "services/beat/worker.js": `const redis = require("./redis.js"); let n = 0; const go = () => redis(["SET", "worker", "beat-" + ++n]).catch(() => {}); go(); setInterval(go, 1000);`,
  "services/tick/redis.js": REDIS,
  "services/tick/job.js": `require("./redis.js")(["SET", "cron", "cron-ok"]).then(() => console.log("done"));`,
  "services/flow/workflow.json": JSON.stringify({ steps: [{ name: "add", run: "node add.js", retries: 1, timeout: 30 }, { name: "double", run: "node double.js", retries: 1, timeout: 30 }] }),
  // Бірінші әрекет әдейі құлайды: қайталау шынымен жұмыс істей ме, соны тексереміз.
  "services/flow/add.js": `if (process.env.STEP_ATTEMPT === "1") { console.error("әдейі қате"); process.exit(1); } console.log(JSON.stringify({ n: JSON.parse(process.env.WORKFLOW_INPUT).n + 1 }));`,
  "services/flow/double.js": `console.log(JSON.stringify({ n: JSON.parse(process.env.STEP_INPUT).n * 2 }));`,
};
const GATEWAY = new URL(process.env.GATEWAY_URL || "http://gateway:3000");
const get = (host: string, path: string) => new Promise<{ status: number; body: string }>((ok, bad) => {
  const r = http.get({ host: GATEWAY.hostname, port: GATEWAY.port, path, headers: { host }, timeout: 60_000 }, (x) => { let b = ""; x.setEncoding("utf8").on("data", (d) => (b += d)).on("end", () => ok({ status: x.statusCode ?? 0, body: b })); });
  r.on("error", bad).on("timeout", () => r.destroy(new Error("уақыт бітті")));
});
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let active = false;
export const testing = () => active;
export async function selfTest(): Promise<SelfTest | null> {
  if (active) return null;
  active = true;
  const t: SelfTest = { at: new Date().toISOString(), finished: null, checks: {} };
  const slug = `selftest-${randomBytes(4).toString("hex")}`, site = config.siteLabel(slug), api = config.siteLabel(`api--${slug}`);
  try {
    await put(KEY, t);
    const u = (await one<{ id: string }>(`insert into users (email, name, phone, password_hash, trial_ends_at, compute_mb, plan, system) values ('selftest@internal', 'Самопроверка', '', '!', now() + interval '100 years', 4096, 'pro', true)
      on conflict (email) do update set system = true, trial_ends_at = excluded.trial_ends_at, compute_mb = 4096, plan = 'pro' returning id`))!.id;
    // Алдыңғы тексеру үзіліп қалса, қалдығын тазалаймыз.
    for (const p of await q("select slug from projects where user_id = $1", [u])) await P.deleteProject(u, p.slug);
    const check = async (id: CheckId, seconds: number, fn: () => Promise<string>) => {
      const t0 = Date.now(); let note = "";
      while (Date.now() - t0 < seconds * 1000) {
        try { note = await fn(); } catch (e) { note = (e as Error).message; }
        if (note === "ok") break;
        await sleep(1500);
      }
      t.checks[id] = { ok: note === "ok", note: note === "ok" ? "" : note.slice(0, 300) || "нет ответа", ms: Date.now() - t0 };
      await put(KEY, t);
    };
    const via = (id: string) => async () => (await get(api, `/check/${id}`)).body;
    const live = async (name: string) => { const s = await one("select status, detail from services s join projects p on p.id = s.project_id where p.slug = $1 and s.name = $2", [slug, name]); return s?.status === "live" ? "ok" : `${s?.status}: ${s?.detail}`; };

    await P.createProject(u, slug, "Самопроверка");
    await P.writeFiles(u, slug, Object.entries(FILES).map(([path, text]) => ({ path, data: Buffer.from(text) })));
    await P.deploy(u, slug);
    await check("static", 15, async () => { const r = await get(site, "/"); return r.status === 200 && r.body.includes("static-ok") ? "ok" : `код ${r.status}`; });
    if (config.appsEnabled) {
      const node = { runtime: "node" };
      for (const [name, type, more] of [["db", "postgres", {}], ["cache", "keyvalue", {}], ["box", "sandbox", node], ["inner", "private", { ...node, start: "node server.js" }], ["api", "web", { ...node, start: "node server.js" }], ["beat", "worker", { ...node, start: "node worker.js" }], ["tick", "cron", { ...node, start: "node job.js", schedule: "0 4 * * *" }], ["flow", "workflow", node]] as const) await S.createService(u, slug, { name, type, ...more });
      for (const name of ["db", "cache"]) for (let i = 0; i < 80 && (await live(name)) !== "ok"; i++) await sleep(1500);
      for (const name of ["inner", "api", "beat", "tick", "flow"]) await S.deployService(u, slug, name);
      await check("web", 420, async () => ((await live("api")) === "ok" ? via("web")() : live("api")));
      await check("postgres", 40, via("postgres"));
      await check("keyvalue", 30, via("keyvalue"));
      await check("private", 120, via("private"));
      await check("worker", 180, via("worker"));
      for (let i = 0; i < 100 && !(await one("select 1 from services s join projects p on p.id = s.project_id where p.slug = $1 and s.name = 'flow' and s.image is not null", [slug])); i++) await sleep(1500);
      await S.runCronNow(u, slug, "tick").catch(() => {});
      await check("cron", 60, via("cron"));
      const run = await via("workflow-start")().catch((e: Error) => e.message);
      await check("workflow", 90, async () => {
        const r = JSON.parse((await get(api, `/check/workflow/${run}`)).body);
        return r.status === "ok" && r.output?.n === 42 && r.steps?.[0]?.attempts === 2 ? "ok" : JSON.stringify(r).slice(0, 300);
      });
      await check("sandbox", 60, via("sandbox"));
    }
  } catch (e) {
    console.error("өзін-өзі тексеру", e);
    for (const id of config.appsEnabled ? CHECKS : (["static"] as const)) t.checks[id] ??= { ok: false, note: `Проверка прервана: ${(e as Error).message}`.slice(0, 300), ms: 0 };
  } finally {
    const u = await one("select id from users where system and email = 'selftest@internal'").catch(() => undefined);
    if (u) {
      const p = await one("select id from projects where slug = $1", [slug]).catch(() => undefined);
      await P.deleteProject(u.id, slug).catch(() => {});
      // Клиент базасы 7 күн сақталады, ал сынақ базасы бірден өшіріледі.
      if (p) await q("update tombstones set created_at = now() - interval '8 days' where project_id = $1", [p.id]).catch(() => {});
    }
    t.finished = new Date().toISOString();
    await put(KEY, t).catch(() => {});
    await put(KEY + "_done", t).catch(() => {});
    const all = Object.values(t.checks);
    await testLog().then((l) => put(KEY + "_log", [...l, { at: t.finished, ok: all.filter((c) => c.ok).length, total: all.length }].slice(-20))).catch(() => {});
    active = false;
  }
  return t;
}
/** Күнделікті түнде және платформаның жаңа бөлігі алғаш қосылғанда өзі іске қосылады. */
export function scheduleTests(): void {
  const look = async () => {
    const last = await lastDone(), age = last?.finished ? Date.now() - Date.parse(last.finished) : Infinity;
    const want = config.appsEnabled ? CHECKS.length : 1, broken = last && Object.values(last.checks).some((c) => !c.ok);
    const hour = new Date(Date.now() + 5 * 3600_000).getUTCHours();
    // Сәтсіз тексеру бір сағаттан кейін қайталанады.
    if (!last || Object.keys(last.checks).length < want || (broken && age > 3600_000) || (age > 20 * 3600_000 && hour === 4)) await selfTest();
  };
  const go = () => void look().catch((e) => console.error("өзін-өзі тексеру", e.message));
  setTimeout(go, 45_000).unref();
  setInterval(go, 10 * 60_000).unref();
}
