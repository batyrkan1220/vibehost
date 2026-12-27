/**
 * Клиент кодын іске қосатын жалғыз бөлік. Docker-ге тек осы процесс қол жеткізеді.
 * Базадағы қалаулы күйді оқиды да, контейнерлерді соған келтіреді; қайта іске қосылса, жалғастыра береді.
 */
import { createWriteStream } from "node:fs";
import { mkdir, readdir, rename, rm } from "node:fs/promises";
import { randomBytes, timingSafeEqual } from "node:crypto";
import http from "node:http";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pack } from "tar-stream";
import { log as clientLog } from "./logs.js";
import { dbState } from "./usage.js";
import { config } from "./config.js";
import { parseCron } from "./cron.js";
import { one, pool, q } from "./db.js";
import { docker, must } from "./docker.js";
import { derive, open } from "./secrets.js";
import { API_URL, apiToken, databaseUrl, isCode, isJob, PORT, queueWorkflow, redisUrl, TYPES, type SandboxResult, type Service, type Step } from "./services.js";

const IMAGES = { node: "node:22-slim", python: "python:3.13-slim", postgres: "postgres:16-alpine", keyvalue: "valkey/valkey:8-alpine" };
const BUILD_TIMEOUT = 8 * 60_000, CRON_TIMEOUT = 10 * 60_000, MAX_IMAGE_BYTES = 800 * 1024 * 1024;
const UID = 1000;

type Row = Service & { slug: string; should_run: boolean };
interface Box { name: string; state: string; service: string; key: string }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);
const net = (projectId: string) => `vh-p${projectId}`;
const keyOf = (s: Service) => `${s.config_rev}:${s.image}`;
const tail = (s: string, n = 4000) => s.trim().slice(-n);
const setStatus = (id: string, status: string, detail = "") => q("update services set status = $2, detail = $3 where id = $1 and (status, detail) is distinct from ($2, $3)", [id, status, detail.slice(0, 4000)]);

/** Бөтен кодқа ортақ шектеулер. */
const jail = (mb: number) => [
  "--memory", `${mb}m`, "--memory-swap", `${mb}m`, "--cpus", "0.5", "--pids-limit", "200", "--ulimit", "nofile=4096:4096",
  // Сервер жады таусылса, жүйе платформаны емес, алдымен клиент контейнерін тоқтатады.
  "--oom-score-adj", "500", "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--log-driver", "json-file", "--log-opt", "max-size=5m", "--log-opt", "max-file=2",
];
const sandbox = (mb: number) => [...jail(mb), "--read-only", "--tmpfs", "/tmp:size=64m,mode=1777", "--user", `${UID}:${UID}`, "--init"];

/* ---------- Желі ---------- */
let gateway = "";
let gatewayNets = new Set<string>();
let nets = new Set<string>();

async function refreshNetworks(): Promise<void> {
  gateway = (await must(["ps", "-q", "--filter", "label=vh.role=gateway"])).split("\n")[0] ?? "";
  gatewayNets = new Set(gateway ? Object.keys(JSON.parse(await must(["inspect", "-f", "{{json .NetworkSettings.Networks}}", gateway]))) : []);
  nets = new Set((await must(["network", "ls", "--filter", "label=vh.project", "--format", "{{.Name}}"])).split("\n").filter(Boolean));
}
let netQueue: Promise<unknown> = Promise.resolve();
/** Бір жобаның бірнеше қызметі қатар қосылса да, желі бір рет қана ашылады. */
function ensureNet(projectId: string): Promise<string> {
  const p = netQueue.then(() => openNet(projectId));
  netQueue = p.catch(() => {});
  return p;
}
async function openNet(projectId: string): Promise<string> {
  const name = net(projectId);
  if (!nets.has(name)) {
    // Әр жобаға бөлек /27: 10.200.0.0/14 ішінен. Брандмауэр ережесі де осы аралыққа жазылған.
    const n = Number(BigInt(projectId) % 8192n) * 32;
    const subnet = `10.${200 + (n >> 16)}.${(n >> 8) & 255}.${n & 255}/27`;
    await must(["network", "create", "--label", `vh.project=${projectId}`, "--subnet", subnet, name]);
    nets.add(name);
  }
  if (gateway && !gatewayNets.has(name)) { await must(["network", "connect", "--alias", "tapcloud", name, gateway]); gatewayNets.add(name); }
  return name;
}

/* ---------- Айнымалылар ---------- */
async function envFor(s: Row): Promise<Record<string, string>> {
  const env: Record<string, string> = { NODE_ENV: "production", PYTHONUNBUFFERED: "1", PORT: String(PORT), HOME: "/tmp", APP_SECRET: derive("app:" + s.project_id), PUBLIC_URL: config.sitesUrl(s.slug), TAPCLOUD_API: API_URL, TAPCLOUD_TOKEN: apiToken(s.project_id) };
  for (const r of await q("select key, value from project_env where project_id = $1", [s.project_id])) env[r.key] = open(r.value);
  for (const d of await q<Service>("select * from services where project_id = $1 and type in ('postgres','keyvalue')", [s.project_id])) {
    if (d.type === "postgres") env.DATABASE_URL = databaseUrl(d); else env.REDIS_URL = redisUrl(d);
  }
  return env;
}
const envArgs = (env: Record<string, string>) => Object.keys(env).flatMap((k) => ["-e", k]);
const labels = (s: Row, key: string) => ["--label", `vh.service=${s.id}`, "--label", `vh.key=${key}`];

