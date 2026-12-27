import type { Response } from "express";
import pg from "pg";
import { config } from "./config.js";
import { pool } from "./db.js";

/* Ашық тұрған беттерге өзгерісті бірден жеткізу. Дерекқордың өзі хабарлайды (NOTIFY), сондықтан
   Claude, runner және сайттар бөлек процесте жұмыс істесе де, хабар бәрінен келеді.
   Хабарда мазмұн жоқ: тек "қай жоба өзгерді". Мазмұнды бет өз рұқсатымен қайта сұрайды. */
export type Stage = "deploying" | "writing" | "";
const open = new Map<string, Set<Response>>();
const MAX_TABS = 12;
/** Әр адамның соңғы өзгерісі. Бет ашылғаннан кейін ештеңе өзгермесе, ол қайта сұралмайды. */
const changed = new Map<string, number>();
let since0 = Date.now();

/** Жұмыс басталғанын транзакциядан бұрын айтады. Қате болса да жұмысқа кедергі жасамайды. */
export const signal = (userId: string, projectId: string, stage: Stage) =>
  void pool.query("select pg_notify('live', $1)", [`${userId}:${projectId}:${stage}`]).catch(() => {});

function send(payload: string): void {
  const [user = "", project = "", stage = ""] = payload.split(":");
  changed.set(user, Date.now());
  for (const res of open.get(user) ?? []) res.write(`data: ${JSON.stringify({ p: project, s: stage })}\n\n`);
}
/** at: бет серверде жасалған сәт. Содан бері өзгеріс болса, бірден хабарлаймыз. */
export function subscribe(userId: string, res: Response, at = 0): void {
  const set = open.get(userId) ?? new Set<Response>();
  open.set(userId, set);
  if (set.size >= MAX_TABS) set.values().next().value!.end();
  set.add(res);
  // no-transform: аралық прокси жинап ұстамай, әр жолды бірден өткізуі керек.
  res.status(200).set({ "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" });
  res.write("retry: 3000\n\n");
  if (at <= (changed.get(userId) ?? since0)) res.write(`data: ${JSON.stringify({ p: "", s: "" })}\n\n`);
  const beat = setInterval(() => res.write(": \n\n"), 20_000);
  // Сессия жабылса не бұғатталса, байланыс мәңгі ашық қалмауы керек: бет өзі қайта қосылады.
  const end = setTimeout(() => res.end(), 15 * 60_000);
  res.on("close", () => { clearInterval(beat); clearTimeout(end); set.delete(res); if (!set.size) open.delete(userId); });
}

let client: pg.Client | undefined, closed = false;
export async function startLive(): Promise<void> {
  if (closed) return;
  const c = new pg.Client({ connectionString: config.databaseUrl, keepAlive: true });
  let down = false;
  const again = () => { if (down) return; down = true; c.end().catch(() => {}); if (!closed) setTimeout(() => void startLive(), 3000).unref(); };
  c.on("error", again); c.on("end", again);
  c.on("notification", (m) => send(m.payload ?? ""));
  try { await c.connect(); await c.query("listen live"); client = c;
    // Байланыс болмаған кезде хабар жоғалуы мүмкін: ашық беттің бәрі бір рет жаңарады.
    since0 = Date.now(); changed.clear(); for (const u of open.keys()) send(`${u}::`); } catch (e) { console.error("Live байланысы", (e as Error).message); again(); }
}
/** Сервер тоқтарда ашық арналар жабылады, әйтпесе жаңарту соларды күтіп тұрып қалады. */
export async function stopLive(): Promise<void> {
  closed = true;
  for (const set of open.values()) for (const r of set) r.end();
  await client?.end().catch(() => {});
}
