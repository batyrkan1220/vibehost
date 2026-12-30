/** WhatsApp Business (Gupshup арқылы): нұсқаулық, еске салу, рассылка. Кілт енгізіліп, қосқыш басылмайынша ештеңе кетпейді. */
import { randomBytes } from "node:crypto";
import { config } from "./config.js";
import { audit, one, q } from "./db.js";
import { open, seal } from "./secrets.js";
import { UserError } from "./util.js";

/** hook: Gupshup хабарға қол қоймайды, сондықтан адрестің өзі құпия болады. */
export interface Keys { appId: string; app: string; source: string; secret: string; savedAt: number; hook: string; token: string; until: number }
export interface Template { id: string; name: string; category: string; status: string; lang: string; type: string; params: number; body: string }
export interface Rule { on: boolean; tpl: string; hours: number }
export interface Rules { on: boolean; from: number; to: number; day: number; gap: number; week: number; auto: boolean; autoText: string; verify: boolean; way: "code" | "chat"; must: boolean; list: Record<string, Rule> }
export const VIDEO = "video/instruction-ru.mp4";

/* ---------- Ережелер ---------- */
const CLAUDE = "select min(created_at) from audit where user_id = u.id and action = 'Claude подключён'";
const LIVE = "exists (select 1 from projects p where p.user_id = u.id and p.active_version_id is not null)";
/** Ереже кеш қосылса да, ескі клиенттерге жаппай кетпейді: тек соңғы үш күнде уақыты келгендер. */
const due = (from: string) => `(${from}) between now() - make_interval(hours => $1::int + 72) and now() - make_interval(hours => $1::int)`;
const DAY = (col: string) => `to_char(u.${col} at time zone 'Asia/Almaty', 'DD.MM.YYYY')`;
/** Клиенттің сайты: алдымен жарияланғаны, сосын соңғысы. */
const SITE = `(select 'https://' || p.slug || '.${config.sitesDomain}' from projects p where p.user_id = u.id order by (p.active_version_id is not null) desc, p.id desc limit 1)`;
const ANY = "exists (select 1 from projects p where p.user_id = u.id)";
/** vars: үлгідегі {{2}}, {{3}} орнына баратын SQL және мысалы. {{1}} әрқашан аты. now: адамның өз әрекетіне жауап, үзіліс шегі қолданылмайды. */
interface Kind { name: string; when: string; hours: number; max: number; where: string; key: string; vars: [string, string][]; now?: boolean; text: string; tpl: string; video?: boolean; link: [string, string] }
const hi = "Здравствуйте, {{1}}!", site = "https://primer.tapcloud.dev", date = "15.01.2027";
export const KINDS: Record<string, Kind> = {
  welcome: { name: "Инструкция после регистрации", when: "Сразу после регистрации, в любое время суток", hours: 0, max: 0, where: "", key: "'welcome'", vars: [], tpl: "tapcloud_instruction", video: true, link: ["Открыть инструкцию", "/connect"],
    text: `${hi} Ваш аккаунт на tapcloud.dev создан.\n\nОстался один шаг: подключите плагин ${config.brand} в Claude. В видео показано, как это сделать.\n\nЕсли что-то не получается, ответьте на это сообщение.` },
  no_claude: { name: "Не подключил Claude", when: "Прошло часов после регистрации", hours: 24, max: 168, where: `(${CLAUDE}) is null and not ${LIVE} and ${due("u.created_at")}`, key: "'no_claude'", vars: [], tpl: "tapcloud_no_claude", link: ["Подключить Claude", "/connect"],
    text: `${hi} Ваш аккаунт на tapcloud.dev готов, но Claude к нему ещё не подключён. Подключение занимает около минуты.\n\nЕсли нужна помощь, ответьте на это сообщение.` },
  no_site: { name: "Подключил Claude, но сайта нет", when: "Прошло часов после подключения Claude", hours: 48, max: 168, where: `not ${LIVE} and ${due(CLAUDE)}`, key: "'no_site'", vars: [], tpl: "tapcloud_no_site", link: ["Открыть кабинет", "/start"],
    text: `${hi} Claude подключён к вашему аккаунту на tapcloud.dev, но сайт ещё не опубликован.\n\nНапишите в Claude, какой сайт вам нужен, и попросите опубликовать его на ${config.brand}. Если что-то не получилось, ответьте на это сообщение.` },
  trial_end: { name: "Пробный период заканчивается", when: "Осталось часов до конца", hours: 48, max: 144, where: `u.plan = 'trial' and ${LIVE} and u.trial_ends_at between now() and now() + make_interval(hours => $1::int)`, key: "'trial_end'", vars: [[SITE, site], [DAY("trial_ends_at"), date]], tpl: "tapcloud_trial_end", link: ["Выбрать тариф", "/plan"],
    text: `${hi} Вы создали сайт на tapcloud.dev: {{2}}\n\nПробный период закончится {{3}}. После этой даты сайт перестанет открываться, все файлы сохранятся.\n\nЧтобы сайт продолжил работать, выберите тариф в кабинете.` },
  paid_end: { name: "Оплаченный тариф заканчивается", when: "Осталось часов до конца", hours: 72, max: 240, where: `u.plan <> 'trial' and ${ANY} and u.paid_until between now() and now() + make_interval(hours => $1::int)`, key: "'paid_end:' || u.paid_until::date", vars: [[SITE, site], [DAY("paid_until"), date]], tpl: "tapcloud_paid_end", link: ["Продлить тариф", "/plan"],
    text: `${hi} Ваш проект на tapcloud.dev: {{2}}\n\nОплаченный тариф закончится {{3}}. После этой даты проект остановится, все файлы сохранятся.\n\nЧтобы он продолжил работать, продлите тариф в кабинете.` },
  ended: { name: "Срок закончился, сайт остановлен", when: "Прошло часов после окончания", hours: 3, max: 168, where: `${ANY} and ${due("greatest(u.trial_ends_at, u.paid_until)")}`, key: "'ended:' || greatest(u.trial_ends_at, u.paid_until)::date", vars: [[SITE, site]], tpl: "tapcloud_stopped", link: ["Выбрать тариф", "/plan"],
    text: `${hi} Срок вашего тарифа на tapcloud.dev закончился, поэтому проект остановлен: {{2}}\n\nВсе файлы сохранены. После оплаты тарифа проект снова заработает по тому же адресу.` },
  paid_ok: { name: "Оплата получена", when: "Когда вы отметили оплату", hours: 0, max: 0, where: "u.paid_until > now() and exists (select 1 from payments y where y.user_id = u.id and y.plan <> 'extra' and y.created_at > now() - interval '1 day') and $1::int = 0", key: "'paid_ok:' || u.paid_until::date", vars: [[DAY("paid_until"), date]], now: true, tpl: "tapcloud_payment_received", link: ["Открыть кабинет", "/dashboard"],
    text: `${hi} Мы получили вашу оплату. Тариф на tapcloud.dev действует до {{2}}, все ваши проекты работают.\n\nСпасибо! Если появятся вопросы, ответьте на это сообщение.` },
};
export const GROUPS: Record<string, [string, string]> = {
  all: ["Все, кто согласился", "true"],
  no_claude: ["Не подключили Claude", `(${CLAUDE}) is null`],
  no_site: ["Нет опубликованного сайта", `not ${LIVE}`],
  trial: ["На пробном периоде", "u.plan = 'trial' and u.trial_ends_at > now()"],
  ended: ["Срок закончился", "greatest(u.trial_ends_at, u.paid_until) < now()"],
  paying: ["Платят", "u.plan <> 'trial' and u.paid_until > now()"],
};
/** Қазақстанға бір хабардың шамамен бағасы, доллар: Meta + Gupshup. Нақты баға Gupshup әмиянында. */
export const PRICE: Record<string, number> = { UTILITY: 0.019, AUTHENTICATION: 0.019, MARKETING: 0.0604 * 1.06 + 0.001 };
const RULES: Rules = { on: false, from: 10, to: 20, day: 200, gap: 24, week: 3, auto: true, autoText: "Здравствуйте! Спасибо за сообщение. Ответим вам здесь в ближайшее время.", verify: true, way: "code", must: false, list: Object.fromEntries(Object.entries(KINDS).map(([k, v]) => [k, { on: k === "welcome", tpl: "", hours: v.hours }])) };

