/** WhatsApp чаты: клиенттің хабарын қабылдау, админнің жауабы, файлдар, оқылғаны. */
import { timingSafeEqual } from "node:crypto";
import { config } from "./config.js";
import { audit, one, q } from "./db.js";
import { token, UserError } from "./util.js";
import { tryCode } from "./verify.js";
import { ApiError, call, human, type Keys, syncTemplates, tellAdmins, waKeys, waRules } from "./waba.js";

const log = (e: unknown) => console.error("WhatsApp:", (e as Error).message);
const MB = 1024 * 1024;
export const FILE_MAX = 16 * MB;
/** WhatsApp қабылдайтын түрлер. Түрі атауынан алынады, браузер айтқанына сенбейміз. */
const TYPES: Record<string, [string, "image" | "video" | "audio" | "file"]> = {
  jpg: ["image/jpeg", "image"], jpeg: ["image/jpeg", "image"], png: ["image/png", "image"], mp4: ["video/mp4", "video"], "3gp": ["video/3gpp", "video"],
  mp3: ["audio/mpeg", "audio"], ogg: ["audio/ogg", "audio"], m4a: ["audio/mp4", "audio"], aac: ["audio/aac", "audio"], amr: ["audio/amr", "audio"],
  pdf: ["application/pdf", "file"], txt: ["text/plain", "file"], doc: ["application/msword", "file"], docx: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", "file"],
  xls: ["application/vnd.ms-excel", "file"], xlsx: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "file"], ppt: ["application/vnd.ms-powerpoint", "file"], pptx: ["application/vnd.openxmlformats-officedocument.presentationml.presentation", "file"],
};
export const ACCEPT = Object.keys(TYPES).map((x) => `.${x}`).join(",");
/** Бетте бірден ашылатын түрлер. Қалғаны тек жүктеледі: бөтен файл біздің доменде орындалмауы керек. */
export const INLINE = /^(image\/(jpeg|png|webp|gif)|video\/(mp4|3gpp)|audio\/(mpeg|ogg|mp4|aac|amr))$/;
const phoneOf = (v: string) => { const p = v.replace(/\D/g, ""); if (!/^\d{10,15}$/.test(p)) throw new UserError("Неверный номер"); return p; };

