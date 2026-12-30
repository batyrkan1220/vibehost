/** Нөмірді растау: адам бізге WhatsApp-пен дайын хабар жібереді. Код теру жоқ, бөтен нөмірге ештеңе кетпейді. */
import { randomInt, timingSafeEqual } from "node:crypto";
import qrcode from "qrcode-generator";
import { config } from "./config.js";
import { audit, one, q } from "./db.js";
import { type Lang, sayIn } from "./say.js";
import type { User } from "./users.js";
import { knownPhone, normPhone } from "./phones.js";
import { sha256, UserError } from "./util.js";
import { codeTemplate, flushWaba, human, sendCode, waKeys, waRules } from "./waba.js";

/** Шатасатын әріптерсіз (0/O, 1/I): адам қолмен терсе де қателеспейді. */
const ABC = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", CODE = /(?:код|code)\S*\s*([A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4})(?![A-Z0-9])/i;
export const verifyOn = () => !!waKeys() && waRules().verify;
export interface Ask { code: string; link: string; qr: string }
/** Код бір тәулік жарайды: бет жаңарса да, екінші құрылғыда ашылса да сол қалпында тұрады. */
export async function askCode(u: User, l: Lang): Promise<Ask> {
  const fresh = () => Array.from({ length: 9 }, (_, i) => (i === 4 ? "-" : ABC[randomInt(ABC.length)])).join("");
  const r = (await one<{ wa_code: string }>("update users set wa_code = case when wa_code_at > now() - interval '12 hours' then wa_code else $2 end, wa_code_at = case when wa_code_at > now() - interval '12 hours' then wa_code_at else now() end where id = $1 returning wa_code", [u.id, fresh()]))!;
  const link = `https://wa.me/${waKeys()!.source}?text=${encodeURIComponent(`${sayIn(l)("Нөмірімді растаймын", "Подтверждаю номер")}. Код: ${r.wa_code}`)}`;
  const m = qrcode(0, "M"); m.addData(link); m.make();
  const n = m.getModuleCount(); let d = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (m.isDark(y, x)) d += `M${x + 2} ${y + 2}h1v1h-1z`;
  return { code: r.wa_code, link, qr: `0 0 ${n + 4} ${n + 4}|${d}` };
}
export interface Answer { text: string; video?: string }
/** Келген хабарда код болса ғана жауап қайтарады. Хабар қай нөмірден келсе, аккаунттың нөмірі сол болады. */
export async function tryCode(phone: string, text: string): Promise<Answer | null> {
  const code = CODE.exec(text)?.[1]?.toUpperCase();
  if (!code) return null;
  const t = sayIn(/растаймын/i.test(text) ? "kk" : "ru");
  const u = await one<{ id: string; email: string; phone: string }>("select id, email, phone from users where wa_code = $1 and wa_code_at > now() - interval '1 day' and not blocked", [code]);
  if (!u) return { text: t(`Бұл код ескірген. ${config.origin}/verify бетін қайта ашып, жаңасын жіберіңіз.`, `Этот код устарел. Откройте ${config.origin}/verify ещё раз и отправьте новый.`) };
  const taken = { text: t("Бұл нөмір басқа аккаунтта расталған. Сол аккаунтқа кіріңіз не басқа нөмірден жазыңыз.", "Этот номер уже подтверждён в другом аккаунте. Войдите в него или напишите с другого номера.") };
  try { if (!(await one("update users set phone = $2, phone_ok_at = now(), wa_code = null, wa_code_at = null where id = $1 and not exists (select 1 from users o where o.phone = $2 and o.phone_ok_at is not null and o.id <> $1) returning id", [u.id, phone]))) return taken; }
  catch (e) { if ((e as { code?: string }).code === "23505") return taken; throw e; }
  await audit(u.id, "номер подтверждён в WhatsApp", u.phone === phone ? "" : `был +${u.phone}`);
  await q("select pg_notify('live', $1)", [`${u.id}::`]);
  const linked = await one("select 1 from audit where user_id = $1 and action = 'Claude подключён'", [u.id]);
  const [name = "", host = ""] = u.email.split("@"), mail = `${name.slice(0, 2)}***@${host}`;
  const ok = t(`Нөмір расталды, рақмет! Аккаунт: ${mail}.`, `Номер подтверждён, спасибо! Аккаунт: ${mail}.`), help = t("Бірдеңе шықпай қалса, осы чатқа жазыңыз.", "Если что-то не получится, напишите сюда.");
  if (linked) return { text: `${ok}\n\n${help}` };
  // Нұсқаулық осы чатпен кетті: ақылы үлгіні екінші рет жібермейміз.
  await q("delete from wa_messages where user_id = $1 and kind = 'welcome' and status = 'queued'", [u.id]);
  return { text: `${ok}\n\n${t(`Енді ${config.brand}-ты Claude-қа қосыңыз, видеода қалай екені көрсетілген:`, `Осталось подключить ${config.brand} к Claude, в видео показано как:`)} ${config.origin}/connect\n\n${help}`, video: t("video/connect-kk.mp4", "video/instruction-ru.mp4") };
}

