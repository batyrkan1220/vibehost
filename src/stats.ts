import { createHmac } from "node:crypto";
import type { Request } from "express";
import { config } from "./config.js";
import { q, tx } from "./db.js";
import { flushLogs } from "./logs.js";
import { thisMonth } from "./usage.js";
import { dateFmt } from "./util.js";

const BOT = /bot|crawl|spider|slurp|preview|monitor|curl|wget|python|headless|lighthouse|facebookexternalhit|okhttp|axios|node-fetch|^$/i;
const today = () => dateFmt("en-CA", { timeZone: "Asia/Almaty" }).format(new Date());
let pages = new Map<string, number>();
let people = new Set<string>();
let bytes = new Map<string, number>();

/** Клиент сайттары жіберген көлем. */
export const countBytes = (userId: string, n: number): void => void bytes.set(userId, (bytes.get(userId) ?? 0) + n);

/** Беттің ашылуын санайды. IP сақталмайды: тек бір күндік, қайтарып анықтауға келмейтін белгі. */
export function countVisit(req: Request, projectId: string, path: string): void {
  const ua = req.headers["user-agent"] ?? "";
  if (req.method !== "GET" || req.headers.range || BOT.test(ua) || pages.size > 50_000 || people.size > 50_000) return;
  const day = today();
  const who = createHmac("sha256", config.databaseUrl).update(`${day}|${projectId}|${req.ip}|${ua}`).digest("base64url").slice(0, 16);
  const key = JSON.stringify([projectId, day, path]);
  pages.set(key, (pages.get(key) ?? 0) + 1);
  people.add(JSON.stringify([projectId, day, who]));
}

/** Жадтағы санды базаға жинап жазады: әр кірген адамға бөлек сұрау жібермейміз. */
export async function flushVisits(): Promise<void> {
  await flushLogs();
  if (bytes.size) {
    const b = [...bytes]; bytes = new Map();
    await q(`insert into traffic select x.id, $3::date, x.n from unnest($1::bigint[], $2::bigint[]) x(id, n) join users u on u.id = x.id order by 1
      on conflict (user_id, month) do update set bytes = traffic.bytes + excluded.bytes`, [b.map((r) => r[0]), b.map((r) => r[1]), thisMonth()]);
  }
  if (!pages.size) return;
  const p = [...pages].map(([k, n]) => [...(JSON.parse(k) as string[]), n]), w = [...people].map((k) => JSON.parse(k) as string[]);
  pages = new Map(); people = new Set();
  // Осы арада өшірілген жоба қалғандарын бөгемеуі үшін projects-пен біріктіреміз.
  await tx(async (c) => {
    await q(`insert into visit_pages select x.id, x.day, x.path, x.n from unnest($1::bigint[], $2::date[], $3::text[], $4::int[]) x(id, day, path, n) join projects p on p.id = x.id order by 1,2,3
      on conflict (project_id, day, path) do update set views = visit_pages.views + excluded.views`, [p.map((r) => r[0]), p.map((r) => r[1]), p.map((r) => r[2]), p.map((r) => r[3])], c);
    await q(`with n as (insert into visit_marks select x.id, x.day, x.who from unnest($1::bigint[], $2::date[], $3::text[]) x(id, day, who) join projects p on p.id = x.id order by 1,2,3 on conflict do nothing returning project_id, day)
      insert into visit_days select project_id, day, count(*)::int from n group by 1,2 order by 1,2 on conflict (project_id, day) do update set people = visit_days.people + excluded.people`, [w.map((r) => r[0]), w.map((r) => r[1]), w.map((r) => r[2])], c);
  });
}

export interface Visits { days: { day: string; people: number; views: number }[]; pages: { path: string; views: number }[] }
export async function visits(projectId: string): Promise<Visits> {
  const [days, top] = await Promise.all([
    q<{ day: string; people: number; views: number }>(
      `select to_char(d, 'YYYY-MM-DD') as day, coalesce(v.people,0) as people, coalesce(p.views,0) as views
       from generate_series($2::date - 29, $2::date, interval '1 day') d left join visit_days v on v.project_id = $1 and v.day = d::date
       left join (select day, sum(views)::int as views from visit_pages where project_id = $1 and day > $2::date - 30 group by day) p on p.day = d::date order by d`, [projectId, today()]),
    q<{ path: string; views: number }>("select path, sum(views)::int as views from visit_pages where project_id = $1 and day > $2::date - 30 group by path order by views desc, path limit 10", [projectId, today()]),
  ]);
  return { days, pages: top };
}
