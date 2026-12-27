import { dateFmt } from "./util.js";
import { config } from "./config.js";
import { one, pool, q, type Db } from "./db.js";
import { limits, type PlanId } from "./plans.js";

export const MB = 1024 * 1024, GB = 1024 * MB;
/** Бір база пакеті қосатын орын. */
export const DB_PACK_GB = 5;
export const thisMonth = () => dateFmt("en-CA", { timeZone: "Asia/Almaty" }).format(new Date()).slice(0, 7) + "-01";

/** Клиенттің файлдары мен барлық нұсқасы алып тұрған орын. Бірдей файл бір рет саналады. */
export async function diskOf(userId: string, db: Db = pool): Promise<number> {
  return (await one<{ n: number }>(
    `select coalesce(sum(size),0)::float8 as n from blobs where hash in (
       select d.hash from draft_files d join projects p on p.id = d.project_id where p.user_id = $1
       union select f.hash from version_files f join versions v on v.id = f.version_id join projects p on p.id = v.project_id where p.user_id = $1
       union select f.hash from build_files f join builds b on b.id = f.build_id join services s on s.id = b.service_id join projects p on p.id = s.project_id where p.user_id = $1)`, [userId], db))!.n;
}

export interface Meter { key: "disk" | "traffic" | "memory" | "db"; name: string; used: number; limit: number }
type Who = { id: string; plan: PlanId; is_admin: boolean; compute_mb: number; extra_db: number };
export async function usage(u: Who): Promise<Meter[]> {
  const lim = limits(u);
  const [disk, traffic, svc] = await Promise.all([
    diskOf(u.id),
    one<{ n: number }>("select bytes::float8 as n from traffic where user_id = $1 and month = $2", [u.id, thisMonth()]),
    q<{ type: string; db_bytes: number }>("select s.type, s.db_bytes::float8 as db_bytes from services s join projects p on p.id = s.project_id where p.user_id = $1", [u.id]),
  ]);
  const out: Meter[] = [
    { key: "disk", name: "Место для файлов", used: disk, limit: lim.diskMb * MB },
    { key: "traffic", name: "Трафик в этом месяце", used: traffic?.n ?? 0, limit: lim.trafficGb * GB },
  ];
  if (config.appsEnabled && u.compute_mb > 0) {
    const used = await one<{ n: number }>("select coalesce(sum(case when s.type = 'keyvalue' then 96 else 256 end),0)::int as n from services s join projects p on p.id = s.project_id where p.user_id = $1", [u.id]);
    out.push({ key: "memory", name: "Память сервисов", used: used!.n * MB, limit: u.compute_mb * MB });
    const dbs = svc.filter((s) => s.type === "postgres");
    if (dbs.length) out.push({ key: "db", name: "Базы данных", used: dbs.reduce((a, s) => a + s.db_bytes, 0), limit: dbs.length * config.dbMaxMb * MB + u.extra_db * DB_PACK_GB * GB });
  }
  return out;
}

/** Трафик шегі: 100%-дан кейін тек ауыр файлдар (видео) тоқтайды, 150%-да сайт жабылады. */
export function trafficState(s: { plan: PlanId; is_admin: boolean; traffic: number }): "ok" | "heavy" | "stop" {
  if (s.is_admin) return "ok";
  const part = s.traffic / (limits(s).trafficGb * GB);
  return part >= 1.5 ? "stop" : part >= 1 ? "heavy" : "ok";
}

/** База шегі. Негізгі көлемнен асқаны ортақ пакеттен алынады; пакет те бітсе, база тек оқуға ауысады. */
export function dbState(size: number, excess: number, packs: number): "ok" | "readonly" | "stop" {
  const base = config.dbMaxMb * MB, pack = packs * DB_PACK_GB * GB;
  if (size <= base || excess <= pack) return "ok";
  return excess > pack + base ? "stop" : "readonly";
}
