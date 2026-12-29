/** WhatsApp Business (Meta Cloud API): тіркелген адамға нұсқаулық. Кілттер енгізілмейінше бәрі өшірулі тұрады. */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { config } from "./config.js";
import { audit, one, q } from "./db.js";
import { open, seal } from "./secrets.js";
import { UserError } from "./util.js";

interface Keys { phoneId: string; token: string; secret: string; verify: string; template: string; lang: string; on: boolean; number: string }
export interface WabaView { phoneId: string; template: string; lang: string; on: boolean; number: string; verify: string; stats: { status: string; n: number }[]; errors: { at: Date; phone: string; error: string }[] }
export const VIDEO = "video/instruction-ru.mp4";
/** Біреу бөтен нөмірлермен жаппай тіркелсе де, шығын шектен аспайды. */
const DAY_MAX = 300;

let keys: Keys | null = null;
export async function loadWaba(): Promise<void> {
  const r = await one<{ value: string }>("select value from settings where key = 'waba'");
  try { keys = r ? (JSON.parse(open(r.value)) as Keys) : null; } catch { keys = null; console.error("WhatsApp кілттері ашылмады: SECRETS_KEY өзгерген болуы мүмкін"); }
}
export const wabaOn = () => !!keys?.on;
const store = async (k: Keys) => { await q("insert into settings (key, value) values ('waba', $1) on conflict (key) do update set value = excluded.value", [seal(JSON.stringify(k))]); keys = k; };

const call = async (path: string, token: string, body?: unknown) => {
  const r = await fetch(`${config.metaApi}/${path}`, { method: body ? "POST" : "GET", headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20_000) });
  return { status: r.status, ok: r.ok, data: (await r.json().catch(() => ({}))) as any };
};
const reason = (d: any) => `${d?.error?.code ?? ""} ${d?.error?.error_data?.details ?? d?.error?.message ?? "неизвестная ошибка"}`.trim().slice(0, 300);

export async function saveWaba(b: Record<string, string>): Promise<void> {
  if (!config.envEnabled) throw new UserError("На сервере нет SECRETS_KEY, ключи негде хранить");
  const v = (k: string) => (b[k] ?? "").trim();
  const k: Keys = { phoneId: v("phone_id"), token: v("token") || keys?.token || "", secret: v("secret") || keys?.secret || "", verify: keys?.verify ?? randomBytes(18).toString("base64url"), template: v("template"), lang: v("lang") || "ru", on: b.on === "1", number: "" };
  if (!/^\d{5,25}$/.test(k.phoneId)) throw new UserError("Phone number ID состоит только из цифр. Это не номер телефона");
  if (!/^[\w.|-]{20,1000}$/.test(k.token)) throw new UserError("Вставьте постоянный токен полностью");
  if (!/^[0-9a-f]{32}$/i.test(k.secret)) throw new UserError("App Secret состоит из 32 символов");
  if (!/^[a-z0-9_]{1,512}$/.test(k.template)) throw new UserError("Имя шаблона: латиница, цифры и нижнее подчёркивание");
  if (!/^[a-z]{2}(_[A-Z]{2})?$/.test(k.lang)) throw new UserError("Язык шаблона: например, ru или kk");
  const r = await call(`${k.phoneId}?fields=display_phone_number,verified_name`, k.token).catch(() => { throw new UserError("Meta не отвечает. Попробуйте через минуту"); });
  if (!r.ok) throw new UserError(`Meta не приняла ключи: ${reason(r.data)}`);
  k.number = `${r.data.display_phone_number ?? ""} ${r.data.verified_name ?? ""}`.trim();
  await store(k);
}
export async function dropWaba(): Promise<void> { await q("delete from settings where key = 'waba'"); keys = null; }

/** Бір нөмірге нұсқаулық бір-ақ рет барады, аккаунты нешеу болса да. */
export async function welcome(userId: string, phone: string): Promise<void> {
  if (!wabaOn()) return;
  const r = await one<{ id: string }>("insert into wa_messages (user_id, kind, phone) select $1, 'welcome', $2 where not exists (select 1 from wa_stops where phone = $2) on conflict (phone, kind) do nothing returning id", [userId, phone]);
  if (r) void flushWaba().catch((e) => console.error("WhatsApp:", e.message));
}
/** Админ өз нөміріне жібереді: шығын мен үлгіні тексеру үшін. */
export async function testWaba(user: { id: string; name: string; phone: string }): Promise<void> {
  if (!keys) throw new UserError("Сначала сохраните ключи");
  const r = await call(`${keys.phoneId}/messages`, keys.token, message(keys, user.phone, user.name)).catch(() => { throw new UserError("Meta не отвечает. Попробуйте через минуту"); });
  if (!r.ok) throw new UserError(`Не отправилось: ${reason(r.data)}`);
}
const message = (k: Keys, to: string, name: string) => ({
  messaging_product: "whatsapp", recipient_type: "individual", to, type: "template",
  template: { name: k.template, language: { code: k.lang }, components: [
    { type: "header", parameters: [{ type: "video", video: { link: `${config.origin}/assets/${VIDEO}` } }] },
    { type: "body", parameters: [{ type: "text", text: name.replace(/\s+/g, " ").trim().slice(0, 60) || "друг" }] },
  ] },
});