/** Чаттағы дайын жауаптар. {имя} орнына клиенттің аты қойылады. */
const QUICK = ["Здравствуйте, {имя}! Чем могу помочь?", "Пришлите, пожалуйста, скриншот: посмотрим, что происходит.", `Инструкция по подключению Claude: ${config.origin}/connect`, "Готово, проверьте, пожалуйста.", "Рады помочь! Если появятся вопросы, пишите сюда."];
let keys: Keys | null = null, rules: Rules = RULES, templates: Template[] = [], quick: string[] = QUICK, checked: { at: number; error: string } = { at: 0, error: "" };
const put = (key: string, value: string) => q("insert into settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value", [key, value]);
const keep = async (k: Keys) => { await put("waba", seal(JSON.stringify(k))); keys = k; };
export async function loadWaba(): Promise<void> {
  const s = new Map((await q<{ key: string; value: string }>("select key, value from settings where key in ('waba', 'wa_rules', 'wa_templates', 'wa_quick')")).map((r) => [r.key, r.value]));
  const json = <T>(k: string, or: T): T => { try { return s.has(k) ? (JSON.parse(s.get(k)!) as T) : or; } catch { return or; } };
  try { keys = s.has("waba") ? (JSON.parse(open(s.get("waba")!)) as Keys) : null; if (keys && !keys.appId) keys = null; } catch { keys = null; console.error("WhatsApp кілттері ашылмады: SECRETS_KEY өзгерген болуы мүмкін"); }
  const r = json<Partial<Rules>>("wa_rules", {});
  rules = { ...RULES, ...r, list: { ...RULES.list, ...r.list } };
  templates = json<Template[]>("wa_templates", []); quick = json<string[]>("wa_quick", QUICK);
}
export const waKeys = () => keys;
export const waRules = () => rules;
export const quickReplies = () => quick;
export const allTemplates = () => templates;
export async function saveQuick(text: string): Promise<void> {
  quick = text.split("\n").map((x) => x.trim().slice(0, 500)).filter(Boolean).slice(0, 20);
  await put("wa_quick", JSON.stringify(quick));
}
export const wabaOn = () => !!keys && rules.on;
export const ready = (id: string) => templates.find((t) => t.id === id && t.status === "APPROVED");
/** Тіркелу бетіндегі белгі нұсқаулық шынымен кететін кезде ғана көрінеді. */
export const welcomeOn = () => wabaOn() && rules.list.welcome!.on && !!ready(rules.list.welcome!.tpl);

