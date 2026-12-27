import { parseEnv } from "node:util";
import type { PoolClient } from "pg";
import { config } from "./config.js";
import { parseCron } from "./cron.js";
import { log } from "./logs.js";
import { audit, one, q, tx } from "./db.js";
import { lockProject, SERVICE_DIR, type Project } from "./projects.js";
import { derive, open, seal } from "./secrets.js";
import { UserError } from "./util.js";

export const TYPES = {
  web: { title: "Web service", hint: "Сервер с публичным адресом: API, сайт с регистрацией", mb: 256 },
  private: { title: "Private service", hint: "Внутренний сервер, виден только проекту", mb: 256 },
  worker: { title: "Background worker", hint: "Работает постоянно: Telegram-бот, очередь", mb: 256 },
  cron: { title: "Cron job", hint: "Запускается по расписанию", mb: 256 },
  postgres: { title: "Postgres", hint: `База данных до ${config.dbMaxMb} МБ`, mb: 256 },
  keyvalue: { title: "Key Value", hint: "Быстрый кэш, совместим с Redis", mb: 96 },
} as const;
export type ServiceType = keyof typeof TYPES;
export const isCode = (t: ServiceType) => t !== "postgres" && t !== "keyvalue";
export const PORT = 8080;

export interface Service {
  id: string; project_id: string; name: string; type: ServiceType; runtime: "node" | "python" | null;
  start_cmd: string; schedule: string; suspended: boolean; config_rev: number; image: string | null; container: string | null;
  failed_key: string | null; status: string; detail: string; db_bytes: string; created_at: Date;
}
export interface Build { id: string; number: number; status: string; log: string; image: string | null; created_at: Date; finished_at: Date | null }

export const serviceUrl = (slug: string, name: string) => config.sitesUrl(`${name}--${slug}`);
export const databaseUrl = (s: Pick<Service, "id" | "name">) => `postgres://app:${derive("pg:" + s.id)}@${s.name}:5432/app`;
export const redisUrl = (s: Pick<Service, "id" | "name">) => `redis://default:${derive("kv:" + s.id)}@${s.name}:6379`;

function needApps() {
  if (!config.appsEnabled) throw new UserError("Серверный код и базы данных на этом сервере пока не включены");
}
function cleanStart(cmd: string): string {
  const c = cmd.trim();
  if (!c || c.length > 300 || /[\r\n\0]/.test(c)) throw new UserError('Укажите команду запуска одной строкой, например "node server.js" или "python bot.py"');
  return c;
}

export const listServices = (projectId: string) => q<Service>("select * from services where project_id = $1 order by id", [projectId]);
export async function getService(p: Project, name: string): Promise<Service> {
  const s = await one<Service>("select * from services where project_id = $1 and name = $2", [p.id, name.trim().toLowerCase()]);
  if (!s) throw new UserError(`Сервис "${name}" не найден`);
  return s;
}
export async function usedMb(userId: string, c?: PoolClient): Promise<number> {
  const rows = await q<{ type: ServiceType }>("select s.type from services s join projects p on p.id = s.project_id where p.user_id = $1", [userId], c);
  return rows.reduce((a, r) => a + TYPES[r.type].mb, 0);
}

