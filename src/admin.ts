/** Админ панелі: бөлімдерге бөлінген, әр бөлім тек өз дерегін сұрайды. */
import os from "node:os";
import { readdir, readFile, stat, statfs } from "node:fs/promises";
import { one, q } from "./db.js";
import { monthly, PLANS } from "./plans.js";
import { plan, type User } from "./users.js";
import type { ServiceType } from "./services.js";

/* ---------- Сервер ---------- */
export interface Host { memTotal: number; memUsed: number; swapUsed: number; load: number; cpu: number; cpus: number; diskTotal: number; diskUsed: number; uptime: number }
let cpuWas: [number, number] | undefined, cpuNow = 0;
/** Процессордың нақты жүктемесі: /proc/stat есептегішінің екі өлшем арасындағы айырмасы. */
async function cpuPart(): Promise<number> {
  const v = (await readFile("/proc/stat", "utf8").catch(() => "")).split("\n")[0]!.split(/\s+/).slice(1, 9).map(Number);
  if (v.length < 5) return Math.min(1, os.loadavg()[0]! / os.cpus().length);
  const all = v.reduce((a, n) => a + n, 0), idle = v[3]! + v[4]!, was = cpuWas;
  if (was && all - was[0] < 100) return cpuNow;
  cpuWas = [all, idle];
  return (cpuNow = was ? 1 - (idle - was[1]) / (all - was[0]) : 1 - idle / all);
}
/** Контейнер ішінен де /proc бүкіл сервердің күйін көрсетеді. */
export async function host(): Promise<Host> {
  const mem = await readFile("/proc/meminfo", "utf8").catch(() => ""), kb = (k: string) => Number(new RegExp(`^${k}:\\s+(\\d+)`, "m").exec(mem)?.[1] ?? 0) * 1024;
  const d = await statfs("/").catch(() => null), total = kb("MemTotal") || os.totalmem();
  return { memTotal: total, memUsed: total - (kb("MemAvailable") || os.freemem()), swapUsed: kb("SwapTotal") - kb("SwapFree"), load: os.loadavg()[0]!, cpu: await cpuPart(), cpus: os.cpus().length, diskTotal: d ? d.blocks * d.bsize : 0, diskUsed: d ? (d.blocks - d.bfree) * d.bsize : 0, uptime: os.uptime() };
}
/** Минут сайын бір өлшем жазылады: тарих графигі осыдан шығады. */
export async function sample(): Promise<void> {
  const h = await host();
  await q("insert into server_metrics values (now(), $1, $2, $3, $4, $5) on conflict do nothing", [h.cpu, Math.round(h.memUsed), Math.round(h.memTotal), Math.round(h.diskUsed), Math.round(h.diskTotal)]);
}
export const RANGES = { "24h": ["Сутки", 24, 600], "7d": ["Неделя", 168, 3600], "30d": ["Месяц", 720, 14400] } as const;
export type Range = keyof typeof RANGES;
export interface Point { t: number; cpu: number; peak: number; mem: number; disk: number }
export const history = (r: Range) => q<Point>(
  `select (floor(extract(epoch from at) / $2) * $2)::float8 as t, avg(cpu)::float8 * 100 as cpu, max(cpu)::float8 * 100 as peak, avg(mem_used::float8 / nullif(mem_total, 0)) * 100 as mem, avg(disk_used::float8 / nullif(disk_total, 0)) * 100 as disk
   from server_metrics where at > now() - make_interval(hours => $1) group by 1 order by 1`, [RANGES[r][1], RANGES[r][2]]);