/* ---------- Gupshup ---------- */
export class ApiError extends Error { constructor(message: string, readonly status: number) { super(message); } }
const raw = async (path: string, headers: Record<string, string>, body?: Record<string, string>, method = body ? "POST" : "GET") => {
  const r = await fetch(config.waApi + path, { method, headers, body: body ? new URLSearchParams(body) : undefined, signal: AbortSignal.timeout(20_000) });
  const d = (await r.json().catch(() => ({}))) as any, m = d?.message;
  if (!r.ok || d?.status === "error") throw new ApiError(String(typeof m === "string" ? m : m ? JSON.stringify(m) : `код ${r.status}`).slice(0, 250), r.status);
  return d;
};
/** Токен 24 сағат жүреді әрі бір мезетте үшеуі ғана болады, сондықтан сақтап, бір-бірлеп жаңартамыз. */
let asking: Promise<string> | null = null;
const fresh = (k: Keys) => (asking ??= (async () => {
  const d = await raw(`/wa/app/${k.appId}/auth/app-token`, { "x-customer-secret": k.secret }, undefined, "POST");
  const t = typeof d.token === "string" ? d : d.token ?? d.data ?? {}, x = t.expiresAt ?? t.expiresOn, at = typeof x === "number" ? (x < 1e12 ? x * 1000 : x) : Date.parse(x ?? "");
  if (typeof t.token !== "string" || !t.token) throw new ApiError("Gupshup не выдал токен", 502);
  k.token = t.token; k.until = Math.min(at > Date.now() ? at : Infinity, Date.now() + 23 * 3600_000);
  if (keys === k) await keep(k);
  return k.token;
})().finally(() => { asking = null; }));
export async function call(k: Keys, path: string, body?: Record<string, string>): Promise<any> {
  const go = async (t: string) => raw(path, { authorization: `Bearer ${t}` }, body);
  try { return await go(k.token && k.until > Date.now() + 600_000 ? k.token : await fresh(k)); }
  catch (e) { if (!(e instanceof ApiError) || e.status !== 401) throw e; return go(await fresh(k)); }
}
export const human = (e: unknown) => (e instanceof ApiError ? e.message : "Gupshup не отвечает");
const varsIn = (body: string) => Math.max(0, ...[...body.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1])));
export async function syncTemplates(k = keys): Promise<void> {
  if (!k) return;
  try {
    const d = await call(k, `/wa/app/${k.appId}/template`);
    const list: Template[] = (d.templates ?? []).map((t: any) => ({ id: String(t.id), name: String(t.elementName ?? ""), category: String(t.category ?? "").toUpperCase(), status: String(t.status ?? "").toUpperCase(), lang: String(t.languageCode ?? ""), type: String(t.templateType ?? "TEXT").toUpperCase(), params: varsIn(String(t.data ?? "")), body: String(t.data ?? "").slice(0, 1200) }));
    if (keys && keys !== k) return;
    templates = list; checked = { at: Date.now(), error: "" };
    await put("wa_templates", JSON.stringify(list));
  } catch (e) { checked = { at: Date.now(), error: human(e) }; throw e; }
}
/** Үлгіні Gupshup айнымалы санымен қабылдайды: біреуі артық не кем болса, хабар кетпейді. */
const usable = (t: Template, vars: number) => (!["TEXT", "VIDEO"].includes(t.type) ? "поддерживаются шаблоны с текстом или видео" : t.params > vars + 1 ? `переменных в шаблоне ${t.params}, а здесь можно не больше ${vars + 1}` : "");
async function send(k: Keys, t: Template, to: string, name: string, more: string[]): Promise<{ mid: string; text: string }> {
  const vars = [name.replace(/\s+/g, " ").trim().slice(0, 60) || "друг", ...more].slice(0, t.params);
  const d = await call(k, "/wa/api/v1/template/msg", { channel: "whatsapp", source: k.source, "src.name": k.app, destination: to, template: JSON.stringify({ id: t.id, params: vars }),
    ...(t.type === "VIDEO" && { message: JSON.stringify({ type: "video", video: { link: `${config.origin}/assets/${VIDEO}` } }) }) });
  if (!d.messageId) throw new ApiError("Gupshup не вернул номер сообщения", 400);
  return { mid: String(d.messageId), text: t.body.replace(/\{\{(\d+)\}\}/g, (_, n) => vars[Number(n) - 1] ?? "") };
}
/** Растау коды. Мәтінін Meta өзі қояды, код екі рет беріледі: мәтінге және «Көшіру» батырмасына. */
export const codeTemplate = () => templates.filter((t) => t.category === "AUTHENTICATION" && t.status === "APPROVED").sort((a, b) => Number(b.lang === "ru") - Number(a.lang === "ru"))[0];
export const codeStatus = () => templates.filter((t) => t.category === "AUTHENTICATION").map((t) => t.status).sort((a, b) => Number(b === "APPROVED") - Number(a === "APPROVED"))[0] ?? "";
export async function sendCode(phone: string, code: string): Promise<string> {
  const k = keys, t = codeTemplate(); if (!k || !t) throw new ApiError("Нет одобренного шаблона для кода", 400);
  const d = await call(k, "/wa/api/v1/template/msg", { channel: "whatsapp", source: k.source, "src.name": k.app, destination: phone, template: JSON.stringify({ id: t.id, params: [code, code] }) });
  if (!d.messageId) throw new ApiError("Gupshup не вернул номер сообщения", 400);
  return String(d.messageId);
}
/** Жіберілген үлгі чатта да көрінеді: админ адамға не барғанын біледі. */
const keepSent = async (phone: string, x: { mid: string; text: string }, by: string | null = null) => {
  await q("insert into wa_log (phone, dir, kind, body, mid, status, by_id) values ($1, 'out', 'template', $2, $3, 'sent', $4) on conflict (mid) do nothing", [phone, x.text, x.mid, by]);
  await q("insert into wa_chats (phone) values ($1) on conflict (phone) do update set last_at = now()", [phone]);
  await tellAdmins();
};
/** Ашық тұрған админ беттері бірден жаңарады. */
export const tellAdmins = async () => { await q("select pg_notify('live', id || '::') from users where is_admin"); };