export async function createService(userId: string, slug: string, i: { name: string; type: string; runtime?: string | undefined; start?: string | undefined; schedule?: string | undefined }): Promise<Service> {
  needApps();
  if (!Object.hasOwn(TYPES, i.type)) throw new UserError(`Тип сервиса: ${Object.keys(TYPES).join(", ")}`);
  const type = i.type as ServiceType;
  const name = i.name.trim().toLowerCase();
  if (!/^[a-z][a-z0-9-]{0,18}[a-z0-9]$/.test(name) || name.includes("--")) throw new UserError("Имя сервиса: 2–20 символов, латинские буквы, цифры и дефис. Пример: api");
  if (name === "localhost") throw new UserError("Это имя занято, выберите другое");
  let runtime: string | null = null, start = "", schedule = "";
  if (isCode(type)) {
    if (i.runtime !== "node" && i.runtime !== "python") throw new UserError("Выберите среду: node или python");
    runtime = i.runtime;
    start = cleanStart(i.start ?? "");
    if (type === "cron") { schedule = (i.schedule ?? "").trim(); parseCron(schedule); }
  }
  return tx(async (c) => {
    // Шекті екі параллель сұрау айналып өтпеуі үшін алдымен клиентті құлыптаймыз.
    const u = await one("select compute_mb from users where id = $1 for update", [userId], c);
    const p = await lockProject(userId, slug, c);
    if (u.compute_mb === 0) throw new UserError("Серверный код и базы данных подключаются отдельно. Напишите в поддержку, чтобы включить их для вашего аккаунта");
    const used = await usedMb(userId, c);
    if (used + TYPES[type].mb > u.compute_mb) throw new UserError(`Не хватает памяти: занято ${used} из ${u.compute_mb} МБ, а нужно ещё ${TYPES[type].mb}. Удалите лишний сервис или попросите поддержку увеличить лимит`);
    if (!isCode(type) && (await one("select 1 from services where project_id = $1 and type = $2", [p.id, type], c))) throw new UserError(`${TYPES[type].title} в этом проекте уже есть`);
    const s = await one<Service>("insert into services (project_id, name, type, runtime, start_cmd, schedule) values ($1,$2,$3,$4,$5,$6) on conflict do nothing returning *", [p.id, name, type, runtime, start, schedule], c);
    if (!s) throw new UserError(`Сервис "${name}" уже есть в проекте`);
    if (!isCode(type)) await touchCode(p.id, c);
    await audit(userId, "сервис создан", `${p.slug}/${name} (${type})`, c);
    return s;
  });
}
/** База не кэш қосылса/өшсе, кодқа жаңа айнымалылар берілуі керек. */
const touchCode = (projectId: string, c: PoolClient) => q("update services set config_rev = config_rev + 1 where project_id = $1 and type not in ('postgres','keyvalue')", [projectId], c);

async function change(userId: string, slug: string, name: string, fn: (s: Service, c: PoolClient, p: Project) => Promise<void>): Promise<void> {
  needApps();
  await tx(async (c) => {
    const p = await lockProject(userId, slug, c);
    const s = await one<Service>("select * from services where project_id = $1 and name = $2 for update", [p.id, name.trim().toLowerCase()], c);
    if (!s) throw new UserError(`Сервис "${name}" не найден`);
    await fn(s, c, p);
  });
}

export const updateService = (userId: string, slug: string, name: string, i: { start?: string | undefined; schedule?: string | undefined }) =>
  change(userId, slug, name, async (s, c) => {
    if (!isCode(s.type)) throw new UserError("У этого сервиса нет настроек запуска");
    const start = i.start === undefined ? s.start_cmd : cleanStart(i.start);
    let schedule = s.schedule;
    if (i.schedule !== undefined && s.type === "cron") { schedule = i.schedule.trim(); parseCron(schedule); }
    await q("update services set start_cmd = $1, schedule = $2, config_rev = config_rev + 1 where id = $3", [start, schedule, s.id], c);
  });
export const setSuspended = (userId: string, slug: string, name: string, v: boolean) =>
  change(userId, slug, name, async (s, c, p) => { await q("update services set suspended = $1 where id = $2", [v, s.id], c); await audit(userId, v ? "сервис остановлен" : "сервис запущен", `${p.slug}/${s.name}`, c); });
export const restart = (userId: string, slug: string, name: string) =>
  change(userId, slug, name, async (s, c) => { if (!isCode(s.type)) throw new UserError("Этот сервис перезапускать не нужно"); await q("update services set config_rev = config_rev + 1 where id = $1", [s.id], c); });
export const deleteService = (userId: string, slug: string, name: string) =>
  change(userId, slug, name, async (s, c, p) => {
    await q("delete from services where id = $1", [s.id], c);
    if (!isCode(s.type)) await touchCode(p.id, c);
    await audit(userId, "сервис удалён", `${p.slug}/${s.name} (${s.type})`, c);
  });