/* ---------- Жинау ---------- */
async function build(b: { id: string; service_id: string; number: number }, s: Row): Promise<void> {
  const box = `vh-b${b.id}`, image = `vh/s${s.id}:${b.number}`;
  let output = "";
  const fail = async (msg: string) => {
    await q("update builds set status = 'failed', log = $2, finished_at = now() where id = $1", [b.id, tail(`${output}\n${msg}`, 20_000)]);
    await clientLog(s.project_id, "error", `Сервис ${s.name}: сборка не удалась. ${msg}`);
    await q("update services set status = case when container is null then 'failed' else status end, detail = $2 where id = $1", [s.id, msg]);
  };
  try {
    await setStatus(s.id, s.container ? s.status : "building");
    await docker(["rm", "-f", box]);
    const files = await q<{ path: string; data: Buffer }>("select path, data from build_files join blobs using (hash) where build_id = $1", [b.id]);
    const has = (p: string) => files.some((f) => f.path === p);
    const steps = ["set -e", "cd /app"];
    if (s.runtime === "node" && has("package.json")) steps.push(has("package-lock.json") ? "npm ci --no-audit --no-fund" : "npm install --no-audit --no-fund", "npm run build --if-present", "npm prune --omit=dev --no-audit --no-fund");
    if (s.runtime === "python") steps.push("python -m venv .venv", has("requirements.txt") ? ".venv/bin/pip install --no-cache-dir --disable-pip-version-check -r requirements.txt" : ":");
    steps.push("rm -rf /tmp/* /tmp/.[!.]*");
    await must(["create", "--name", box, "--label", "vh.build=1", "--network", await ensureNet(s.project_id), ...jail(config.buildMemoryMb), "--cpus", "1", "--user", `${UID}:${UID}`, "-e", "HOME=/tmp", IMAGES[s.runtime!], "sh", "-c", steps.join("\n")], { timeoutMs: 180_000 });

    const tar = pack();
    const own = { uid: UID, gid: UID };
    tar.entry({ name: "app", type: "directory", mode: 0o755, ...own });
    const dirs = new Set<string>();
    for (const f of files) {
      const parts = f.path.split("/").slice(0, -1);
      parts.forEach((_, i) => { const d = parts.slice(0, i + 1).join("/"); if (!dirs.has(d)) { dirs.add(d); tar.entry({ name: `app/${d}`, type: "directory", mode: 0o755, ...own }); } });
      tar.entry({ name: `app/${f.path}`, mode: 0o644, ...own }, f.data);
    }
    tar.finalize();
    await must(["cp", "-", `${box}:/`], { input: tar as unknown as Readable });

    let tooBig = false, finished = false;
    const watch = (async () => {
      while (!finished) {
        await sleep(4000);
        const size = Number((await docker(["inspect", "--size", "-f", "{{.SizeRw}}", box])).out.trim());
        if (size > MAX_IMAGE_BYTES) { tooBig = true; await docker(["kill", box]); return; }
      }
    })();
    const run = await docker(["start", "-a", box], { timeoutMs: BUILD_TIMEOUT });
    finished = true;
    await docker(["kill", box]);
    output = run.out;
    void watch;
    if (tooBig) return await fail("Проект с зависимостями занимает больше 800 МБ. Уберите лишние пакеты.");
    const [exit, oom] = (await must(["inspect", "-f", "{{.State.ExitCode}} {{.State.OOMKilled}}", box])).split(" ");
    if (run.code === 137 && oom !== "true") return await fail("Сборка заняла больше 8 минут и была остановлена.");
    if (oom === "true") return await fail("Сборке не хватило памяти. Уберите тяжёлые пакеты.");
    if (exit !== "0") return await fail("Сборка завершилась с ошибкой, подробности выше.");
    await must(["commit", "-c", "WORKDIR /app", "-c", "ENV PATH=/app/.venv/bin:/app/node_modules/.bin:/usr/local/bin:/usr/bin:/bin", box, image], { timeoutMs: 180_000 });
    await q("update builds set status = $2, image = $3, log = $4, finished_at = now() where id = $1", [b.id, isJob(s.type) ? "live" : "starting", image, tail(output, 20_000)]);
    await q("update services set image = $2, failed_key = null, detail = '' where id = $1", [s.id, image]);
    if (isJob(s.type)) { await setStatus(s.id, "live"); await clientLog(s.project_id, "ok", `Сервис ${s.name}: сборка №${b.number} готова к запуску`); }
    log("жиналды", image);
  } catch (e) {
    log("жинау қатесі", s.id, (e as Error).message);
    await fail("Внутренняя ошибка сборки. Попробуйте опубликовать ещё раз.");
  } finally {
    await docker(["rm", "-f", box]);
    await q("delete from build_files where build_id = $1", [b.id]);
    await pruneImages(s.id);
  }
}
async function pruneImages(serviceId: string): Promise<void> {
  const keep = new Set((await q("(select image from builds where service_id = $1 and image is not null and status in ('live','starting') order by number desc limit 3) union select image from services where id = $1 union select image from workflow_runs where service_id = $1 and status in ('queued','running')", [serviceId])).map((r) => r.image));
  const have = (await docker(["images", `vh/s${serviceId}`, "--format", "{{.Repository}}:{{.Tag}}"])).out.trim().split("\n").filter(Boolean);
  for (const i of have) if (!keep.has(i)) { await docker(["rmi", "-f", i]); await q("update builds set image = null where service_id = $1 and image = $2", [serviceId, i]); }
}