/* ---------- Баптау ---------- */
export async function saveWaba(b: Record<string, string>): Promise<void> {
  if (!config.envEnabled) throw new UserError("На сервере нет SECRETS_KEY, ключи негде хранить");
  const v = (n: string) => String(b[n] ?? "").trim(), secret = v("secret"), appId = v("app_id").toLowerCase();
  const k: Keys = { appId, app: v("app"), source: v("source").replace(/\D/g, ""), secret: secret || keys?.secret || "", savedAt: secret ? Date.now() : keys?.savedAt ?? Date.now(), hook: keys?.hook ?? randomBytes(24).toString("base64url"), ...(!secret && keys?.appId === appId ? { token: keys.token, until: keys.until } : { token: "", until: 0 }) };
  if (!/^[0-9a-f-]{36}$/.test(k.appId)) throw new UserError("App ID выглядит так: 947d28b8-459b-4dfe-9d4c-0ac8c6c245c9");
  if (!/^[\w .-]{2,60}$/.test(k.app)) throw new UserError("Укажите имя приложения точно как в Gupshup");
  if (!/^\d{10,15}$/.test(k.source)) throw new UserError("Укажите номер отправителя полностью, с кодом страны");
  if (!/^\S{8,500}$/.test(k.secret)) throw new UserError("Вставьте Customer Secret полностью");
  try { await call(k, `/wa/app/${k.appId}/template`); } catch (e) { throw new UserError(`Gupshup не принял данные: ${human(e)}`); }
  await keep(k);
  await syncTemplates();
}
export async function dropWaba(): Promise<void> { await q("delete from settings where key in ('waba', 'wa_templates')"); await q("update wa_messages set status = 'failed', error = 'Подключение удалено' where status = 'queued'"); keys = null; templates = []; }
export async function saveRules(b: Record<string, string>): Promise<void> {
  const n = (k: string, name: string, min: number, max: number) => { const x = Number(b[k]); if (!Number.isInteger(x) || x < min || x > max) throw new UserError(`${name}: от ${min} до ${max}`); return x; };
  const next: Rules = { on: b.on === "1", from: n("from", "Начало рассылки", 0, 23), to: n("to", "Конец рассылки", 1, 24), day: n("day", "Сообщений в сутки", 1, 100_000), gap: n("gap", "Пауза между сообщениями", 1, 720), week: n("week", "Сообщений за неделю", 1, 20), auto: b.auto === "1", autoText: String(b.auto_text ?? "").trim().slice(0, 1000), verify: rules.verify, way: rules.way, must: rules.must, list: {} };
  if (next.auto && !next.autoText) throw new UserError("Напишите текст автоответа");
  if (next.from >= next.to) throw new UserError("Начало рассылки должно быть раньше конца");
  for (const [id, k] of Object.entries(KINDS)) {
    const on = b[`on_${id}`] === "1", tpl = String(b[`tpl_${id}`] ?? ""), t = templates.find((x) => x.id === tpl);
    if (on && next.on) {
      if (!t) throw new UserError(`«${k.name}»: выберите шаблон`);
      const bad = !["APPROVED", "PENDING"].includes(t.status) ? "Meta не одобрила этот шаблон" : usable(t, k.vars.length);
      if (bad) throw new UserError(`«${k.name}»: ${bad}`);
    }
    next.list[id] = { on, tpl: t ? tpl : "", hours: k.max ? n(`h_${id}`, `«${k.name}», часы`, 1, k.max) : 0 };
  }
  if (next.on && !keys) throw new UserError("Сначала подключите Gupshup");
  await put("wa_rules", JSON.stringify(next));
  rules = next;
}

