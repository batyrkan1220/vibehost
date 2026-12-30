import express, { type NextFunction, type Request, type Response, Router } from "express";
import { rateLimit } from "express-rate-limit";
import { strToU8, zipSync } from "fflate";
import { config } from "./config.js";
import { audit, one, q, tx } from "./db.js";
import { createReadStream } from "node:fs";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import * as G from "./github.js";
import { subscribe } from "./live.js";
import * as P from "./projects.js";
import { deployLogs, failedDeploys, fixPrompt, health, siteErrors, LOG_FILTERS, LOG_RANGES, readLogs, type LogFilter, type LogRange } from "./logs.js";
import * as S from "./services.js";
import { flushVisits, visits } from "./stats.js";
import { PLANS } from "./plans.js";
import { diskOf, thisMonth, usage } from "./usage.js";
import * as U from "./users.js";
import * as V from "./views.js";
import * as A from "./admin-views.js";
import * as N from "./start-views.js";
import * as T from "./templates.js";
import { setWhatsapp } from "./settings.js";
import * as WA from "./waba.js";
import { countryOf } from "./phones.js";
import * as VF from "./verify.js";
import * as WC from "./wa-chat.js";
import { planName, waChats, waFrame, waKeysView, waOtpView, waRulesView, waSendView, waTab, waTplView } from "./wa-views.js";
import * as D from "./admin.js";
import * as I from "./pages.js";
import { PRODUCTS } from "./products.js";
import { PROMPTS, SPHERES } from "./prompts.js";
import { lastDone, lastTest, selfTest, testing, testLog } from "./selftest.js";
import { IDEAS, soon } from "./showcase.js";
import { GUIDES } from "./guides.js";
import { answerAuthRequest, getAuthRequest } from "./oauth.js";
import { fmtDate, fmtDateTime, UserError } from "./util.js";

declare global { namespace Express { interface Request { user?: U.User; at?: number } } }

export const web = Router();
const form = express.urlencoded({ extended: false, limit: "50kb" });
const s = (v: unknown) => (typeof v === "string" ? v : "");
/** Тек өз сайтымыздың ішкі жолы: ашық redirect болмауы керек. */
const safeNext = (v: unknown) => {
  const n = s(v);
  if (!n.startsWith("/") || !URL.canParse(n, config.origin)) return "/dashboard";
  const u = new URL(n, config.origin);
  return u.origin === config.origin ? u.pathname + u.search : "/dashboard";
};

const SECRET = /^\/(connect\/approve|reset|projects\/[^/]+\/(env|file|zip|services\/[^/]+\/backups))/;
function csp(res: Response, formAction = "'self'") {
  res.set("Content-Security-Policy", `default-src 'none'; style-src 'self'; script-src 'self'; font-src 'self'; img-src 'self' data:; media-src 'self'; connect-src 'self'; form-action ${formAction}; base-uri 'none'; frame-ancestors 'none'`);
}
web.use((req, res, next) => {
  csp(res);
  res.set({ "X-Content-Type-Options": "nosniff", "Referrer-Policy": "same-origin",
    // no-cache: «Назад» басқанда бет жадтан бірден шығады, ал жаңа ашылғанда серверден тексеріледі. Құпия беттер мүлде сақталмайды.
    "Cache-Control": req.method === "GET" && !SECRET.test(req.path) ? "private, no-cache" : "no-store" });
  req.at = Date.now();
  // CSRF: өзгерту сұрауы тек өз беттерімізден келуі керек.
  if (req.method !== "GET" && req.method !== "HEAD" && req.headers.origin !== config.origin) {
    return void res.status(403).send(V.layout({ title: "Нет доступа", body: V.errorPage("Запрос отклонён", "Обновите страницу и попробуйте ещё раз.") }));
  }
  next();
});
web.use(async (req, _res, next) => { const u = await U.sessionUser(req); if (u) { req.user = u; u.claude = await U.claudeState(u.id); } else U.rememberSource(req, _res); next(); });

/** Мәзір беттері алдын ала жүктеледі (public/app.js), басқанда браузер жадынан бірден ашылады: баяу интернетте де күттірмейді.
 *  Тек сол сұраудың жауабы сақталады. Vary: Cookie – шықса, басқа аккаунтпен кірсе не бірдеңе өзгертсе, ескі көшірме қолданылмайды. */
const warmable = (req: Request) => !!req.user && req.get("x-warm") === "1" && Object.keys(req.query).every((k) => k === "tab") &&
  (/^\/(dashboard|connect|plan|faq)$/.test(req.path) || (/^\/projects\/[^/]+$/.test(req.path) && ["", "visits", "services"].includes(s(req.query.tab))));

const page = (req: Request, res: Response, title: string, body: ReturnType<typeof V.landing>, o: { project?: V.ProjectNav; flash?: V.Flash; status?: number; bare?: boolean; pub?: boolean; description?: string; seo?: V.Seo; exact?: boolean } = {}) => {
  const code = s(req.query.ok);
  const flash = o.flash ?? (Object.hasOwn(OK, code) ? { kind: "ok" as const, text: OK[code]! } : undefined);
  // Claude әлі қосылмаса, бұл беттің күйі кез келген сәтте өзгереді: көшірмесі сақталмайды.
  if (!o.status && !flash && warmable(req) && !(req.path === "/connect" && req.user?.claude?.state !== "on")) res.set("Cache-Control", "private, max-age=300").vary("Cookie");
  if (!o.status) res.set("Speculation-Rules", `"${config.origin}/assets/next.json"`);
  if (!o.seo) res.set("X-Robots-Tag", "noindex");
  res.status(o.status ?? 200).send(V.layout({ title: o.exact ? title : `${title} | ${config.brand}`, seo: o.seo, at: req.at!, user: req.user, body, flash, ...(o.project && { project: o.project }), ...(o.bare && { bare: true }), ...(o.pub && { pub: true }), ...(o.description && { description: o.description }) }));
};
const OK: Record<string, string> = {
  password: "Пароль изменён. Войдите с новым.", project: "Проект создан.", deploy: "Сайт опубликован.", rollback: "Сайт возвращён к выбранной версии.",
  file: "Файл сохранён. На сайте он появится после публикации.", file_del: "Файл удалён. На сайте он останется до следующей публикации.",
  gh_on: "GitHub подключён. Выберите репозиторий.", gh_off: "GitHub отключён.", gh_link: "Репозиторий связан с проектом.", gh_unlink: "Репозиторий отвязан. Файлы остались на месте.", gh_auto: "Сохранено.",
  gh_pull: "Файлы забраны из GitHub. Проверьте и опубликуйте.", gh_live: "Файлы забраны из GitHub, сайт обновлён.", gh_push: "Изменения отправлены в GitHub.", gh_same: "Отправлять нечего: в GitHub те же файлы.", gh_app: "Приложение GitHub создано. Теперь клиенты могут подключать репозитории.",
  note: "Заметка сохранена.", wa: "Сохранено.", asked: "Заявка отправлена.", trimmed: "Старые версии удалены.",
  saved_name: "Название сохранено.", paused: "Сайт временно закрыт. Посетители видят ваше сообщение.", resumed: "Сайт снова открыт.",
  deleted: "Проект удалён.", domain: "Домен добавлен. Теперь внесите записи DNS и нажмите «Проверить».", verified: "Домен подтверждён. Если запись A указана верно, сайт откроется по этому адресу.",
  removed: "Домен отключён.", revoked: "Claude отключён.", report: "Спасибо, жалоба получена. Мы её проверим.", paid: "Оплата отмечена.", service: "Сервис создан.", env: "Переменные сохранены. Серверный код подхватит их за несколько секунд.", env_same: "Изменений не было.", saved: "Сохранено. Сервис перезапускается.", building: "Публикация началась. Обновите страницу через минуту.", started: "Запуск поставлен в очередь.", done: "Готово.", wa_test: "Сообщение принято. Проверьте WhatsApp на своём телефоне.", wa_go: "Рассылка поставлена в очередь.", testing: "Проверка началась. Обновите страницу через пару минут.", cancelled: "Запуск отменён.", ran: "Код выполнен, результат ниже.", bye: "Аккаунт и все данные удалены.",
};
/** Claude-тан алғаш келген адамға бірден тіркелу беті ашылады. */
const authed = (req: Request, res: Response, next: NextFunction) => (req.user ? next() : res.redirect(303, `/${(req.path === "/connect/approve" || /^\/(start$|new\/)/.test(req.path)) && !U.isKnown(req) ? "signup" : "login"}?next=${encodeURIComponent(req.method === "GET" ? req.originalUrl : "/dashboard")}`));
const admin = (req: Request, res: Response, next: NextFunction) => (req.user?.is_admin ? next() : void page(req, res, "Страница не найдена", V.errorPage("Страница не найдена", "Проверьте адрес."), { status: 404 }));
const limit = (minutes: number, max: number, key?: (r: Request) => string) =>
  rateLimit({ windowMs: minutes * 60_000, limit: max, standardHeaders: true, legacyHeaders: false, ...(key && { keyGenerator: key }),
    handler: (req, res) => page(req, res, "Подождите", V.errorPage("Слишком много попыток", "Подождите немного и попробуйте снова."), { status: 429 }) });