/* ---------- Кодты іске қосу ---------- */
const removeBoxes = async (list: Box[]) => { for (const b of list) { await docker(["stop", "-t", "10", b.name]); await docker(["rm", "-f", b.name]); } };

async function reconcileCode(s: Row, boxes: Box[]): Promise<void> {
  if (!s.should_run || !s.image) {
    if (boxes.length) await removeBoxes(boxes);
    if (s.container) await q("update services set container = null where id = $1", [s.id]);
    if (s.image && !s.should_run) await setStatus(s.id, "stopped");
    return;
  }
  if (isJob(s.type)) return void (await setStatus(s.id, "live", s.detail));
  const key = keyOf(s);
  const cur = boxes.find((b) => b.key === key && b.name === s.container);
  if (cur) {
    if (cur.state === "running") await setStatus(s.id, "live", s.detail);
    else if (cur.state === "restarting") await setStatus(s.id, "crashing");
    else await docker(["start", cur.name]);
    await removeBoxes(boxes.filter((b) => b !== cur));
    return;
  }
  if (s.failed_key === key) return;
  await roll(s, key, boxes);
}

async function roll(s: Row, key: string, old: Box[]): Promise<void> {
  const name = `vh-s${s.id}-${randomBytes(4).toString("hex")}`;
  if (!old.length) await setStatus(s.id, "starting");
  // Бір Telegram ботын екі көшірме қатар тыңдай алмайды, сондықтан worker алдымен тоқтайды.
  if (s.type === "worker") { await removeBoxes(old); old = []; }
  const env = await envFor(s);
  const r = await docker(["run", "-d", "--name", name, "--hostname", s.name, ...labels(s, key), "--network", await ensureNet(s.project_id), "--network-alias", s.name, "--restart", "unless-stopped", ...sandbox(TYPES[s.type].mb), ...envArgs(env), s.image!, "sh", "-c", s.start_cmd], { env, timeoutMs: 120_000 });
  let ok = false, why = r.out;
  if (r.code === 0) {
    const until = Date.now() + (s.type === "worker" ? 6000 : 60_000);
    why = `Сервис не ответил за 60 секунд. Код должен слушать адрес 0.0.0.0 и порт из переменной PORT (${PORT}).`;
    while (Date.now() < until) {
      await sleep(1000);
      const [state, restarts] = (await docker(["inspect", "-f", "{{.State.Status}} {{.RestartCount}}", name])).out.trim().split(" ");
      if (state !== "running" || restarts !== "0") { ok = false; why = "Программа завершилась сразу после запуска."; break; }
      if (s.type === "worker") { ok = true; continue; }
      if (gateway && (await docker(["exec", gateway, "node", "dist/probe.js", name, String(PORT)])).code === 0) { ok = true; break; }
    }
  }
  if (ok) {
    await q("update services set container = $2, failed_key = null where id = $1", [s.id, name]);
    await setStatus(s.id, "live");
    const up = await q<{ number: number }>("update builds set status = 'live' where service_id = $1 and image = $2 and status = 'starting' returning number", [s.id, s.image]);
    if (up[0]) await clientLog(s.project_id, "ok", `Сервис ${s.name}: сборка №${up[0].number} запущена и работает`);
    if (old.length) { await sleep(3000); await removeBoxes(old); }
    return log("іске қосылды", name);
  }
  const logs = (await docker(["logs", "--tail", "60", name])).out;
  await docker(["rm", "-f", name]);
  const detail = tail(`${why}\n\n${logs}`);
  const b = await one("update builds set status = 'failed', log = log || $3 where service_id = $1 and image = $2 and status = 'starting' returning prev_image", [s.id, s.image, `\n\n${detail}`]);
  if (b) await clientLog(s.project_id, "error", `Сервис ${s.name} не запустился. ${detail}`);
  // Жаңа нұсқа ашылмаса, ескісі жұмысын жалғастырады.
  if (b) await q("update services set image = $2, failed_key = null where id = $1", [s.id, b.prev_image]);
  else await q("update services set failed_key = $2 where id = $1", [s.id, key]);
  await setStatus(s.id, old.length ? "live" : "failed", detail);
  log("іске қосылмады", name);
}

