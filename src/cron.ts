import { UserError } from "./util.js";

const RANGES = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 7]] as const;
const bad = () => new UserError('Расписание: пять полей «минута час день месяц день_недели», например "0 9 * * *" (каждый день в 9:00). Время Астаны, не чаще раза в 5 минут');

function field(src: string, [lo, hi]: readonly [number, number]): Set<number> {
  const out = new Set<number>();
  for (const part of src.split(",")) {
    const m = /^(\*|\d{1,2}(?:-\d{1,2})?)(?:\/(\d{1,2}))?$/.exec(part);
    if (!m) throw bad();
    const step = m[2] === undefined ? 1 : Number(m[2]);
    let [a, b] = m[1] === "*" ? [lo, hi] : (m[1]!.split("-").map(Number) as [number, number]);
    if (b === undefined) b = m[2] === undefined ? a : hi;
    if (step < 1 || a < lo || b > hi || a > b) throw bad();
    for (let i = a; i <= b; i += step) out.add(i);
  }
  return out;
}

export function parseCron(expr: string): (at: Date) => boolean {
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) throw bad();
  const [min, hour, dom, mon, dow] = parts.map((p, i) => field(p, RANGES[i]!)) as [Set<number>, Set<number>, Set<number>, Set<number>, Set<number>];
  if (dow.has(7)) dow.add(0);
  const m = [...min].sort((x, y) => x - y);
  if (m.length > 1 && m.some((v, i) => (i ? v - m[i - 1]! : v + 60 - m.at(-1)!) < 5)) throw bad();
  const anyDom = parts[2] === "*", anyDow = parts[4] === "*";
  return (at) => {
    const t = new Date(at.getTime() + 5 * 3600_000); // Қазақстан: UTC+5
    if (!min.has(t.getUTCMinutes()) || !hour.has(t.getUTCHours()) || !mon.has(t.getUTCMonth() + 1)) return false;
    const d = dom.has(t.getUTCDate()), w = dow.has(t.getUTCDay());
    return anyDom || anyDow ? d && w : d || w;
  };
}