export interface Runner { at: string; boxes: { name: string; cpu: number; mem: string; part: number }[]; building: boolean; sandboxes: number; flows: number }
export async function runnerState(): Promise<Runner | null> {
  const r = await one("select value from settings where key = 'runner'");
  return r ? (JSON.parse(r.value) as Runner) : null;
}
export interface Hour { h: string; hits: number; errors: number; ms: number }
/** Клиент сайттарына келген сұраулар, соңғы 24 сағат. */
export const traffic24 = () => q<Hour>(
  `select to_char(h at time zone 'Asia/Almaty', 'HH24:00') as h, coalesce(x.hits, 0)::int as hits, coalesce(x.errors, 0)::int as errors, coalesce(x.ms, 0)::int as ms
   from generate_series(date_trunc('hour', now()) - interval '23 hours', date_trunc('hour', now()), interval '1 hour') h
   left join (select date_trunc('hour', at) as t, count(*) as hits, count(*) filter (where split_part(text, ' ', 3) >= '500') as errors, round(avg(split_part(text, ' ', 4)::int)) as ms
     from logs where at > now() - interval '24 hours' and kind in ('req','error') and text ~ '^[A-Z]+ \\S+ \\d{3} \\d{1,8} мс' group by 1) x on x.t = h order by h`);
export interface Parts { db: { ms: number; size: number; conns: number; max: number }; gateway: number | null; backup: { at: Date; size: number; count: number } | null; started: Date }
export async function parts(): Promise<Parts> {
  const t0 = performance.now(); await q("select 1"); const ms = performance.now() - t0;
  const [d, gateway, backup] = await Promise.all([
    one("select pg_database_size(current_database())::float8 as size, (select count(*)::int from pg_stat_activity where datname = current_database()) as conns, current_setting('max_connections')::int as max"),
    (async () => { const t = performance.now(); try { const r = await fetch("http://gateway:3000/healthz", { signal: AbortSignal.timeout(2000) }); return r.ok ? performance.now() - t : null; } catch { return null; } })(),
    (async () => {
      const dir = "/platform-backups", names = (await readdir(dir).catch(() => [] as string[])).filter((n) => n.endsWith(".dump")).sort();
      const last = names.at(-1), s = last && (await stat(`${dir}/${last}`).catch(() => null));
      return s ? { at: s.mtime, size: s.size, count: names.length } : null;
    })(),
  ]);
  return { db: { ms, ...d }, gateway, backup, started: new Date(Date.now() - process.uptime() * 1000) };
}

/* ---------- Сандар ---------- */
export interface Bar { day: string; n: number }
/** Соңғы 30 күн, Алматы уақытымен: бос күндер де шығады. */
const daily = (table: string, where = "true") => q<Bar>(
  `select to_char(d, 'YYYY-MM-DD') as day, (select count(*)::int from ${table} x where (x.created_at at time zone 'Asia/Almaty')::date = d::date and ${where}) as n
   from generate_series((now() at time zone 'Asia/Almaty')::date - 29, (now() at time zone 'Asia/Almaty')::date, interval '1 day') d order by d`);
export const signups = () => daily("users", "not x.system");
export const deploys = () => daily("versions", "not exists (select 1 from projects p join users u on u.id = p.user_id where p.id = x.project_id and u.system)");
/** Соңғы 12 айдың түсімі. */
export const byMonth = () => q<Bar>(
  `select to_char(d, 'YYYY-MM-DD') as day, coalesce((select sum(amount_kzt) from payments x where date_trunc('month', x.created_at at time zone 'Asia/Almaty') = d), 0)::int as n
   from generate_series(date_trunc('month', now() at time zone 'Asia/Almaty') - interval '11 months', date_trunc('month', now() at time zone 'Asia/Almaty'), interval '1 month') d order by d`);
const REAL = "not u.is_admin and not u.system";
/** Тіркелуден төлемге дейінгі жол: адамдар қай қадамда тоқтап қалады. */
export const funnel = () => one<{ n: number; claude: number; project: number; live: number; paid: number }>(
  `select count(*)::int as n,
     count(*) filter (where exists (select 1 from audit a where a.user_id = u.id and a.action = 'Claude подключён'))::int as claude,
     count(*) filter (where exists (select 1 from audit a where a.user_id = u.id and a.action = 'проект создан') or exists (select 1 from projects p where p.user_id = u.id))::int as project,
     count(*) filter (where exists (select 1 from audit a where a.user_id = u.id and a.action = 'сайт опубликован'))::int as live,
     count(*) filter (where exists (select 1 from payments x where x.user_id = u.id))::int as paid
   from users u where ${REAL}`);