/** Растауды бөлек қосып-өшіреді, рассылка ережелеріне тимейді. */
export async function saveOtp(b: Record<string, string>): Promise<void> {
  const next: Rules = { ...rules, verify: b.verify === "1", way: b.way === "chat" ? "chat" : "code", must: b.verify === "1" && b.must === "1" };
  await put("wa_rules", JSON.stringify(next)); rules = next;
}

/* ---------- Кезек ---------- */
/** Кімге жазуға болады: өзі келісті, «Стоп» демеді, бұғатталмаған. Жиілік шегі нөмір бойынша. */
const MAY = `not u.system and not u.is_admin and not u.blocked and u.wa_ok_at is not null and not exists (select 1 from wa_stops s where s.phone = u.phone)`;
const freq = () => `not exists (select 1 from wa_messages m where m.phone = u.phone and m.status <> 'failed' and m.created_at > now() - interval '${rules.gap} hours')
  and (select count(*) from wa_messages m where m.phone = u.phone and m.status <> 'failed' and m.created_at > now() - interval '7 days') < ${rules.week}`;
const almaty = () => (new Date().getUTCHours() + 5) % 24;
const awake = () => { const h = almaty(); return h >= rules.from && h < rules.to; };
const log = (e: unknown) => console.error("WhatsApp:", (e as Error).message);