/** Беттің күйі: Claude қосылса не жаңа нұсқа шықса өзгереді, сонда ашық тұрған бет өзі жаңарады. */
const stamp = async (u: U.User) => `${u.claude!.state}-${(await one<{ n: string }>("select coalesce(max(v.id),0)::text || '.' || count(distinct p.id) || '.' || coalesce(sum(p.active_version_id),0) as n from projects p left join versions v on v.project_id = p.id where p.user_id = $1", [u.id]))!.n}`;

/* ---------- Іздеу жүйелері ---------- */
const abs = (p: string) => config.origin + p;
const ORG = () => ({ "@context": "https://schema.org", "@type": "Organization", "@id": abs("/#org"), name: config.brand, url: abs("/"), logo: abs("/assets/icon-180.png"), ...(config.legalName && { legalName: config.legalName }), ...(config.whatsapp && { contactPoint: { "@type": "ContactPoint", contactType: "customer support", telephone: `+${config.whatsapp}`, availableLanguage: ["ru", "kk"] } }) });
const SITE = () => ({ "@context": "https://schema.org", "@type": "WebSite", name: config.brand, url: abs("/"), inLanguage: "ru", publisher: { "@id": abs("/#org") } });
web.get("/robots.txt", (_q, res) => void res.type("text/plain").set("Cache-Control", "public, max-age=3600").send(`User-agent: *
${["/dashboard", "/projects", "/account", "/plan", "/verify", "/admin", "/connect/", "/mcp", "/events", "/live", "/authorize", "/token", "/register", "/revoke"].map((p) => `Disallow: ${p}`).join("\n")}

Sitemap: ${abs("/sitemap.xml")}
`));
/** IndexNow кілті (Яндекс, Bing): бет жаңарғанын хабарлағанда сайт иесін растайды. Құпия емес. */
const INDEXNOW = "67ecc2320478419ba465c2769803922d";
web.get(`/${INDEXNOW}.txt`, (_q, res) => void res.type("text/plain").send(INDEXNOW));
web.get("/sitemap.xml", (_q, res) => void res.type("application/xml").set("Cache-Control", "public, max-age=3600").send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${[...["/", "/products", ...PRODUCTS.map((p) => `/products/${p.slug}`), "/prompts", ...PROMPTS.map((p) => `/prompts/${p.slug}`), "/tariffs", "/docs", "/security", "/status", "/faq"].map((p) => [p, "2026-12-28"]), ...GUIDES.map((g) => [g.path, g.date])].map(([p, d]) => `<url><loc>${abs(p!)}</loc><lastmod>${d}</lastmod></url>`).join("\n")}
</urlset>
`));
for (const g of GUIDES) web.get(g.path, (req, res) => page(req, res, g.title, V.guidePage(g), { description: g.description, seo: { path: g.path, lang: g.lang, article: g.date, ...(g.pair && { pair: g.pair }), ld: [
  { "@context": "https://schema.org", "@type": "Article", headline: g.title, description: g.description, inLanguage: g.lang, datePublished: g.date, dateModified: g.date, image: abs("/assets/og.png"), mainEntityOfPage: abs(g.path), author: { "@type": "Organization", name: config.brand, url: abs("/") }, publisher: { "@type": "Organization", name: config.brand, logo: { "@type": "ImageObject", url: abs("/assets/icon-180.png") } } }] } }));

/* ---------- Ашық ---------- */
web.get("/", (req, res) => page(req, res, `${config.brand}: облако для деплоя проектов из Claude`, V.landing(req.user), { bare: true, exact: true, seo: { path: "/", ld: [ORG(), SITE()] }, description: `Создавайте в Claude, запускайте на ${config.brand}. Облачная платформа для AI-проектов: готовая ссылка tapcloud.dev, версии, логи и мониторинг в одном окне.${config.serverInKz ? " Сервер в Казахстане." : ""}` }));
web.get("/products", (req, res) => page(req, res, "Сервисы для проектов из Claude", I.productsPage(), { pub: true, seo: { path: "/products" }, description: `Сервисы ${config.brand}: сайты, серверы, базы данных, боты, задачи по расписанию, процессы и песочницы для кода.` }));
for (const p of PRODUCTS) web.get(`/products/${p.slug}`, (req, res) => page(req, res, `${p.name} (${p.en})`, I.productPage(p), { pub: true, seo: { path: `/products/${p.slug}` }, description: p.description }));
web.get("/prompts", (req, res) => page(req, res, "Готовые промпты для Claude", I.promptsPage(), { pub: true, seo: { path: "/prompts" }, description: `Готовые промпты для Claude из ${SPHERES.length} сфер: сайты, магазины, CRM, Telegram-боты и ИИ-сервисы. Скопируйте и опубликуйте проект на ${config.brand}.` }));
for (const p of PROMPTS) web.get(`/prompts/${p.slug}`, (req, res) => page(req, res, `${p.name}: промпт для Claude`, I.promptPage(p), { pub: true, seo: { path: `/prompts/${p.slug}` }, description: `Готовый промпт для Claude: ${p.make}. ${p.result}` }));
web.get("/tariffs", async (req, res) => page(req, res, "Тарифы", I.tariffsPage(!!req.user, await U.freeMemory()), { pub: true, seo: { path: "/tariffs" }, description: `Тарифы ${config.brand}: сколько сайтов, места и трафика входит, где есть свой домен, серверы и базы данных.` }));
web.get("/docs", (req, res) => page(req, res, "Документация", I.docsPage(), { pub: true, seo: { path: "/docs" }, description: `Документация ${config.brand}: устройство проекта, сервисы, переменные, внутренний API и лимиты.` }));
web.get("/security", (req, res) => page(req, res, "Безопасность", I.securityPage(), { pub: true, seo: { path: "/security" }, description: `Как ${config.brand} изолирует проекты, шифрует ключи и ограничивает доступ Claude.` }));
web.get("/status", async (req, res) => page(req, res, "Статус сервисов", I.statusPage(await lastDone(), await testLog()), { pub: true, seo: { path: "/status" }, description: `Состояние сервисов ${config.brand} по результатам автоматической проверки.` }));
web.get("/terms", (req, res) => page(req, res, "Условия использования", V.termsPage(), { seo: { path: "/terms" }, description: `Условия использования сервиса ${config.brand}.` }));
web.get("/faq", (req, res) => page(req, res, "Вопросы и ответы", V.faqPage(req.user), { seo: { path: "/faq" }, description: `Как опубликовать сайт из Claude на ${config.brand}, изменить его, вернуть версию и оплатить хостинг.` }));
web.get("/privacy", (req, res) => page(req, res, "Конфиденциальность", V.privacyPage(), { seo: { path: "/privacy" }, description: `Какие данные хранит ${config.brand} и как их защищает.` }));
web.get("/report", (req, res) => page(req, res, "Пожаловаться на сайт", V.reportPage(s(req.query.site))));
web.post("/report", limit(60, 5), form, async (req, res) => {
  const site = s(req.body?.site).trim(), reason = s(req.body?.reason).trim();
  if (!site || !reason) throw new UserError("Укажите адрес сайта и причину");
  await q("insert into reports (site, reason, contact) values ($1,$2,$3)", [site.slice(0, 300), reason.slice(0, 2000), s(req.body.contact).slice(0, 200)]);
  res.redirect(303, "/report?ok=report");
});

web.get("/signup", (req, res) => (req.user ? res.redirect(303, safeNext(req.query.next)) : page(req, res, "Регистрация", V.registerPage({}, s(req.query.next), undefined, countryOf(req.ip)))));
// Сабақта бүкіл аудитория бір Wi-Fi-дан тіркеледі, сондықтан IP шегі кең.
web.post("/signup", limit(60, 80), form, async (req, res) => {
  const b = req.body ?? {};
  try {
    if (!b.terms) throw new UserError("Чтобы продолжить, примите условия");
    const u = await U.createUser({ email: s(b.email), name: s(b.name), phone: s(b.phone), password: s(b.password), source: U.sourceOf(req), device: U.deviceOf(req) });
    if (b.wa) await WA.welcome(u.id, u.phone);
    await U.startSession(res, u.id);
    // Код бірден кетеді, бірақ Gupshup баяу болса да, тіркелу күтіп қалмайды.
    if (!b.next && VF.byCode(u.phone)) await Promise.race([VF.requestCode(u).catch(() => {}), new Promise((r) => setTimeout(r, 4000))]);
    res.redirect(303, b.next ? safeNext(b.next) : VF.verifyOn() ? "/verify" : "/start");
  } catch (e) {
    if (!(e instanceof UserError)) throw e;
    page(req, res, "Регистрация", V.registerPage({ email: s(b.email), name: s(b.name), phone: s(b.phone), wa: s(b.wa) }, s(b.next), e.message, countryOf(req.ip)), { status: 400 });
  }
});
web.get("/login", (req, res) => (req.user ? res.redirect(303, safeNext(req.query.next)) : page(req, res, "Вход", V.loginPage("", s(req.query.next)))));
web.post("/login", limit(15, 150), form, limit(15, 10, (r) => "e:" + s(r.body?.email).trim().toLowerCase()), async (req, res) => {
  const b = req.body ?? {};
  try {
    const u = await U.login(s(b.email), s(b.password));
    await U.startSession(res, u.id);
    res.redirect(303, safeNext(b.next));
  } catch (e) {
    if (!(e instanceof UserError)) throw e;
    page(req, res, "Вход", V.loginPage(s(b.email), s(b.next), e.message), { status: 400 });
  }
});
// Clear-Site-Data қоймаймыз: Chrome бүкіл кэшті аралап, бетті ұзақ қатырады. Оның керегі де жоқ: кабинет көшірмелері Vary: Cookie арқылы
// шыққан сәтте жарамсыз болады, ал «Артқа» басып ашылған ескі бетті public/app.js кіру бетіне ауыстырады.
web.post("/logout", form, async (req, res) => { await U.endSession(req, res); res.redirect(303, req.body?.to === "login" ? "/login" : "/"); });
web.get("/reset", (req, res) => page(req, res, "Новый пароль", V.resetPage(s(req.query.token))));
web.post("/reset", limit(15, 10), form, async (req, res) => { await U.useReset(s(req.body?.token), s(req.body?.password)); res.redirect(303, "/login?ok=password"); });

const paidOnly = (req: Request, _res: Response, next: NextFunction) => { const p = U.plan(req.user!); if (!p.active) throw new UserError(p.notice); next(); };
const slugOf = (req: Request) => s(req.params.slug);
const uid = (req: Request) => req.user!.id;
/* ---------- Дайын үлгілер: Claude-сыз жол ---------- */
const langOf = (req: Request): T.Lang => { const m = /(?:^|;\s*)lang=(kk|ru)/.exec(req.headers.cookie ?? "")?.[1]; return (m as T.Lang | undefined) ?? (/^kk/i.test(req.get("accept-language") ?? "") ? "kk" : "ru"); };
web.get("/lang", (req, res) => { res.cookie("lang", req.query.to === "kk" ? "kk" : "ru", { path: "/", sameSite: "lax", secure: config.secure, httpOnly: true, maxAge: 365 * 86400_000 }); res.redirect(303, safeNext(req.query.next)); });
const bigForm = express.urlencoded({ extended: false, limit: "12mb" });
const tplOf = (req: Request) => { const id = s(req.params.id); if (!T.isTpl(id)) throw new UserError("Такого образца нет"); return id; };
const canAsk = (req: Request) => VF.verifyOn() && !req.user!.phone_ok_at && !req.user!.is_admin;
const verifyView = async (req: Request, res: Response, u: U.User, next: string, error = "") => {
  const l = langOf(req), code = !u.phone_ok_at && VF.byCode(u.phone);
  res.set("Cache-Control", "no-store");
  page(req, res, N.sayIn(l)("Нөмірді растау", "Подтверждение номера"), N.verifyPage(u, l, { ask: u.phone_ok_at ? null : await VF.askCode(u, l), code, sent: code ? await VF.sentCode(u) : null, next, error, country: countryOf(req.ip) }), error ? { status: 400 } : {});
};
const nextOf = (v: unknown) => (v ? safeNext(v) : "/start");
web.get("/verify", authed, async (req, res) => {
  const next = nextOf(req.query.next);
  if (!req.user!.phone_ok_at && !VF.verifyOn()) return res.redirect(303, next);
  await verifyView(req, res, req.user!, next);
});
/** Қате сол бетте, өрістің жанында шығады. */
const step = (act: (req: Request) => Promise<void>) => async (req: Request, res: Response) => {
  const next = nextOf(req.body?.next);
  if (!req.user!.phone_ok_at && !VF.verifyOn()) return res.redirect(303, next);
  try { await act(req); } catch (e) { if (!(e instanceof UserError)) throw e; const u = (await one<U.User>("select * from users where id = $1", [uid(req)]))!; u.claude = req.user!.claude; return verifyView(req, res, u, next, e.message); }
  res.redirect(303, `/verify?next=${encodeURIComponent(next)}`);
};
web.post("/verify/send", authed, limit(60, 30), form, step(async (req) => { if (!req.user!.phone_ok_at) await VF.requestCode(req.user!); }));
web.post("/verify/code", authed, limit(15, 40), form, step(async (req) => { if (!req.user!.phone_ok_at) await VF.checkCode(req.user!, s(req.body?.code)); }));
web.post("/verify/phone", authed, limit(60, 15), form, step(async (req) => { const phone = await VF.changePhone(req.user!, s(req.body?.phone)); if (VF.byCode(phone)) await VF.requestCode({ ...req.user!, phone }); }));
web.post("/verify/later", authed, form, (req, res) => { res.cookie("vlater", "1", { path: "/", sameSite: "lax", secure: config.secure, httpOnly: true, maxAge: 7 * 86400_000 }); res.redirect(303, safeNext(req.body?.next)); });
web.get("/start", authed, (req, res) => { const l = langOf(req); page(req, res, N.sayIn(l)("Сайт жасау", "Новый сайт"), N.startPage(req.user!, l)); });
web.get("/new/:id", authed, (req, res) => { const id = tplOf(req), l = langOf(req); page(req, res, N.tplName(id, l), N.formPage(id, l, N.blank(id, l, req.user!), req.user!)); });
web.post("/new/:id", authed, paidOnly, limit(60, 40, (r) => "new:" + uid(r)), bigForm, async (req, res) => {
  const id = tplOf(req), l = langOf(req), v = T.read(req.body);
  try { res.redirect(303, `/projects/${await T.create(uid(req), id, v, N.sayIn(l))}/ready`); }
  catch (e) { if (!(e instanceof UserError)) throw e; page(req, res, N.tplName(id, l), N.formPage(id, l, v, req.user!, { error: e.message }), { status: 400 }); }
});
web.get("/projects/:slug/ready", authed, async (req, res) => { const p = await P.getProject(uid(req), slugOf(req)), l = langOf(req); page(req, res, p.title, N.readyPage(req.user!, l, p, !!(await T.stateOf(p.id))), { project: { slug: p.slug, title: p.title, tab: "", page: "Сайт готов" } }); });
web.get("/projects/:slug/edit", authed, async (req, res) => {
  const p = await P.getProject(uid(req), slugOf(req)), l = langOf(req), t = await T.stateOf(p.id);
  if (!t) throw new UserError(N.sayIn(l)("Бұл сайт Claude арқылы өзгертілген. Енді оны Claude чатында өзгертіңіз", "Этот сайт уже менялся через Claude. Дальше меняйте его в чате Claude"));
  page(req, res, p.title, N.formPage(t.id, l, t.v, req.user!, { slug: p.slug }), { project: { slug: p.slug, title: p.title, tab: "", page: "Содержание" } });
});
web.post("/projects/:slug/edit", authed, paidOnly, limit(60, 80, (r) => "edit:" + uid(r)), bigForm, async (req, res) => {
  const p = await P.getProject(uid(req), slugOf(req)), l = langOf(req), v = T.read(req.body), t = await T.stateOf(p.id);
  try { await T.change(uid(req), p.slug, v, N.sayIn(l)); res.redirect(303, `/projects/${p.slug}/ready`); }
  catch (e) { if (!(e instanceof UserError) || !t) throw e; page(req, res, p.title, N.formPage(t.id, l, v, req.user!, { slug: p.slug, error: e.message }), { status: 400, project: { slug: p.slug, title: p.title, tab: "", page: "Содержание" } }); }
});
/** Форманың ішінде бұрынғы суретті көрсету: тек өзіміз жазған JPEG. */
web.get("/projects/:slug/photo/:file", authed, async (req, res) => {
  const p = await P.getProject(uid(req), slugOf(req)), f = s(req.params.file);
  if (!/^[0-9a-f]{16}\.jpg$/.test(f)) return void res.status(404).end();
  res.type("image/jpeg").send(await P.readDraft(p.id, `images/${f}`));
});
/** Адам Claude-қа өтті ме, әлде осы бетте тоқтады ма: админнің журналынан көрінеді. */
web.post("/connect/went", authed, limit(10, 20, (r) => "went:" + uid(r)), async (req, res) => {
  if (!(await one("select 1 from audit where user_id = $1 and action = 'открыл Claude для подключения' and created_at > now() - interval '10 minutes'", [uid(req)]))) await audit(uid(req), "открыл Claude для подключения");
  res.status(204).end();
});

/* ---------- Claude қосу ---------- */
/** Claude тек жеке кабинеттен қосылады: кірмеген адам алдымен тіркеледі не кіреді, содан соң осы бетке қайтады. «Скоро» түсіндірмесі ғана ашық. */
web.get("/connect", async (req, res) => {
  const idea = IDEAS.get(s(req.query.idea));
  if (!req.user && !(idea && soon(idea))) return res.redirect(303, `/${U.isKnown(req) ? "login" : "signup"}?next=${encodeURIComponent(idea ? `/connect?idea=${s(req.query.idea)}` : "/connect")}`);
  page(req, res, !req.user ? idea!.name : req.user.claude?.state === "on" ? "Claude" : "Подключить Claude", V.connectPage(req.user, req.user ? await stamp(req.user) : "", idea, langOf(req), N.inApp(req.get("user-agent"))));
});
web.post("/connect/revoke", authed, async (req, res) => { await q("delete from oauth_tokens where user_id = $1", [req.user!.id]); await audit(req.user!.id, "Claude отключён"); res.redirect(303, "/connect?ok=revoked"); });
web.get("/events", (req, res) => (req.user ? subscribe(uid(req), res, Number(req.query.t) || 0) : void res.status(401).end()));
web.get("/live", async (req, res) => { if (!req.user) return void res.status(401).end(); res.json({ stamp: await stamp(req.user) }); });
web.get("/connect/approve", authed, async (req, res) => {
  const id = s(req.query.id);
  const r = await getAuthRequest(id);
  const target = new URL(r.redirectUri);
  // Браузер form-action ережесін redirect-ке де қолданады, сондықтан қайтатын адресті қосамыз.
  csp(res, `'self' ${target.origin}`);
  page(req, res, "Доступ для Claude", V.approvePage(req.user!, id, r.clientName, target.hostname));
});
web.post("/connect/approve", authed, form, async (req, res) => res.redirect(303, await answerAuthRequest(s(req.body?.id), req.user!.id, req.body?.answer === "yes")));

/* ---------- Кабинет ---------- */

web.get("/dashboard", authed, async (req, res) => page(req, res, "Проекты", V.dashboard(req.user!, await P.listProjects(uid(req)), await stamp(req.user!), await usage(req.user!), canAsk(req) && !/(?:^|;\s*)vlater=1/.test(req.headers.cookie ?? ""))));
web.post("/projects", authed, paidOnly, form, async (req, res) => { const p = await P.createProject(uid(req), s(req.body?.slug), s(req.body?.title)); res.redirect(303, `/projects/${p.slug}?ok=project`); });
const githubView = async (req: Request, p: P.Project, tab: string): Promise<V.GitHubView> => {
  const none = { ready: false, admin: req.user!.is_admin, account: undefined, link: undefined, add: "" };
  if (tab !== "files" || !(await G.getApp())) return none;
  const [account, link] = await Promise.all([G.getAccount(uid(req)), G.getLink(p.id)]);
  return { ...none, ready: true, account, link, add: account && !link ? await G.installUrl(G.makeState(uid(req), p.slug)) : "" };
};
web.get("/projects/:slug", authed, async (req, res) => {
  const p = await P.getProject(uid(req), slugOf(req));
  if (["visits", "logs", ""].includes(s(req.query.tab))) await flushVisits();
  const lf = logFilter(req), lr = logRange(req), tab = V.tabOf(s(req.query.tab));
  const [stats, files, versions, domains, services, env, used, pending, events, failed, load] = await Promise.all([visits(p.id), P.listFilesWithState(p), P.listVersions(p.id), P.listDomains(p.id), S.listServices(p.id), S.listEnv(p.id), S.usedMb(uid(req)), P.pendingFiles(p), P.projectEvents(p), failedDeploys(p.id), health(p.id)]);
  page(req, res, p.title, V.projectPage({ p, stats, github: await githubView(req, p, tab), errors: (await siteErrors(p.id, p.active_version_id)).reduce((a, e) => a + (e.note ? 0 : e.count), 0), logs: tab === "logs" ? await readLogs(p.id, lf, lr) : [], logFilter: lf, logRange: lr, failed, load, files, versions, domains, services, env, edit: req.query.edit === "1", pending, events, active: U.plan(req.user!).active, memory: { used, total: req.user!.compute_mb }, tab, stamp: await stamp(req.user!), editable: !!(await T.stateOf(p.id)) }), { project: { slug: p.slug, title: p.title, tab } });
});
const logFilter = (req: Request): LogFilter => (Object.hasOwn(LOG_FILTERS, s(req.query.show)) ? (s(req.query.show) as LogFilter) : "all");
const logRange = (req: Request): LogRange => (Object.hasOwn(LOG_RANGES, s(req.query.range)) ? (s(req.query.range) as LogRange) : "7d");
web.get("/projects/:slug/logs", authed, limit(1, 90, (r) => "logs:" + uid(r)), async (req, res) => {
  const p = await P.getProject(uid(req), slugOf(req)), after = s(req.query.after);
  if (req.query.file) {
    await flushVisits();
    const rows = await readLogs(p.id, logFilter(req), logRange(req));
    return void res.set("Content-Disposition", `attachment; filename="${p.slug}-logs.txt"`).type("text/plain").send(rows.map((r) => `${fmtDateTime(r.at)}  ${r.text}\n`).join(""));
  }
  if (!/^\d{1,18}$/.test(after)) return void res.status(400).json({ error: "after" });
  await flushVisits();
  res.json({ html: V.logLines(await readLogs(p.id, logFilter(req), "7d", after)).s });
});
web.get("/projects/:slug/errors", authed, async (req, res) => {
  const p = await P.getProject(uid(req), slugOf(req));
  await flushVisits();
  const url = config.sitesUrl(p.slug);
  page(req, res, "Ошибки", V.errorsPage(p, await siteErrors(p.id, p.active_version_id), (e) => fixPrompt({ slug: p.slug, brand: config.brand, url }, e)), { project: { slug: p.slug, title: p.title, tab: "logs", page: "Ошибки" } });
});
web.get("/projects/:slug/deploys/:number", authed, async (req, res) => {
  const p = await P.getProject(uid(req), slugOf(req));
  const d = await P.getDeploy(p.id, /^\d{1,9}$/.test(s(req.params.number)) ? Number(req.params.number) : 0);
  page(req, res, `${p.title}: версия ${d.number}`, V.deployPage(p, d, await deployLogs(p.id, d.number, d.created_at)), { project: { slug: p.slug, title: p.title, tab: "versions", page: `Версия ${d.number}` } });
});

/* ---------- Сервистер ---------- */
const svc = (req: Request) => s(req.params.name);
const svcPath = (req: Request) => `/projects/${encodeURIComponent(slugOf(req))}/services/${encodeURIComponent(svc(req))}`;
const backupsOf = async (id: string) => (await readdir(join(config.clientBackupsDir, id)).catch(() => [] as string[])).filter((f) => /^\d{4}-\d\d-\d\d\.dump$/.test(f)).sort().reverse();
web.post("/projects/:slug/services", authed, paidOnly, form, async (req, res) => {
  const b = req.body ?? {};
  const x = await S.createService(uid(req), slugOf(req), { name: s(b.name), type: s(b.type), runtime: s(b.runtime), start: s(b.start), schedule: s(b.schedule) });
  res.redirect(303, `/projects/${slugOf(req)}/services/${x.name}?ok=service`);
});
web.get("/projects/:slug/services/:name", authed, async (req, res) => {
  const p = await P.getProject(uid(req), slugOf(req));
  const x = await S.getService(p, svc(req));
  const code = S.isCode(x.type);
  const [builds, runs, logs, backups, flows, boxes] = await Promise.all([code ? S.listBuilds(x.id) : [], x.type === "cron" ? S.listRuns(x.id) : [], code && !S.isJob(x.type) ? S.runtimeLogs(x) : "", x.type === "postgres" ? backupsOf(x.id) : [], x.type === "workflow" ? S.listWorkflowRuns(x.id) : [], x.type === "sandbox" ? S.listSandboxRuns(x.id) : []]);
  page(req, res, x.name, V.servicePage(p, x, { builds, runs, logs, backups, flows, boxes }), { project: { slug: p.slug, title: p.title, tab: "services", page: x.name } });
});
const act = (path: string, ok: string, fn: (req: Request) => Promise<unknown>, needPaid = true) =>
  web.post(`/projects/:slug/services/:name/${path}`, authed, ...(needPaid ? [paidOnly] : []), form, async (req, res) => { await fn(req); res.redirect(303, `${svcPath(req)}?ok=${ok}`); });
act("deploy", "building", (r) => S.deployService(uid(r), slugOf(r), svc(r)));
act("settings", "saved", (r) => S.updateService(uid(r), slugOf(r), svc(r), { start: s(r.body?.start), ...(r.body?.schedule !== undefined && { schedule: s(r.body.schedule) }) }));
act("restart", "saved", (r) => S.restart(uid(r), slugOf(r), svc(r)));
act("run", "started", (r) => S.runCronNow(uid(r), slugOf(r), svc(r)));
act("start", "started", (r) => S.startWorkflow(uid(r), slugOf(r), svc(r), s(r.body?.input), "панель"));
act("cancel", "cancelled", (r) => S.cancelWorkflow(uid(r), slugOf(r), svc(r), Number(r.body?.number) || 0), false);
web.post("/projects/:slug/services/:name/exec", authed, paidOnly, limit(1, 30, (r) => "exec:" + uid(r)), express.urlencoded({ extended: false, limit: "600kb" }), async (req, res) => {
  const x = await S.getService(await P.getProject(uid(req), slugOf(req)), svc(req));
  await S.runSandbox(x, { code: s(req.body?.code), stdin: s(req.body?.stdin), timeout: 30 }, "панель");
  res.redirect(303, `${svcPath(req)}?ok=ran`);
});
act("rollback", "saved", (r) => S.rollbackService(uid(r), slugOf(r), svc(r), Number(r.body?.number) || 0));
act("suspend", "done", (r) => S.setSuspended(uid(r), slugOf(r), svc(r), true), false);
act("resume", "done", (r) => S.setSuspended(uid(r), slugOf(r), svc(r), false));
web.post("/projects/:slug/services/:name/delete", authed, form, async (req, res) => {
  if (s(req.body?.confirm).trim().toLowerCase() !== svc(req)) throw new UserError("Имя не совпало, сервис не удалён");
  await S.deleteService(uid(req), slugOf(req), svc(req));
  res.redirect(303, `/projects/${slugOf(req)}?tab=services&ok=done`);
});
web.get("/projects/:slug/services/:name/backups/:file", authed, limit(10, 20), async (req, res) => {
  const x = await S.getService(await P.getProject(uid(req), slugOf(req)), svc(req));
  const f = s(req.params.file);
  if (x.type !== "postgres" || !(await backupsOf(x.id)).includes(f)) throw new UserError("Копия не найдена");
  res.set("Content-Disposition", `attachment; filename="${x.name}-${f}"`).type("application/octet-stream");
  createReadStream(join(config.clientBackupsDir, x.id, f)).on("error", () => res.destroy()).pipe(res);
});
/* ---------- GitHub ---------- */
const filesTab = (req: Request, ok = "") => `/projects/${encodeURIComponent(slugOf(req))}?tab=files${ok && `&ok=${ok}`}`;
const gitLimit = limit(10, 60, (r) => "git:" + uid(r));
web.get("/projects/:slug/github/connect", authed, gitLimit, async (req, res) => { const p = await P.getProject(uid(req), slugOf(req)); res.redirect(303, await G.authorizeUrl(G.makeState(uid(req), p.slug))); });
web.get("/github/callback", authed, limit(10, 30, (r) => "ghcb:" + uid(r)), async (req, res) => {
  const slug = G.readState(uid(req), s(req.query.state));
  if (!s(req.query.code)) return res.redirect(303, `/projects/${slug}?tab=files`);
  // Кіру өтті, бірақ қосымша бірде-бір аккаунтқа орнатылмаған болса, репозиторий таңдайтын бетке жібереміз.
  const installed = await G.connect(uid(req), s(req.query.code));
  res.redirect(303, installed ? `/projects/${slug}?tab=files&ok=gh_on` : await G.installUrl(G.makeState(uid(req), slug)));
});
web.post("/github/disconnect", authed, form, async (req, res) => { await G.disconnect(uid(req)); res.redirect(303, `/projects/${encodeURIComponent(s(req.body?.slug))}?tab=files&ok=gh_off`); });
web.get("/projects/:slug/github/status", authed, limit(1, 30, (r) => "ghst:" + uid(r)), async (req, res) => {
  const p = await P.getProject(uid(req), slugOf(req)), l = await G.getLink(p.id);
  if (!l) return void res.status(404).json({ html: "" });
  try { res.json({ html: V.githubStatus(p.slug, l, await G.status(l)).s }); } catch (e) { if (!(e instanceof UserError)) throw e; res.json({ error: e.message }); }
});
web.post("/projects/:slug/github/link", authed, paidOnly, gitLimit, form, async (req, res) => { await G.linkRepo(req.user!, slugOf(req), { repoId: s(req.body?.repo), branch: s(req.body?.branch), dir: s(req.body?.dir) }); res.redirect(303, filesTab(req, "gh_link")); });
web.post("/projects/:slug/github/unlink", authed, async (req, res) => { await G.unlinkRepo(uid(req), slugOf(req)); res.redirect(303, filesTab(req, "gh_unlink")); });
web.post("/projects/:slug/github/auto", authed, form, async (req, res) => { await G.setAuto(uid(req), slugOf(req), { pull: req.body?.pull === "1", push: req.body?.push === "1" }); res.redirect(303, filesTab(req, "gh_auto")); });
web.post("/projects/:slug/github/pull", authed, paidOnly, gitLimit, form, async (req, res) => {
  const r = await G.pull(uid(req), slugOf(req), req.body?.force === "1");
  if (req.body?.deploy === "1" && r.count) await P.deploy(uid(req), slugOf(req), r.note, "github");
  res.redirect(303, filesTab(req, req.body?.deploy === "1" && r.count ? "gh_live" : "gh_pull"));
});
web.post("/projects/:slug/github/push", authed, paidOnly, gitLimit, form, async (req, res) => { const r = await G.push(uid(req), slugOf(req), s(req.body?.message), req.body?.force === "1"); res.redirect(303, filesTab(req, r.count ? "gh_push" : "gh_same")); });

/* ---------- Файлдар ---------- */
const MAX_EDIT = 500_000;
web.get("/projects/:slug/file", authed, async (req, res) => {
  const p = await P.getProject(uid(req), slugOf(req)), path = s(req.query.path), data = await P.readDraft(p.id, path), e = P.ext(path), mime = P.MIME[e] ?? "";
  const text = P.TEXT_EXT.has(e) && data.length <= MAX_EDIT ? data.toString("utf8") : null;
  const image = mime.startsWith("image/") && text === null && data.length <= 2_000_000 ? `data:${mime};base64,${data.toString("base64")}` : null;
  page(req, res, path, V.filePage(p, path, { size: data.length, text, image }), { project: { slug: p.slug, title: p.title, tab: "files", page: path } });
});
web.get("/projects/:slug/file/raw", authed, limit(1, 60, (r) => "raw:" + uid(r)), async (req, res) => {
  const p = await P.getProject(uid(req), slugOf(req)), path = s(req.query.path), data = await P.readDraft(p.id, path);
  // Клиент файлы платформа доменінде ешқашан бет болып ашылмауы керек.
  res.attachment(path.slice(path.lastIndexOf("/") + 1)).type("application/octet-stream").send(data);
});
web.post("/projects/:slug/file", authed, paidOnly, express.urlencoded({ extended: false, limit: "3mb" }), async (req, res) => {
  const p = await P.getProject(uid(req), slugOf(req)), path = s(req.body?.path), old = (await P.readDraft(p.id, path)).toString("utf8");
  const lf = s(req.body?.text).replace(/\r\n/g, "\n");
  await P.writeFiles(uid(req), p.slug, [{ path, data: Buffer.from(old.includes("\r\n") ? lf.replace(/\n/g, "\r\n") : lf) }], "panel");
  if (req.body?.deploy === "1") { await P.deploy(uid(req), p.slug, `Изменён файл ${path}`, "panel"); return res.redirect(303, filesTab(req, "deploy")); }
  res.redirect(303, `/projects/${p.slug}/file?path=${encodeURIComponent(path)}&ok=file`);
});
web.post("/projects/:slug/file/delete", authed, paidOnly, form, async (req, res) => { await P.deleteFiles(uid(req), slugOf(req), [s(req.body?.path)], "panel"); res.redirect(303, filesTab(req, "file_del")); });

/* ---------- Айнымалылар ---------- */
const list = (v: unknown): string[] => (Array.isArray(v) ? v : v === undefined ? [] : [v]).map(s);
web.post("/projects/:slug/env", authed, paidOnly, express.urlencoded({ extended: false, limit: "600kb" }), async (req, res) => {
  const b = (req.body ?? {}) as Record<string, unknown>, values = list(b.value);
  const kept = list(b.old_value);
  const set: [string, string][] = list(b.key).map((k, n) => [k, values[n] ?? ""]);
  // Ескі айнымалының бос өрісі «өзгертпеу» дегенді білдіреді.
  list(b.old_key).forEach((k, n) => { if (kept[n]?.trim()) set.push([k, kept[n]]); });
  const changed = await S.saveEnv(uid(req), slugOf(req), { set, remove: list(b.remove), file: s(b.file) });
  res.redirect(303, `/projects/${slugOf(req)}?tab=env&ok=${changed.length ? "env" : "env_same"}`);
});
web.post("/projects/:slug/env/value", authed, limit(1, 60, (r) => "env:" + uid(r)), form, async (req, res) => {
  const p = await P.getProject(uid(req), slugOf(req));
  res.json({ value: await S.readEnv(p.id, s(req.body?.key)) });
});
web.get("/projects/:slug/env", authed, limit(1, 20, (r) => "envfile:" + uid(r)), async (req, res) => {
  const p = await P.getProject(uid(req), slugOf(req));
  res.set("Content-Disposition", `attachment; filename="${p.slug}.env"`).type("text/plain").send(S.envFile(await S.allEnv(p.id)));
});
web.post("/projects/:slug/rename", authed, form, async (req, res) => { await P.updateProject(uid(req), slugOf(req), { title: s(req.body?.title) }); res.redirect(303, `/projects/${slugOf(req)}?tab=settings&ok=saved_name`); });
web.post("/projects/:slug/pause", authed, form, async (req, res) => {
  const on = req.body?.on === "1";
  await P.updateProject(uid(req), slugOf(req), { paused: on, pausedText: s(req.body?.text) });
  res.redirect(303, `/projects/${slugOf(req)}?tab=settings&ok=${on ? "paused" : "resumed"}`);
});
web.post("/projects/:slug/import", authed, limit(10, 10), async (req, res) => {
  try {
    const pl = U.plan(req.user!);
    if (!pl.active) throw new UserError(pl.notice);
    await P.getProject(uid(req), slugOf(req));
    await new Promise<void>((ok, bad) => express.raw({ type: () => true, limit: config.maxProjectBytes })(req, res, (e?: any) => (e ? bad(e.type === "entity.too.large" ? new UserError("Архив слишком большой") : e) : ok())));
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new UserError("Файл пустой");
    const { files, skipped } = P.readZip(req.body);
    await P.writeFiles(uid(req), slugOf(req), files, "panel");
    res.json({ count: files.length, skipped: skipped.slice(0, 20), more: Math.max(0, skipped.length - 20) });
  } catch (e) {
    if (!(e instanceof UserError)) throw e;
    res.status(400).json({ error: e.message });
  }
});
web.post("/projects/:slug/deploy", authed, paidOnly, async (req, res) => { await P.deploy(uid(req), slugOf(req), "", "panel"); res.redirect(303, `/projects/${slugOf(req)}?ok=deploy`); });
web.post("/projects/:slug/rollback", authed, paidOnly, form, async (req, res) => {
  const n = Number(req.body?.number);
  if (!Number.isInteger(n)) throw new UserError("Версия не выбрана");
  await P.rollback(uid(req), slugOf(req), n);
  res.redirect(303, `/projects/${slugOf(req)}?ok=rollback`);
});
web.post("/projects/:slug/delete", authed, form, async (req, res) => {
  if (s(req.body?.confirm).trim().toLowerCase() !== slugOf(req)) throw new UserError("Адрес не совпал, проект не удалён");
  await P.deleteProject(uid(req), slugOf(req));
  res.redirect(303, "/dashboard?ok=deleted");
});
web.get("/projects/:slug/zip", authed, limit(10, 20), async (req, res) => {
  const p = await P.getProject(uid(req), slugOf(req));
  const files = await P.exportFiles(p.id);
  const zip = zipSync(files.length ? Object.fromEntries(files.map((f) => [f.path, new Uint8Array(f.data)])) : { "README.txt": strToU8("Проект пуст") }, { level: 1 });
  res.set("Content-Disposition", `attachment; filename="${p.slug}.zip"`).type("application/zip").send(Buffer.from(zip));
});
web.post("/projects/:slug/domains", authed, paidOnly, form, async (req, res) => { await P.addDomain(uid(req), slugOf(req), s(req.body?.domain)); res.redirect(303, `/projects/${slugOf(req)}?tab=domain&ok=domain`); });
const idParam = (v: unknown) => { if (!/^\d{1,18}$/.test(s(v))) throw new UserError("Запись не найдена"); return s(v); };
web.post("/projects/:slug/domains/:id/verify", authed, limit(10, 20), async (req, res) => { await P.verifyDomain(uid(req), slugOf(req), idParam(req.params.id)); res.redirect(303, `/projects/${slugOf(req)}?tab=domain&ok=verified`); });
web.post("/projects/:slug/domains/:id/delete", authed, async (req, res) => { await P.removeDomain(uid(req), slugOf(req), idParam(req.params.id)); res.redirect(303, `/projects/${slugOf(req)}?tab=domain&ok=removed`); });

web.get("/plan", authed, async (req, res) => { await flushVisits(); page(req, res, "Тариф", V.planPage(req.user!, await usage(req.user!), await P.projectDisk(uid(req)), (await one<{ n: number }>("select count(*)::int n from projects where user_id = $1", [uid(req)]))!.n, await U.freeMemory())); });
web.post("/plan/extra", authed, limit(60, 20), form, async (req, res) => { await U.requestExtra(uid(req), s(req.body?.kind)); res.redirect(303, "/plan?ok=asked"); });
web.post("/projects/:slug/trim", authed, async (req, res) => { await P.trimVersions(uid(req), slugOf(req)); res.redirect(303, "/plan?ok=trimmed"); });
web.post("/plan", authed, limit(60, 20), form, async (req, res) => { await U.requestPlan(uid(req), s(req.body?.plan), Number(req.body?.months)); res.redirect(303, "/plan?ok=asked"); });
web.get("/account", authed, async (req, res) => page(req, res, "Аккаунт", V.accountPage(req.user!, WA.wabaOn() ? { ...(await WA.consentOf(req.user!))!, number: WA.sender() } : null, canAsk(req))));
web.post("/account/whatsapp", authed, limit(15, 20), form, async (req, res) => { await WA.consent(uid(req), req.body?.on === "1"); res.redirect(303, "/account?ok=wa"); });
const needPassword = async (req: Request, value: unknown) => { if (!(await U.checkPassword(s(value).slice(0, 200), req.user!.password_hash))) throw new UserError("Неверный пароль"); };
web.post("/account/password", authed, limit(15, 10), form, async (req, res) => {
  await needPassword(req, req.body?.current);
  U.validatePassword(s(req.body?.password));
  const hash = await U.hashPassword(s(req.body.password));
  await tx(async (c) => { await q("update users set password_hash = $1 where id = $2", [hash, uid(req)], c); await U.revokeAll(uid(req), c); });
  res.redirect(303, "/login?ok=password");
});
web.post("/account/delete", authed, limit(15, 10), form, async (req, res) => {
  await needPassword(req, req.body?.password);
  if (req.user!.is_admin) throw new UserError("Аккаунт администратора здесь удалить нельзя");
  if (await one("select 1 from projects where user_id = $1 and blocked", [uid(req)])) throw new UserError("У вас есть заблокированный проект. Напишите в поддержку");
  await q("delete from users where id = $1", [uid(req)]);
  res.redirect(303, "/login?ok=bye");
});

/* ---------- Админ ---------- */
web.get("/admin", admin, async (req, res) => {
  const v = (k: string) => s(req.query[k]).trim(), tab = A.ADMIN_TABS.has(v("tab")) ? v("tab") : "", search = v("q").slice(0, 100), no = Math.min(1000, Math.max(0, Number(v("p")) || 0) | 0);
  const own = <T extends object>(o: T, k: string, d: keyof T & string) => (Object.hasOwn(o, k) ? k : d) as keyof T & string;
  const k = await D.kpi(thisMonth());
  const sections: Record<string, () => Promise<ReturnType<typeof V.landing>>> = {
    "": async () => {
      const [mrr, h, runner, done, p, signups, deploys, funnel, sources, fresh, events] = await Promise.all([D.mrr(), D.host(), D.runnerState(), lastDone(), D.parts(), D.signups(), D.deploys(), D.funnel(), D.sources(), D.clients("", "", "new", thisMonth(), 0, 8), D.journal("", "", 0)]);
      return A.overview({ k, mrr, host: h, todo: A.todos(k, h, runner, done, !!p.backup && Date.now() - p.backup.at.getTime() > 2 * 86400_000, WA.secretDays(), await WC.unread()), signups, deploys, funnel: funnel!, sources, fresh: fresh.filter((u) => !u.is_admin), events: events.slice(0, 10) });
    },
    clients: async () => {
      const seg = own(D.SEGMENTS, v("seg"), ""), sort = own(D.SORTS, v("sort"), "new");
      const [rows, counts] = await Promise.all([D.clients(search, seg, sort, thisMonth(), no, D.PAGE + 1, D.PAGE), D.segmentCounts()]);
      return A.clients(rows, { search, seg, sort, page: no, counts });
    },
    money: async () => {
      const [rows, mrr, months, r, asks] = await Promise.all([D.payments(), D.mrr(), D.byMonth(), D.renewals(), D.clients("", "asks", "new", thisMonth())]);
      return A.money({ rows, k, mrr, months, ...r, asks });
    },
    server: async () => {
      const range = own(D.RANGES, v("r"), "24h");
      const [h, runner, p, history, hours, test, done, log, rows] = await Promise.all([D.host(), D.runnerState(), D.parts(), D.history(range), D.traffic24(), lastTest(), lastDone(), testLog(), D.services()]);
      return A.server({ host: h, runner, parts: p, range, history, hours, k, test, done, log, testing: testing(), names: new Map(rows.filter((x) => x.container).map((x) => [x.container!, x])) });
    },
    services: async () => A.allServices(await D.services(), await D.runnerState(), v("only") === "failed" || Object.hasOwn(S.TYPES, v("only")) ? v("only") : ""),
    sites: async () => { const only = ["top", "blocked"].includes(v("only")) ? v("only") : ""; return A.sites(await D.sites(search, only), await q("select * from reports where not resolved order by id desc limit 50"), { search, only }); },
    log: async () => { const kind = own(D.JOURNAL, v("kind"), ""); return A.journal(await D.journal(kind, search, no), { kind, search, page: no }); },
    setup: async () => A.setup(V.githubAdmin(await G.getApp(), config.envEnabled ? G.makeState(uid(req), "app") : "", G.manifest())),
    wa: async () => {
      const t = waTab(v("v")), linked = !!WA.waKeys(), frame = (body: ReturnType<typeof V.landing> | string) => waFrame(t, WA.waRules().on, linked, body);
      if (!linked && t !== "keys") return frame("");
      if (t === "rules") return frame(waRulesView(await WA.wabaView()));
      if (t === "otp") return frame(waOtpView(await WA.wabaView(), (await one<{ ok: number; clients: number; sent: number; failed: number }>("select (select count(*)::int from users where phone_ok_at is not null and not is_admin and not system) ok, (select count(*)::int from users where not is_admin and not system) clients, count(*)::int sent, count(*) filter (where error <> '')::int failed from wa_codes where at > now() - interval '1 day'"))!));
      if (t === "keys") return frame(waKeysView(await WA.wabaView()));
      if (t === "tpl") return frame(waTplView(await WA.wabaView(), WA.quickReplies()));
      if (t === "send") {
        let pre: WA.Preview | null = null, error = "";
        if (v("tpl")) try { pre = await WA.preview(v("to"), v("tpl")); } catch (e) { if (!(e instanceof UserError)) throw e; error = e.message; }
        return frame(waSendView(await WA.wabaView(), { pre, error, group: v("to"), tpl: v("tpl") }));
      }
      const view = own(WC.VIEWS, v("f"), ""), size = Math.min(2000, Math.max(100, Number(v("n")) || 100) | 0), open = v("phone") ? await WC.thread(v("phone"), size) : null;
      const [rows, u] = await Promise.all([WC.chats(view, search), open?.person ? D.client(open.person.id, thisMonth()) : undefined]);
      return frame(waChats({ rows, view, search, open, user: u ? { plan: u.is_admin ? "Администратор" : planName(u.plan), until: U.plan(u).until, created_at: u.created_at } : null, templates: WA.allTemplates(), quick: WA.quickReplies(), size }));
    },
  };
  const body = await sections[tab]!();
  csp(res, `'self' ${config.githubWeb}`);
  page(req, res, "Администратор", A.adminFrame(tab, body, { clients: k.asks, services: k.failed, sites: k.reports, wa: await WC.unread() }));
});
web.get("/admin/users/:id", admin, async (req, res) => {
  const u = await D.client(idParam(req.params.id), thisMonth());
  if (!u) throw new UserError("Клиент не найден");
  const [meters, sites, services, payments, timeline, sessions, runner] = await Promise.all([usage(u), D.sitesOf(u.id), D.services(u.id), D.payments(u.id), D.timeline(u), one<{ n: number }>("select count(*)::int n from sessions where user_id = $1 and expires_at > now()", [u.id]), D.runnerState()]);
  page(req, res, u.name, A.adminFrame("clients", A.clientPage({ u, meters, sites, services, payments, timeline, sessions: sessions!.n, runner })));
});
web.get("/admin/export/:file", admin, async (req, res) => {
  const f = s(req.params.file);
  let rows: (string | number)[][];
  if (f === "clients.csv") rows = [["Имя", "Email", "Телефон", "Тариф", "Срок до", "Регистрация", "Подключил Claude", "Создал проект", "Опубликовал сайт", "Был в кабинете", "Источник", "Устройство", "Claude", "Сайтов", "Оплатил, тенге", "Заблокирован"],
    ...(await D.clients("", "", "new", thisMonth(), 0, 20_000)).filter((u) => !u.is_admin).map((u) => [u.name, u.email, u.phone, PLANS[u.plan].name, fmtDate(U.plan(u).until), ...[u.created_at, u.claude_at, u.project_at, u.live_at, u.last_seen_at].map((d) => (d ? `${fmtDate(d)} ${fmtDateTime(d).split(", ")[1]}` : "")), u.source, u.device, u.linked ? "да" : "нет", u.live, u.paid, u.blocked ? "да" : "нет"])];
  else if (f === "payments.csv") rows = [["Дата", "Клиент", "Email", "Тариф", "Месяцев", "Сумма, тенге", "Оплачено до"], ...(await D.payments(undefined, 20_000)).map((p) => [fmtDate(p.created_at), p.name, p.email, p.plan === "extra" ? "Пакет" : PLANS[p.plan as keyof typeof PLANS]?.name ?? p.plan, p.months, p.amount_kzt, fmtDate(p.paid_until)])];
  else throw new UserError("Такого файла нет");
  await audit(uid(req), "выгружены данные", f);
  res.set({ "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${f}"`, "Cache-Control": "no-store" }).send(D.csv(rows));
});
web.post("/admin/users/:id/note", admin, form, async (req, res) => {
  if (!(await one("update users set note = $1 where id = $2 returning id", [s(req.body?.note).trim().slice(0, 2000), idParam(req.params.id)]))) throw new UserError("Клиент не найден");
  res.redirect(303, card(req, "note"));
});
web.post("/admin/users/:id/logout", admin, async (req, res) => {
  const id = idParam(req.params.id), u = await one("select email from users where id = $1 and not is_admin", [id]);
  if (!u) throw new UserError("Клиент не найден");
  await tx(async (c) => { await U.revokeAll(id, c); await audit(uid(req), "входы завершены", u.email, c); });
  res.redirect(303, card(req));
});
/** Клиенттің беті: әрекеттен кейін сонда қайтамыз. */
const card = (req: Request, ok = "done") => `/admin/users/${idParam(req.params.id)}?ok=${ok}`;
web.post("/admin/selftest", admin, limit(10, 5), async (req, res) => {
  void selfTest().catch((e) => console.error("өзін-өзі тексеру", e.message));
  await audit(uid(req), "запущена проверка сервисов");
  res.redirect(303, "/admin?tab=server&ok=testing#checks");
});
web.post("/admin/whatsapp", admin, form, async (req, res) => { await setWhatsapp(s(req.body?.phone)); await audit(uid(req), "номер поддержки изменён", config.whatsapp); res.redirect(303, "/admin?tab=setup&ok=done"); });
/* WhatsApp: қосылу, ережелер, рассылка. */
const wa = (res: Response, at: string, ok = "done") => res.redirect(303, `/admin?tab=wa&v=${at}&ok=${ok}`);
web.post("/admin/wa", admin, limit(10, 20), form, async (req, res) => { await WA.saveWaba(req.body ?? {}); await audit(uid(req), "подключён Gupshup для WhatsApp"); wa(res, "rules"); });
web.post("/admin/wa/off", admin, async (req, res) => { await WA.dropWaba(); await audit(uid(req), "отключён Gupshup"); wa(res, "keys"); });
web.post("/admin/wa/rules", admin, form, async (req, res) => { await WA.saveRules(req.body ?? {}); await audit(uid(req), "изменены правила WhatsApp", WA.wabaOn() ? "отправка включена" : "отправка выключена"); wa(res, "rules"); });
web.post("/admin/wa/otp", admin, form, async (req, res) => { await WA.saveOtp(req.body ?? {}); await audit(uid(req), "подтверждение номера", WA.waRules().verify ? `включено, ${WA.waRules().way === "code" ? "кодом" : "сообщением"}` : "выключено"); wa(res, "otp"); });
web.post("/admin/wa/sync", admin, limit(10, 20), async (_req, res) => { await WA.syncTemplates().catch(() => {}); wa(res, "tpl"); });
web.post("/admin/wa/test", admin, limit(10, 10), form, async (req, res) => { await WA.testWaba(req.user!, s(req.body?.tpl)); wa(res, "tpl", "wa_test"); });
web.post("/admin/wa/campaign", admin, limit(10, 10), form, async (req, res) => { const n = await WA.campaign(uid(req), s(req.body?.to), s(req.body?.tpl)); await audit(uid(req), "запущена рассылка в WhatsApp", `получателей: ${n}`); wa(res, "send", "wa_go"); });
web.post("/admin/wa/campaign/:id/stop", admin, async (req, res) => { const n = await WA.stopCampaign(idParam(req.params.id)); await audit(uid(req), "остановлена рассылка в WhatsApp", `не отправлено: ${n.length}`); wa(res, "send"); });
web.post("/admin/wa/quick", admin, form, async (req, res) => { await WA.saveQuick(s(req.body?.quick)); wa(res, "tpl"); });
/** Чат: бет JSON сұрайды, ал JavaScript істемесе, кәдімгі форма жұмыс істейді. */
const inChat = (act: (req: Request) => Promise<void>, to: (req: Request) => string) => async (req: Request, res: Response) => {
  const json = req.get("accept") === "application/json";
  try { await act(req); } catch (e) { if (!json || !(e instanceof UserError)) throw e; return void res.status(400).json({ error: e.message }); }
  if (json) res.json({ ok: true }); else res.redirect(303, to(req));
};
const chatAt = (req: Request) => `/admin?tab=wa&phone=${s(req.body?.phone).replace(/\D/g, "")}`;
web.post("/admin/wa/chat", admin, limit(1, 60), form, inChat((req) => WC.reply(uid(req), s(req.body?.phone), s(req.body?.text), s(req.body?.quote)), chatAt));
web.post("/admin/wa/chat/tpl", admin, limit(1, 30), form, inChat((req) => WA.sendTemplate(uid(req), s(req.body?.phone).replace(/\D/g, ""), s(req.body?.tpl)), chatAt));
web.post("/admin/wa/chat/file", admin, limit(1, 20), express.raw({ type: () => true, limit: WC.FILE_MAX }), inChat((req) => WC.replyFile(uid(req), s(req.query.phone), s(req.query.name), Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0), s(req.query.caption)), () => "/admin?tab=wa"));
web.post("/admin/wa/read", admin, form, inChat((req) => WC.markRead(s(req.body?.phone)), chatAt));
web.post("/admin/wa/unread", admin, form, inChat((req) => WC.markUnread(s(req.body?.phone)), () => "/admin?tab=wa"));
web.get("/waba/file/:id", limit(1, 300), async (req, res) => {
  const id = s(req.params.id), f = /^[\w-]{20,64}$/.test(id) ? await WC.fileOf(id, !!req.user?.is_admin) : undefined;
  if (!f) return void res.status(404).type("text").send("Файл не найден");
  const show = WC.INLINE.test(f.type), size = f.data.length;
  res.set({ "Content-Type": show || f.type === "application/pdf" ? f.type : "application/octet-stream", "Content-Security-Policy": "default-src 'none'; sandbox", "Content-Disposition": `${show ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(f.name)}`, "Cache-Control": "private, max-age=86400", "X-Robots-Tag": "noindex", "Accept-Ranges": "bytes" });
  // Safari видео мен аудионы бөліктеп сұрайды.
  const r = req.range(size);
  if (Array.isArray(r) && r.type === "bytes" && r.length === 1) { const { start, end } = r[0]!; return void res.status(206).set("Content-Range", `bytes ${start}-${end}/${size}`).send(f.data.subarray(start, end + 1)); }
  res.send(f.data);
});
web.get("/admin/github/created", admin, async (req, res) => {
  if (G.readState(uid(req), s(req.query.state)) !== "app") throw new UserError("Ссылка устарела");
  await G.createApp(s(req.query.code), uid(req));
  res.redirect(303, "/admin?tab=setup&ok=gh_app");
});
web.post("/admin/users/:id/pay", admin, form, async (req, res) => {
  const sum = s(req.body?.amount).replace(/\s/g, "");
  const until = await U.recordPayment(idParam(req.params.id), { plan: s(req.body?.plan), months: Number(req.body?.months), amount: sum ? Number(sum) : undefined }, uid(req));
  console.log(`төлем: клиент #${req.params.id}, ${fmtDate(until)} дейін`);
  res.redirect(303, card(req, "paid"));
});
web.post("/admin/users/:id/extras", admin, form, async (req, res) => {
  const sum = s(req.body?.amount).replace(/\s/g, "");
  await U.setExtras(idParam(req.params.id), { memory: Number(req.body?.memory), database: Number(req.body?.database), amount: sum ? Number(sum) : undefined }, uid(req));
  res.redirect(303, card(req));
});
web.post("/admin/users/:id/trial", admin, async (req, res) => { await U.extendTrial(idParam(req.params.id), uid(req)); res.redirect(303, card(req)); });
web.post("/admin/users/:id/reset", admin, async (req, res) => {
  const u = await one<U.User>("select * from users where id = $1", [idParam(req.params.id)]);
  if (!u) throw new UserError("Клиент не найден");
  await audit(uid(req), "выдана ссылка для пароля", u.email);
  page(req, res, "Ссылка для пароля", V.resetLinkPage(await U.createReset(u.id), u));
});
web.post("/admin/users/:id/block", admin, async (req, res) => {
  const u = await one("update users set blocked = not blocked where id = $1 and not is_admin returning email, blocked", [idParam(req.params.id)]);
  if (u) await audit(uid(req), u.blocked ? "клиент заблокирован" : "клиент разблокирован", u.email);
  res.redirect(303, card(req));
});
web.post("/admin/users/:id/compute", admin, form, async (req, res) => {
  const id = idParam(req.params.id), mb = Number(req.body?.mb);
  if (!V.COMPUTE.includes(mb)) throw new UserError("Выберите объём памяти из списка");
  await tx(async (c) => {
    await q("select pg_advisory_xact_lock(727275)", [], c);
    const u = await one("select compute_mb, email from users where id = $1 for update", [id], c);
    if (!u) throw new UserError("Клиент не найден");
    const others = (await one("select coalesce(sum(compute_mb),0)::int n from users where id <> $1 and not system", [id], c)).n;
    if (mb > u.compute_mb && others + mb > config.serverComputeMb) throw new UserError(`На сервере не хватает памяти: другим клиентам выдано ${others} из ${config.serverComputeMb} МБ`);
    const used = await S.usedMb(id, c);
    if (mb < used) throw new UserError(`Клиент уже использует ${used} МБ. Сначала он должен удалить лишние сервисы`);
    await q("update users set compute_mb = $1 where id = $2", [mb, id], c);
    await audit(uid(req), "память изменена", `${u.email}: ${mb} МБ`, c);
  });
  res.redirect(303, card(req));
});
web.post("/admin/projects/:id/block", admin, form, async (req, res) => {
  const p = await one("update projects set blocked = not blocked where id = $1 returning slug, blocked", [idParam(req.params.id)]);
  if (p) await audit(uid(req), p.blocked ? "сайт закрыт" : "сайт снова открыт", p.slug);
  res.redirect(303, /^\d{1,18}$/.test(s(req.body?.user)) ? `/admin/users/${req.body.user}?ok=done` : "/admin?tab=sites&ok=done");
});
web.post("/admin/reports/:id/resolve", admin, async (req, res) => { await q("update reports set resolved = true where id = $1", [idParam(req.params.id)]); res.redirect(303, "/admin?tab=sites&ok=done"); });

web.use((req, res) => page(req, res, "Страница не найдена", V.errorPage("Страница не найдена", "Проверьте адрес."), { status: 404 }));
web.use((e: any, req: Request, res: Response, _n: NextFunction) => {
  if (res.headersSent) return void res.end();
  const known = e instanceof UserError;
  if (!known && !(e?.status >= 400 && e?.status < 500)) console.error("Веб қатесі", req.method, req.path, e);
  page(req, res, "Ошибка", V.errorPage(known ? "Не получилось" : "Произошла ошибка", known ? e.message : "Обновите страницу и попробуйте ещё раз."), { status: known ? 400 : e?.status >= 400 && e?.status < 500 ? e.status : 500 });
});