export const sources = () => q<{ name: string; n: number; paid: number }>(`select case when u.source = '' then 'Неизвестно' else u.source end as name, count(*)::int as n, count(*) filter (where exists (select 1 from payments x where x.user_id = u.id))::int as paid from users u where ${REAL} group by 1 order by 2 desc, 1 limit 8`);
/** Қазір төлеп отырғандардың айлық құны. */
export async function mrr(): Promise<number> {
  return (await q<User>(`select u.* from users u where ${REAL} and u.plan <> 'trial' and u.paid_until > now()`)).reduce((a, u) => a + monthly(u.plan, u), 0);
}
export const kpi = (month: string) => one(`select (select count(*)::int from users where not is_admin and not system) users,
  (select count(*)::int from users where not is_admin and not system and created_at > now() - interval '7 days') fresh,
  (select count(*)::int from users where not is_admin and not system and (created_at at time zone 'Asia/Almaty')::date = (now() at time zone 'Asia/Almaty')::date) today,
  (select count(*)::int from users where not is_admin and not system and last_seen_at > now() - interval '15 minutes') online,
  (select count(*)::int from users where not is_admin and not system and paid_until > now()) paying,
  (select count(*)::int from users where wants_at is not null or wants_extra is not null) asks,
  (select count(*)::int from users u where ${REAL} and ${UNTIL} between now() and now() + interval '3 days') ending,
  (select count(*)::int from users where not is_admin and not system and paid_until > now() and compute_mb < (case plan when 'start' then $2::int when 'pro' then $3::int else 0 end) + case when plan = 'trial' then 0 else extra_mem * 1024 end) waiting,
  (select count(*)::int from reports where not resolved) reports,
  (select count(*)::int from services s join projects p on p.id = s.project_id join users u on u.id = p.user_id where not u.system and s.status in ('failed','crashing')) failed,
  (select coalesce(sum(amount_kzt),0)::int from payments where created_at >= date_trunc('month', now() at time zone 'Asia/Almaty') at time zone 'Asia/Almaty') revenue,
  (select coalesce(sum(amount_kzt),0)::int from payments where created_at >= (date_trunc('month', now() at time zone 'Asia/Almaty') - interval '1 month') at time zone 'Asia/Almaty' and created_at < date_trunc('month', now() at time zone 'Asia/Almaty') at time zone 'Asia/Almaty') revenue_was,
  (select coalesce(sum(amount_kzt),0)::int from payments) total,
  (select count(*)::int from payments) payments,
  (select count(*)::int from projects p join users u on u.id = p.user_id where not u.system and p.active_version_id is not null) sites,
  (select count(*)::int from services s join projects p on p.id = s.project_id join users u on u.id = p.user_id where not u.system) services,
  (select count(distinct t.user_id)::int from oauth_tokens t join users u on u.id = t.user_id where t.kind = 'refresh' and t.expires_at > now() and ${REAL}) claude,
  (select coalesce(sum(compute_mb),0)::int from users where not system) compute, (select coalesce(sum(size),0)::float8 from blobs) disk, (select coalesce(sum(bytes),0)::float8 from traffic where month = $1) traffic`, [month, PLANS.start.computeMb, PLANS.pro.computeMb]);

