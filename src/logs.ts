import { one, pool, q, type Db } from "./db.js";

/** info: жұмыс жүріп жатыр, ok: бітті, error: қате, req: сайтқа сұрау. */
export type LogKind = "info" | "ok" | "error" | "req";
export interface LogLine { id: string; at: Date; kind: LogKind; text: string }

export async function log(projectId: string, kind: LogKind, text: string, db: Db = pool): Promise<void> {
  await q("insert into logs (project_id, at, kind, text) values ($1, clock_timestamp(), $2, $3)", [projectId, kind, text.replace(/\s+/g, " ").slice(0, 500)], db);
}

type Req = { p: string; at: string; kind: LogKind; text: string };
let queue: Req[] = [];
let seen = new Map<string, number>();
/** Сайтқа келген сұрау. Жадта жиналады; көп кірсе, әр 5 секундта жобаға 40 жолдан артық жазбаймыз. */
export function logRequest(projectId: string, line: string, bad: boolean): void {
  const n = (seen.get(projectId) ?? 0) + 1;
  seen.set(projectId, n);
  if (n <= 40 && queue.length < 5000) queue.push({ p: projectId, at: new Date().toISOString(), kind: bad ? "error" : "req", text: line.slice(0, 500) });
}
export async function flushLogs(): Promise<void> {
  if (!queue.length) return;
  const rows = queue, extra = [...seen].filter(([, n]) => n > 40).map(([p, n]) => ({ p, at: new Date().toISOString(), kind: "req" as const, text: `И ещё запросов: ${n - 40}` }));
  queue = []; seen = new Map();
  const all = [...rows, ...extra];
  await q("insert into logs (project_id, at, kind, text) select x.p, x.at, x.kind, x.text from unnest($1::bigint[], $2::timestamptz[], $3::text[], $4::text[]) x(p, at, kind, text) join projects on projects.id = x.p order by x.at",
    [all.map((r) => r.p), all.map((r) => r.at), all.map((r) => r.kind), all.map((r) => r.text)]);
}

export const LOG_FILTERS = { all: "Все события", work: "Публикации и файлы", req: "Посещения сайта", error: "Только ошибки" } as const;
export type LogFilter = keyof typeof LOG_FILTERS;
const WHERE: Record<LogFilter, string> = { all: "true", work: "(kind in ('info','ok') or (kind = 'error' and not starts_with(text, 'GET ') and not starts_with(text, 'POST ')))", req: "(starts_with(text, 'GET ') or starts_with(text, 'POST ') or kind = 'req')", error: "kind = 'error'" };

export const LOG_RANGES = { "1h": ["Последний час", 1], "24h": ["Последние 24 часа", 24], "7d": ["Последние 7 дней", 168] } as const;
export type LogRange = keyof typeof LOG_RANGES;

/** Бір жариялаудың өз жолдары: басталғаннан соңғы хабарға дейін. */
export async function deployLogs(projectId: string, number: number, at: Date): Promise<LogLine[]> {
  const rows = await q<LogLine>("select id, at, kind, text from logs where project_id = $1 and at >= $2 and at < $2::timestamptz + interval '1 minute' and kind in ('info','ok') order by id limit 60", [projectId, at]);
  const done = rows.findIndex((r) => r.text.startsWith(`Версия ${number} опубликована`));
  if (done < 0) return [];
  let end = done + 1;
  while (end < rows.length && /^(\/+|Сайт открыт .*|)$/.test(rows[end]!.text)) end++;
  // Уақыт миллисекундқа дейін дөңгелектенеді, сондықтан алдындағы бөтен жол ілесіп кетуі мүмкін.
  return rows.slice(Math.max(0, rows.findLastIndex((r, i) => i < done && r.text.includes("начинаем публикацию"))), end);
}
export const failedDeploys = (projectId: string) =>
  q<{ at: Date; text: string }>("select at, text from logs where project_id = $1 and kind = 'error' and starts_with(text, 'Публикация не удалась') order by id desc limit 20", [projectId]);

/** after берілсе, содан кейінгі жаңа жолдар; әйтпесе соңғы 500 жол. Ескісі жоғарыда. */
export async function readLogs(projectId: string, f: LogFilter, range: LogRange, after?: string): Promise<LogLine[]> {
  if (after) return q<LogLine>(`select id, at, kind, text from logs where project_id = $1 and id > $2 and ${WHERE[f]} order by id limit 500`, [projectId, after]);
  return (await q<LogLine>(`select id, at, kind, text from logs where project_id = $1 and at > now() - make_interval(hours => $2) and ${WHERE[f]} order by id desc limit 1000`, [projectId, LOG_RANGES[range][1]])).reverse();
}
export const lastLogId = async (projectId: string): Promise<string> => (await one<{ id: string }>("select coalesce(max(id),0)::text as id from logs where project_id = $1", [projectId]))!.id;