/** Нұсқаулық бір нөмірге бір-ақ рет барады. Нөмірді растау қосулы болса, 10 минут күтеміз: растаған адам оны чаттан тегінге жуық алады. */
export async function welcome(userId: string, phone: string): Promise<void> {
  await q("update users set wa_ok_at = now() where id = $1", [userId]);
  if (!welcomeOn()) return;
  const r = await one("insert into wa_messages (user_id, kind, phone, template, send_at) select $1, 'welcome', $2, $3, now() + make_interval(mins => $4) where not exists (select 1 from wa_stops where phone = $2) on conflict (phone, kind) do nothing returning id", [userId, phone, rules.list.welcome!.tpl, rules.verify ? 10 : 0]);
  if (r) void flushWaba().catch(log);
}
/** Кабинеттегі қосқыш. «Стоп» деп жазған нөмірді тек нөмір иесінің өзі «Старт» деп қайтара алады. */
export async function consent(userId: string, on: boolean): Promise<void> {
  await q(`update users set wa_ok_at = ${on ? "coalesce(wa_ok_at, now())" : "null"} where id = $1`, [userId]);
  if (!on) await q("update wa_messages set status = 'failed', error = 'Клиент отписался' where user_id = $1 and status = 'queued'", [userId]);
}
export const consentOf = (u: { id: string; phone: string }) => one<{ ok: boolean; stopped: boolean }>("select wa_ok_at is not null as ok, exists (select 1 from wa_stops where phone = $2) as stopped from users where id = $1", [u.id, u.phone]);
export const sender = () => keys?.source ?? "";

export async function applyRules(): Promise<void> {
  if (!wabaOn() || !awake()) return;
  for (const [id, k] of Object.entries(KINDS)) {
    const r = rules.list[id]!;
    if (!k.where || !r.on || !ready(r.tpl)) continue;
    // distinct on: бір нөмірмен екі аккаунт ашқан адамға бір хабар.
    await q(`insert into wa_messages (user_id, kind, phone, template, info) select distinct on (u.phone) u.id, ${k.key}, u.phone, $2, json_build_array(${k.vars.map(([x]) => x).join(", ")})::text
      from users u where ${MAY} and ${k.now ? "true" : freq()} and ${k.where} order by u.phone, u.id desc on conflict (phone, kind) do nothing`, [r.hours, r.tpl]);
  }
}
let busy = false;
export async function flushWaba(): Promise<void> {
  if (busy || !wabaOn()) return;
  busy = true;
  try {
    for (;;) {
      const k = keys; if (!k || !rules.on) return;
      // Тіркелгендердің нұсқаулығы күндіз-түні кетеді; рассылка тек күндіз және тәуліктік шектің 80%-ына дейін.
      const m = await one<{ id: string; user_id: string; kind: string; phone: string; name: string; tries: number; template: string; info: string }>(
        `update wa_messages m set status = 'sending', tries = tries + 1, updated_at = now() from users u where u.id = m.user_id and m.id =
           (select id from wa_messages where status = 'queued' and send_at <= now() and (select count(*) from wa_messages where wamid is not null and created_at > now() - interval '1 day') < (case when kind = 'welcome' then $1::int else $1::int * 0.8 end)
              and (kind = 'welcome' or $2) order by (kind <> 'welcome'), id limit 1 for update skip locked)
         returning m.id, m.user_id, m.kind, m.phone, m.tries, m.template, m.info, u.name`, [rules.day, awake()]);
      if (!m) return;
      const done = (status: string, error = "", wamid: string | null = null) => q("update wa_messages set status = $2, error = $3, wamid = $4, updated_at = now() where id = $1", [m.id, status, error, wamid]);
      const t = ready(m.template);
      if (!t) { await done("failed", "Шаблон удалён или не одобрен"); continue; }
      try {
        const x = await send(k, t, m.phone, m.name, m.info ? (JSON.parse(m.info) as string[]) : []);
        await done("sent", "", x.mid); await keepSent(m.phone, x).catch(log);
        await audit(m.user_id, "отправлено в WhatsApp", KINDS[m.kind.split(":")[0]!]?.name ?? t.name);
      } catch (e) {
        if (!(e instanceof ApiError)) await done("failed", "Gupshup не ответил. Повторно не отправляем, чтобы не прислать дважды");
        else if ((e.status === 429 || e.status >= 500 || e.status === 401) && m.tries < 5) {
          await q("update wa_messages set status = 'queued', error = $2, send_at = now() + make_interval(mins => $3), updated_at = now() where id = $1", [m.id, e.message, 2 ** m.tries]);
          if (e.status === 401) return;
        } else await done("failed", e.message);
      }
    }
  } finally { busy = false; }
}
let ticks = 0;
/** Минут сайын: ережелер, кезек; сағат сайын үлгілердің күйі. */
export async function tickWaba(): Promise<void> {
  if (!keys) return;
  if (ticks++ % 60 === 0) await syncTemplates().catch(log);
  // Сервер жіберу сәтінде қайта қосылса, хабар кеткен-кетпегені белгісіз: екі рет жібергеннен жібермеген дұрыс.
  await q("update wa_messages set status = 'failed', error = 'Отправка прервалась' where status = 'sending' and updated_at < now() - interval '5 minutes'");
  await applyRules(); await flushWaba();
}