/* ---------- Клиенттер ---------- */
const UNTIL = "case when u.paid_until > u.trial_ends_at then u.paid_until else u.trial_ends_at end";
const TOKEN = "exists (select 1 from oauth_tokens t where t.user_id = u.id and t.kind = 'refresh' and t.expires_at > now())";
export const SEGMENTS: Record<string, [string, string]> = {
  "": ["Все", "true"],
  new: ["Новые за 7 дней", "u.created_at > now() - interval '7 days'"],
  asks: ["Заявки", "(u.wants_at is not null or u.wants_extra is not null)"],
  paying: ["Платят", "u.paid_until > now()"],
  trial: ["Пробный", "u.plan = 'trial' and u.trial_ends_at > now()"],
  ending: ["Скоро закончится", `${UNTIL} between now() and now() + interval '3 days'`],
  expired: ["Срок закончился", `${UNTIL} <= now()`],
  noclaude: ["Не подключили Claude", `not ${TOKEN}`],
  nosite: ["Без сайта", "not exists (select 1 from projects p where p.user_id = u.id and p.active_version_id is not null)"],
  blocked: ["Заблокированы", "u.blocked"],
};
export const SORTS: Record<string, [string, string]> = {
  new: ["Сначала новые", "u.created_at desc"], seen: ["Недавно заходили", "u.last_seen_at desc nulls last"], ending: ["Скоро закончится срок", `(${UNTIL} <= now()), ${UNTIL}`], money: ["Больше заплатили", "paid desc, u.id desc"],
};
export const PAGE = 50;
export interface Client extends User { projects: number; live: number; traffic: number; paid: number; linked: boolean; claude_at: Date | null; project_at: Date | null; live_at: Date | null; paid_at: Date | null; site: string | null }
const LIST = `select u.*, (select count(*)::int from projects where user_id = u.id) projects, (select count(*)::int from projects where user_id = u.id and active_version_id is not null) live,
  coalesce((select bytes from traffic where user_id = u.id and month = $3), 0)::float8 traffic, coalesce((select sum(amount_kzt) from payments where user_id = u.id), 0)::int paid, ${TOKEN} linked,
  (select min(created_at) from audit where user_id = u.id and action = 'Claude подключён') claude_at,
  least((select min(created_at) from audit where user_id = u.id and action = 'проект создан'), (select min(created_at) from projects where user_id = u.id)) project_at,
  least((select min(created_at) from audit where user_id = u.id and action = 'сайт опубликован'), (select min(v.created_at) from versions v join projects p on p.id = v.project_id where p.user_id = u.id)) live_at,
  (select min(created_at) from payments where user_id = u.id) paid_at,
  (select slug from projects where user_id = u.id and active_version_id is not null order by id limit 1) site
  from users u where not u.system and ($1 = '' or strpos(u.email, lower($1)) > 0 or strpos(lower(u.name), lower($1)) > 0 or ($2 <> '' and strpos(u.phone, $2) > 0) or exists (select 1 from projects p where p.user_id = u.id and strpos(p.slug, lower($1)) > 0))`;
// Әкімші тек «Все» тізімінде тұрады: сегменттер клиенттерді ғана санайды.
const within = (seg: string) => (seg ? `and not u.is_admin and ${SEGMENTS[seg]![1]}` : "");
export const clients = (search: string, seg: string, sort: string, month: string, page = 0, size = PAGE, step = size) =>
  q<Client>(`${LIST} ${within(seg)} order by (u.wants_at is not null or u.wants_extra is not null) desc, ${SORTS[sort]![1]}, u.id limit ${size} offset ${page * step}`, [search, search.replace(/\D/g, ""), month]);
export async function segmentCounts(): Promise<Record<string, number>> {
  return (await one(`select ${Object.entries(SEGMENTS).map(([k, [, w]]) => `count(*) filter (where ${k ? `not u.is_admin and ${w}` : "true"})::int as "${k || "all"}"`).join(", ")} from users u where not u.system`))!;
}
export const client = (id: string, month: string) => one<Client>(`${LIST} and u.id = $4`, ["", "", month, id]);
export interface Payment { id: string; months: number; amount_kzt: number; plan: string; paid_until: Date; created_at: Date; user_id: string; email: string; name: string }
export const payments = (userId?: string, limit = 100) => q<Payment>(`select p.id, p.months, p.amount_kzt, p.plan, p.paid_until, p.created_at, p.user_id, u.email, u.name from payments p join users u on u.id = p.user_id where $1::bigint is null or p.user_id = $1 order by p.id desc limit ${limit}`, [userId ?? null]);
export interface Site { id: string; slug: string; title: string; blocked: boolean; paused: boolean; user_id: string; email: string; at: Date | null; versions: number; people: number; services: number }
const SITES = `select p.id, p.slug, p.title, p.blocked, p.paused, p.user_id, u.email, (select created_at from versions where id = p.active_version_id) as at, (select count(*)::int from versions where project_id = p.id) as versions,
  coalesce((select sum(people)::int from visit_days where project_id = p.id and day > current_date - 7), 0) as people, (select count(*)::int from services where project_id = p.id) as services from projects p join users u on u.id = p.user_id where not u.system`;