/* ---------- Postgres және Key Value ---------- */
async function reconcileData(s: Row, boxes: Box[]): Promise<void> {
  const name = `vh-s${s.id}`;
  const cur = boxes.find((b) => b.name === name);
  if (!s.should_run) {
    if (cur?.state === "running") await docker(["stop", "-t", "30", name], { timeoutMs: 60_000 });
    return void (await setStatus(s.id, "stopped", s.detail));
  }
  if (cur?.state === "running" && s.container === name) return void (await setStatus(s.id, "live", s.detail));
  const mb = TYPES[s.type].mb;
  if (!cur) {
    const base = ["run", "-d", "--name", name, ...labels(s, "data"), "--network", await ensureNet(s.project_id), "--network-alias", s.name, "--restart", "unless-stopped", ...jail(mb), "--read-only", "--tmpfs", "/tmp:size=32m"];
    if (s.type === "postgres") {
      await must([...base, "--user", "70:70", "--shm-size", "64m", "--tmpfs", "/var/run/postgresql:uid=70,gid=70", "-v", `vh-data-${s.id}:/var/lib/postgresql/data`, "-e", "POSTGRES_PASSWORD", IMAGES.postgres,
        "-c", "shared_buffers=48MB", "-c", "max_connections=40", "-c", "max_wal_size=256MB", "-c", "work_mem=2MB"], { env: { POSTGRES_PASSWORD: derive("pgadmin:" + s.id) }, timeoutMs: 180_000 });
    } else {
      await must([...base, "--user", "999:1000", "--tmpfs", "/data:size=8m,uid=999,gid=1000", IMAGES.keyvalue,
        "valkey-server", "--requirepass", derive("kv:" + s.id), "--maxmemory", "64mb", "--maxmemory-policy", "allkeys-lru", "--save", "", "--appendonly", "no"], { timeoutMs: 180_000 });
    }
  } else await must(["start", name]);
  if (s.type === "postgres") {
    let ready = false;
    // Бірінші іске қосылғанда Postgres уақытша серверін ашып-жабады, сондықтан TCP арқылы тексереміз.
    for (let i = 0; i < 60 && !ready; i++) { await sleep(1000); ready = (await docker(["exec", name, "pg_isready", "-q", "-h", "127.0.0.1"])).code === 0; }
    if (!ready) return void (await setStatus(s.id, "failed", "База данных не запустилась. Напишите в поддержку."));
    const pw = derive("pg:" + s.id);
    if ((await psql(name, "select 1 from pg_roles where rolname='app'")) !== "1") await psql(name, `create role app login connection limit 30 password '${pw}'`);
    if ((await psql(name, "select 1 from pg_database where datname='app'")) !== "1") await psql(name, "create database app owner app");
  }
  await q("update services set container = $2 where id = $1", [s.id, name]);
  await setStatus(s.id, "live");
  log("дайын", name, s.type);
}
const psql = (box: string, sql: string) => must(["exec", box, "psql", "-U", "postgres", "-tAc", sql]);

async function checkDatabases(rows: Row[]): Promise<void> {
  const today = new Date(Date.now() + 5 * 3600_000);
  const day = today.toISOString().slice(0, 10);
  for (const s of rows.filter((r) => r.type === "postgres" && r.should_run && r.container)) {
    try {
      const size = Number(await psql(s.container!, "select pg_database_size('app')"));
      await q("update services set db_bytes = $2 where id = $1", [s.id, size]);
      const a = (await one<{ packs: number; excess: number; locked: boolean }>(
        `select u.extra_db as packs, x.db_locked as locked, (select coalesce(sum(greatest(0, y.db_bytes - $2::bigint)),0)::float8 from services y join projects r on r.id = y.project_id where r.user_id = u.id and y.type = 'postgres') as excess
         from services x join projects p on p.id = x.project_id join users u on u.id = p.user_id where x.id = $1`, [s.id, config.dbMaxMb * 1024 * 1024]))!;
      const st = dbState(size, a.excess, a.packs), over = st !== "ok";
      if (over !== a.locked) {
        await psql(s.container!, `alter role app ${over ? "set default_transaction_read_only = on" : "reset default_transaction_read_only"}`);
        if (over) await psql(s.container!, "select count(pg_terminate_backend(pid)) from pg_stat_activity where usename = 'app'");
        await q("update services set db_locked = $2 where id = $1", [s.id, over]);
        await setStatus(s.id, "live", over ? "Место в базе закончилось, она работает только на чтение. Данные целы. Добавьте место на странице «Тариф»." : "");
      }
      if (st === "stop") await q("update services set suspended = true where id = $1", [s.id]);

      const dir = join(config.clientBackupsDir, s.id);
      const file = join(dir, `${day}.dump`);
      await mkdir(dir, { recursive: true });
      const have = (await readdir(dir)).filter((f) => f.endsWith(".dump")).sort();
      if (!have.includes(`${day}.dump`) && (today.getUTCHours() >= 3 || !have.length)) {
        const out = createWriteStream(file + ".tmp");
        const done = new Promise<void>((r, j) => out.on("finish", () => r()).on("error", j));
        const d = await docker(["exec", s.container!, "pg_dump", "-U", "postgres", "-Fc", "app"], { output: out, timeoutMs: 600_000 });
        await done;
        if (d.code === 0) { await rename(file + ".tmp", file); for (const f of have.slice(0, -6)) await rm(join(dir, f)); }
        else { await rm(file + ".tmp", { force: true }); log("ҚАТЕ: көшірме жасалмады", s.id, d.out.slice(-300)); }
      }
    } catch (e) { log("база тексеру", s.id, (e as Error).message); }
  }
}

