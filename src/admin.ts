/** Админ панелі: бөлімдерге бөлінген, әр бөлім тек өз дерегін сұрайды. */
import os from "node:os";
import { statfs } from "node:fs/promises";
import { readFile } from "node:fs/promises";
import { config } from "./config.js";
import { one, q } from "./db.js";
import { PLANS } from "./plans.js";
import type { Paid, Bar, ServiceRow } from "./admin-views.js";

export interface Host { memTotal: number; memUsed: number; swapUsed: number; load: number; cpus: number; diskTotal: number; diskUsed: number; uptime: number }
/** Контейнер ішінен де /proc бүкіл сервердің күйін көрсетеді. */
export async function host(): Promise<Host> {
  const mem = await readFile("/proc/meminfo", "utf8").catch(() => ""), kb = (k: string) => Number(new RegExp(`^${k}:\\s+(\\d+)`, "m").exec(mem)?.[1] ?? 0) * 1024;
  const d = await statfs("/").catch(() => null), total = kb("MemTotal") || os.totalmem();
  return { memTotal: total, memUsed: total - (kb("MemAvailable") || os.freemem()), swapUsed: kb("SwapTotal") - kb("SwapFree"), load: os.loadavg()[0]!, cpus: os.cpus().length, diskTotal: d ? d.blocks * d.bsize : 0, diskUsed: d ? (d.blocks - d.bfree) * d.bsize : 0, uptime: os.uptime() };
}
export interface Runner { at: string; boxes: { name: string; cpu: number; mem: string; part: number }[]; building: boolean; sandboxes: number; flows: number }
export async function runnerState(): Promise<Runner | null> {
  const r = await one("select value from settings where key = 'runner'");
  return r ? (JSON.parse(r.value) as Runner) : null;
}
/** Соңғы 30 күн, Алматы уақытымен: бос күндер де шығады. */
const daily = (table: string, where = "true") => q<Bar>(
  `select to_char(d, 'YYYY-MM-DD') as day, (select count(*)::int from ${table} x where (x.created_at at time zone 'Asia/Almaty')::date = d::date and ${where}) as n
   from generate_series((now() at time zone 'Asia/Almaty')::date - 29, (now() at time zone 'Asia/Almaty')::date, interval '1 day') d order by d`);
export const signups = () => daily("users", "not x.system");
export const deploys = () => daily("versions", "not exists (select 1 from projects p join users u on u.id = p.user_id where p.id = x.project_id and u.system)");
export const payments = () => q<Paid>("select p.months, p.amount_kzt, p.plan, p.paid_until, p.created_at, u.email, u.name from payments p join users u on u.id = p.user_id order by p.id desc limit 50");
export const services = () => q<ServiceRow>(`select s.id, s.name, s.type, s.status, s.detail, s.container, s.db_bytes::float8 as db_bytes, s.created_at, p.slug, u.email from services s join projects p on p.id = s.project_id join users u on u.id = p.user_id where not u.system order by (s.status in ('failed','crashing')) desc, s.id desc limit 200`);
export const kpi = (month: string) => one(`select (select count(*)::int from users where not is_admin and not system) users,
  (select count(*)::int from users where not is_admin and not system and created_at > now() - interval '7 days') fresh,
  (select count(*)::int from users where paid_until > now()) paying,
  (select count(*)::int from users where wants_at is not null or wants_extra is not null) asks,
  (select count(*)::int from users where not is_admin and not system and paid_until > now() and compute_mb < (case plan when 'start' then $2::int when 'pro' then $3::int else 0 end) + case when plan = 'trial' then 0 else extra_mem * 1024 end) waiting,
  (select count(*)::int from reports where not resolved) reports,
  (select coalesce(sum(amount_kzt),0)::int from payments where created_at >= date_trunc('month', now() at time zone 'Asia/Almaty') at time zone 'Asia/Almaty') revenue,
  (select coalesce(sum(amount_kzt),0)::int from payments) total,
  (select count(*)::int from projects p join users u on u.id = p.user_id where not u.system and p.active_version_id is not null) sites,
  (select count(*)::int from services s join projects p on p.id = s.project_id join users u on u.id = p.user_id where not u.system) services,
  (select count(distinct t.user_id)::int from oauth_tokens t where t.kind = 'refresh' and t.expires_at > now()) claude,
  (select coalesce(sum(compute_mb),0)::int from users where not system) compute, (select coalesce(sum(size),0)::float8 from blobs) disk, (select coalesce(sum(bytes),0)::float8 from traffic where month = $1) traffic`, [month, PLANS.start.computeMb, PLANS.pro.computeMb]);