/* ---------- Кодпен растау ---------- */
const DAY_MAX = 300, TRIES = 5, WAIT = 60;
/** Код үлгісін Meta мақұлдамаса, адам хабарды өзі жібереді: беті бірдей, тұйық болмайды. */
export const byCode = (phone: string) => verifyOn() && waRules().way === "code" && !!codeTemplate() && knownPhone(phone);
/** ours: кінә адамның нөмірінде емес, бізде (баланс, Gupshup). */
export interface Sent { wait: number; failed: string; ours: boolean }
export async function sentCode(u: User): Promise<Sent | null> {
  const r = await one<{ age: number; mid: string | null; error: string }>("select extract(epoch from now() - at)::int as age, mid, error from wa_codes where user_id = $1 and phone = $2 and used_at is null and at > now() - interval '10 minutes' order by id desc limit 1", [u.id, u.phone]);
  return r ? { wait: Math.max(0, WAIT - r.age), failed: r.error, ours: !!r.error && (!r.mid || /balance|9999/i.test(r.error)) } : null;
}
export async function requestCode(u: User): Promise<void> {
  if (!byCode(u.phone)) throw new UserError("Сейчас код отправить нельзя. Подтвердите номер сообщением в WhatsApp");
  if (await one("select 1 from users where phone = $1 and phone_ok_at is not null and id <> $2", [u.phone, u.id])) throw new UserError("Этот номер уже подтверждён в другом аккаунте. Укажите другой");
  const n = (await one<{ last: boolean; mine: number; phone: number; all: number }>(`select coalesce(bool_or(user_id = $1 and at > now() - interval '${WAIT} seconds' and error = ''), false) as last, count(*) filter (where user_id = $1)::int as mine, count(*) filter (where phone = $2)::int as phone, count(*)::int as all from wa_codes where at > now() - interval '1 day'`, [u.id, u.phone]))!;
  if (n.last) throw new UserError("Код уже отправлен. Новый можно запросить через минуту");
  if (n.mine >= 6 || n.phone >= 6 || n.all >= DAY_MAX) throw new UserError("Слишком много запросов кода. Подтвердите номер сообщением в WhatsApp");
  const code = String(randomInt(1_000_000)).padStart(6, "0");
  const row = (await one<{ id: string }>("insert into wa_codes (user_id, phone, hash) values ($1, $2, $3) returning id", [u.id, u.phone, sha256(`${u.id}:${code}`)]))!;
  try { await q("update wa_codes set mid = $2 where id = $1", [row.id, await sendCode(u.phone, code)]); }
  catch (e) { await q("update wa_codes set error = $2 where id = $1", [row.id, human(e)]); console.error("OTP:", (e as Error).message); throw new UserError("Код не отправился. Попробуйте ещё раз или подтвердите номер сообщением в WhatsApp"); }
}
export async function checkCode(u: User, input: string): Promise<void> {
  const code = input.replace(/\D/g, "");
  if (code.length !== 6) throw new UserError("Введите 6 цифр из сообщения");
  // Әрекет алдымен саналады: қатар жіберілген сұраулармен шекті айналып өту мүмкін емес.
  const r = await one<{ id: string; hash: string }>(`update wa_codes set tries = tries + 1 where id = (select id from wa_codes where user_id = $1 and phone = $2 and used_at is null and at > now() - interval '10 minutes' order by id desc limit 1) and tries < ${TRIES} returning id, hash`, [u.id, u.phone]);
  if (!r) throw new UserError("Код больше не действует. Запросите новый");
  if (!timingSafeEqual(Buffer.from(r.hash), Buffer.from(sha256(`${u.id}:${code}`)))) throw new UserError("Неверный код. Проверьте цифры в последнем сообщении");
  await q("update wa_codes set used_at = now() where id = $1", [r.id]);
  try { if (!(await one("update users set phone_ok_at = now(), wa_code = null, wa_code_at = null where id = $1 and phone = $2 returning id", [u.id, u.phone]))) throw new UserError("Номер изменился. Запросите код ещё раз"); }
  catch (e) { if ((e as { code?: string }).code === "23505") throw new UserError("Этот номер уже подтверждён в другом аккаунте. Укажите другой"); throw e; }
  await audit(u.id, "номер подтверждён в WhatsApp", "кодом");
  await q("select pg_notify('live', $1)", [`${u.id}::`]);
  // Растады: нұсқаулықты енді күттірмейміз.
  await q("update wa_messages set send_at = now() where user_id = $1 and kind = 'welcome' and status = 'queued'", [u.id]);
  void flushWaba().catch((e) => console.error("WhatsApp:", (e as Error).message));
}
/** Нөмірін қате жазған адам бетті қайта толтырмай, осы жерде түзейді. */
export async function changePhone(u: User, input: string): Promise<string> {
  const phone = normPhone(input);
  if (u.phone_ok_at) throw new UserError("Номер уже подтверждён");
  if (await one("select 1 from users where phone = $1 and phone_ok_at is not null and id <> $2", [phone, u.id])) throw new UserError("Этот номер уже подтверждён в другом аккаунте. Укажите другой");
  if (phone !== u.phone) { await q("update users set phone = $2 where id = $1", [u.id, phone]); await q("update wa_messages set phone = $2 where user_id = $1 and kind = 'welcome' and status = 'queued' and not exists (select 1 from wa_messages where phone = $2 and kind = 'welcome')", [u.id, phone]); await audit(u.id, "номер изменён", `был +${u.phone}`); }
  return phone;
}
/** Админ қосса, алғашқы сайтты шығару үшін нөмір расталуы керек. Бұрын шығарғандарға кедергі жоқ. */
export const needsPhone = async (userId: string) => !!waKeys() && waRules().must && !!(await one("select 1 from users u where id = $1 and phone_ok_at is null and not is_admin and not system and not exists (select 1 from projects p where p.user_id = u.id and p.active_version_id is not null)", [userId]));