/* ---------- Cron ---------- */
async function schedule(rows: Row[]): Promise<void> {
  const minute = new Date(Math.floor(Date.now() / 60_000) * 60_000);
  for (const s of rows) {
    if (!isJob(s.type) || !s.should_run || !s.image) continue;
    let due = false;
    if (s.schedule) try { due = parseCron(s.schedule)(minute); } catch { /* жарамсыз кесте сақталмайды */ }
    if (due && s.type === "workflow") await queueWorkflow(s, "null", "расписание", minute).catch((e) => log("workflow кестесі", s.id, e.message));
    else if (due) {
      const active = await one("select 1 from cron_runs where service_id = $1 and status in ('queued','running')", [s.id]);
      await q("insert into cron_runs (service_id, scheduled_at, status, log) values ($1,$2,$3,$4) on conflict do nothing", [s.id, minute, active ? "skipped" : "queued", active ? "Предыдущий запуск ещё не закончился" : ""]);
    }
    if (s.type === "workflow") {
      const next = () => one("update workflow_runs set status = 'running', started_at = coalesce(started_at, now()) where id = (select id from workflow_runs where service_id = $1 and status = 'queued' order by id limit 1) and not exists (select 1 from workflow_runs where service_id = $1 and status = 'running') and exists (select 1 from services where id = $1 and not suspended) returning id", [s.id]);
      // Кезекте тұрғандар бірінен соң бірі бірден жүреді. Ара-тұра негізгі циклге қайтамыз: клиенттің рұқсаты сонда тексеріледі.
      const chain = async (id: string, until = Date.now() + 30_000) => {
        for (let run: string | undefined = id; run; run = !stopping && Date.now() < until ? (await next())?.id : undefined) {
          const cur = run; flows.add(cur);
          await runWorkflow(s, cur).catch((e) => log("workflow қатесі", s.id, e.message)).finally(() => flows.delete(cur));
        }
      };
      const w = await next();
      if (w && !flows.has(w.id)) void chain(w.id).catch((e) => log("workflow кезегі", s.id, e.message));
      continue;
    }
    const run = await one("update cron_runs set status = 'running' where id = (select id from cron_runs where service_id = $1 and status = 'queued' order by id limit 1) and not exists (select 1 from cron_runs where service_id = $1 and status = 'running') returning id", [s.id]);
    if (run) void runCron(s, run.id).catch((e) => log("cron қатесі", s.id, e.message));
  }
}
async function runCron(s: Row, runId: string): Promise<void> {
  const name = `vh-c${runId}`;
  let r = { code: 1, out: "Внутренняя ошибка запуска" };
  try {
    const env = await envFor(s);
    r = await docker(["run", "--name", name, "--label", "vh.cron=1", "--network", await ensureNet(s.project_id), ...sandbox(TYPES.cron.mb), ...envArgs(env), s.image!, "sh", "-c", s.start_cmd], { env, timeoutMs: CRON_TIMEOUT });
  } finally {
    await docker(["rm", "-f", name]);
    await q("update cron_runs set status = $2, log = $3, finished_at = now() where id = $1", [runId, r.code === 0 ? "ok" : "failed", tail(r.out, 10_000)]);
    await q("delete from cron_runs where service_id = $1 and id not in (select id from cron_runs where service_id = $1 order by id desc limit 50)", [s.id]);
  }
}

