import { createHash, randomBytes } from "node:crypto";

export const sha256 = (s: string | Buffer) => createHash("sha256").update(s).digest("hex");
export const token = (bytes = 32) => randomBytes(bytes).toString("base64url");

/** Пайдаланушыға көрсетуге болатын, түсінікті қате. */
export class UserError extends Error {}

// Пішімдеуішті жасау пішімдеудің өзінен ондаған есе қымбат, сондықтан әрқайсысы бір рет жасалады.
const formats = new Map<string, Intl.DateTimeFormat>();
export function dateFmt(locale: string, o: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const k = locale + JSON.stringify(o);
  let f = formats.get(k);
  if (!f) formats.set(k, (f = new Intl.DateTimeFormat(locale, o)));
  return f;
}
export const fmtDate = (d: Date) =>
  dateFmt("ru-RU", { timeZone: "Asia/Almaty", day: "2-digit", month: "2-digit", year: "numeric" }).format(d);
export const fmtDateTime = (d: Date) =>
  dateFmt("ru-RU", { timeZone: "Asia/Almaty", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(d);
const day = (d: Date) => dateFmt("en-CA", { timeZone: "Asia/Almaty" }).format(d);
/** сегодня в 07:38, вчера в 21:10, 5 декабря в 12:00 */
export function fmtWhen(d: Date, now = new Date()): string {
  const time = dateFmt("ru-RU", { timeZone: "Asia/Almaty", hour: "2-digit", minute: "2-digit" }).format(d);
  if (day(d) === day(now)) return `сегодня в ${time}`;
  if (day(d) === day(new Date(now.getTime() - 86400_000))) return `вчера в ${time}`;
  const year = day(d).slice(0, 4) !== day(now).slice(0, 4);
  return `${dateFmt("ru-RU", { timeZone: "Asia/Almaty", day: "numeric", month: "long", ...(year && { year: "numeric" }) }).format(d)} в ${time}`;
}
/** только что, 5 мин назад, 4 ч назад, 3 дн назад, сосын күнімен */
export function fmtAgo(d: Date, now = new Date()): string {
  const m = Math.floor((now.getTime() - d.getTime()) / 60_000);
  return m < 1 ? "только что" : m < 60 ? `${m} мин назад` : m < 1440 ? `${Math.floor(m / 60)} ч назад` : m < 43_200 ? `${Math.floor(m / 1440)} дн назад` : fmtDate(d);
}
export const fmtSize = (n: number) =>
  n < 1024 ? `${n} Б` : n < 1024 * 1024 ? `${Math.round(n / 1024)} КБ` : n >= 1024 ** 4 ? `${(n / 1024 ** 4).toFixed(1).replace(/\.0$/, "").replace(".", ",")} ТБ` : n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1).replace(/\.0$/, "").replace(".", ",")} ГБ` : `${(n / 1024 / 1024).toFixed(1).replace(/\.0$/, "").replace(".", ",")} МБ`;
export const fmtKzt = (n: number) => `${String(n).replace(/\B(?=(\d{3})+$)/g, "\u00a0")}\u00a0₸`;

/** 1 день, 2 дня, 5 дней */
export function plural(n: number, one: string, few: string, many: string): string {
  const d = n % 10, h = n % 100;
  return `${n} ${d === 1 && h !== 11 ? one : d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many}`;
}