const ENV_BLOCKED = /^(PATH|HOME|PORT|HOSTNAME|DOCKER_.*|LD_.*|BUILDKIT_.*|COMPOSE_.*|DATABASE_URL|REDIS_URL|APP_SECRET)$/;
const MAX_ENV = 50;
/** Мәндер шифрлы жатады. Тек иесі «көрсету» басқанда ғана ашылады, Claude-қа ешқашан берілмейді. */
export const listEnv = (projectId: string) => q<{ key: string; updated_at: Date }>("select key, updated_at from project_env where project_id = $1 order by key", [projectId]);
export async function readEnv(projectId: string, key: string): Promise<string> {
  const r = await one("select value from project_env where project_id = $1 and key = $2", [projectId, key]);
  if (!r) throw new UserError("Такой переменной нет");
  return open(r.value);
}
export const allEnv = async (projectId: string): Promise<Record<string, string>> =>
  Object.fromEntries((await q("select key, value from project_env where project_id = $1 order by key", [projectId])).map((r) => [r.key, open(r.value)]));

/** .env файлының мәтіні. Тырнақша мәннің ішінде жоғы таңдалады, сонда кері оқығанда өзгермейді. */
export const envFile = (env: Record<string, string>) => Object.entries(env).map(([k, v]) => {
  const quote = /^[\w.:/@+,=-]*$/.test(v) ? "" : (["'", "`", '"'].find((c) => !v.includes(c)) ?? "'");
  return `${k}=${quote}${v}${quote}\n`;
}).join("");

/** Барлық өзгерісті бірден сақтайды: сервистер бір-ақ рет қайта қосылады. Өзгерген атауларды қайтарады. */
export async function saveEnv(userId: string, slug: string, i: { set: [string, string][]; remove: string[]; file: string }): Promise<string[]> {
  if (!config.envEnabled) throw new UserError("Переменные временно недоступны. Напишите в поддержку");
  const next = new Map<string, string>();
  // Дайын .env ішінде платформа өзі беретін атаулар жиі болады: оларды үнсіз өткіземіз.
  for (const [k, v] of Object.entries(parseEnv(i.file.replace(/\r\n?/g, "\n")))) if (v && !ENV_BLOCKED.test(k)) next.set(k, v);
  for (const [key, value] of i.set) {
    const k = key.trim(), v = value.replace(/\r\n?/g, "\n").trim();
    if (!k && !v) continue;
    if (!k) throw new UserError("Напишите имя переменной, например BOT_TOKEN");
    if (!v) throw new UserError(`Напишите значение для ${k}`);
    if (ENV_BLOCKED.test(k)) throw new UserError(`${k} задаёт сама платформа, выберите другое имя`);
    next.set(k, v);
  }
  if (i.file.trim() && !next.size) throw new UserError("В тексте нет новых переменных. Каждая пишется с новой строки: BOT_TOKEN=значение");
  for (const [k, v] of next) {
    if (!/^[A-Z][A-Z0-9_]{0,63}$/.test(k)) throw new UserError(`Имя ${k.slice(0, 64)} не подходит. Нужны заглавные латинские буквы, цифры и _. Пример: BOT_TOKEN`);
    if (v.length > 8000 || v.includes("\0")) throw new UserError(`Значение ${k} слишком длинное`);
  }
  return tx(async (c) => {
    const p = await lockProject(userId, slug, c);
    const old = new Map((await q("select key, value from project_env where project_id = $1", [p.id], c)).map((r) => [r.key as string, open(r.value)]));
    const gone = i.remove.filter((k) => old.has(k) && !next.has(k)), put = [...next].filter(([k, v]) => old.get(k) !== v);
    if (old.size - gone.length + put.filter(([k]) => !old.has(k)).length > MAX_ENV) throw new UserError(`Можно задать до ${MAX_ENV} переменных`);
    if (gone.length) await q("delete from project_env where project_id = $1 and key = any($2)", [p.id, gone], c);
    for (const [k, v] of put) await q("insert into project_env (project_id, key, value) values ($1,$2,$3) on conflict (project_id, key) do update set value = excluded.value, updated_at = now()", [p.id, k, seal(v)], c);
    if (gone.length + put.length) {
      await touchCode(p.id, c);
      if (put.length) await log(p.id, "info", `Переменные сохранены: ${put.map(([k]) => k).join(", ")}`, c);
      if (gone.length) await log(p.id, "info", `Переменные удалены: ${gone.join(", ")}`, c);
    }
    return [...put.map(([k]) => k), ...gone];
  });
}