/* ---------- Workflow ---------- */
const flows = new Set<string>();
const running = (id: string) => one("select 1 from workflow_runs where id = $1 and status = 'running'", [id]);
/** Қадамның нәтижесі – stdout-тың соңғы жолы, егер ол JSON болса. */
function stepOutput(stdout: string): string {
  const last = stdout.trimEnd().split("\n").at(-1)?.trim() ?? "";
  try { const v = JSON.stringify(JSON.parse(last)); return Buffer.byteLength(v) <= 64_000 ? v : "null"; } catch { return "null"; }
}
/** Әр қадам бөлек контейнерде жүреді, күйі базада жатады. runner қайта қосылса, бітпеген қадамнан жалғасады. */
async function runWorkflow(s: Row, runId: string): Promise<void> {
  const run = await one<{ number: number; image: string; steps: Step[]; input: string }>("select * from workflow_runs where id = $1", [runId]);
  if (!run) return;
  const end = async (status: "ok" | "failed", output: string, why = "") => {
    const done = await one("update workflow_runs set status = $2, output = $3, finished_at = now() where id = $1 and status = 'running' returning id", [runId, status, output]);
    if (done) await clientLog(s.project_id, status === "ok" ? "ok" : "error", `Процесс ${s.name}, запуск №${run.number}: ${status === "ok" ? "все шаги выполнены" : why}`);
  };
  let prev = run.input;
  for (const [idx, step] of run.steps.entries()) {
    const was = await one<{ status: string; attempt: number; output: string }>("select * from workflow_steps where run_id = $1 and idx = $2", [runId, idx]);
    if (was?.status === "ok") { prev = was.output; continue; }
    for (let attempt = (was?.attempt ?? 0) + 1; ; attempt++) {
      if (!(await running(runId))) return;
      await q(`insert into workflow_steps (run_id, idx, name, status, attempt) values ($1,$2,$3,'running',$4)
        on conflict (run_id, idx) do update set status = 'running', attempt = $4, started_at = now(), finished_at = null`, [runId, idx, step.name, attempt]);
      const name = `vh-w${runId}-${idx}`;
      let code = 1, text = "Внутренняя ошибка запуска", stdout = "";
      try {
        const env = { ...(await envFor(s)), WORKFLOW_RUN: String(run.number), WORKFLOW_INPUT: run.input, STEP_NAME: step.name, STEP_ATTEMPT: String(attempt), STEP_INPUT: prev };
        const r = await docker(["run", "--name", name, "--label", "vh.cron=1", "--label", `vh.flow=${runId}`, "--network", await ensureNet(s.project_id), ...sandbox(TYPES.workflow.mb), ...envArgs(env), run.image, "sh", "-c", step.run], { env, timeoutMs: step.timeout * 1000 });
        ({ code, stdout } = r);
        text = r.timedOut ? `${r.out}\nШаг не уложился в ${step.timeout} с и был остановлен` : r.out;
      } catch (e) { log("workflow қадамы", runId, (e as Error).message); } finally { await docker(["rm", "-f", name]); }
      const note = `Попытка ${attempt}: ${code === 0 ? "выполнено" : `ошибка, код ${code}`}\n${tail(text, 6000)}`.trimEnd();
      if (code === 0) {
        prev = stepOutput(stdout);
        await q("update workflow_steps set status = 'ok', output = $3, log = right(log || $4, 20000), finished_at = now() where run_id = $1 and idx = $2", [runId, idx, prev, note + "\n\n"]);
        break;
      }
      const last = attempt > step.retries;
      await q("update workflow_steps set status = $3, log = right(log || $4, 20000), finished_at = now() where run_id = $1 and idx = $2", [runId, idx, last ? "failed" : "waiting", note + "\n\n"]);
      if (last) return end("failed", "null", `шаг ${step.name} не выполнен, попыток: ${attempt}. ${tail(text, 600)}`);
      // Үзіліс әр сәтсіздіктен кейін ұзарады: 2, 4, 8, 16, 32 секунд.
      await sleep(2 ** attempt * 1000);
    }
  }
  await end("ok", prev);
}
/** Клиент тоқтатқан процестің жүріп жатқан қадамы. */
async function stopCancelled(): Promise<void> {
  if (!flows.size) return;
  for (const r of await q("select id from workflow_runs where id = any($1) and status = 'cancelled'", [[...flows]]))
    for (const id of (await docker(["ps", "-q", "--filter", `label=vh.flow=${r.id}`])).out.trim().split("\n").filter(Boolean)) await docker(["kill", id]);
}

/* ---------- Sandbox ---------- */
/** Код интернетке де, жобаға да, айнымалыларға да жете алмайды: әр сұрауға жаңа контейнер, сосын ол өшіріледі. */
const LANG = { node: ["node", "/tmp/main.js"], python: ["python", "/tmp/main.py"] } as const;
const lanes = new Map<string, { busy: boolean; wait: (() => void)[] }>();
let sandboxes = 0;
async function runCode(s: Service, i: { code: string; stdin: string; timeout: number; source: string }): Promise<SandboxResult | null> {
  const lane = lanes.get(s.id) ?? { busy: false, wait: [] };
  lanes.set(s.id, lane);
  if (lane.wait.length >= 10) return null;
  if (lane.busy) await new Promise<void>((r) => lane.wait.push(r)); else lane.busy = true;
  sandboxes++;
  const name = `vh-x${s.id}-${randomBytes(4).toString("hex")}`, [bin, file] = LANG[s.runtime!];
  try {
    const t0 = Date.now();
    const r = await docker(["run", "-i", "--name", name, "--label", "vh.cron=1", "--network", "none", ...sandbox(TYPES.sandbox.mb), "-w", "/tmp", "-e", "SANDBOX_CODE", "-e", "HOME=/tmp", IMAGES[s.runtime!], "sh", "-c", `printf %s "$SANDBOX_CODE" > ${file} && unset SANDBOX_CODE && exec ${bin} ${file}`],
      { env: { SANDBOX_CODE: i.code }, timeoutMs: i.timeout * 1000, input: Readable.from([Buffer.from(i.stdin)]) });
    const ms = Date.now() - t0;
    const out: SandboxResult = { ok: r.code === 0, exit_code: r.code, timed_out: r.timedOut, stdout: r.stdout, stderr: r.timedOut ? `${r.stderr}\nКод не уложился в ${i.timeout} с и был остановлен`.trim() : r.stderr, ms };
    await q("insert into sandbox_runs (service_id, status, source, code, output, exit_code, ms) values ($1,$2,$3,$4,$5,$6,$7)", [s.id, r.timedOut ? "timeout" : r.code === 0 ? "ok" : "failed", i.source.slice(0, 40), i.code.slice(0, 20_000), tail(`${out.stdout}${out.stderr && `\n${out.stderr}`}`, 10_000).replaceAll("\0", ""), r.code, ms]);
    await q("delete from sandbox_runs where service_id = $1 and id not in (select id from sandbox_runs where service_id = $1 order by id desc limit 50)", [s.id]);
    return out;
  } finally {
    sandboxes--;
    void docker(["rm", "-f", name]);
    const next = lane.wait.shift(); if (next) next(); else lanes.delete(s.id);
  }
}
async function reconcileSandbox(s: Row): Promise<void> {
  if (!s.should_run) return void (await setStatus(s.id, "stopped"));
  if (s.status === "live") return;
  await setStatus(s.id, "starting");
  const img = IMAGES[s.runtime!];
  if ((await docker(["image", "inspect", img])).code !== 0) await must(["pull", "-q", img], { timeoutMs: 600_000 });
  await setStatus(s.id, "live");
}