export const sites = (search: string, only: string) => q<Site>(`${SITES} and ($1 = '' or strpos(p.slug, lower($1)) > 0 or strpos(lower(p.title), lower($1)) > 0 or strpos(u.email, lower($1)) > 0) and ($2 <> 'blocked' or p.blocked) order by ${only === "top" ? "people desc, " : ""}at desc nulls last, p.id desc limit 100`, [search, only]);
export const sitesOf = (userId: string) => q<Site>(`${SITES} and p.user_id = $1 order by at desc nulls last, p.id desc`, [userId]);
export interface ServiceRow { id: string; name: string; type: ServiceType; status: string; detail: string; container: string | null; db_bytes: number; created_at: Date; slug: string; email: string; user_id: string }
export const services = (userId?: string) => q<ServiceRow>(`select s.id, s.name, s.type, s.status, s.detail, s.container, s.db_bytes::float8 as db_bytes, s.created_at, p.slug, u.email, u.id as user_id from services s join projects p on p.id = s.project_id join users u on u.id = p.user_id where not u.system and ($1::bigint is null or u.id = $1) order by (s.status in ('failed','crashing')) desc, s.id desc limit 300`, [userId ?? null]);
export interface Entry { id: string; action: string; detail: string; created_at: Date; email: string | null; name: string | null; user_id: string | null }
/** Клиенттің өз әрекеті және админнің оған қатысты әрекеттері. */
export const timeline = (u: { id: string; email: string }) => q<Entry>("select a.*, w.email, w.name from audit a left join users w on w.id = a.user_id where a.user_id = $1 or a.detail = $2 or starts_with(a.detail, $2 || ':') or starts_with(a.detail, $2 || ',') or starts_with(a.detail, 'клиент #' || $1 || ',') order by a.id desc limit 60", [u.id, u.email]);
export const JOURNAL = { "": ["Всё", "true"], money: ["Деньги", "a.action in ('оплата отмечена','пакеты изменены','пробный период продлён')"], users: ["Регистрации и вход", "a.action in ('регистрация','Claude подключён','Claude отключён','пароль обновлён','выдана ссылка для пароля')"], sites: ["Сайты", "(a.action like 'сайт%' or a.action like 'проект%' or a.action like 'домен%' or a.action like 'возврат%')"], services: ["Сервисы", "(a.action like 'сервис%' or a.action like '%память%')"], admin: ["Действия администратора", "u.is_admin"] } as const;
export type JournalTab = keyof typeof JOURNAL;
export const journal = (tab: JournalTab, search: string, page: number) => q<Entry>(`select a.*, u.email, u.name from audit a left join users u on u.id = a.user_id where u.system is not true and ${JOURNAL[tab][1]} and ($1 = '' or strpos(lower(a.detail), lower($1)) > 0 or strpos(lower(a.action), lower($1)) > 0 or strpos(u.email, lower($1)) > 0) order by a.id desc limit 101 offset ${page * 100}`, [search]);
/** Мерзімі жақында бітетін ақылы клиенттер: кімге жазу керек, қанша түседі. */
export async function renewals(): Promise<{ soon: (User & { sum: number })[]; lost: (User & { sum: number })[] }> {
  const rows = (await q<User>(`select u.* from users u where ${REAL} and u.plan <> 'trial' and u.paid_until between now() - interval '30 days' and now() + interval '14 days' order by u.paid_until`)).map((u) => ({ ...u, sum: monthly(u.plan, u) }));
  return { soon: rows.filter((u) => plan(u).active), lost: rows.filter((u) => !plan(u).active).reverse() };
}
/** Excel-ге арналған кесте. = + - @ таңбасынан басталған мәтін формула болып орындалмауы керек. */
export const csv = (rows: (string | number)[][]) => "\uFEFF" + rows.map((r) => r.map((v) => { const s = typeof v === "number" ? String(v) : /^[=+\-@\t\r]/.test(v) ? `'${v}` : v; return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(";")).join("\r\n");