/** Админ өз нөміріне жібереді: мәтін мен баға тура клиенттегідей. */
export async function testWaba(user: { name: string; phone: string }, tpl: string): Promise<void> {
  if (!keys) throw new UserError("Сначала подключите Gupshup");
  const t = ready(tpl); if (!t) throw new UserError("Выберите одобренный шаблон");
  const like = Object.entries(KINDS).find(([id, k]) => rules.list[id]!.tpl === tpl || k.tpl === t.name)?.[1], vars = like?.vars.map(([, x]) => x) ?? [];
  const bad = usable(t, vars.length); if (bad) throw new UserError(`Шаблон не подходит: ${bad}`);
  try { await keepSent(user.phone, await send(keys, t, user.phone, user.name, vars)); } catch (e) { throw new UserError(`Не отправилось: ${human(e)}`); }
}

/** Чаттан бір адамға үлгі. Айнымалылары осы клиенттің өз дерегімен толады. */
export async function sendTemplate(adminId: string, phone: string, tpl: string): Promise<void> {
  if (!keys) throw new UserError("Сначала подключите Gupshup");
  const t = ready(tpl); if (!t) throw new UserError("Выберите одобренный шаблон");
  const u = await one<{ id: string; name: string; ok: boolean }>("select id, name, wa_ok_at is not null as ok from users where phone = $1 and not system order by id desc limit 1", [phone]);
  const c = await one<{ name: string; last_in: Date | null }>("select name, last_in from wa_chats where phone = $1", [phone]);
  if (await one("select 1 from wa_stops where phone = $1", [phone])) throw new UserError("Клиент ответил «Стоп». Писать ему нельзя, пока он сам не напишет «Старт»");
  if (!u?.ok && !c?.last_in) throw new UserError("Клиент не соглашался на сообщения и сам не писал. За такие сообщения WhatsApp блокирует номер, напишите ему со своего телефона");
  const like = Object.values(KINDS).find((k) => k.tpl === t.name), bad = usable(t, like?.vars.length ?? 0); if (bad) throw new UserError(`Шаблон не подходит: ${bad}`);
  const r = u && like?.vars.length ? await one<{ v: (string | null)[] }>(`select json_build_array(${like.vars.map(([x]) => x).join(", ")}) as v from users u where u.id = $1`, [u.id]) : undefined, vars = r?.v ?? [];
  if (t.params > 1 && vars.slice(0, t.params - 1).filter(Boolean).length < t.params - 1) throw new UserError("Для этого шаблона не хватает данных: у клиента нет сайта или срока тарифа");
  let x; try { x = await send(keys, t, phone, u?.name ?? c?.name ?? "", vars as string[]); } catch (e) { throw new UserError(`Не отправилось: ${human(e)}`); }
  await keepSent(phone, x, adminId);
}