/* ---------- Платформа жағдайы ---------- */
/** Админ бет пен «Статус» осыдан оқиды: runner тірі ме, қай контейнер қанша жад пен процессор алып тұр. */
let lastBeat = 0;
async function beat(): Promise<void> {
  if (Date.now() - lastBeat < 20_000) return;
  lastBeat = Date.now();
  const s = await docker(["stats", "--no-stream", "--format", "{{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.MemPerc}}"], { timeoutMs: 15_000 });
  const boxes = s.code ? [] : s.out.trim().split("\n").filter(Boolean).map((l) => { const [name, cpu, mem, part] = l.split("\t"); return { name, cpu: parseFloat(cpu ?? "") || 0, mem: mem?.split(" / ")[0] ?? "", part: parseFloat(part ?? "") || 0 }; });
  await q("insert into settings (key, value) values ('runner', $1) on conflict (key) do update set value = excluded.value", [JSON.stringify({ at: new Date().toISOString(), boxes, building, sandboxes, flows: flows.size })]);
}

/* ---------- Негізгі цикл ---------- */
const busy = new Set<string>();
/** Бір мезетте 4 қызмет өңделеді, қалғандары кезекте тұрады: ешқайсысы шет қалмайды. */
let slots = 4;
const waiting: (() => void)[] = [];
async function limited(fn: () => Promise<void>): Promise<void> {
  if (slots > 0) slots--; else await new Promise<void>((r) => waiting.push(r));
  try { await fn(); } finally { const next = waiting.shift(); if (next) next(); else slots++; }
}
let building = false;
let lastDbCheck = 0, dbChecking = false;

async function removeDeleted(boxes: Box[], rows: Row[]): Promise<void> {
  for (const t of await q("select *, created_at < now() - interval '7 days' as expired from tombstones")) {
    if (busy.has(t.service_id)) continue;
    await removeBoxes(boxes.filter((b) => b.service === t.service_id));
    for (const i of (await docker(["images", "-q", `vh/s${t.service_id}`])).out.trim().split("\n").filter(Boolean)) await docker(["rmi", "-f", i]);
    // Деректің өзі 7 күн сақталады: қателесіп өшірілсе, қолмен қайтаруға болады.
    if (t.type === "postgres" && !t.expired) continue;
    if (t.type === "postgres") { await docker(["volume", "rm", "-f", `vh-data-${t.service_id}`]); await rm(join(config.clientBackupsDir, String(t.service_id)), { recursive: true, force: true }); }
    await q("delete from tombstones where service_id = $1", [t.service_id]);
  }
  const used = new Set(rows.map((r) => net(r.project_id)));
  for (const n of nets) if (!used.has(n) && !busy.size && !building) {
    if (gatewayNets.has(n)) await docker(["network", "disconnect", "-f", n, gateway]);
    if ((await docker(["network", "rm", n])).code === 0) nets.delete(n);
  }
}

async function tick(): Promise<void> {
  await refreshNetworks();
  const rows = await q<Row>(`select s.*, p.slug, (not s.suspended and not p.blocked and not u.blocked and greatest(u.trial_ends_at, u.paid_until) > now()) as should_run
    from services s join projects p on p.id = s.project_id join users u on u.id = p.user_id`);
  const boxes: Box[] = (await must(["ps", "-a", "--filter", "label=vh.service", "--format", '{{.Names}}\t{{.State}}\t{{.Label "vh.service"}}\t{{.Label "vh.key"}}'])).split("\n").filter(Boolean)
    .map((l) => { const [name, state, service, key] = l.split("\t"); return { name: name!, state: state!, service: service!, key: key! }; });

  // Жаңартудан кейін gateway жаңа контейнер болады: оны бар желілердің бәріне қайта қосамыз.
  if (gateway) for (const id of new Set(rows.map((r) => r.project_id))) if (nets.has(net(id)) && !gatewayNets.has(net(id))) await ensureNet(id);

  for (const s of rows) {
    if (busy.has(s.id)) continue;
    busy.add(s.id);
    const mine = boxes.filter((b) => b.service === s.id);
    void limited(() => (s.type === "sandbox" ? reconcileSandbox(s) : isCode(s.type) ? reconcileCode(s, mine) : reconcileData(s, mine))).catch((e) => log("қызмет қатесі", s.id, e.message)).finally(() => busy.delete(s.id));
  }
  if (!building) {
    const b = await one("select b.* from builds b where status = 'queued' order by id limit 1");
    const s = b && rows.find((r) => r.id === b.service_id);
    if (b && s) {
      if (!s.should_run) await q("update builds set status = 'failed', log = 'Сервис остановлен', finished_at = now() where id = $1", [b.id]);
      else { building = true; await q("update builds set status = 'building' where id = $1", [b.id]); void build(b, s).catch((e) => log("жинау қатесі", e.message)).finally(() => { building = false; }); }
    }
  }
  await schedule(rows);
  await stopCancelled();
  void beat().catch((e) => log("жағдай", e.message));
  await removeDeleted(boxes, rows);
  if (!dbChecking && Date.now() - lastDbCheck > 5 * 60_000 && rows.some((r) => r.type === "postgres" && r.container)) {
    dbChecking = true; lastDbCheck = Date.now();
    void checkDatabases(rows).finally(() => { dbChecking = false; });
  }
}

