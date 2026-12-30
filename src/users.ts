import { normPhone } from "./phones.js";
import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { Request, Response } from "express";
import { config } from "./config.js";
import { isPaidPlan, monthly, PLANS, priceFor, type PlanId, memoryOf } from "./plans.js";
import * as S from "./services.js";
import { diskOf, MB } from "./usage.js";
import { audit, one, pool, q, tx, type Db } from "./db.js";
import { fmtDate, plural, sha256, token, UserError, fmtSize } from "./util.js";

const scrypt = promisify(scryptCb) as (p: string, s: Buffer, n: number, o: object) => Promise<Buffer>;
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export interface User {
  id: string;
  email: string;
  name: string;
  phone: string;
  /** Нөмірді WhatsApp арқылы растаған сәт. */
  phone_ok_at: Date | null;
  password_hash: string;
  is_admin: boolean;
  compute_mb: number;
  blocked: boolean;
  trial_ends_at: Date;
  paid_until: Date | null;
  created_at: Date;
  plan: PlanId;
  wants_plan: PlanId | null;
  wants_months: number | null;
  wants_at: Date | null;
  wants_extra: "memory" | "database" | null;
  extra_mem: number;
  extra_db: number;
  last_seen_at: Date | null;
  /** Қай сайттан не жарнамадан келді, қандай құрылғымен тіркелді. */
  source: string;
  device: string;
  /** Тек админге көрінетін белгі. */
  note: string;
  claude?: ClaudeState;
}
/** on: қосулы, lost: бұрын қосылған, мерзімі біткен, off: қосылмаған не өзі ажыратқан. */
export interface ClaudeState { state: "on" | "lost" | "off"; since: Date | null; seen: Date | null }