/* ---------- Қолмен рассылка ---------- */
const group = (id: string) => { const g = Object.hasOwn(GROUPS, id) ? GROUPS[id] : undefined; if (!g) throw new UserError("Выберите, кому отправить"); return g; };
const chosen = (id: string) => { const t = ready(id); if (!t) throw new UserError("Выберите одобренный шаблон"); const bad = usable(t, 0); if (bad) throw new UserError(`Шаблон не подходит: ${bad}`); return t; };
export interface Preview { group: string; tpl: Template; people: number; held: number; names: string[]; cost: number }
export async function preview(groupId: string, tpl: string): Promise<Preview> {
  const [, where] = group(groupId), t = chosen(tpl);
  const r = (await one<{ people: number; total: number }>(`select count(distinct u.phone) filter (where ${freq()})::int people, count(distinct u.phone)::int total from users u where ${MAY} and ${where}`))!;
  const names = await q<{ name: string }>(`select u.name from users u where ${MAY} and ${where} and ${freq()} order by u.id desc limit 5`);
  return { group: groupId, tpl: t, people: r.people, held: r.total - r.people, names: names.map((x) => x.name), cost: r.people * (PRICE[t.category] ?? PRICE.MARKETING!) };
}
export async function campaign(adminId: string, groupId: string, tpl: string): Promise<number> {
  if (!wabaOn()) throw new UserError("Сначала включите отправку в правилах");
  const [name, where] = group(groupId), t = chosen(tpl);
  // Батырма екі рет басылса, екінші сұрау бірінші кезекті көріп, ешкімді таппайды.
  if (launching) throw new UserError("Предыдущая рассылка ещё ставится в очередь");
  launching = true;
  try { return await launch(adminId, name, where, t); } finally { launching = false; }
}
let launching = false;
async function launch(adminId: string, name: string, where: string, t: Template): Promise<number> {
  const c = (await one<{ id: string }>("insert into wa_campaigns (template, title, target, created_by) values ($1,$2,$3,$4) returning id", [t.id, t.name, name, adminId]))!;
  const rows = await q(`insert into wa_messages (user_id, kind, phone, template) select distinct on (u.phone) u.id, 'camp:' || $1::bigint, u.phone, $2 from users u where ${MAY} and ${freq()} and ${where} order by u.phone, u.id desc on conflict (phone, kind) do nothing returning id`, [c.id, t.id]);
  if (!rows.length) { await q("delete from wa_campaigns where id = $1", [c.id]); throw new UserError("Отправлять некому: никто из этой группы сейчас не подходит под правила"); }
  void flushWaba().catch(log);
  return rows.length;
}
export const stopCampaign = (id: string) => q("update wa_messages set status = 'failed', error = 'Рассылка остановлена' where kind = 'camp:' || $1::bigint and status = 'queued' returning id", [id]);

/* ---------- Админ беті ---------- */
export interface CampRow { id: string; title: string; target: string; created_at: Date; total: number; queued: number; sent: number; read: number; failed: number }
export interface WabaView {
  keys: { appId: string; app: string; source: string; hook: string; secretDays: number } | null;
  rules: Rules; templates: Template[]; checked: { at: Date | null; error: string }; awake: boolean;
  kinds: Record<string, { total: number; read: number; failed: number }>; sum: { day: number; queued: number; month: number; ok: number; stopped: number; clients: number };
  camps: CampRow[]; errors: { at: Date; phone: string; error: string; name: string }[];
}
/** Customer Secret 90 күн жүреді. */
export const secretDays = () => (keys ? Math.max(0, 90 - Math.floor((Date.now() - keys.savedAt) / 86400_000)) : null);
export async function wabaView(): Promise<WabaView> {
  const [kinds, sum, camps, errors] = await Promise.all([
    q<{ kind: string; total: number; read: number; failed: number }>("select split_part(kind, ':', 1) kind, count(*)::int total, count(*) filter (where status = 'read')::int read, count(*) filter (where status = 'failed')::int failed from wa_messages where created_at > now() - interval '30 days' group by 1"),
    one<WabaView["sum"]>(`select (select count(*)::int from wa_messages where wamid is not null and created_at > now() - interval '1 day') as day, (select count(*)::int from wa_messages where status = 'queued') queued,
      (select count(*)::int from wa_messages where wamid is not null and created_at > now() - interval '30 days') as month, (select count(*)::int from users u where ${MAY}) ok, (select count(*)::int from wa_stops) stopped, (select count(*)::int from users where not system and not is_admin) clients`),
    q<CampRow>(`select c.id, c.title, c.target, c.created_at, count(m.id)::int total, count(*) filter (where m.status = 'queued')::int queued, count(*) filter (where m.wamid is not null and m.status <> 'failed')::int sent, count(*) filter (where m.status = 'read')::int read, count(*) filter (where m.status = 'failed')::int failed
      from wa_campaigns c left join wa_messages m on m.kind = 'camp:' || c.id group by c.id order by c.id desc limit 20`),
    q<WabaView["errors"][0]>("select m.updated_at as at, m.phone, m.error, u.name from wa_messages m join users u on u.id = m.user_id where m.error <> '' and m.error not in ('Клиент отписался', 'Рассылка остановлена') and m.status in ('failed', 'queued') order by m.updated_at desc limit 10"),
  ]);
  return { keys: keys && { appId: keys.appId, app: keys.app, source: keys.source, hook: `${config.origin}/waba/hook/${keys.hook}`, secretDays: secretDays()! }, rules, templates, checked: { at: checked.at ? new Date(checked.at) : null, error: checked.error }, awake: awake(), kinds: Object.fromEntries(kinds.map((x) => [x.kind, x])), sum: sum!, camps, errors };
}