/** Панельге журнал береді. Тек ішкі желіден, ортақ кілтпен. */
const token = Buffer.from(derive("runner"));
http.createServer((req, res) => {
  const got = Buffer.from(req.headers.authorization ?? "");
  const url = new URL(req.url ?? "/", "http://runner");
  const id = url.searchParams.get("id") ?? "";
  if (got.length !== token.length || !timingSafeEqual(got, token) || !/^\d+$/.test(id)) return void res.writeHead(404).end();
  if (url.pathname === "/sandbox" && req.method === "POST") return void (async () => {
    const s = await one<Service>("select * from services where id = $1 and type = 'sandbox'", [id]);
    if (!s) return void res.writeHead(404).end();
    const parts: Buffer[] = []; let size = 0;
    for await (const d of req) { size += (d as Buffer).length; if (size > 3_000_000) return void res.writeHead(413).end(); parts.push(d as Buffer); }
    const out = await runCode(s, JSON.parse(Buffer.concat(parts).toString("utf8")));
    if (out) res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(out)); else res.writeHead(429).end();
  })().catch((e) => { log("sandbox", id, e.message); if (!res.headersSent) res.writeHead(500); res.end(); });
  if (url.pathname !== "/logs") return void res.writeHead(404).end();
  void (async () => {
    const s = await one("select container from services where id = $1", [id]);
    res.end(s?.container ? tail((await docker(["logs", "--tail", "200", s.container], { timeoutMs: 4000 })).out, 60_000) : "");
  })().catch(() => res.writeHead(500).end());
}).listen(3001);

let stopping = false;
for (const sig of ["SIGTERM", "SIGINT"] as const) process.once(sig, () => { stopping = true; });

// Алдыңғы іске қосудан қалған шала жұмыстар
for (const label of ["vh.build", "vh.cron"]) for (const id of (await must(["ps", "-aq", "--filter", `label=${label}`])).split("\n").filter(Boolean)) await docker(["rm", "-f", id]);
await q("update builds set status = 'queued' where status = 'building'");
await q("update cron_runs set status = 'failed', log = 'Запуск прерван перезагрузкой сервера', finished_at = now() where status = 'running'");
/* Платформа базасы ескі көшірмеден қалпына келтірілсе, нөмірлер кері шегінеді. Сонда жаңа қызмет бөтен клиенттің Docker-де қалған
   томы мен желісіне түсіп кетер еді. Сондықтан нөмірлерді серверде бар ең үлкенінен бастаймыз. */
async function skipUsedIds(): Promise<void> {
  const top = (list: string, re: RegExp) => Math.max(0, ...list.split("\n").map((n) => Number(re.exec(n)?.[1] ?? 0)));
  const service = Math.max(top(await must(["volume", "ls", "--format", "{{.Name}}"]), /^vh-data-(\d+)$/), top(await must(["ps", "-a", "--format", "{{.Names}}"]), /^vh-s(\d+)(?:-|$)/));
  const project = top(await must(["network", "ls", "--format", "{{.Name}}"]), /^vh-p(\d+)$/);
  for (const [table, used] of [["services", service], ["projects", project]] as const) {
    const seq = (await one<{ s: string }>("select pg_get_serial_sequence($1, 'id') as s", [table]))!.s;
    const last = Number((await one<{ last_value: string }>(`select last_value from ${seq}`))!.last_value);
    if (used > last) { await q("select setval($1, $2)", [seq, used]); log("нөмірлер алға жылжыды", table, last, "->", used); }
  }
}
await skipUsedIds();
// Процестер жоғалмайды: үзілген қадам қайта басталады, аяқталғандары қайталанбайды.
await q("update workflow_steps set status = 'waiting', attempt = greatest(attempt - 1, 0) where status = 'running'");
await q("update workflow_runs set status = 'queued' where status = 'running'");
log("runner іске қосылды");
for (const i of Object.values(IMAGES)) void docker(["pull", "-q", i], { timeoutMs: 600_000 });
while (!stopping) {
  await tick().catch((e) => log("цикл қатесі", e.message));
  await sleep(2000);
}
await pool.end();
process.exit(0);