let busy = false;
export async function flushWaba(): Promise<void> {
  if (busy || !wabaOn()) return;
  busy = true;
  try {
    for (;;) {
      const k = keys; if (!k?.on) return;
      const m = await one<{ id: string; user_id: string; phone: string; name: string; tries: number }>(
        `update wa_messages m set status = 'sending', tries = tries + 1, updated_at = now() from users u where u.id = m.user_id and m.id =
           (select id from wa_messages where status = 'queued' and send_at <= now() and (select count(*) from wa_messages where wamid is not null and created_at > now() - interval '1 day') < ${DAY_MAX} order by id limit 1 for update skip locked)
         returning m.id, m.user_id, m.phone, m.tries, u.name`);
      if (!m) return;
      const done = (status: string, error = "", wamid: string | null = null) => q("update wa_messages set status = $2, error = $3, wamid = $4, updated_at = now() where id = $1", [m.id, status, error, wamid]);
      try {
        const r = await call(`${k.phoneId}/messages`, k.token, message(k, m.phone, m.name));
        if (r.ok && r.data.messages?.[0]?.id) { await done("sent", "", r.data.messages[0].id); await audit(m.user_id, "инструкция отправлена в WhatsApp"); }
        else if ((r.status === 429 || r.status >= 500) && m.tries < 5) await q("update wa_messages set status = 'queued', error = $2, send_at = now() + make_interval(mins => $3), updated_at = now() where id = $1", [m.id, reason(r.data), 2 ** m.tries]);
        else await done("failed", reason(r.data));
      } catch { await done("failed", "Meta не ответила. Повторно не отправляем, чтобы не прислать дважды"); }
    }
  } finally { busy = false; }
}

export const verifyHook = (query: Record<string, unknown>): string | null => (keys && query["hub.mode"] === "subscribe" && query["hub.verify_token"] === keys.verify ? String(query["hub.challenge"] ?? "") : null);
const RANK: Record<string, number> = { sent: 1, delivered: 2, read: 3 };
const STOP = /^\s*(стоп|stop|тоқта|отписаться|unsubscribe)\s*[.!]?\s*$/i;
/** Нөмір API-де тұрғанда оған жазылған хабар телефонға келмейді, сондықтан адамды тірі нөмірге бағыттаймыз. */
export async function hookWaba(signature: string, body: Buffer): Promise<number> {
  const k = keys; if (!k) return 404;
  const want = Buffer.from("sha256=" + createHmac("sha256", k.secret).update(body).digest("hex")), got = Buffer.from(signature);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return 401;
  let d: any; try { d = JSON.parse(body.toString()); } catch { return 400; }
  for (const c of (d.entry ?? []).flatMap((e: any) => e.changes ?? [])) {
    if (c.value?.metadata?.phone_number_id !== k.phoneId) continue;
    for (const x of c.value.statuses ?? []) {
      if (x.status === "failed") await q("update wa_messages set status = 'failed', error = $2, updated_at = now() where wamid = $1", [String(x.id), `${x.errors?.[0]?.code ?? ""} ${x.errors?.[0]?.error_data?.details ?? x.errors?.[0]?.title ?? ""}`.trim().slice(0, 300)]);
      else if (RANK[x.status]) await q("update wa_messages set status = $2, updated_at = now() where wamid = $1 and status = any($3)", [String(x.id), x.status, Object.keys(RANK).filter((s) => RANK[s]! < RANK[x.status]!)]);
    }
    for (const x of c.value.messages ?? []) {
      const from = String(x.from ?? "").replace(/\D/g, "").slice(0, 15), text = String(x.text?.body ?? x.button?.text ?? `[${x.type ?? "сообщение"}]`).slice(0, 400);
      // Meta бір хабарды қайталап жіберуі мүмкін.
      if (!from || !(await one("insert into wa_inbox (wamid, phone, body) values ($1,$2,$3) on conflict do nothing returning wamid", [String(x.id), from, text]))) continue;
      const u = await one<{ id: string }>("select id from users where phone = $1 order by id desc limit 1", [from]);
      if (u) await audit(u.id, "написал в WhatsApp", text);
      const stop = STOP.test(text);
      if (stop) { await q("insert into wa_stops (phone) values ($1) on conflict do nothing", [from]); await q("update wa_messages set status = 'failed', error = 'Клиент отписался' where phone = $1 and status = 'queued'", [from]); }
      const recent = await one("select 1 from wa_inbox where phone = $1 and answered and at > now() - interval '12 hours'", [from]);
      if (!stop && (recent || !config.whatsapp)) continue;
      const answer = stop ? "Хорошо, больше не будем писать." : `Спасибо за сообщение! С этого номера приходят только инструкции. Напишите нам сюда, поможем подключиться: https://wa.me/${config.whatsapp}`;
      const r = await call(`${k.phoneId}/messages`, k.token, { messaging_product: "whatsapp", to: from, type: "text", text: { body: answer } }).catch(() => null);
      if (r?.ok) await q("update wa_inbox set answered = true where wamid = $1", [String(x.id)]);
    }
  }
  return 200;
}
export async function wabaView(): Promise<WabaView | null> {
  if (!keys) return null;
  const { phoneId, template, lang, on, number, verify } = keys;
  return { phoneId, template, lang, on, number, verify,
    stats: (await q<{ status: string; n: number }>("select status, count(*)::int as n from wa_messages where created_at > now() - interval '30 days' group by 1")),
    errors: (await q<{ at: Date; phone: string; error: string }>("select updated_at as at, phone, error from wa_messages where error <> '' and status in ('failed','queued') order by updated_at desc limit 5")) };
}
