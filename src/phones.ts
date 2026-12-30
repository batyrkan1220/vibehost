/** Телефон нөмірі: IP бойынша ел, теру үлгісі, тексеру. Бір кесте серверге де, браузерге де қызмет етеді. */
import ip3country from "ip3country";
import { UserError } from "./util.js";

/** Ел, коды, кодтан кейінгі цифрлардың орналасуы. Код WhatsApp-пен тек осы елдерге жіберіледі: қымбат бағыттарға ақша кетпейді. */
const MASKS: [string, string, string][] = [
  ["KZ", "7", "### ### ## ##"], ["RU", "7", "### ### ## ##"], ["UZ", "998", "## ### ## ##"], ["KG", "996", "### ### ###"], ["TJ", "992", "## ### ####"], ["TM", "993", "## ### ###"], ["AZ", "994", "## ### ## ##"],
  ["AM", "374", "## ### ###"], ["GE", "995", "### ### ###"], ["BY", "375", "## ### ## ##"], ["UA", "380", "## ### ## ##"], ["MD", "373", "#### ####"], ["MN", "976", "#### ####"], ["TR", "90", "### ### ## ##"],
];
const EXAMPLE: Record<string, string> = { KZ: "701 123 45 67", RU: "912 345 67 89", UZ: "90 123 45 67", KG: "700 123 456", TJ: "91 123 4567", TM: "65 123 456", AZ: "50 123 45 67", AM: "91 123 456", GE: "555 123 456", BY: "29 123 45 67", UA: "50 123 45 67", MD: "6912 3456", MN: "8812 3456", TR: "501 234 56 78" };
/** Браузерге: [код, үлгі], ұзын кодтар алдымен. */
export const MASK_JSON = JSON.stringify([...new Map(MASKS.map(([, d, m]) => [d, m]))].sort((a, b) => b[0].length - a[0].length));
const size = (m: string) => m.replace(/ /g, "").length;
const maskOf = (d: string) => MASKS.filter(([, c]) => d.startsWith(c)).sort((a, b) => b[1].length - a[1].length)[0];

ip3country.init();
/** Анықталмаса (IPv6, жергілікті желі), Қазақстан. */
export function countryOf(ip = ""): string {
  const v4 = ip.replace(/^::ffff:/i, "");
  let c: string | null = null;
  try { c = /^\d{1,3}(\.\d{1,3}){3}$/.test(v4) ? ip3country.lookupStr(v4) : null; } catch { /* бұзық адрес */ }
  return MASKS.some(([x]) => x === c) ? c! : "KZ";
}
export const dialOf = (country: string) => MASKS.find(([c]) => c === country)![1];
export const exampleOf = (country: string) => `+${dialOf(country)} ${EXAMPLE[country]}`;
export const pretty = (d: string) => {
  const m = maskOf(d); if (!m || d.length !== m[1].length + size(m[2])) return `+${d}`;
  let i = m[1].length; return `+${m[1]} ${m[2].replace(/#/g, () => d[i++]!)}`;
};
/** Кодты ақылы жіберуге болатын нөмір. */
export const knownPhone = (d: string) => !!maskOf(d);
/** Адам нөмірді қалай жазса да, бір түрге келтіреді: 8701…, 701…, +7 8701…, бос орын, жақша. Қате болса, түсінікті айтады. */
export function normPhone(input: string): string {
  const plus = input.trim().startsWith("+");
  let d = input.replace(/\D/g, "").replace(/^00/, "");
  if (/^8[3-79]\d{9}$/.test(d)) d = "7" + d.slice(1);
  else if (!plus && /^[79]\d{9}$/.test(d)) d = "7" + d;
  else if (/^78[3-79]\d{9}$/.test(d)) d = "7" + d.slice(2);
  const m = maskOf(d), need = m ? m[1].length + size(m[2]) : 0;
  if (!d) throw new UserError("Укажите номер телефона");
  if (m && d.length !== need) throw new UserError(`Укажите номер полностью: ${d.length < need ? "не хватает цифр" : "цифр больше, чем нужно"}. Пример: ${exampleOf(m[0])}`);
  if (!/^[1-9]\d{9,14}$/.test(d) || (m?.[1] === "7" && !/^7[3-79]/.test(d))) throw new UserError(`Укажите номер вместе с кодом страны, например ${exampleOf("KZ")}`);
  return d;
}