/* ---------- Gupshup-тан келетін оқиғалар ---------- */
const RANK: Record<string, number> = { sent: 1, delivered: 2, read: 3 };
const STOP = /^\s*(стоп|stop|тоқта|тоқтат|отписаться|unsubscribe)\s*[.!]?\s*$/i, START = /^\s*(старт|start|баста)\s*[.!]?\s*$/i;
const mark = async (ids: string[], status: string, error: string) => {
  if (status !== "failed" && !RANK[status]) return;
  const lower = Object.keys(RANK).filter((s) => status === "failed" || RANK[s]! < RANK[status]!), why = status === "failed" ? error.trim().slice(0, 300) || "Не доставлено" : "";
  if (status === "failed") for (const r of await q<{ user_id: string }>("update wa_codes set error = $2 where mid = any($1) and used_at is null returning user_id", [ids, why])) await q("select pg_notify('live', $1)", [`${r.user_id}::`]);
  await q("update wa_messages set status = $2, error = $4, updated_at = now() where wamid = any($1) and status = any($3)", [ids, status, lower, why]);
  if ((await q("update wa_log set status = $2, error = $4 where mid = any($1) and dir = 'out' and status = any($3) returning id", [ids, status, lower, why])).length) await tellAdmins();
};
interface In { id: string; from: string; name: string; kind: string; body: string; url?: string; type?: string; fileName?: string; quote?: string[] }
async function inbound(k: Keys, m: In): Promise<void> {
  const from = m.from.replace(/\D/g, "").slice(0, 15), text = m.body.slice(0, 4096);
  if (!m.id || !from) return;
  const quote = m.quote?.length ? (await one<{ id: string }>("select id from wa_log where mid = any($1) and phone = $2", [m.quote, from]))?.id ?? null : null;
  // Бір хабар қайталанып келуі мүмкін.
  const row = await one<{ id: string }>("insert into wa_log (phone, dir, kind, body, mid, quote) values ($1, 'in', $2, $3, $4, $5) on conflict (mid) do nothing returning id", [from, m.kind, text, m.id, quote]);
  if (!row) return;
  // Растау хабарына сервер өзі жауап береді, сондықтан ол админге «оқылмаған» болып шықпайды.
  const proof = m.kind === "text" ? await tryCode(from, text) : null, fresh = proof ? 0 : 1;
  await q("insert into wa_chats (phone, name, last_in, unread) values ($1, $2, now(), $3) on conflict (phone) do update set last_in = now(), last_at = now(), unread = wa_chats.unread + $3, name = case when $2 = '' then wa_chats.name else $2 end", [from, m.name.slice(0, 80), fresh]);
  const u = await one<{ id: string }>("select id from users where phone = $1 order by id desc limit 1", [from]);
  if (u && !proof) await audit(u.id, "написал в WhatsApp", text.slice(0, 200) || KIND[m.kind] || "файл");
  const stop = m.kind === "text" && STOP.test(text), start = m.kind === "text" && START.test(text);
  if (stop) { await q("insert into wa_stops (phone) values ($1) on conflict do nothing", [from]); await q("update wa_messages set status = 'failed', error = 'Клиент отписался' where phone = $1 and status = 'queued'", [from]); }
  if (start) await q("delete from wa_stops where phone = $1", [from]);
  await tellAdmins();
  if (m.url) void grab(k, row.id, m.url, m.type ?? "", m.fileName ?? "").catch(log);
  if (proof) {
    const link = proof.video && `${config.origin}/assets/${proof.video}`;
    return void say(k, from, { kind: "auto", body: `${link ? "[Видеоинструкция]\n" : ""}${proof.text}`, payload: link ? { type: "video", url: link, caption: proof.text } : { type: "text", text: proof.text }, by: null }).catch(log);
  }
  const r = waRules();
  let answer = stop ? "Хорошо, больше не будем писать. Чтобы вернуть сообщения, напишите «Старт»." : start ? "Готово, сообщения снова включены." : "";
  // Автожауап 12 сағатта бір рет және админ сөйлесіп жатқанда кірмейді.
  if (!answer && r.auto && (await one("update wa_chats c set auto_at = now() where phone = $1 and (auto_at is null or auto_at < now() - interval '12 hours') and not exists (select 1 from wa_log l where l.phone = c.phone and l.by_id is not null and l.at > now() - interval '12 hours') returning 1", [from]))) answer = r.autoText;
  if (answer) void say(k, from, { kind: "auto", body: answer, payload: { type: "text", text: answer }, by: null }).catch(log);
}
/** Клиент жіберген файл: Gupshup сілтемесі уақытша, сондықтан өзімізге көшіреміз. */
async function grab(k: Keys, id: string, link: string, type: string, name: string): Promise<void> {
  const u = URL.canParse(link) ? new URL(link) : null, api = new URL(config.waApi);
  if (!u || !((u.protocol === "https:" && /(^|\.)gupshup\.io$/.test(u.hostname)) || u.origin === api.origin)) return;
  let r = await fetch(u, { signal: AbortSignal.timeout(60_000) });
  if (r.status === 401 || r.status === 403) r = await fetch(u, { headers: { authorization: `Bearer ${k.token}` }, signal: AbortSignal.timeout(60_000) });
  if (!r.ok || !r.body) throw new Error(`файл не скачался: ${r.status}`);
  const parts: Uint8Array[] = []; let size = 0;
  for await (const c of r.body as unknown as AsyncIterable<Uint8Array>) { size += c.length; if (size > FILE_MAX) throw new Error("файл больше 16 МБ"); parts.push(c); }
  const mime = (type || r.headers.get("content-type") || "").split(";")[0]!.trim().toLowerCase();
  const file = await store(name.replace(/[^\p{L}\p{N}._ ()-]/gu, "_").slice(0, 120) || `file.${Object.keys(TYPES).find((x) => TYPES[x]![0] === mime) ?? "bin"}`, /^[\w.+-]+\/[\w.+-]+$/.test(mime) ? mime : "application/octet-stream", Buffer.concat(parts), false);
  await q("update wa_log set file = $2 where id = $1", [id, file]); await tellAdmins();
}
const store = async (name: string, type: string, data: Buffer, shared: boolean) => { const id = token(24); await q("insert into wa_files (id, name, type, data, shared) values ($1,$2,$3,$4,$5)", [id, name, type, data, shared]); return id; };
/** Біз жіберген файлды WhatsApp өзі жүктеп алады, сондықтан ол құпия сілтемемен ашық. Клиенттікі тек админге. */
export const fileOf = (id: string, isAdmin: boolean) => one<{ name: string; type: string; data: Buffer }>("select name, type, data from wa_files where id = $1 and (shared or $2)", [id, isAdmin]);