export async function hashPassword(p: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString("base64")}.${(await scrypt(p, salt, 32, SCRYPT)).toString("base64")}`;
}
export async function checkPassword(p: string, stored: string): Promise<boolean> {
  const [salt, hash] = stored.split(".");
  const got = await scrypt(p, Buffer.from(salt!, "base64"), 32, SCRYPT);
  return timingSafeEqual(got, Buffer.from(hash!, "base64"));
}
const dummyHash = hashPassword(token());

export function validatePassword(p: string): void {
  if (p.length < 8) throw new UserError("Пароль должен быть не короче 8 символов");
  if (p.length > 200) throw new UserError("Пароль слишком длинный");
}

export async function createUser(input: { email: string; name: string; phone: string; password: string; source?: string; device?: string }): Promise<User> {
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) throw new UserError("Проверьте email: в адресе ошибка");
  if (!name || name.length > 80) throw new UserError("Укажите имя");
  const phone = normPhone(input.phone);
  validatePassword(input.password);
  if (await one("select 1 from users where phone = $1 and phone_ok_at is not null", [phone])) throw new UserError("Этот номер уже подтверждён в другом аккаунте. Войдите в него или укажите другой номер");
  const user = await one<User>(
    `insert into users (email, name, phone, password_hash, trial_ends_at, compute_mb, source, device, last_seen_at)
     values ($1,$2,$3,$4, now() + make_interval(days => $5), $6, $7, $8, now()) on conflict (email) do nothing returning *`,
    [email, name, phone, await hashPassword(input.password), config.trialDays, config.defaultComputeMb, input.source ?? "", input.device ?? ""],
  );
  if (!user) throw new UserError("Этот email уже зарегистрирован. Войдите в аккаунт");
  await audit(user.id, "регистрация");
  return user;
}

export async function login(email: string, password: string): Promise<User> {
  const user = await one<User>("select * from users where email = $1", [email.trim().toLowerCase()]);
  const ok = await checkPassword(password.slice(0, 200), user?.password_hash ?? (await dummyHash));
  if (!user || !ok) throw new UserError("Неверный email или пароль");
  if (user.blocked) throw new UserError("Аккаунт заблокирован. Напишите в поддержку");
  return user;
}

const cookieName = config.secure ? "__Host-sid" : "sid";
const cookieOpts = { httpOnly: true, sameSite: "lax", secure: config.secure, path: "/" } as const;
const SESSION_DAYS = 30;

function sessionToken(req: Request): string | undefined {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === cookieName) return part.slice(i + 1).trim();
  }
  return undefined;
}
export async function startSession(res: Response, userId: string): Promise<void> {
  const t = token();
  await q("insert into sessions values ($1,$2, now() + make_interval(days => $3))", [sha256(t), userId, SESSION_DAYS]);
  res.cookie(cookieName, t, { ...cookieOpts, maxAge: SESSION_DAYS * 86400_000 });
  // Құпия емес белгі: бұл браузерде аккаунт болған. Claude-тан қайта келсе, тіркелу емес, кіру беті ашылады.
  res.cookie("known", "1", { ...cookieOpts, maxAge: 365 * 86400_000 });
}
export const isKnown = (req: Request): boolean => /(?:^|;\s*)known=1(?:;|$)/.test(req.headers.cookie ?? "");
export async function endSession(req: Request, res: Response): Promise<void> {
  const t = sessionToken(req);
  if (t) await q("delete from sessions where token_hash = $1", [sha256(t)]);
  res.clearCookie(cookieName, cookieOpts);
}
export async function claudeState(userId: string): Promise<ClaudeState> {
  const r = (await one<{ live: boolean; seen: Date | null; since: Date | null; last: string | null }>(
    `select exists(select 1 from oauth_tokens where user_id = $1 and kind = 'refresh' and expires_at > now()) as live,
       (select max(created_at) from oauth_tokens where user_id = $1) as seen,
       (select max(created_at) from audit where user_id = $1 and action = 'Claude подключён') as since,
       (select action from audit where user_id = $1 and action in ('Claude подключён','Claude отключён') order by id desc limit 1) as last`, [userId]))!;
  return { state: r.live ? "on" : r.last === "Claude подключён" ? "lost" : "off", since: r.since, seen: r.seen };
}

export async function sessionUser(req: Request): Promise<User | undefined> {
  const t = sessionToken(req);
  if (!t) return undefined;
  const u = await one<User>(
    "select u.* from sessions s join users u on u.id = s.user_id where s.token_hash = $1 and s.expires_at > now() and not u.blocked",
    [sha256(t)],
  );
  // Соңғы кірген уақыты: әр бет ашқанда емес, 5 минутта бір рет жазылады.
  if (u && (!u.last_seen_at || Date.now() - u.last_seen_at.getTime() > 300_000)) await q("update users set last_seen_at = now() where id = $1", [u.id]);
  return u;
}

/** Адам бірінші рет қайдан келді: сілтемедегі utm_source, болмаса алдыңғы сайттың атауы. Тек атау сақталады, толық адрес емес. */
export function rememberSource(req: Request, res: Response): void {
  if (req.method !== "GET" || req.user || /(?:^|;\s*)src=/.test(req.headers.cookie ?? "")) return;
  let from = typeof req.query.utm_source === "string" ? req.query.utm_source : "";
  if (!from) try { const h = new URL(String(req.headers.referer)).hostname.replace(/^(www|m|l|lm)\./, ""); if (h !== new URL(config.baseUrl).hostname) from = h; } catch { return; }
  from = cleanSource(from);
  if (from) res.cookie("src", from, { ...cookieOpts, maxAge: 30 * 86400_000 });
}
const cleanSource = (v: string) => v.toLowerCase().replace(/[^\p{L}\p{N}._-]/gu, "").slice(0, 60);
export function sourceOf(req: Request): string {
  const v = /(?:^|;\s*)src=([^;]+)/.exec(req.headers.cookie ?? "")?.[1] ?? "";
  try { return cleanSource(decodeURIComponent(v)); } catch { return ""; }
}
export function deviceOf(req: Request): string {
  const a = req.headers["user-agent"] ?? "";
  return (/iPhone|iPad/.test(a) ? "iPhone" : /Android/.test(a) ? "Android" : /Macintosh/.test(a) ? "Mac" : /Windows/.test(a) ? "Windows" : /Linux/.test(a) ? "Linux" : "") + (/Instagram/i.test(a) ? ", внутри Instagram" : /TikTok|musical_ly|Bytedance/i.test(a) ? ", внутри TikTok" : "");
}

/** Барлық құрылғыдан және Claude-тан шығарады. */
export async function revokeAll(userId: string, db: Db): Promise<void> {
  await q("delete from sessions where user_id = $1", [userId], db);
  await q("delete from oauth_tokens where user_id = $1", [userId], db);
  await q("delete from oauth_codes where user_id = $1", [userId], db);
}

export async function createReset(userId: string): Promise<string> {
  const t = token();
  await q("insert into password_resets values ($1,$2, now() + interval '24 hours')", [sha256(t), userId]);
  return new URL(`/reset?token=${t}`, config.baseUrl).href;
}
export async function useReset(t: string, password: string): Promise<void> {
  validatePassword(password);
  const hash = await hashPassword(password);
  await tx(async (c) => {
    const r = await one("delete from password_resets where token_hash = $1 and expires_at > now() returning user_id", [sha256(t)], c);
    if (!r) throw new UserError("Ссылка больше не действует. Попросите новую в поддержке");
    await q("update users set password_hash = $1 where id = $2", [hash, r.user_id], c);
    await q("delete from password_resets where user_id = $1", [r.user_id], c);
    await revokeAll(r.user_id, c);
    await audit(r.user_id, "пароль обновлён", "", c);
  });
}

export function plan(u: Pick<User, "trial_ends_at" | "paid_until">) {
  const paid = !!u.paid_until && u.paid_until > u.trial_ends_at;
  const until = paid ? u.paid_until! : u.trial_ends_at;
  const left = until.getTime() - Date.now();
  const daysLeft = Math.max(0, Math.ceil(left / 86400_000));
  const active = left > 0;
  let notice = "";
  if (!active) notice = `Срок закончился ${fmtDate(until)}, сайты остановлены. Код сохранён. После оплаты сайты сразу заработают.`;
  else if (daysLeft <= 3) notice = `${paid ? "Оплаченный срок" : "Бесплатный период"} закончится через ${plural(daysLeft, "день", "дня", "дней")} (${fmtDate(until)}). После этого сайты остановятся.`;
  return { paid, until, daysLeft, active, notice };
}

/** Төменгі тарифке ауысқанда ештеңе үнсіз өшіп қалмауы керек: алдымен клиент өзі азайтады. */
async function mustFit(u: User, plan: PlanId, c: Db): Promise<void> {
  if (u.is_admin) return;
  const p = PLANS[plan];
  const n = (await one("select count(*)::int n from projects where user_id = $1", [u.id], c)).n;
  if (n > p.projects) throw new UserError(`У клиента сайтов: ${n}, а на тарифе «${p.name}» доступно ${p.projects}. Пусть удалит лишние или возьмёт тариф выше`);
  const disk = await diskOf(u.id, c);
  if (disk > p.diskMb * MB) throw new UserError(`Файлы клиента занимают ${fmtSize(disk)}, а на тарифе «${p.name}» ${fmtSize(p.diskMb * MB)}. Пусть очистит старые версии или возьмёт тариф выше`);
  if (!p.domain && (await one("select 1 from domains d join projects p on p.id = d.project_id where p.user_id = $1", [u.id], c))) throw new UserError(`У клиента подключён свой домен, на тарифе «${p.name}» его нет. Пусть отключит домен или возьмёт тариф выше`);
}

const checkAmount = (n: number) => { if (!Number.isInteger(n) || n < 0 || n > 100_000_000) throw new UserError("Проверьте сумму"); return n; };

/** Ақылы тарифтің пакеттері. Мерзім ортасында қосылса, қалған күнге ғана төлейді. */
export async function setExtras(userId: string, i: { memory: number; database: number; amount?: number | undefined }, adminId: string): Promise<void> {
  for (const n of [i.memory, i.database]) if (!Number.isInteger(n) || n < 0 || n > 64) throw new UserError("Укажите число пакетов от 0 до 64");
  await tx(async (c) => {
    await q("select pg_advisory_xact_lock(727275)", [], c);
    const u = await one<User>("select * from users where id = $1 for update", [userId], c);
    if (!u) throw new UserError("Клиент не найден");
    if (!PLANS[u.plan].computeMb || !plan(u).active) throw new UserError("Пакеты можно добавить только к действующему платному тарифу");
    const mb = memoryOf(u.plan, i.memory);
    if (mb < (await S.usedMb(userId, c))) throw new UserError("Клиент уже использует больше памяти. Пусть сначала удалит лишние сервисы");
    const others = (await one("select coalesce(sum(compute_mb),0)::int n from users where id <> $1 and not system", [userId], c)).n;
    if (mb > u.compute_mb && others + mb > config.serverComputeMb) throw new UserError(`На сервере не хватает памяти: другим клиентам выдано ${others} из ${config.serverComputeMb} МБ. Сначала увеличьте сервер`);
    const next = { extra_mem: i.memory, extra_db: i.database };
    const amount = checkAmount(i.amount ?? extraPrice(u, next));
    await q("update users set extra_mem = $1, extra_db = $2, compute_mb = $3, wants_extra = null where id = $4", [i.memory, i.database, mb, userId], c);
    if (amount) await q("insert into payments (user_id, months, amount_kzt, paid_until, recorded_by, plan) values ($1,0,$2,$3,$4,'extra')", [userId, amount, u.paid_until, adminId], c);
    await audit(adminId, "пакеты изменены", `${u.email}: память +${i.memory} ГБ, база +${i.database * 5} ГБ, ${amount} ₸`, c);
  });
}
/** Мерзім соңына дейін қосымша төленетін сома. */
export const extraPrice = (u: User, next: { extra_mem: number; extra_db: number }) =>
  Math.max(0, Math.round(((monthly(u.plan, next) - monthly(u.plan, u)) * plan(u).daysLeft) / 30));

export async function requestExtra(userId: string, kind: string): Promise<void> {
  if (kind !== "memory" && kind !== "database") throw new UserError("Выберите пакет");
  if (!(await one("update users set wants_extra = $1 where id = $2 and plan <> 'trial' returning id", [kind, userId]))) throw new UserError("Пакеты доступны на платных тарифах");
}

/** Клиенттерге бөлуге қалған серверлік жад, МБ. */
export async function freeMemory(db: Db = pool): Promise<number> {
  if (!config.appsEnabled) return 0;
  return Math.max(0, config.serverComputeMb - (await one("select coalesce(sum(compute_mb),0)::int n from users where not system", [], db))!.n);
}
/** Төлеген, бірақ серверлік жады әлі берілмеген бе. */
export const waitsMemory = (u: Pick<User, "plan" | "compute_mb" | "extra_mem" | "is_admin" | "trial_ends_at" | "paid_until">) => !u.is_admin && plan(u).active && plan(u).paid && u.compute_mb < memoryOf(u.plan, u.extra_mem);
/** Орын шыққанда (сервер үлкейгенде) кезекте тұрғандарға жадты өзі береді, бірінші төлегеннен бастап. */
export async function grantWaiting(): Promise<number> {
  if (!config.appsEnabled) return 0;
  return tx(async (c) => {
    await q("select pg_advisory_xact_lock(727275)", [], c);
    let free = await freeMemory(c), done = 0;
    for (const u of await q<User>("select u.* from users u where plan <> 'trial' and not system and not blocked and paid_until > now() order by (select min(id) from payments where user_id = u.id), u.id for update", [], c)) {
      const want = memoryOf(u.plan, u.extra_mem), more = want - u.compute_mb;
      if (!waitsMemory(u) || more > free) continue;
      await q("update users set compute_mb = $1 where id = $2", [want, u.id], c);
      await audit(u.id, "серверная память выдана", `${want} МБ`, c);
      free -= more; done++;
    }
    return done;
  });
}

export async function recordPayment(userId: string, i: { plan: string; months: number; amount?: number | undefined }, adminId: string): Promise<Date> {
  const { plan: id, months } = i;
  if (!isPaidPlan(id)) throw new UserError("Выберите тариф");
  if (!Number.isInteger(months) || months < 1 || months > 24) throw new UserError("Укажите от 1 до 24 месяцев");
  return tx(async (c) => {
    await q("select pg_advisory_xact_lock(727275)", [], c);
    const u = await one<User>("select * from users where id = $1 for update", [userId], c);
    if (!u) throw new UserError("Клиент не найден");
    // Тариф ауысса, пакеттер тоқтайды: жаңа тарифтің жады басқа.
    const extra = id === u.plan ? { extra_mem: u.extra_mem, extra_db: u.extra_db } : { extra_mem: 0, extra_db: 0 };
    const amount = checkAmount(i.amount ?? priceFor(id, months, extra));
    await mustFit(u, id, c);
    let mb = u.compute_mb;
    if (id !== u.plan) {
      // Сынақта админ қолмен берген жадты алып тастамаймыз. Ақылыдан ақылыға ауысса, дәл жаңа тарифтікі беріледі.
      const want = Math.max(memoryOf(id), u.plan === "trial" ? mb : 0);
      if (want < (await S.usedMb(userId, c))) throw new UserError("Сервисы клиента занимают больше памяти, чем есть на этом тарифе. Пусть сначала удалит лишние");
      // Серверде орын болмаса, төлем бәрібір қабылданады: сайттар бірден жұмыс істейді, ал жад орын шыққанда өзі беріледі.
      mb = want <= mb || want - mb <= (await freeMemory(c)) ? want : mb;
    }
    // Тариф ауысса, қалған күндер бағасына қарай қайта есептеледі: арзан жылдық қымбат тарифке тегін айналмайды.
    const now = Date.now(), left = u.paid_until ? Math.max(0, u.paid_until.getTime() - now) : 0;
    const rate = u.plan === id || !PLANS[u.plan].price ? 1 : monthly(u.plan, u) / monthly(id, extra);
    const from = new Date(Math.max(now + left * rate, u.trial_ends_at.getTime()));
    const until = (await one<{ d: Date }>("select $1::timestamptz + make_interval(months => $2) as d", [from, months], c))!.d;
    await q("update users set plan = $1, paid_until = $2, compute_mb = $3, wants_plan = null, wants_months = null, wants_at = null, extra_mem = $5, extra_db = $6 where id = $4", [id, until, mb, userId, extra.extra_mem, extra.extra_db], c);
    await q("insert into payments (user_id, months, amount_kzt, paid_until, recorded_by, plan) values ($1,$2,$3,$4,$5,$6)", [userId, months, amount, until, adminId, id], c);
    await audit(adminId, "оплата отмечена", `клиент #${userId}, ${PLANS[id].name}, ${months} мес., ${amount} ₸`, c);
    return until;
  });
}

export async function extendTrial(userId: string, adminId: string): Promise<void> {
  const r = await one("update users set trial_ends_at = greatest(now(), trial_ends_at) + interval '7 days' where id = $1 and plan = 'trial' returning email", [userId]);
  if (!r) throw new UserError("Пробный период можно продлить только тем, кто ещё не платил");
  await audit(adminId, "пробный период продлён", `${r.email}, 7 дней`);
}

export async function requestPlan(userId: string, plan: string, months: number): Promise<void> {
  if (!isPaidPlan(plan)) throw new UserError("Этот тариф пока недоступен");
  if (months !== 1 && months !== 12) throw new UserError("Выберите срок");
  await q("update users set wants_plan = $1, wants_months = $2, wants_at = now() where id = $3", [plan, months, userId]);
}
