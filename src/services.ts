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
  workflow: { title: "Workflow", hint: "Процесс из шагов с повторами при ошибке", mb: 256 },
  sandbox: { title: "Sandbox", hint: "Изолированный запуск чужого кода", mb: 256 },
} as const;
export type ServiceType = keyof typeof TYPES;
/** Тарифтен есептелетін жад. Кесте, процесс және песочница іске қосылғанда ғана жад алады, сондықтан арзанырақ саналады. */
export const holdMb = (t: ServiceType): number => (isJob(t) || t === "sandbox" ? 64 : TYPES[t].mb);
/** Деректер: жобада әрқайсысынан біреу ғана болады, адресі кодқа айнымалымен беріледі. */
export const isData = (t: ServiceType) => t === "postgres" || t === "keyvalue";
/** Клиент кодын жинап шығаратын түрлер. Sandbox-та жарияланатын код жоқ: ол әр сұрауда келеді. */
export const isCode = (t: ServiceType) => !isData(t) && t !== "sandbox";
/** Тұрақты қосулы тұрмай, іске қосылғанда ғана жұмыс істейді. */
export const isJob = (t: ServiceType) => t === "cron" || t === "workflow";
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
  return rows.reduce((a, r) => a + holdMb(r.type), 0);
}

export async function createService(userId: string, slug: string, i: { name: string; type: string; runtime?: string | undefined; start?: string | undefined; schedule?: string | undefined }): Promise<Service> {
  needApps();
  if (!Object.hasOwn(TYPES, i.type)) throw new UserError(`Тип сервиса: ${Object.keys(TYPES).join(", ")}`);
  const type = i.type as ServiceType;
  const name = i.name.trim().toLowerCase();
  if (!/^[a-z][a-z0-9-]{0,18}[a-z0-9]$/.test(name) || name.includes("--")) throw new UserError("Имя сервиса: 2–20 символов, латинские буквы, цифры и дефис. Пример: api");
  if (["localhost", "tapcloud", "gateway"].includes(name)) throw new UserError("Это имя занято, выберите другое");
  let runtime: string | null = null, start = "", schedule = "";
  if (!isData(type)) {
    if (i.runtime !== "node" && i.runtime !== "python") throw new UserError("Выберите среду: node или python");
    runtime = i.runtime;
    if (isCode(type) && type !== "workflow") start = cleanStart(i.start ?? "");
    if (isJob(type)) { schedule = (i.schedule ?? "").trim(); if (type === "cron" || schedule) parseCron(schedule); }
  }
  return tx(async (c) => {
    // Шекті екі параллель сұрау айналып өтпеуі үшін алдымен клиентті құлыптаймыз.
    const u = await one("select compute_mb from users where id = $1 for update", [userId], c);
    const p = await lockProject(userId, slug, c);
    if (u.compute_mb === 0) throw new UserError("Серверный код и базы данных подключаются отдельно. Напишите в поддержку, чтобы включить их для вашего аккаунта");
    const used = await usedMb(userId, c);
    if (used + holdMb(type) > u.compute_mb) throw new UserError(`Не хватает памяти: занято ${used} из ${u.compute_mb} МБ, а нужно ещё ${holdMb(type)}. Удалите лишний сервис или попросите поддержку увеличить лимит`);
    if (isData(type) && (await one("select 1 from services where project_id = $1 and type = $2", [p.id, type], c))) throw new UserError(`${TYPES[type].title} в этом проекте уже есть`);
    const s = await one<Service>("insert into services (project_id, name, type, runtime, start_cmd, schedule) values ($1,$2,$3,$4,$5,$6) on conflict do nothing returning *", [p.id, name, type, runtime, start, schedule], c);
    if (!s) throw new UserError(`Сервис "${name}" уже есть в проекте`);
    if (isData(type)) await touchCode(p.id, c);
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
    const start = i.start === undefined || s.type === "workflow" ? s.start_cmd : cleanStart(i.start);
    let schedule = s.schedule;
    if (i.schedule !== undefined && isJob(s.type)) { schedule = i.schedule.trim(); if (s.type === "cron" || schedule) parseCron(schedule); }
    await q("update services set start_cmd = $1, schedule = $2, config_rev = config_rev + 1 where id = $3", [start, schedule, s.id], c);
  });
export const setSuspended = (userId: string, slug: string, name: string, v: boolean) =>
  change(userId, slug, name, async (s, c, p) => { await q("update services set suspended = $1 where id = $2", [v, s.id], c); await audit(userId, v ? "сервис остановлен" : "сервис запущен", `${p.slug}/${s.name}`, c); });
export const restart = (userId: string, slug: string, name: string) =>
  change(userId, slug, name, async (s, c) => { if (!isCode(s.type) || isJob(s.type)) throw new UserError("Этот сервис перезапускать не нужно"); await q("update services set config_rev = config_rev + 1 where id = $1", [s.id], c); });
export const deleteService = (userId: string, slug: string, name: string) =>
  change(userId, slug, name, async (s, c, p) => {
    await q("delete from services where id = $1", [s.id], c);
    if (isData(s.type)) await touchCode(p.id, c);
    await audit(userId, "сервис удалён", `${p.slug}/${s.name} (${s.type})`, c);
  });

const ENV_BLOCKED = /^(PATH|HOME|PORT|HOSTNAME|DOCKER_.*|LD_.*|BUILDKIT_.*|COMPOSE_.*|TAPCLOUD_.*|DATABASE_URL|REDIS_URL|APP_SECRET)$/;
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
    if (s.type === "workflow") {
      const f = await one<{ data: Buffer }>("select data from build_files join blobs using (hash) where build_id = $1 and path = 'workflow.json'", [b.id], c);
      if (!f) throw new UserError(`Нет файла ${dir}workflow.json: в нём перечислены шаги процесса`);
      await q("update builds set steps = $2 where id = $1", [b.id, JSON.stringify(parseSteps(f.data.toString("utf8")))], c);
    }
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

/* ---------- Workflows ---------- */
export interface Step { name: string; run: string; retries: number; timeout: number }
export interface StepState { idx: number; name: string; status: string; attempt: number; log: string; output: string; started_at: Date; finished_at: Date | null }
export interface WorkflowRun { id: string; number: number; status: string; source: string; steps: Step[]; input: string; output: string; created_at: Date; started_at: Date | null; finished_at: Date | null; done: StepState[] }
export const MAX_JSON = 64_000;
const HOW = 'Пример workflow.json: {"steps":[{"name":"check","run":"node check.js","retries":3,"timeout":60}]}';

export function parseSteps(text: string): Step[] {
  let j: any;
  try { j = JSON.parse(text.replace(/^\uFEFF/, "")); } catch { throw new UserError(`workflow.json написан с ошибкой, это не JSON. ${HOW}`); }
  const list = j?.steps;
  if (!Array.isArray(list) || !list.length || list.length > 20) throw new UserError(`В workflow.json нужен список steps, от 1 до 20 шагов. ${HOW}`);
  const seen = new Set<string>();
  return list.map((x, n) => {
    const at = `Шаг ${n + 1}`, num = (v: unknown, def: number, max: number, what: string) => {
      if (v === undefined) return def;
      if (!Number.isInteger(v) || (v as number) < (what === "retries" ? 0 : 1) || (v as number) > max) throw new UserError(`${at}: ${what} должно быть целым числом, не больше ${max}`);
      return v as number;
    };
    if (typeof x?.name !== "string" || !/^[a-z0-9][a-z0-9_-]{0,39}$/i.test(x.name)) throw new UserError(`${at}: нужно имя name из латинских букв, цифр и дефиса`);
    if (seen.has(x.name)) throw new UserError(`${at}: имя ${x.name} уже занято другим шагом`);
    seen.add(x.name);
    if (typeof x.run !== "string") throw new UserError(`${at}: нужна команда run, например "node check.js"`);
    return { name: x.name, run: cleanStart(x.run), retries: num(x.retries, 3, 5, "retries"), timeout: num(x.timeout, 300, 600, "timeout") };
  });
}

/** Кірісті JSON мәтініне айналдырады. Бос болса – null. */
export function jsonInput(text: string): string {
  if (!text.trim()) return "null";
  let v: unknown;
  try { v = JSON.parse(text); } catch { throw new UserError('Входные данные должны быть в формате JSON, например {"order": 15}'); }
  const out = JSON.stringify(v);
  if (Buffer.byteLength(out) > MAX_JSON) throw new UserError("Входные данные больше 64 КБ. Сохраните их в базе и передайте номер записи");
  return out;
}
const MAX_QUEUE = 100;
/** Процесті кезекке қояды. Қадамдар мен код нұсқасы осы сәтте бекітіледі: кейінгі жариялау жүріп жатқан процеске тимейді. */
export async function queueWorkflow(s: Service, input: string, source: string, at: Date | null = null, c?: PoolClient): Promise<number> {
  if (s.type !== "workflow") throw new UserError(`${s.name} не является процессом Workflow`);
  if (s.suspended) throw new UserError("Процесс остановлен. Сначала запустите его в панели");
  if (!s.image) throw new UserError("Сначала опубликуйте код этого процесса");
  const put = async (c: PoolClient) => {
    await q("select 1 from services where id = $1 for update", [s.id], c);
    if (((await one("select count(*)::int n from workflow_runs where service_id = $1 and status in ('queued','running')", [s.id], c))!.n as number) >= MAX_QUEUE) throw new UserError(`В очереди уже ${MAX_QUEUE} запусков. Дождитесь, пока часть из них закончится`);
    const r = await one<{ number: number }>(`insert into workflow_runs (service_id, number, source, image, steps, input, scheduled_at)
      select $1, coalesce((select max(number) from workflow_runs where service_id = $1),0)+1, $2, s.image, b.steps, $3, $4 from services s join builds b on b.service_id = s.id and b.image = s.image where s.id = $1 and b.steps is not null order by b.number desc limit 1
      on conflict (service_id, scheduled_at) do nothing returning number`, [s.id, source, input, at], c);
    if (!r && !at) throw new UserError("Сначала опубликуйте код этого процесса");
    await q("delete from workflow_runs where service_id = $1 and status in ('ok','failed','cancelled') and number <= $2", [s.id, (r?.number ?? 0) - 100], c);
    return r?.number ?? 0;
  };
  return c ? put(c) : tx(put);
}
export async function startWorkflow(userId: string, slug: string, name: string, input: string, source: string): Promise<number> {
  const json = jsonInput(input);
  let n = 0;
  await change(userId, slug, name, async (s, c) => { n = await queueWorkflow(s, json, source, null, c); });
  return n;
}
/** Жүріп жатқан қадамды runner екі секунд ішінде тоқтатады. */
export const cancelWorkflow = (userId: string, slug: string, name: string, number: number) =>
  change(userId, slug, name, async (s, c) => {
    if (!(await one("update workflow_runs set status = 'cancelled', finished_at = now() where service_id = $1 and number = $2 and status in ('queued','running') returning id", [s.id, number], c))) throw new UserError("Этот запуск уже закончился");
  });
export async function listWorkflowRuns(serviceId: string, limit = 10, number?: number): Promise<WorkflowRun[]> {
  const runs = await q<WorkflowRun>("select * from workflow_runs where service_id = $1 and ($3::int is null or number = $3) order by number desc limit $2", [serviceId, limit, number ?? null]);
  const steps = runs.length ? await q<StepState & { run_id: string }>("select * from workflow_steps where run_id = any($1) order by idx", [runs.map((r) => r.id)]) : [];
  return runs.map((r) => ({ ...r, done: steps.filter((x) => x.run_id === r.id) }));
}

/* ---------- Sandboxes ---------- */
export interface SandboxResult { ok: boolean; exit_code: number; timed_out: boolean; stdout: string; stderr: string; ms: number }
export const MAX_CODE = 100_000, MAX_SECONDS = 60;
export interface SandboxInput { code: string; stdin?: string | undefined; timeout?: number | undefined }
export async function runSandbox(s: Service, i: SandboxInput, source: string): Promise<SandboxResult> {
  needApps();
  if (s.type !== "sandbox") throw new UserError(`${s.name} не является песочницей Sandbox`);
  if (s.suspended) throw new UserError("Песочница остановлена. Сначала запустите её в панели");
  const code = i.code.replace(/\r\n/g, "\n"), stdin = i.stdin ?? "", timeout = i.timeout ?? 30;
  if (!code.trim()) throw new UserError("Напишите код, который нужно выполнить");
  if (code.includes("\0") || Buffer.byteLength(code) > MAX_CODE) throw new UserError("Код больше 100 КБ");
  if (Buffer.byteLength(stdin) > 1_000_000) throw new UserError("Входные данные больше 1 МБ");
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > MAX_SECONDS) throw new UserError(`Время выполнения: от 1 до ${MAX_SECONDS} секунд`);
  let r: Response;
  try {
    r = await fetch(`${config.runnerUrl}/sandbox?id=${s.id}`, { method: "POST", headers: { authorization: derive("runner"), "content-type": "application/json" }, body: JSON.stringify({ code, stdin, timeout, source }), signal: AbortSignal.timeout((timeout + 90) * 1000) });
  } catch { throw new UserError("Песочница временно недоступна. Повторите через минуту"); }
  if (r.status === 429) throw new UserError("Песочница занята, слишком много запусков одновременно. Повторите через несколько секунд");
  if (!r.ok) throw new UserError("Песочница временно недоступна. Повторите через минуту");
  return (await r.json()) as SandboxResult;
}
export const listSandboxRuns = (serviceId: string) => q<{ id: string; status: string; source: string; code: string; output: string; exit_code: number; ms: number; created_at: Date }>("select * from sandbox_runs where service_id = $1 order by id desc limit 10", [serviceId]);

/** Жобаның өз коды платформаны осы кілтпен шақырады: процесті бастайды, оқшау код орындайды. */
export const apiToken = (projectId: string) => `tc_${projectId}_${derive("api:" + projectId)}`;
export const API_URL = "http://tapcloud:3000";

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