const str = (x: unknown) => (typeof x === "string" ? x : "");
/** Gupshup екі пішімнің бірін жібереді: өзінікі (v2) немесе Meta-нікі (v3). Қол қоймайды, сондықтан адрестің өзі құпия. */
export async function hookWaba(key: string, body: Buffer): Promise<number> {
  const k = waKeys(); if (!k) return 404;
  const want = Buffer.from(k.hook), got = Buffer.from(key);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return 404;
  let d: any; try { d = JSON.parse(body.toString()); } catch { return 400; }
  const p = d?.payload ?? {}, x = p.payload ?? {};
  if (d?.type === "message-event") await mark([str(p.gsId), str(p.id)].filter(Boolean), str(p.type), `${x.code ?? ""} ${x.reason ?? ""}`);
  else if (d?.type === "message") {
    const t = str(p.type), kind = t === "button_reply" || t === "quick_reply" || t === "list_reply" ? "text" : Object.hasOwn(KIND, t) ? t : "other";
    const place = t === "location" ? `https://www.google.com/maps?q=${Number(x.latitude)},${Number(x.longitude)}` : "";
    await inbound(k, { id: str(p.id), from: str(p.source), name: str(p.sender?.name), kind, body: str(x.text) || str(x.title) || str(x.caption) || place || str(x.emoji) || (kind === "text" ? "[пустое сообщение]" : ""), url: str(x.url), type: str(x.contentType), fileName: str(x.name), quote: [str(p.context?.gsId), str(p.context?.id)].filter(Boolean) });
  } else if (d?.type === "template-event") void syncTemplates().catch(log);
  for (const v of (Array.isArray(d?.entry) ? d.entry : []).flatMap((e: any) => e.changes ?? []).map((c: any) => c.value ?? {})) {
    for (const s of v.statuses ?? []) await mark([str(s.gs_id), str(s.id)].filter(Boolean), str(s.status), `${s.errors?.[0]?.code ?? ""} ${s.errors?.[0]?.error_data?.details ?? s.errors?.[0]?.title ?? ""}`);
    for (const m of v.messages ?? []) {
      const body = str(m.text?.body) || str(m.button?.text) || str(m[m.type]?.caption);
      await inbound(k, { id: str(m.id), from: str(m.from), name: str(v.contacts?.[0]?.profile?.name), kind: m.type === "text" || m.type === "button" ? "text" : Object.hasOwn(KIND, str(m.type)) ? str(m.type) : "other", body, quote: [str(m.context?.gs_id), str(m.context?.id)].filter(Boolean) });
    }
  }
  return 200;
}