/** Файлдардың дәл қазіргі көшірмесін алып, кезекке қояды. Жинауды runner орындайды. */
export async function deployService(userId: string, slug: string, name: string): Promise<string> {
  let id = "";
  await change(userId, slug, name, async (s, c, p) => {
    if (!isCode(s.type)) throw new UserError(`${TYPES[s.type].title} запускается сам, публиковать его не нужно`);
    if (s.suspended) throw new UserError("Сервис остановлен. Сначала запустите его в панели");
    if (await one("select 1 from builds where service_id = $1 and status in ('queued','building','starting')", [s.id], c)) throw new UserError("Предыдущая публикация ещё идёт, дождитесь её окончания");
    const dir = `${SERVICE_DIR}${s.name}/`;
    const b = await one("insert into builds (service_id, number, prev_image) select $1, coalesce(max(number),0)+1, $2 from builds where service_id = $1 returning id, number", [s.id, s.image], c);
    const files = await q("insert into build_files select $1, substr(path, $3), hash from draft_files where project_id = $2 and starts_with(path, $4) returning path", [b.id, p.id, dir.length + 1, dir], c);
    if (!files.length) throw new UserError(`Нет файлов сервиса. Запишите код в папку ${dir}`);
    await q("delete from builds where service_id = $1 and number <= $2", [s.id, b.number - 20], c);
    await audit(userId, "сервис публикуется", `${p.slug}/${s.name} №${b.number}`, c);
    await log(p.id, "info", `Сервис ${s.name}: сборка №${b.number} поставлена в очередь`, c);
    id = b.id;
  });
  return id;
}
export const rollbackService = (userId: string, slug: string, name: string, number: number) =>
  change(userId, slug, name, async (s, c) => {
    const b = await one("select image from builds where service_id = $1 and number = $2 and status = 'live' and image is not null", [s.id, number], c);
    if (!b) throw new UserError("Эта публикация больше не хранится");
    await q("update services set image = $1, config_rev = config_rev + 1 where id = $2", [b.image, s.id], c);
  });
export const runCronNow = (userId: string, slug: string, name: string) =>
  change(userId, slug, name, async (s, c) => {
    if (s.type !== "cron" || !s.image) throw new UserError("Сначала опубликуйте код этой задачи");
    if (await one("select 1 from cron_runs where service_id = $1 and status in ('queued','running')", [s.id], c)) throw new UserError("Задача уже выполняется");
    await q("insert into cron_runs (service_id, scheduled_at) values ($1, now())", [s.id], c);
  });

export const listBuilds = (serviceId: string) => q<Build>("select * from builds where service_id = $1 order by number desc limit 10", [serviceId]);
export const listRuns = (serviceId: string) => q<{ status: string; log: string; scheduled_at: Date }>("select * from cron_runs where service_id = $1 order by id desc limit 10", [serviceId]);

export async function runtimeLogs(s: Service): Promise<string> {
  if (!s.container) return "";
  try {
    const r = await fetch(`${config.runnerUrl}/logs?id=${s.id}`, { headers: { authorization: derive("runner") }, signal: AbortSignal.timeout(5000) });
    return r.ok ? await r.text() : "Журнал временно недоступен";
  } catch { return "Журнал временно недоступен"; }
}

export const STATUS: Record<string, string> = { new: "Черновик", building: "Публикуется", starting: "Запускается", live: "Работает", crashing: "Падает и перезапускается", failed: "Ошибка", stopped: "Остановлен" };