/* ---------- Админнің жауабы ---------- */
interface Out { kind: string; body: string; payload: Record<string, unknown>; by: string | null; file?: string; quote?: string | null }
async function say(k: Keys, phone: string, m: Out): Promise<void> {
  const row = (await one<{ id: string }>("insert into wa_log (phone, dir, kind, body, file, quote, status, by_id) values ($1, 'out', $2, $3, $4, $5, 'sending', $6) returning id", [phone, m.kind, m.body, m.file ?? null, m.quote ?? null, m.by]))!;
  await q("update wa_chats set last_at = now() where phone = $1", [phone]);
  try {
    const d = await call(k, "/wa/api/v1/msg", { channel: "whatsapp", source: k.source, "src.name": k.app, destination: phone, message: JSON.stringify(m.payload) });
    await q("update wa_log set status = 'sent', mid = $2 where id = $1", [row.id, d.messageId ? String(d.messageId) : null]);
  } catch (e) {
    const why = e instanceof ApiError ? human(e) : "Gupshup не ответил. Сообщение могло уйти, проверьте перед повтором";
    await q("update wa_log set status = 'failed', error = $2 where id = $1", [row.id, why]);
    throw new UserError(`Не отправилось: ${why}`);
  } finally { await tellAdmins(); }
}
/** WhatsApp еркін хабарға клиенттің соңғы хабарынан кейін 24 сағат қана рұқсат береді. */
const open24 = async (phone: string) => {
  const k = waKeys(); if (!k) throw new UserError("Сначала подключите Gupshup");
  if (!(await one("select 1 from wa_chats where phone = $1 and last_in > now() - interval '24 hours'", [phone]))) throw new UserError("Прошло больше 24 часов с последнего сообщения клиента. Отправьте шаблон: когда клиент ответит, можно будет писать свободно");
  return k;
};
const quoted = async (phone: string, id: string) => (/^\d{1,18}$/.test(id) ? await one<{ id: string; mid: string }>("select id, mid from wa_log where id = $1 and phone = $2 and mid is not null", [id, phone]) : undefined);
const seen = (phone: string) => q("update wa_chats set unread = 0 where phone = $1 and unread > 0 returning phone", [phone]);
export async function reply(adminId: string, to: string, text: string, quote = ""): Promise<void> {
  const phone = phoneOf(to), body = text.replace(/\r\n/g, "\n").trim();
  if (!body) throw new UserError("Напишите сообщение");
  if (body.length > 4096) throw new UserError("Сообщение длиннее 4096 символов");
  const k = await open24(phone), x = await quoted(phone, quote);
  await seen(phone);
  await say(k, phone, { kind: "text", body, by: adminId, quote: x?.id ?? null, payload: { type: "text", text: body, previewUrl: /https?:\/\//.test(body), ...(x && { context: { msgId: x.mid } }) } });
}
export async function replyFile(adminId: string, to: string, name: string, data: Buffer, caption = ""): Promise<void> {
  const phone = phoneOf(to), ext = name.split(".").pop()!.toLowerCase(), t = Object.hasOwn(TYPES, ext) ? TYPES[ext] : undefined, clean = name.replace(/[^\p{L}\p{N}._ ()-]/gu, "_").slice(-120), text = caption.trim().slice(0, 1024);
  if (!t) throw new UserError("Такой файл WhatsApp не принимает. Подойдут фото JPG и PNG, видео MP4, аудио, PDF, Word, Excel, PowerPoint");
  if (!data.length) throw new UserError("Файл пустой");
  if (data.length > (t[1] === "image" ? 5 * MB : FILE_MAX)) throw new UserError(t[1] === "image" ? "Фото больше 5 МБ" : "Файл больше 16 МБ");
  const k = await open24(phone), id = await store(clean, t[0], data, true), url = `${config.origin}/waba/file/${id}`;
  await seen(phone);
  const payload = t[1] === "image" ? { type: "image", originalUrl: url, previewUrl: url, caption: text } : t[1] === "file" ? { type: "file", url, filename: clean, caption: text } : t[1] === "video" ? { type: "video", url, caption: text } : { type: "audio", url };
  await say(k, phone, { kind: t[1], body: t[1] === "audio" ? "" : text, file: id, by: adminId, payload });
}
export async function markRead(to: string): Promise<void> { if ((await seen(phoneOf(to))).length) await tellAdmins(); }
export async function markUnread(to: string): Promise<void> { await q("update wa_chats set unread = greatest(unread, 1) where phone = $1", [phoneOf(to)]); await tellAdmins(); }
export const unread = async () => (await one<{ n: number }>("select count(*)::int n from wa_chats where unread > 0"))!.n;

/* ---------- Беттің дерегі ---------- */
export const KIND: Record<string, string> = { text: "", template: "Шаблон", auto: "Автоответ", image: "Фото", video: "Видео", audio: "Голосовое", file: "Файл", sticker: "Стикер", location: "Место на карте", contact: "Контакт", contacts: "Контакт", reaction: "Реакция", document: "Файл", voice: "Голосовое", other: "Сообщение, которое нельзя показать здесь" };
export const VIEWS: Record<string, [string, string]> = { "": ["Все", "true"], unread: ["Непрочитанные", "c.unread > 0"], wait: ["Без ответа", "l.dir = 'in'"] };
export interface Row { phone: string; name: string; user_id: string | null; at: Date | null; unread: number; dir: string | null; kind: string | null; body: string | null; status: string | null }
export interface Msg { id: string; dir: "in" | "out"; kind: string; body: string; file: string | null; fname: string | null; ftype: string | null; status: string; error: string; at: Date; who: string | null; qdir: string | null; qkind: string | null; qbody: string | null; mid: string | null }
export interface Person { id: string; name: string; email: string; ok: boolean; sure: boolean; claude: Date | null; site: string | null }
export interface Thread { phone: string; name: string; person: Person | null; stopped: boolean; lastIn: Date | null; free: boolean; unread: number; msgs: Msg[]; more: boolean }
/** Іздегенде әлі сөйлеспеген клиенттер де шығады. Автожауап адамға берілген жауап емес: тізімде клиенттің өз сөзі көрінеді. */
export const chats = (view: string, search: string) => q<Row>(`select b.phone, coalesce(u.name, nullif(c.name, ''), '+' || b.phone) as name, u.id as user_id, c.last_at as at, coalesce(c.unread, 0) as unread, l.dir, l.kind, left(l.body, 140) as body, l.status
  from (select phone from wa_chats union select phone from users where $1 <> '' and not system and not is_admin) b left join wa_chats c on c.phone = b.phone
  left join lateral (select id, name, email from users where phone = b.phone and not system order by id desc limit 1) u on true
  left join lateral (select dir, kind, body, status from wa_log where phone = b.phone and kind <> 'auto' order by id desc limit 1) l on true
  where ${VIEWS[view]![1]} and ($1 = '' or strpos(lower(coalesce(u.name, '') || ' ' || coalesce(u.email, '') || ' ' || coalesce(c.name, '')), lower($1)) > 0 or ($2 <> '' and strpos(b.phone, $2) > 0)) order by c.last_at desc nulls last limit 80`, [search, search.replace(/\D/g, "")]);
export async function thread(to: string, size: number): Promise<Thread> {
  const phone = phoneOf(to);
  const [c, person, stop, rows] = await Promise.all([
    one<{ name: string; last_in: Date | null; unread: number }>("select name, last_in, unread from wa_chats where phone = $1", [phone]),
    one<Person>(`select u.id, u.name, u.email, u.wa_ok_at is not null as ok, u.phone_ok_at is not null as sure, (select min(created_at) from audit where user_id = u.id and action = 'Claude подключён') as claude,
      (select slug from projects where user_id = u.id and active_version_id is not null order by id desc limit 1) as site from users u where u.phone = $1 and not u.system order by u.id desc limit 1`, [phone]),
    one("select 1 from wa_stops where phone = $1", [phone]),
    q<Msg>(`select m.id, m.dir, m.kind, m.body, m.file, f.name as fname, f.type as ftype, m.status, m.error, m.at, m.mid, w.name as who, r.dir as qdir, r.kind as qkind, left(r.body, 120) as qbody
      from wa_log m left join wa_files f on f.id = m.file left join users w on w.id = m.by_id left join wa_log r on r.id = m.quote where m.phone = $1 order by m.id desc limit ${size + 1}`, [phone]),
  ]);
  if (!c && !person) throw new UserError("Такого диалога нет");
  return { phone, name: person?.name ?? (c?.name || `+${phone}`), person: person ?? null, stopped: !!stop, lastIn: c?.last_in ?? null, free: !!c?.last_in && Date.now() - c.last_in.getTime() < 86400_000, unread: c?.unread ?? 0, msgs: rows.slice(0, size).reverse(), more: rows.length > size };
}
