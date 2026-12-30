import { wabaOn, welcomeOn } from "./waba.js";
import { guide } from "./start-views.js";
import type { Lang } from "./templates.js";
import { config } from "./config.js";
import type { Change, Deploy, FileState, Project } from "./projects.js";
import type { Account, App, Link, Status } from "./github.js";
import type { listProjects } from "./projects.js";
import { limits, monthly, PAID, PLANS, priceFor, type PlanId, trafficText } from "./plans.js";
import { asset } from "./assets.js";
import { type Health, type SiteError, LOG_FILTERS, LOG_RANGES, type LogRange, type LogFilter, type LogLine } from "./logs.js";
import type { Visits } from "./stats.js";
import { DB_PACK_GB, GB, MB, type Meter } from "./usage.js";
import { holdMb, isCode, isJob, PORT, serviceUrl, STATUS, TYPES, type Build, type listSandboxRuns, type Service, type ServiceType, type WorkflowRun } from "./services.js";
import { type Guide, GUIDES } from "./guides.js";
import { isUp, type ProductId, PRODUCTS } from "./products.js";
import { SPHERES } from "./prompts.js";
import { dialOf, exampleOf, MASK_JSON } from "./phones.js";
import { type Idea, IDEAS, low, showcase, soon, task } from "./showcase.js";
import { extraPrice, plan, type User, waitsMemory } from "./users.js";
import { dateFmt, fmtAgo, fmtDate, fmtDateTime, fmtKzt, fmtSize, fmtWhen, plural } from "./util.js";

/** Экрандалған HTML. html`` ішіне қойылған кез келген мәтін автоматты түрде экрандалады. */
class Html { constructor(readonly s: string) {} toString() { return this.s; } }
type V = Html | string | number | false | null | undefined | V[];
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const render = (v: V): string => (Array.isArray(v) ? v.map(render).join("") : v instanceof Html ? v.s : v === false || v == null ? "" : esc(String(v)));
export const html = (t: TemplateStringsArray, ...vals: V[]) => new Html(t.reduce((a, s, i) => a + s + (i < vals.length ? render(vals[i]) : ""), ""));

const B = config.brand;
export const wa = (text: string) => `https://wa.me/${config.whatsapp}?text=${encodeURIComponent(text)}`;
const trial = plural(config.trialDays, "день", "дня", "дней");
const logo = (href: string) => html`<a class="logo" href="${href}"><img src="${asset("logo.svg")}" width="140" height="28" alt="${B}"></a>`;


/** Мәзір белгілері. */
const GLYPH: Record<string, string> = {
  projects: "M12 3l9 5-9 5-9-5zM3 12.500l9 5 9-5M3 17l9 5 9-5", plan: "M3 6h18v12H3zM3 10h18M7 14.500h4", account: "M12 4a4 4 0 100 8 4 4 0 000-8zM4 21c1-8 15-8 16 0", faq: "M12 3a9 9 0 100 18 9 9 0 000-18zM9.500 9.500c0-3.500 5-3.500 5 0 0 2-2.500 2-2.500 4M12 16.800v.01", admin: "M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z",
  "": "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z", logs: "M4 5h16v14H4zM7.500 9.500l2.500 2.500-2.500 2.500M12.500 15h4", visits: "M4 4v16h16M8 16v-4M12 16V8M16 16v-6", files: "M6 3h8l5 5v13H6zM14 3v5h5",
  services: "M4 4h16v6H4zM4 14h16v6H4zM7.500 7h.01M7.500 17h.01", env: "M15.500 3.500a5 5 0 11-4.500 7.200L4 17.700V21h3v-2h2v-2h2l1.700-1.900M16.500 7.500h.01", domain: "M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18", settings: "M4 7h9M17 7h3M15 5a2 2 0 100 4 2 2 0 000-4zM4 17h3M11 17h9M9 15a2 2 0 100 4 2 2 0 000-4z",
};
/** Жоба бөлімдері. */
const SECTION = new Map<string, string>([["", "Обзор"], ["versions", "Версии"], ["logs", "Логи"], ["domain", "Домен и HTTPS"], ["visits", "Посетители"], ["files", "Файлы"], ["services", "Сервисы"], ["env", "Переменные"], ["settings", "Настройки"]]);
export const tabOf = (t: string) => (SECTION.has(t) ? t : "");
const EYE = "M2 12s4-6.500 10-6.500S22 12 22 12s-4 6.500-10 6.500S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z", COPY = "M9 9h11v11H9zM5 15H4V4h11v1";
export interface ProjectNav { slug: string; title: string; tab: string; page?: string }
const line = (d: string) => html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
const tabUrl = (n: ProjectNav, t: string) => `/projects/${n.slug}${t && `?tab=${t}`}`;
/** Жоба бөлімдерінің жолағы: компьютерде мәліметтердің астында, телефонда ең жоғарыда. */
const projectTabs = (n: ProjectNav) => html`<nav class="sub" aria-label="Разделы проекта">${[...SECTION].map(([t, name]) => html`<a href="${tabUrl(n, t)}"${t === n.tab ? html` aria-current="page"` : ""}>${name}</a>`)}</nav>`;
export interface Flash { kind: "ok" | "err"; text: string }

/** Іздеуге шығатын беттің мәліметі. seo жоқ бет (кабинет, кіру, қате) іздеуге шықпайды. */
export interface Seo { path: string; lang?: "ru" | "kk"; pair?: string; article?: string; ld?: object[] }
/** Іздеу жүйелеріне арналған дерек: скрипт емес, орындалмайды. «<» ауыстырылады, сондықтан ішінен тег шыға алмайды. */
const jsonLd = (d: object) => new Html(`<script type="application/ld+json">${JSON.stringify(d).replace(/</g, "\\u003c")}</script>`);
const seoHead = (x: Seo, title: string, description: string) => {
  const url = config.origin + x.path, img = `${config.origin}/assets/og.png`, kk = x.lang === "kk";
  return html`<link rel="canonical" href="${url}">${x.pair && html`<link rel="alternate" hreflang="${kk ? "kk" : "ru"}" href="${url}"><link rel="alternate" hreflang="${kk ? "ru" : "kk"}" href="${config.origin + x.pair}">`}
<meta property="og:type" content="${x.article ? "article" : "website"}"><meta property="og:site_name" content="${B}"><meta property="og:locale" content="${kk ? "kk_KZ" : "ru_RU"}"><meta property="og:url" content="${url}"><meta property="og:title" content="${title}"><meta property="og:description" content="${description}"><meta property="og:image" content="${img}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="${B}"><meta name="twitter:card" content="summary_large_image">${(x.ld ?? []).map(jsonLd)}`;
};

const NEW = (id: ProductId) => !isUp(id) && html`<em>Скоро</em>`;
/** Ашық беттердің шапкасы: өнімдер мәзірі мен ақпарат беттері. */
const topBar = (u: User | undefined) => html`<header class="head"><div class="top wrap">${logo("/")}<nav aria-label="Основное меню"><details class="drop"><summary>Сервисы ${line("M6 9l6 6 6-6")}</summary><div class="drop-in"><ul>${PRODUCTS.map((p) => html`<li><a href="/products/${p.slug}"><i>${icon(p.id)}</i><span><b>${p.name}${NEW(p.id)}</b><small>${p.short}</small></span></a></li>`)}</ul><p><a href="/products">Все сервисы</a></p></div></details><details class="drop"><summary>Ресурсы ${line("M6 9l6 6 6-6")}</summary><div class="drop-in drop-res"><p class="d-head"><b>Готовые промпты</b><small>Скопируйте и вставьте в чат Claude</small></p><ul>${SPHERES.map((x) => html`<li><a href="/prompts#${x.id}"><span><b>${x.name}</b><small>${x.note}</small></span></a></li>`)}</ul><p class="d-end"><a href="/prompts">Все промпты</a><a href="/docs">Документация</a><a href="/guide/claude-site">Как опубликовать сайт</a><a href="/faq">Вопросы и ответы</a></p></div></details><a class="opt" href="/tariffs">Тарифы</a></nav>
<div class="top-end">${u ? html`<a class="btn" href="/dashboard">Панель</a>` : html`<a class="btn line" href="/login">Войти</a><a class="btn" href="/signup">Начать</a>`}<details class="burger"><summary aria-label="Меню"><i></i></summary><nav aria-label="Меню"><p>Сервисы</p><div class="b-two">${PRODUCTS.map((p) => html`<a href="/products/${p.slug}">${p.name}</a>`)}</div><p>Ресурсы</p><a href="/prompts">Готовые промпты</a><a href="/docs">Документация</a><a href="/faq">Вопросы и ответы</a><a href="/tariffs">Тарифы</a>${!u && html`<a href="/login">Войти</a>`}</nav></details></div></div></header>`;
const bottom = (links: Html) => html`<footer class="foot"><div class="wrap"><div class="f-cols"><div class="f-me">${logo("/")}<p>Облачная платформа для проектов, созданных в Claude.${config.serverInKz && ` Сервер: ${config.region}.`}</p><a class="btn line" href="/status">Статус сервисов</a></div>
<nav aria-label="Сервисы"><b>Сервисы</b>${PRODUCTS.map((p) => html`<a href="/products/${p.slug}">${p.name}</a>`)}</nav>
<nav aria-label="Платформа"><b>Платформа</b><a href="/#panel">Возможности</a><a href="/products">Все сервисы</a><a href="/tariffs">Тарифы</a><a href="/security">Безопасность</a><a href="/#access">Доступ Claude</a><a href="/status">Статус</a></nav>
<nav aria-label="Ресурсы"><b>Ресурсы</b><a href="/prompts">Готовые промпты</a><a href="/docs">Документация</a><a href="/faq">Вопросы и ответы</a>${GUIDES.map((g) => html`<a href="${g.path}"${g.lang === "kk" ? html` lang="kk"` : ""}>${g.short}</a>`)}</nav>
<nav aria-label="Документы"><b>Документы и помощь</b>${links}</nav></div><p class="legal">${config.legalName && `${config.legalName}. `}${B} является независимой платформой. Claude и его логотип принадлежат компании Anthropic, она не участвует в работе ${B}.</p></div></footer>`;

export function layout(o: { title: string; user?: User | undefined; body: Html; project?: ProjectNav; flash?: Flash | undefined; bare?: boolean; pub?: boolean; description?: string; at?: number; seo?: Seo | undefined }): string {
  const u = o.user;
  const flash = o.flash && html`<p class="flash ${o.flash.kind}" role="status">${o.flash.text}</p>`;
  const links = html`<a href="/terms">Условия</a><a href="/privacy">Конфиденциальность</a><a href="/report">Пожаловаться на сайт</a>${config.whatsapp && html`<a href="${wa("Здравствуйте! ")}">WhatsApp</a>`}`;
  const page = u && !o.bare && !o.pub
    ? html`<div class="shell"><aside class="side">${logo("/dashboard")}
<nav aria-label="Панель"><a href="/dashboard">${line(GLYPH.projects!)}Проекты</a><a href="/connect">${claudeMark(17)}${u.claude?.state === "on" ? html`Claude<span class="dot">Подключён</span>` : html`<span><span class="w">Подключить </span>Claude</span>`}</a><a href="/plan">${line(GLYPH.plan!)}Тариф</a><a href="/faq">${line(GLYPH.faq!)}Помощь</a>${u.is_admin && html`<a href="/admin">${line(GLYPH.admin!)}Админ</a>`}</nav>
<div class="side-foot">${links}</div></aside>
<div class="body"><header class="rail"><p class="path">${o.project ? html`<a href="/dashboard">Проекты</a>${o.project.tab || o.project.page ? html`<a href="${tabUrl(o.project, "")}">${o.project.slug}</a>` : html`<span>${o.project.slug}</span>`}${o.project.page && o.project.tab && html`<a href="${tabUrl(o.project, o.project.tab)}">${SECTION.get(o.project.tab)}</a>`}${o.project.page ? html`<span>${o.project.page}</span>` : o.project.tab && html`<span>${SECTION.get(o.project.tab)}</span>`}` : html`<span>${o.title.split(" | ")[0]}</span>`}</p><details class="acct"><summary aria-label="Аккаунт ${u.email}"><i aria-hidden="true">${(u.name || u.email).trim().slice(0, 1).toUpperCase()}</i><span>${u.email}</span>${line("M6 9l6 6 6-6")}</summary>
<div class="acct-menu"><p><b>${u.name}</b><small>${u.email}</small></p><a href="/account">${line(GLYPH.settings!)}Настройки аккаунта</a><a href="/account#password">${line("M7 11V8a5 5 0 0110 0v3M5 11h14v9H5zM12 15v2")}Сменить пароль</a><a href="/plan">${line(GLYPH.plan!)}Тариф и оплата</a>
<form method="post" action="/logout"><input type="hidden" name="to" value="login"><button>${line("M4 8h13l-3-3M20 16H7l3 3")}Войти в другой аккаунт</button></form><form method="post" action="/logout"><button>${line("M14 4H5v16h9M10 12h10M17 8l4 4-4 4")}Выйти</button></form></div></details></header>
<main id="main" class="work">${flash}${o.project?.page && projectTabs(o.project)}${o.body}</main></div></div>`
    : html`${topBar(u)}
<main id="main"${o.bare ? "" : html` class="wrap page"`}>${flash}${o.body}</main>
${bottom(links)}`;
  return "<!doctype html>" + html`<html lang="${o.seo?.lang ?? "ru"}"${u && o.at ? html` data-t="${String(o.at)}"` : ""}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#ffffff"><meta name="color-scheme" content="light"><meta name="format-detection" content="telephone=no">
<title>${o.title}</title>${o.description && html`<meta name="description" content="${o.description}">`}${o.seo ? seoHead(o.seo, o.title, o.description ?? "") : html`<meta name="robots" content="noindex">`}
<link rel="icon" href="${asset("icon.svg")}" type="image/svg+xml"><link rel="apple-touch-icon" href="${asset("icon-180.png")}"><link rel="stylesheet" href="${asset("style.css")}">${["cyrillic", "latin"].map((x) => html`<link rel="preload" href="/assets/fonts/inter-${x}-wght-normal.woff2" as="font" type="font/woff2" crossorigin>`)}<script src="${asset("app.js")}" defer></script></head><body>
<a class="skip" href="#main">К содержанию</a>${page}</body></html>`.s;
}

/** Клиент домендерінде көрсетілетін дербес бет. */
export const notice = (title: string, body: string) => "<!doctype html>" + html`<html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-content:center;padding:24px;box-sizing:border-box;font:18px/1.5 system-ui,sans-serif;color:#000;background:#fff}h1{font-size:32px;font-weight:600;letter-spacing:-.03em;line-height:1.15;margin:0 0 8px}p{margin:0;max-width:46ch}a{color:#0d0d0d}footer{margin-top:32px;font-size:15px}</style>
<h1>${title}</h1><p>${body}</p><footer><a href="${config.origin}">${B}</a></footer></html>`.s;

/* ---------- Ашық беттер ---------- */

const live = html`<span class="live">Live</span>`;
/** Жарияланған статикалық сайт: index.html міндетті, сондықтан басты беті әрқашан 200 қайтарады. */
const live200 = html`<span class="live mono">Live · 200 OK</span>`;
/** Claude белгісі: иесі берген файл, өзгертілмей қолданылады. */
export const claudeMark = (n: number) => html`<img src="${asset("claude.webp")}" width="${n}" height="${n}" alt="">`;
/** Басты беттегі түсіндірме: үш қадам қатар, дайын күйінде тұрады. Анимациясы тек бір рет, баяу шығу. */
const ASK = { ask: `Сделай магазин одежды и опубликуй на ${B}`, slug: "store" };
/** Үшінші қадамдағы дүкен: ақ фондағы жеңіл макет, фотосыз. Бағасы жазылмайды. */
const CART = html`<svg viewBox="0 0 24 24"><path d="M6 8h12l1 12H5zM9 8V7a3 3 0 016 0v1"/></svg>`;
const WEAR = ["M9 3L3 6.500 5 11l2.500-1v11h9V10l2.500 1 2-4.500L15 3c-1 2.500-5 2.500-6 0z", "M9 4c0-3 6-3 6 0l4 3 2 11-3 .500-1.500-6V21h-9v-8.500L6 18.500 3 18 5 7z", "M7 3h10l1.500 18h-4.500L12 9.500 10 21H5.500z"];
const wear = html`<div class="shop"><p class="s-top"><b>Store</b><s></s><s></s><span>${CART}<em></em></span></p>
<div class="s-ban"><div><b>Новая коллекция</b><u></u><i>Смотреть</i></div><svg viewBox="0 0 24 24"><path d="${WEAR[0]}"/></svg></div>
<ul>${WEAR.map((d, k) => html`<li><div><svg viewBox="0 0 24 24"><path d="${d}"/></svg></div><u></u><u></u><i${k === 1 ? html` class="in"` : ""}><svg viewBox="0 0 24 24"><path d="${k === 1 ? "M6 12.500l4 4 8-9" : "M12 6v12M6 12h12"}"/></svg></i></li>`)}</ul></div>`;
const stage = () => { const at = config.siteLabel(ASK.slug), step = (n: number, title: string, text: string, box: Html) => html`<li><h3><i>${n}</i>${title}</h3><p class="h-say">${text}</p>${box}</li>`; return html`<div class="how" id="stage"><h2>От сообщения до готового сайта за три шага</h2><ol>
${step(1, "Опишите сайт в Claude", "Напишите обычными словами, код не нужен.", html`<div class="h-box h-chat" aria-hidden="true"><p class="h-me">${ASK.ask}</p><p class="h-ai">${claudeMark(20)}<span>Сайт готов, публикую на ${B}</span></p><p class="h-act"><img src="${asset("icon.svg")}" width="32" height="32" alt=""><span><b>${B}</b><small>12 файлов получено</small></span><i></i></p></div>`)}
${step(2, `${B} его опубликует`, "Сервер, адрес и HTTPS подключаются сами.", html`<div class="h-box h-srv" aria-hidden="true"><p><b>Публикация</b><span>Готово</span></p><ul>${[["Файлы загружены", "12 файлов"], ["Адрес выдан", at], ["HTTPS включён", "защищено"], ["Сайт работает", "200 OK"]].map(([t, d]) => html`<li>${t}<code>${d}</code></li>`)}</ul></div>`)}
${step(3, "Отправьте ссылку людям", "Сайт сразу открывается на телефоне и компьютере.", html`<div class="h-box h-site" aria-hidden="true"><p class="h-url"><b><svg viewBox="0 0 24 24"><path d="M7.500 11V8a4.500 4.500 0 019 0v3M5.500 11h13v9h-13z"/></svg><span>${at}</span><i></i></b></p>${wear}</div>`)}</ol></div>`; };
export const landing = (u?: User) => html`
<section class="hero wrap"><div class="hero-in"><div><h1><span>Создавайте в <em>${claudeMark(48)}Claude</em>.</span> <span>Запускайте на ${config.brand}.</span></h1>
<p class="lead">Облачная платформа для <span class="nw">AI-проектов</span>: готовая ссылка tapcloud.dev, версии, логи и мониторинг в одном окне.</p>
<p class="cta"><a class="btn big with-c" href="${u ? "/connect" : "/signup"}">Начать бесплатно</a><small>${trial} бесплатно, карта не нужна</small></p></div><svg class="wire" id="wire" aria-hidden="true"><defs><linearGradient id="wire-c" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#10b981"/><stop offset=".3" stop-color="#10b981"/><stop offset=".4" stop-color="#f0683c"/><stop offset=".5" stop-color="#f0683c"/><stop offset=".6" stop-color="#10b981"/><stop offset="1" stop-color="#10b981"/></linearGradient></defs><path class="w-line"/><path class="w-end" pathLength="100"/><path class="w-run" pathLength="100"/><path class="w-run w-two" pathLength="100"/>${[0, 1, 2, 3, 4].map((n) => html`<g${n === 2 ? html` class="hot"` : ""}><circle r="7"/><circle r="2.7"/></g>`)}</svg>${serverPic(true)}</div>
${stage()}</section>
${showcase()}
<section id="faq" class="wrap band tint faq"><h2>Вопросы</h2><div>
${FIRST()}<p><a href="/faq">Все вопросы и ответы</a></p></div></section>
<section class="end"><div class="wrap"><h2>Сделайте первый сайт сегодня</h2><p class="cta"><a class="btn big inv" href="/signup">Начать бесплатно</a></p></div></section>`;

/** Бағасы: басты бетте де, FAQ-та да бірдей тұрады. */
const PRICE = () => html`<details><summary>Сколько это стоит?</summary><p>Первые ${trial} бесплатно, карта не нужна. Дальше платно: тарифы видны в панели после регистрации${config.whatsapp && html`, её можно <a href="${wa(`Здравствуйте! Сколько стоит ${B}?`)}">узнать в WhatsApp</a>`}. Автоматических списаний нет.</p></details>`;
/** Басты бет: бірінші рет келген адамның сұрақтары. */
const FIRST = () => html`<details><summary>Нужно ли уметь программировать?</summary><p>Нет. Вы пишете обычными словами, а код пишет Claude.</p></details>
<details><summary>Что такое Claude?</summary><p>Это искусственный интеллект, с которым переписываются в чате. Аккаунт создаётся бесплатно на сайте claude.ai, затем его один раз подключают к ${B} в личном кабинете.</p></details>
${PRICE()}
<details><summary>А если результат не понравится?</summary><p>Напишите Claude, что именно изменить. Можно и вернуть прошлую версию сайта.</p></details>`;
/** FAQ бетінің бірінші бөлімі. */
const GENERAL = () => html`${PRICE()}
<details><summary>Нужно ли отдельно платить за Claude?</summary><p>Начать можно с бесплатным аккаунтом Claude, но у него небольшие лимиты. Для частой работы может понадобиться платный тариф Claude. Его оплачивают напрямую компании Anthropic.</p></details>
<details><summary>Что будет, если не продлить тариф?</summary><p>Сайт остановится, но код сохранится. Его можно скачать архивом, а после оплаты сайт сразу заработает снова.</p></details>
<details><summary>${B} связан с Anthropic?</summary><p>Нет. Мы независимая платформа, а Claude разрабатывает компания Anthropic.</p></details>`;
export const faqPage = (u: User | undefined) => html`<div class="faq-page"><h1>Вопросы и ответы</h1><p>Подробности о сервисах, переменных и лимитах есть в <a href="/docs">документации</a>.</p>
<nav class="chips" aria-label="Темы"><a href="#start">Начало и оплата</a><a href="#claude">Claude</a><a href="#site">Мой сайт</a><a href="#data">Файлы и данные</a></nav>
<section id="start"><h2>Начало и оплата</h2>${GENERAL()}
<details><summary>Как оплатить?</summary><p>Откройте <a href="/plan">раздел «Тариф»</a>, выберите подходящий и отправьте заявку. Мы свяжемся с вами по телефону из аккаунта. Оплата вперёд, на месяц или на год.</p></details></section>
<section id="claude"><h2>Claude</h2>
<details><summary>Как подключить Claude?</summary><p>Войдите в личный кабинет и откройте раздел <a href="/connect">«Подключить Claude»</a>: там кнопка и короткое видео. Это делается один раз.</p></details>
<details><summary>Claude не видит ${B} в чате</summary><p>В окне чата нажмите «+», откройте «Коннекторы» (Connectors) и включите ${B}. Затем повторите просьбу.</p></details>
<details><summary>Claude спрашивает разрешение на каждое действие</summary><p>Это обычная защита. Нажмите «Разрешить» (Allow). Если доверяете ${B}, выберите «Разрешать всегда» (Allow always), и вопросов станет меньше.</p></details>
<details><summary>Плагин добавлен, но написано «Не подключено»</summary><p>Остался один шаг. Откройте плагин ${B} в Claude и нажмите «Подключить»: вверху или в строке ${B}, подойдёт любая кнопка. Затем на странице ${B} нажмите «Разрешить».</p></details>
<details><summary>Не добавляется новый коннектор</summary><p>На бесплатном тарифе Claude доступен только один свой коннектор. Удалите старый или перейдите на платный тариф Claude.</p></details>
<details><summary>Страница входа долго открывается или выдаёт ошибку</summary><p>Откройте <a href="/">главную страницу ${B}</a>, дождитесь загрузки и нажмите «Подключить» (Connect) в Claude ещё раз.</p></details>
${u && html`<details><summary>Я работаю в Claude Code</summary><p>Выполните команду, затем введите /mcp и войдите:</p>${copyBox(`claude mcp add --transport http ${B.toLowerCase().replace(/[^a-z0-9]+/g, "-")} ${config.mcpUrl.href}`)}</details>`}</section>
<section id="site"><h2>Мой сайт</h2>
<details><summary>Как изменить сайт?</summary><p>Напишите в чате Claude обычными словами, например: «Поменяй телефон на сайте и опубликуй на ${B}». Сайт обновится сразу после публикации.</p></details>
<details><summary>Сайт испортился после правки. Что делать?</summary><p>Откройте проект и раздел «Версии», и нажмите «Откатить» рядом с нужной. Хранятся последние ${config.keepVersions} версий.</p></details>
<details><summary>Claude внёс правки, а на сайте всё по-старому</summary><p>Скорее всего, правки не опубликованы. Откройте проект: если есть неопубликованные изменения, нажмите «Опубликовать». Потом обновите страницу сайта.</p></details>
<details><summary>Как добавить свои фото?</summary><p>Отправьте их Claude в чат и напишите, куда поставить. Если снимков много или они большие, соберите их в ZIP и загрузите в проекте, раздел «Файлы», затем напишите Claude: «Поставь на сайт фото из архива».</p></details>
<details><summary>Можно ли поставить свой домен?</summary><p>Да. Купите домен у регистратора, затем добавьте его в проекте, в разделе «Свой домен». Там же написано, какие записи внести.</p></details>
<details><summary>Как временно закрыть сайт?</summary><p>Откройте проект, раздел «Настройки», и нажмите «Закрыть сайт». Файлы и версии сохранятся, открыть можно в любой момент.</p></details>
<details><summary>Можно ли сделать регистрацию, базу данных или Telegram-бота?</summary><p>Да, для этого нужен серверный код. Он входит в платные тарифы. Что именно можно подключить, описано на странице <a href="/products">«Сервисы»</a>.</p></details></section>
<section id="data"><h2>Файлы и данные</h2>
<details><summary>У меня уже есть готовый сайт. Как его перенести?</summary><p>Создайте пустой проект, откройте раздел «Файлы» и загрузите архив ZIP. Подойдёт сайт на HTML, CSS и JavaScript, до ${fmtSize(config.maxProjectBytes)}.</p></details>
<details><summary>Можно ли связать проект с GitHub?</summary><p>Да. Откройте проект, раздел «Файлы», и нажмите «Подключить GitHub». Можно забрать файлы из репозитория, отправить изменения коммитом и включить публикацию при каждом push. Нужна уже собранная версия сайта: HTML, CSS и JavaScript.</p></details>
<details><summary>Как скачать свой сайт?</summary><p>В проекте, раздел «Файлы», есть кнопка «Скачать всё архивом».</p></details>
${config.serverInKz && html`<details><summary>Где находится сервер?</summary><p>${config.region}. Посетителям из Казахстана не нужно ждать ответа из-за границы.</p></details>`}
<details><summary>Кто видит мои проекты?</summary><p>В панели их видите только вы. Сам сайт открыт всем, у кого есть ссылка, поэтому не храните в его файлах пароли и секретные ключи.</p></details>
<details><summary>Как удалить аккаунт?</summary><p>В разделе <a href="/account">«Аккаунт»</a>. Все проекты и личные данные удалятся навсегда.</p></details></section>
<section class="ask"><h2>Не нашли ответ?</h2>${config.whatsapp ? html`<p>Напишите нам, поможем.</p><a class="btn" href="${wa(`Здравствуйте! У меня вопрос про ${B}.`)}">Написать в WhatsApp</a>` : html`<p>Спросите у Claude прямо в чате: он видит ваши проекты и подскажет.</p>${u?.claude?.state === "on" && html`<a class="btn" href="https://claude.ai/new" target="_blank" rel="noopener">Открыть Claude</a>`}`}</section></div>`;

export const field = (label: string, name: string, attrs: Html, hint?: string, error?: string | false) => html`<label>${label}<input name="${name}" ${attrs}${error ? html` aria-invalid="true" aria-describedby="e-${name}"` : ""}>${hint && html`<small>${hint}</small>`}${error && html`<small class="fe" id="e-${name}" role="alert">${error}</small>`}</label>`;
/** Нөмір өрісі: үлгісі елге қарай, пішімдеуі public/app.js ішінде. */
export const telAttrs = (country: string) => html`type="tel" inputmode="tel" autocomplete="tel" data-tel="${dialOf(country)}" data-masks="${MASK_JSON}" placeholder="${exampleOf(country)}"`;
/** Сервер қайтарған қате қай өріске қатысты: соның астында тұрады. Ешқайсысына қатысы жоғы жоғарыда шығады. */
const errorAt = (e = "") => (/^(Неверный|Пароль)/.test(e) ? "password" : /^(Проверьте|Этот) email/.test(e) ? "email" : /^Укажите имя/.test(e) ? "name" : /^(Укажите|Этот) номер/.test(e) ? "phone" : "");

/** Claude ішінен келген адам қай қадамда тұрғанын көреді. */
const fromClaude = (next: string) => next.startsWith("/connect/approve");
const joinSteps = (now: 1 | 2) => html`<ol class="join" aria-label="Подключение Claude, шаг ${now} из 2"><li${now === 1 ? html` aria-current="step"` : html` class="done"`}>Аккаунт ${B}</li><li${now === 2 ? html` aria-current="step"` : ""}>Доступ для Claude</li></ol>`;
const serverPic = (first = false) => html`<div class="server" aria-hidden="true"><img src="${asset("server.webp")}" width="1000" height="1068" alt="" ${first ? html`fetchpriority="high"` : html`loading="lazy"`}><svg viewBox="236 236 1470 1570"><ellipse class="q0" cx="500" cy="633" rx="9" ry="12"/><ellipse class="q3" cx="500" cy="1075" rx="9" ry="12"/><ellipse class="q0" cx="500" cy="1222" rx="9" ry="12"/><ellipse class="q1" cx="500" cy="1370" rx="9" ry="12"/><ellipse class="q2" cx="1024" cy="868" rx="10" ry="13"/><ellipse class="q3" cx="1024" cy="1016" rx="10" ry="13"/><ellipse class="q0" cx="1024" cy="1164" rx="10" ry="13"/><ellipse class="q1" cx="1024" cy="1312" rx="10" ry="13"/><ellipse class="q2" cx="1024" cy="1460" rx="10" ry="13"/><ellipse class="q3" cx="1024" cy="1608" rx="10" ry="13"/><path class="f1" pathLength="100" d="M369 850V935Q371 1004 420 1033L474 1064"/><path class="f2" pathLength="100" d="M369 960V1088Q371 1140 422 1168L450 1184"/><path class="f3" pathLength="100" d="M1373 825L1517 908Q1562 938 1562 1000V1096"/><path class="f4" pathLength="100" d="M1291 876L1360 915Q1409 948 1409 1010V1178"/><path class="f5" pathLength="100" d="M1055 1298L1133 1343Q1185 1370 1235 1344L1280 1318"/></svg></div>`;
/** Кіру беттерінің ортақ түрі: ортадағы бір карточка. */
const auth = (form: Html) => html`<div class="auth">${logo("/")}<div class="auth-in">${form}</div><p class="auth-foot"><a href="/">На главную</a><a href="/terms">Условия</a><a href="/privacy">Конфиденциальность</a>${config.whatsapp && html`<a href="${wa("Здравствуйте! ")}">WhatsApp</a>`}</p></div>`;
const authTabs = (now: "login" | "signup", next: string) => { const q = next ? `?next=${encodeURIComponent(next)}` : ""; return html`<nav class="auth-tabs" aria-label="Вход или регистрация"><a href="/login${q}"${now === "login" ? html` aria-current="page"` : ""}>Вход</a><a href="/signup${q}"${now === "signup" ? html` aria-current="page"` : ""}>Регистрация</a></nav>`; };
const authError = (text?: string) => text && html`<p class="flash err" role="alert">${text}</p>`;
export const registerPage = (v: Record<string, string>, next: string, error?: string, country = "KZ") => auth(html`${fromClaude(next) && joinSteps(1)}${authTabs("signup", next)}<h1>${fromClaude(next) ? "Claude почти подключён" : "Создать аккаунт"}</h1><p>${fromClaude(next) ? html`Создайте аккаунт ${B}, в нём будут храниться ваши проекты. ${trial} бесплатно.` : html`${trial} бесплатно, карта не нужна. Если не продлите, ничего не спишется, сайт просто остановится.`}</p>${!errorAt(error) && authError(error)}
<form method="post" action="/signup"><input type="hidden" name="next" value="${next}">
${field("Имя", "name", html`required maxlength="80" autocomplete="name" value="${v.name}"`, undefined, errorAt(error) === "name" && error)}${field("Телефон с WhatsApp", "phone", html`required ${telAttrs(country)} value="${v.phone}"`, undefined, errorAt(error) === "phone" && error)}
${field("Email", "email", html`required type="email" autocomplete="email" inputmode="email" autocapitalize="none" spellcheck="false" placeholder="name@mail.kz" value="${v.email}"`, undefined, errorAt(error) === "email" && error)}
${field("Пароль", "password", html`required type="password" minlength="8" autocomplete="new-password"`, "Не короче 8 символов", errorAt(error) === "password" && error)}
<label class="check"><input type="checkbox" name="terms" value="1" required><span>Принимаю <a href="/terms" target="_blank">условия использования</a> и согласен на <a href="/privacy" target="_blank">обработку персональных данных</a></span></label>
${welcomeOn() && html`<label class="check"><input type="checkbox" name="wa" value="1"${v.wa ? html` checked` : ""}><span>Присылайте в WhatsApp видеоинструкцию, напоминания и новости. Отказаться можно в любой момент</span></label>`}<button class="btn big">${fromClaude(next) ? "Создать и продолжить" : "Создать аккаунт"}</button></form>`);

export const loginPage = (email: string, next: string, error?: string) => auth(html`${fromClaude(next) && joinSteps(1)}${authTabs("login", next)}<h1>${fromClaude(next) ? "Войдите, чтобы подключить Claude" : "С возвращением"}</h1>${!errorAt(error) && authError(error)}<form method="post" action="/login"><input type="hidden" name="next" value="${next}">
${field("Email", "email", html`required type="email" autocomplete="email" inputmode="email" autocapitalize="none" spellcheck="false" value="${email}"`, undefined, errorAt(error) === "email" && error)}${field("Пароль", "password", html`required type="password" autocomplete="current-password"`, undefined, errorAt(error) === "password" && error)}
<button class="btn big">Войти</button></form><p class="auth-help">Забыли пароль? ${config.whatsapp ? html`<a href="${wa("Здравствуйте! Я забыл пароль. Мой email: ")}">Напишите в WhatsApp</a>, пришлём ссылку для нового.` : "Напишите в поддержку."}</p>`);

export const resetPage = (t: string) => auth(html`<h1>Новый пароль</h1><p>После сохранения войдите с ним заново.</p><form method="post" action="/reset"><input type="hidden" name="token" value="${t}">${field("Новый пароль", "password", html`required type="password" minlength="8" autocomplete="new-password"`, "Не короче 8 символов")}<button class="btn big">Сохранить пароль</button></form>`);

export const reportPage = (site: string) => html`<div class="form-page"><h1>Пожаловаться на сайт</h1><p>Сообщите о мошенничестве, чужом бренде или незаконном содержании. Мы проверим сайт и закроем его, если он нарушает правила.</p><form method="post" action="/report">
${field("Адрес сайта", "site", html`required maxlength="300" value="${site}"`)}<label>Что случилось?<textarea name="reason" required maxlength="2000" rows="5"></textarea></label>${field("Как с вами связаться (необязательно)", "contact", html`maxlength="200"`)}<button class="btn big">Отправить жалобу</button></form></div>`;

export const errorPage = (title: string, text: string) => html`<div class="form-page"><h1>${title}</h1><p>${text}</p><p><a href="/">На главную</a></p></div>`;

/* ---------- Панель ---------- */

const planBar = (u: User) => {
  const p = plan(u);
  if (u.is_admin || (p.active && !p.notice)) return null;
  return html`<div class="plan ${!p.active ? "off" : p.notice ? "warn" : ""}"><p><b>${!p.active ? "Срок закончился" : p.paid ? `Тариф «${PLANS[u.plan].name}»` : "Пробный период"}</b> ${p.active ? html`до ${fmtDate(p.until)}, ещё ${plural(p.daysLeft, "день", "дня", "дней")}` : p.notice}</p>
${u.wants_plan ? html`<a href="/plan">Заявка на «${PLANS[u.wants_plan].name}» отправлена</a>` : html`<a class="btn ${p.active && !p.notice ? "line" : ""}" href="/plan">${p.paid ? "Продлить" : "Выбрать тариф"}</a>`}</div>`;
};

const pct = (m: Meter) => Math.round((m.used / m.limit) * 100);
/** Бітуге жақын ресурстар: 80%-дан бастап ескертеміз. */
const nearLimit = (m: Meter[]) => m.filter((x) => pct(x) >= 80);
const HELP: Record<Meter["key"], string> = {
  disk: "Когда место закончится, сайт продолжит работать, но новые файлы не загрузятся.", traffic: "Если закончится, видео и большие файлы перестанут открываться до конца месяца. При большом превышении остановится и сайт.",
  memory: "Каждый сервис занимает 256 МБ, быстрая память 96 МБ.", db: "Если закончится, база станет доступна только для чтения. Данные не удаляются.",
};
const meters = (ms: Meter[]) => html`<div class="meters">${ms.map((m) => html`<div class="${pct(m) >= 100 ? "full" : pct(m) >= 80 ? "near" : ""}"><p><b>${m.name}</b><span>${fmtSize(m.used)} из ${fmtSize(m.limit)}</span></p><progress max="100" value="${Math.min(100, pct(m))}" aria-label="${m.name}: ${pct(m)}%"></progress><small>${HELP[m.key]}</small></div>`)}</div>`;

/** Баға тек кабинетте көрінеді, ашық беттерде жазылмайды. */
export const planPage = (u: User, use: Meter[], disks: { slug: string; title: string; size: number; versions: number }[], projects: number, free: number) => {
  const p = plan(u);
  const has = (id: PlanId): [string, "yes" | "no"][] => [
    [plural(PLANS[id].projects, "сайт", "сайта", "сайтов"), "yes"], [`${fmtSize(PLANS[id].diskMb * MB)} для файлов`, "yes"], [`${trafficText(PLANS[id].trafficGb)} трафика в месяц`, "yes"], ["Публикация через Claude", "yes"], [`Возврат к любой из ${config.keepVersions} версий`, "yes"], ["Статистика посетителей", "yes"],
    ["Свой домен, например myshop.kz", PLANS[id].domain ? "yes" : "no"],
    [`Сервер, база данных, боты: ${fmtSize(PLANS[id].computeMb * MB)} памяти`, "yes"],
  ];
  return html`<h1>Тариф</h1>
${u.is_admin ? html`<p>Вы администратор, ограничений нет.</p>` : facts([["Сейчас", p.paid ? PLANS[u.plan].name : "Пробный период"], [p.active ? "Действует до" : "Закончился", fmtDate(p.until)], ["Осталось", p.active ? plural(p.daysLeft, "день", "дня", "дней") : "0 дней"], ["Сайтов", `${projects} из ${limits(u).projects}`]])}
${u.wants_plan && html`<p class="note">Вы выбрали тариф <b>«${PLANS[u.wants_plan].name}»</b> на ${u.wants_months === 12 ? "год" : "месяц"}. Напишем в WhatsApp на <b>+${u.phone}</b>, пришлём счёт на <b>${fmtKzt(priceFor(u.wants_plan, u.wants_months ?? 1, u.plan === u.wants_plan ? u : undefined))}</b> и подскажем, как оплатить.${config.whatsapp && html` Не хотите ждать? <a href="${wa(`Здравствуйте! Хочу тариф «${PLANS[u.wants_plan].name}» на ${u.wants_months === 12 ? "год" : "месяц"}. Мой email: ${u.email}`)}">Напишите сами</a>.`}</p>`}
${waitsMemory(u) && html`<p class="note"><b>Серверы, базы и боты подключаются.</b> Сайты уже работают без ограничений. Память для сервисов появится сама, как только мы расширим сервер.</p>`}
<section class="usage" id="usage"><h2>Использование ресурсов</h2>${meters(use)}
${disks.some((d) => d.versions > 3) && html`<details><summary>Освободить место</summary><p>Больше всего места занимают старые версии. Удалим их, но оставим две последние и ту, что сейчас на сайте.</p><ul class="files">${disks.map((d) => html`<li><span>${d.title}: ${fmtSize(d.size)}, ${plural(d.versions, "версия", "версии", "версий")}</span>${d.versions > 3 && html`<form method="post" action="/projects/${d.slug}/trim" data-confirm="Удалить старые версии «${d.title}»? Вернуться к ним будет нельзя."><button class="btn line">Удалить старые версии</button></form>`}</li>`)}</ul></details>`}
${u.plan !== "trial" && p.active && config.appsEnabled && !waitsMemory(u) && html`<div class="packs"><p>${u.wants_extra ? html`Заявка на пакет «${u.wants_extra === "memory" ? "Память" : "База данных"}» отправлена. Напишем в WhatsApp.` : "Не хватает? Добавьте к тарифу:"}</p>${!u.wants_extra && html`<form method="post" action="/plan/extra" class="row"><button class="btn line" name="kind" value="memory">+1 ГБ памяти, ${fmtKzt(config.prices.memory)} в месяц</button><button class="btn line" name="kind" value="database">+${DB_PACK_GB} ГБ для базы, ${fmtKzt(config.prices.database)} в месяц</button></form>`}</div>`}</section>
<h2>Выберите тариф</h2>
${!u.is_admin && !waitsMemory(u) && free < PLANS.start.computeMb && html`<p class="note">Сайты работают сразу после оплаты. Серверы, базы данных и боты сейчас подключаем по очереди: место на сервере закончилось, мы его расширяем.</p>`}
<ul class="plans">${PAID.map((id) => { const cur = p.paid && u.plan === id; return html`<li class="${cur ? "cur" : ""}"><h2>${PLANS[id].name}${cur && html` <span class="live">Ваш тариф</span>`}</h2><p>${PLANS[id].for}</p><p class="price"><b>${fmtKzt(PLANS[id].price)}</b> в месяц<small>${fmtKzt(priceFor(id, 12))} за год</small></p>
<ul>${has(id).map(([t, st]) => html`<li class="${st}">${t}${st === "no" && html`<span class="sr"> нет</span>`}</li>`)}</ul>
${html`<form method="post" action="/plan"><input type="hidden" name="plan" value="${id}"><button class="btn" name="months" value="1">${cur ? "Продлить на месяц" : "На месяц"}</button><button class="btn line" name="months" value="12">На год, 2 месяца в подарок</button></form>`}</li>`; })}</ul>
<p>Проект больше тарифа «Про»? Поставим отдельный сервер только для вас. ${config.whatsapp ? html`<a href="${wa(`Здравствуйте! Нужен отдельный сервер на ${B}. Мой email: ${u.email}`)}">Обсудить в WhatsApp</a>` : "Напишите в поддержку."}</p>
<p><small>Оплата вперёд, автоматических списаний нет. ${!p.paid && `Пробный период: ${plural(PLANS.trial.projects, "сайт", "сайта", "сайтов")}, ${fmtSize(PLANS.trial.diskMb * MB)} для файлов, ${trafficText(PLANS.trial.trafficGb)} трафика. `}Когда срок закончится, сайты остановятся, но код сохранится. При смене тарифа оставшиеся дни пересчитаем.</small></p>`;
};
const copyBox = (text: string) => html`<div class="copy"><code>${text}</code><button type="button" class="btn line" data-copy="${text}">Копировать</button></div>`;

/** Бет ашық тұрғанда Claude сайт шығарса, көрініс өзі жаңарады. */
const liveMark = (stamp: string) => html`<i hidden data-live="${stamp}"></i>`;
const by = (source: string) => (source === "claude" ? "через Claude" : source === "panel" ? "из панели" : source === "github" ? "из GitHub" : "");
const siteUrl = (p: { slug: string; domain?: string | null }) => (p.domain ? `https://${p.domain}` : config.sitesUrl(p.slug));

type Listed = Awaited<ReturnType<typeof listProjects>>[number];
/** Жобаның бір сөзбен күйі. Серверлік бөлігі құлап тұрса, соны бірінші айтады. */
const projectState = (p: Listed, active: boolean): { on: boolean; tag: Html } => {
  const t = (cls: string, text: string, on = true) => ({ on, tag: html`<span class="${cls}">${text}</span>` });
  if (p.blocked) return t("tag bad", "Заблокирован", false);
  if (!active) return t("tag bad", "Остановлен", false);
  if (p.paused) return t("tag warn", "Закрыт вами", false);
  if (p.states.some((s) => s === "failed" || s === "crashing")) return t("tag bad", "Ошибка");
  if (p.states.some((s) => s === "building" || s === "starting")) return t("tag go", "Публикуется");
  return p.number ? { on: true, tag: live200 } : p.states.includes("live") ? { on: true, tag: live } : t("tag", "Черновик");
};
const KINDS: Record<string, string> = { node: "Node", python: "Python", postgres: "Postgres" };
const projectTable = (u: User, projects: Listed[]) => {
  const rows = projects.map((p) => ({ p, ...projectState(p, plan(u).active) })).sort((a, b) => b.p.updated_at.getTime() - a.p.updated_at.getTime());
  const on = rows.filter((x) => x.on).length, count: [string, string, number][] = [["on", "Активные", on], ["off", "Остановленные", rows.length - on], ["all", "Все", rows.length]];
  return html`<section id="projects"><div class="tools"><div class="seg" data-part="seg" role="group" aria-label="Какие проекты показать" hidden>${count.map(([k, name, n]) => html`<button type="button" data-seg="${k}" aria-pressed="${k === "all" ? "true" : "false"}">${name} (${n})</button>`)}</div>
<div class="find" hidden>${line("M10.500 4a6.500 6.500 0 100 13 6.500 6.500 0 000-13zM15.500 15.500L20 20")}<label class="sr" for="p-find">Найти проект</label><input id="p-find" type="search" placeholder="Найти проект" autocomplete="off"></div><button type="button" id="p-sort" class="btn line" hidden>Сначала новые ${line("M12 5v14M6 13l6 6 6-6")}</button></div>
<ul class="cards" data-part="rows">${rows.map(({ p, on, tag }) => { const url = `/projects/${p.slug}`; return html`<li data-key="${p.id}" data-on="${on ? "on" : "off"}" data-text="${p.title} ${p.slug} ${p.domain}"><div class="c-top"><h2><a href="${url}">${p.title}</a></h2><span data-st="${p.id}">${tag}</span></div>
<p class="c-url">${p.number ? html`<a href="${siteUrl(p)}" target="_blank" rel="noopener">${p.domain ?? config.siteLabel(p.slug)}</a>` : html`<span>${config.siteLabel(p.slug)}</span>`}</p>
<p class="c-meta">${[...(p.number || !p.kinds.length ? ["Static"] : []), ...p.kinds.map((k) => KINDS[k] ?? k)].map((k) => html`<span class="kind">${k}</span>`)}<span>${plural(p.people, "посетитель", "посетителя", "посетителей")} сегодня</span></p>
<div class="c-end"><span>${p.number ? "Опубликован" : "Создан"} <time datetime="${p.updated_at.toISOString()}" title="${fmtWhen(p.updated_at)}">${fmtAgo(p.updated_at)}</time></span><a class="ico" href="${url}?tab=logs" aria-label="Логи проекта ${p.title}" title="Логи">${line(GLYPH.logs!)}</a><button type="button" class="ico" popovertarget="m-${p.id}" aria-label="Действия: ${p.title}" title="Действия">${line("M6 12h.01M12 12h.01M18 12h.01")}</button><div popover id="m-${p.id}" class="menu"><a href="${url}">Открыть проект</a><a href="${url}?tab=versions">Версии</a><a href="${url}?tab=logs">Логи</a><a href="${url}?tab=files">Файлы</a><a href="${url}?tab=settings">Настройки</a></div></div></li>`; })}</ul><p id="p-none" class="dim" hidden>Таких проектов нет.</p></section>`;
};
export const dashboard = (u: User, projects: Listed[], stamp: string, use: Meter[], ask = false) => {
  const on = u.claude?.state === "on";
  const full = projects.length >= limits(u).projects;
  return html`${liveMark(stamp)}<div data-part="dash">${planBar(u)}${ask && html`<div class="note ask"><p><b>Подтвердите номер в WhatsApp.</b> Отправьте одно готовое сообщение: пришлём видеоинструкцию и поможем в том же чате.</p><a class="btn" href="/verify?next=/dashboard">Подтвердить</a><form method="post" action="/verify/later"><input type="hidden" name="next" value="/dashboard"><button class="link">Позже</button></form></div>`}${!u.is_admin && nearLimit(use).map((m) => html`<p class="note warn"><b>${m.name}: ${pct(m) >= 100 ? "закончилось" : "скоро закончится"}.</b> Использовано ${fmtSize(m.used)} из ${fmtSize(m.limit)}. <a href="/plan#usage">Что можно сделать</a></p>`)}<div class="title"><h1>Проекты</h1>${projects.length > 0 && (full ? html`<a class="btn line" href="/plan">Увеличить лимит</a>` : html`<a class="btn" href="${on ? NEW_PROJECT() : "/start"}"${on ? html` target="_blank" rel="noopener"` : ""}>+ Новый проект</a>`)}</div>
${projects.length > 0 && facts([["Проекты", `${projects.length} из ${limits(u).projects}`], ["Работают", String(projects.filter((p) => p.number && !p.blocked && !p.paused && plan(u).active).length)], ["Посетители сегодня", String(projects.reduce((a, p) => a + p.people, 0))], ...use.filter((m) => m.key === "disk" || m.key === "traffic").map((m): [string, V] => [m.key === "disk" ? "Диск" : "Трафик, месяц", `${fmtSize(m.used)} из ${fmtSize(m.limit)}`]), ["Тариф", u.is_admin ? "Администратор" : html`<a href="/plan">${plan(u).paid ? PLANS[u.plan].name : "Пробный"}, ${plural(plan(u).daysLeft, "день", "дня", "дней")}</a>`]])}
${projects.length > 0 && u.claude?.state === "lost" && html`<p class="note">Claude давно не обращался к ${B}, и доступ закрылся. Сайты работают. Чтобы снова менять их из чата, <a href="/connect">подключите Claude ещё раз</a>.</p>`}
${!projects.length && html`<section class="zero"><h2>${on ? "Попросите Claude сделать первый сайт" : "Здесь появятся ваши проекты"}</h2><p>${on ? "Claude подключён. Проект создастся сам, как только вы напишете в чат." : "Заполните готовый образец или попросите Claude в чате. Сайт откроется сразу."}</p>
${on ? html`<p>Например: «Сделай сайт кофейни и опубликуй на ${B}». Ссылка появится здесь.</p><a class="btn" href="${NEW_PROJECT()}" target="_blank" rel="noopener">Открыть Claude</a> <a class="btn line" href="/start">Готовые образцы</a>` : html`<a class="btn" href="/start">Сделать сайт</a> <a class="btn line" href="/connect">Подключить Claude</a>`}</section>`}
</div>${projects.length > 0 && projectTable(u, projects)}
${!full && html`<details class="new" id="new"><summary>Создать пустой проект</summary><p>Обычно Claude создаёт проект сам. Вручную это нужно, если хотите заранее загрузить файлы.</p><form method="post" action="/projects" class="inline">${field("Название", "title", html`required maxlength="100"`)}${field("Адрес", "slug", html`required pattern="[a-z0-9\\-]{3,40}" placeholder="my-shop" autocapitalize="none"`)}<button class="btn">Создать проект</button></form><p><small>Сайт откроется по адресу вида ${config.siteLabel("my-shop")}</small></p></details>`}`;
};

/** Claude-тың ресми сілтемесі: коннектор терезесін толтырылған күйде ашады, растауды адам өзі басады. */
const addToClaude = `https://claude.ai/customize/connectors?${new URLSearchParams({ modal: "add-custom-connector", connectorName: B, connectorUrl: config.mcpUrl.href })}`;
export const askClaude = (prompt: string) => `https://claude.ai/new?${new URLSearchParams({ q: prompt })}`;
const NEW_PROJECT = () => askClaude(`Сделай новый проект и опубликуй на ${B}. Сначала спроси, что именно я хочу создать.`);


/** Басты бетте таңдалған идея: қосылғаннан кейін тапсырма дайын тұрады. */
const chosen = (i: Idea, on: boolean) => soon(i) ? html`<section class="picked"><div><h2>${i.name}: скоро</h2><p>Для таких проектов нужны сервер и база данных, мы их ещё готовим. Уже сейчас можно сделать ${[...IDEAS].filter(([, x]) => !x.server).map(([id, x], n) => html`${n ? ", " : ""}<a href="/connect?idea=${id}">${low(x)}</a>`)}.</p></div></section>` : html`<section class="picked"><div><h2>${on ? "Задача готова" : `Вы выбрали: ${low(i)}`}</h2><p>${on ? "Нажмите кнопку, и этот текст откроется в чате. Останется отправить." : "Скопируйте задачу. Подключите Claude по шагам ниже и отправьте её в чат."}${i.server && " Для этой идеи нужен платный тариф."}</p><blockquote>${task(i)}</blockquote></div>${on ? html`<a class="btn big" href="${askClaude(task(i))}" target="_blank" rel="noopener">Открыть в Claude</a>` : html`<button type="button" class="btn big" data-copy="${task(i)}">Скопировать задачу</button>`}</section>`;

export const connectPage = (u: User | undefined, stamp: string, idea?: Idea, l: Lang = "ru", app = "") => {
  const c = u?.claude, on = c?.state === "on";
  return html`<div class="connect">${u && liveMark(stamp)}${idea && chosen(idea, on)}
${on ? html`<section class="linked"><div><h1>Claude подключён</h1><p>Всё готово. Пишите в обычном чате Claude, что сделать, и добавляйте «на ${B}». Подключать ещё раз не нужно.</p><p><small>Аккаунт ${u!.email}${c!.since && `. Подключён ${fmtWhen(c!.since)}`}</small></p></div><div class="row"><a class="btn big" href="https://claude.ai/new" target="_blank" rel="noopener">Открыть Claude</a><form method="post" action="/connect/revoke" data-confirm="Отключить Claude от ${B}? Сайты продолжат работать."><button class="btn big line">Отключить</button></form></div></section>` : u && guide(u, l, addToClaude, app)}
${on && html`<details class="again"><summary>Подключить другой аккаунт Claude</summary>${guide(u!, l, addToClaude, app)}</details>`}</div>`;
};

export const approvePage = (u: User, id: string, client: string, host: string) => html`<div class="form-page">${joinSteps(2)}<h1>Подключить ${client}?</h1><p>Вы вошли как <b>${u.email}</b>. Все сайты, созданные в этом Claude, попадут в этот аккаунт. Приложение просит доступ к его проектам. Оно сможет:</p>
<ul><li>видеть ваши проекты и файлы;</li><li>создавать проекты и менять файлы;</li><li>публиковать сайты в интернете.</li></ul><p>Доступа к оплате, доменам и паролю у него не будет. После разрешения откроется <b>${host}</b>.</p>
<form method="post" action="/connect/approve" class="row"><input type="hidden" name="id" value="${id}"><button class="btn big" name="answer" value="yes">Разрешить</button><button class="btn big line" name="answer" value="no">Отказать</button></form></div>`;

const EVENTS: Record<string, (d: string) => string> = {
  "проект создан": () => "Проект создан", "сайт из шаблона": () => "Сайт сделан из готового образца", "инструкция отправлена в WhatsApp": () => "Инструкция отправлена в WhatsApp", "написал в WhatsApp": (d) => `Написал в WhatsApp: «${d}»`, "сайт опубликован": (d) => `Опубликована версия ${d.split(" v")[1]}`, "возврат к версии": (d) => `Сайт возвращён к версии ${d.split(" v")[1]}`,
  "домен подключён": (d) => `Подключён домен ${d.split(": ")[1]}`, "сайт временно закрыт": () => "Сайт временно закрыт", "сайт открыт": () => "Сайт снова открыт", "сервис создан": (d) => `Создан сервис ${d.split("/")[1]}`, "сервис удалён": (d) => `Удалён сервис ${d.split("/")[1]}`, "сервис публикуется": (d) => `Публикация сервиса ${d.split("/")[1]}`,
};
const files_ = (n: number) => plural(n, "файл", "файла", "файлов");
/** Қысқаша: 1 файл добавлен, 2 изменены. */
const summary = (d: Deploy) => !d.has_prev ? files_(d.files) : [d.added && `добавлено ${d.added}`, d.changed && `изменено ${d.changed}`, d.removed && `удалено ${d.removed}`].filter(Boolean).join(", ").replace(/^(?=.)/, "файлы: ") || "без изменений в файлах";
const rollbackForm = (slug: string, n: number, cls = "line") => html`<form method="post" action="/projects/${slug}/rollback" data-confirm="Вернуть сайт к версии ${n}? Неопубликованные изменения пропадут."><input type="hidden" name="number" value="${n}"><button class="btn ${cls}">Откатить к этой версии</button></form>`;

/** Статус, түрі, сервер орны, жаңарған уақыты: кез келген жоба мен сервиске ортақ жол. */
export const facts = (rows: [string, V][]) => html`<dl class="facts">${rows.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>`;
const RUNTIME = { node: "Node.js 22", python: "Python 3.13" } as const;
const runtimeOf = (x: Service) => (x.runtime ? RUNTIME[x.runtime] : x.type === "postgres" ? "PostgreSQL 16" : "Valkey, совместим с Redis");

const chart = (days: Visits["days"]) => {
  const max = Math.max(4, ...days.map((d) => d.people)), day = (x: string) => `${x.slice(8)}.${x.slice(5, 7)}`;
  return html`<figure class="chart"><svg viewBox="0 0 900 180" role="img" aria-label="Посетители по дням за 30 дней, максимум за день: ${Math.max(...days.map((d) => d.people))}"><path d="M0 159.5H900" stroke="#e5e7eb"/>${days.map((d, i) => { const h = Math.round((d.people / max) * 145); return html`<rect x="${i * 30 + 4}" y="${159 - Math.max(h, d.people ? 3 : 0)}" width="22" height="${Math.max(h, d.people ? 3 : 0)}" fill="#09090b"><title>${day(d.day)}: ${plural(d.people, "посетитель", "посетителя", "посетителей")}</title></rect>`; })}</svg><figcaption><span>${day(days[0]!.day)}</span><span>${day(days[14]!.day)}</span><span>сегодня</span></figcaption></figure>`;
};

const logTime = (d: Date) => dateFmt("ru-RU", { timeZone: "Asia/Almaty", hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(d);
const logDay = (d: Date) => dateFmt("ru-RU", { timeZone: "Asia/Almaty", day: "numeric", month: "long" }).format(d);
/** Сілтемені басуға болатын етеді. Мәтін бәрібір экрандалады. */
const linkify = (t: string) => t.split(/(https?:\/\/[^\s«»]+)/).map((x, i) => (i % 2 ? html`<a href="${x}" target="_blank" rel="noopener">${x}</a>` : x));
const LEVEL = { info: "INFO", ok: "OK", error: "ERROR", req: "INFO" } as const;
/** Журнал жолы: уақыт, деңгей не HTTP коды, хабар. */
export const logLines = (rows: LogLine[]) => html`${rows.map((l) => {
  const hit = /^([A-Z]+ \S+) (\d{3}) (\d+ мс)(?:: (.*))?$/.exec(l.text);
  return html`<li class="${l.kind}${hit ? " hit" : ""}" data-id="${l.id}" data-day="${logDay(l.at)}"><time datetime="${l.at.toISOString()}">${logTime(l.at)}</time><i>${hit ? hit[2] : LEVEL[l.kind]}</i><span>${hit ? hit[1] : linkify(l.text.charAt(0).toUpperCase() + l.text.slice(1))}${hit?.[4] && html` <em>${hit[4]}</em>`}</span>${hit && html`<small>${hit[3]}</small>`}</li>`;
})}`;

/** Бір оқиға: белгі, тақырып, қай жолмен жасалғаны, уақыты, батырма. */
interface Event { at: Date; num?: number; mark: "now" | "old" | "fail" | "info"; title: V; sub?: V; action?: V }
const feed = (p: Project, versions: Deploy[], events: { action: string; detail: string; created_at: Date }[], failed: { at: Date; text: string }[]): Event[] => {
  const base = `/projects/${p.slug}`, out: Event[] = [];
  for (const e of events) {
    const n = Number(/ v(\d+)$/.exec(e.detail)?.[1]), v = versions.find((x) => x.number === n);
    const name = v ? html`<a href="${base}/deploys/${n}">${v.note || `Версия ${n}`}</a>` : `Версия ${n}`;
    if (e.action === "сайт опубликован") out.push({ at: e.created_at, num: n, mark: v?.live ? "now" : "old", title: name, sub: v ? `${summary(v)}, ${fmtSize(v.size)}${by(v.source) && `, ${by(v.source)}`}` : "Эта версия уже не хранится", action: v && !v.live && html`<form method="post" action="${base}/rollback" data-confirm="Вернуть сайт к версии ${n}? Неопубликованные изменения пропадут."><input type="hidden" name="number" value="${n}"><button class="btn line">Откатить</button></form>` });
    else if (e.action === "возврат к версии") out.push({ at: e.created_at, mark: "info", title: `Сайт возвращён к версии ${n}` });
    else out.push({ at: e.created_at, mark: "info", title: (EVENTS[e.action] ?? ((d: string) => `${e.action} ${d}`))(e.detail) });
  }
  for (const f of failed) out.push({ at: f.at, mark: "fail", title: "Публикация не удалась", sub: f.text.replace(/^[^:]*: /, "") });
  return out.sort((a, b) => b.at.getTime() - a.at.getTime());
};

export const projectPage = (o: { p: Project; logs: LogLine[]; logFilter: LogFilter; logRange: LogRange; load: Health; failed: { at: Date; text: string }[]; stats: Visits; files: { path: string; size: number; state: FileState }[]; github: GitHubView; errors: number; versions: Deploy[]; domains: { id: string; domain: string; token: string; verified_at: Date | null }[]; services: Service[]; env: { key: string; updated_at: Date }[]; edit: boolean; pending: number; events: { action: string; detail: string; created_at: Date }[]; active: boolean; memory: { used: number; total: number }; tab: string; stamp: string; editable: boolean }) => {
  const { p, files, versions, domains, services } = o;
  const base = `/projects/${p.slug}`;
  const mine = files.filter((f) => f.state !== "removed"), total = mine.reduce((a, f) => a + f.size, 0);
  const domain = domains.find((d) => d.verified_at)?.domain;
  const url = siteUrl({ slug: p.slug, domain: domain ?? null });
  const state = p.blocked ? html`<span class="tag bad">Заблокирован</span>` : p.paused ? html`<span class="tag">Закрыт вами</span>` : !p.active_version_id && !services.some((x) => x.type === "web" && x.status === "live") ? html`<span class="tag">Черновик</span>` : o.active ? (p.active_version_id ? live200 : live) : html`<span class="tag bad">Остановлен</span>`;
  const tab = o.tab;
  const ready = mine.some((f) => f.path === "index.html");
  const publish = () => o.pending > 0 && ready && html`<div class="callout"><p><b>Есть неопубликованные изменения</b>, ${files_(o.pending)}. Посетители их пока не видят.</p><form method="post" action="${base}/deploy"><button class="btn">Опубликовать</button></form></div>`;
  const body: Record<string, () => Html> = {
    "": () => html`<div data-part="main">${publish()}
${versions.length ? "" : html`<div class="empty"><p>Сайт ещё не опубликован. Напишите в чате Claude:</p>${copyBox(`Сделай сайт в проекте ${p.slug} на ${B} и опубликуй его.`)}<p>Уже есть готовый сайт? <a href="${base}?tab=files">Загрузите его архивом ZIP</a>.</p></div>`}
<h2>Публикации и события</h2><div class="scroll"><table class="grid feed"><thead><tr><th>Событие</th><th>Статус</th><th>Версия</th><th>Время</th><th><span class="sr">Действие</span></th></tr></thead><tbody>${feed(p, versions, o.events, o.failed).map((e) => html`<tr class="${e.mark}" data-key="${e.at.getTime()}"><td><b>${e.title}</b>${e.sub && html`<small>${e.sub}</small>`}</td><td>${e.mark === "now" ? html`<span class="live">На сайте</span>` : e.mark === "old" ? html`<span class="tag">Заменена</span>` : e.mark === "fail" ? html`<span class="tag bad">Ошибка</span>` : html`<span class="tag">Событие</span>`}</td><td>${e.num && html`<code>v${e.num}</code>`}</td><td><time datetime="${e.at.toISOString()}">${fmtWhen(e.at)}</time></td><td>${e.action}</td></tr>`)}</tbody></table></div>
<p><small>Откатить сайт можно к любой из последних ${config.keepVersions} версий.</small></p></div>`,
    versions: () => html`<div data-part="main">${publish()}${versions.length ? html`<div class="scroll"><table class="grid feed"><thead><tr><th>Версия</th><th>Статус</th><th>Номер</th><th>Опубликована</th><th><span class="sr">Действие</span></th></tr></thead><tbody>${versions.map((x) => html`<tr data-key="v${x.number}"><td><b><a href="${base}/deploys/${x.number}">${x.note || `Версия ${x.number}`}</a></b><small>${summary(x)}, ${fmtSize(x.size)}${by(x.source) && `, ${by(x.source)}`}</small></td><td>${x.live ? html`<span class="live">На сайте</span>` : html`<span class="tag">Заменена</span>`}</td><td><code>v${x.number}</code></td><td><time datetime="${x.created_at.toISOString()}">${fmtWhen(x.created_at)}</time></td><td>${!x.live && html`<form method="post" action="${base}/rollback" data-confirm="Вернуть сайт к версии ${x.number}? Неопубликованные изменения пропадут."><input type="hidden" name="number" value="${x.number}"><button class="btn line">Откатить</button></form>`}</td></tr>`)}</tbody></table></div><p><small>Хранятся последние ${config.keepVersions} версий.</small></p>` : html`<div class="empty"><h2>Версий пока нет</h2><p>Каждая публикация сохраняется здесь, и к ней можно вернуться одной кнопкой.</p></div>`}</div>`,
    visits: () => {
      const d = o.stats.days, sum = (n: number, k: "people" | "views") => d.slice(-n).reduce((a, x) => a + x[k], 0);
      return html`<div data-part="main"><dl class="stats"><div><dt>Сегодня</dt><dd>${sum(1, "people")}</dd></div><div><dt>За 7 дней</dt><dd>${sum(7, "people")}</dd></div><div><dt>За 30 дней</dt><dd>${sum(30, "people")}</dd></div><div><dt>Просмотров за 30 дней</dt><dd>${sum(30, "views")}</dd></div></dl>
${chart(d)}${o.stats.pages.length ? html`<h2>Что смотрят</h2><ul class="files">${o.stats.pages.map((x) => html`<li><span>${x.path === "index.html" ? "Главная страница" : x.path}</span><span>${plural(x.views, "просмотр", "просмотра", "просмотров")}</span></li>`)}</ul>` : html`<p>Пока никто не заходил. Отправьте ссылку на сайт клиентам.</p>`}
<p><small>Один человек считается один раз в день. Поисковые роботы не учитываются. Страницы, которые отдаёт ваш серверный код, сюда не входят.</small></p></div>`;
    },
    services: () => html`<div data-part="main">${servicesTab(p, services, o.memory, versions.find((v) => v.live))}</div>`,
    env: () => envTab(p, services, o.env, o.edit),
    files: () => html`<div data-part="pub">${publish()}</div>${githubCard(p, o.github)}
<section class="fs"><div class="fs-top"><h2>Файлы <span class="num" data-part="count">${mine.length}</span></h2><p data-part="size">${fmtSize(total)}</p>${mine.length > 0 && html`<div class="find" hidden>${line("M10.500 4a6.500 6.500 0 100 13 6.500 6.500 0 000-13zM15.500 15.500L20 20")}<label class="sr" for="f-find">Найти файл</label><input id="f-find" type="search" placeholder="Найти файл" autocomplete="off"></div><a class="btn line" href="${base}/zip">Скачать ZIP</a>`}</div>
<div data-part="list">${files.length ? html`<div class="scroll"><table class="grid fs-list"><thead><tr><th>Файл</th><th>Состояние</th><th>Размер</th></tr></thead><tbody>${files.map((f) => { const cut = f.path.lastIndexOf("/") + 1, name = html`<small>${f.path.slice(0, cut)}</small>${f.path.slice(cut)}`; return html`<tr data-name="${f.path.toLowerCase()}"><td>${f.state === "removed" ? html`<s>${name}</s>` : html`<a href="${base}/file?path=${encodeURIComponent(f.path)}">${name}</a>`}</td><td>${f.state && html`<span class="tag ${FILE_STATE[f.state]![1]}">${FILE_STATE[f.state]![0]}</span>`}</td><td>${fmtSize(f.size)}</td></tr>`; })}</tbody></table></div>` : html`<p>Файлов пока нет. Их запишет Claude, или загрузите готовый сайт сами.</p>`}</div>
<form class="upload zip" data-import="${base}/import" data-max="${config.maxProjectBytes}"><label class="btn line">Загрузить сайт архивом ZIP<input type="file" accept=".zip,application/zip"></label><p role="status">До ${fmtSize(config.maxProjectBytes)} и ${config.maxFiles} файлов. Файлы с такими же именами заменятся, на сайте они появятся после публикации.</p></form></section>`,
    domain: () => html`<h2>Адрес сайта</h2><ul class="rows card-rows"><li><div><b class="mono">${config.siteLabel(p.slug)}</b><br><small>Выдан платформой, сертификат HTTPS продлевается сам</small></div>${p.active_version_id ? html`<span class="live">HTTPS включён</span>` : html`<span class="tag">После публикации</span>`}</li></ul>
<h2>Свой домен</h2><p>Сначала купите домен у регистратора, например PS.kz, затем добавьте его здесь.</p>
${domains.map((d) => html`<div class="domain"><p><b>${d.domain}</b> ${d.verified_at ? html`<span class="live">Подтверждён</span>` : html`<span class="tag">Нужно подтвердить</span>`}</p>
<p>Внесите эти записи в настройках DNS домена:</p><div class="scroll"><table><tr><th>Тип</th><th>Имя</th><th>Значение</th></tr><tr><td>A</td><td>${d.domain}</td><td>${config.serverIp || "IP-адрес сервера"}</td></tr>${!d.verified_at && html`<tr><td>TXT</td><td>_tapcloud.${d.domain}</td><td><code>${d.token}</code></td></tr>`}</table></div>
<div class="row">${!d.verified_at && html`<form method="post" action="${base}/domains/${d.id}/verify"><button class="btn">Проверить</button></form>`}<form method="post" action="${base}/domains/${d.id}/delete" data-confirm="Отключить ${d.domain} от сайта?"><button class="btn line">Отключить домен</button></form></div></div>`)}
<form method="post" action="${base}/domains" class="inline">${field("Домен", "domain", html`required placeholder="myshop.kz" autocapitalize="none"`)}<button class="btn line">Добавить домен</button></form>`,
    logs: () => { const pick = <K extends string>(id: string, label: string, all: Record<K, V>, cur: K) => html`<label class="sr" for="${id}">${label}</label><select id="${id}" name="${id}">${(Object.keys(all) as K[]).map((k) => html`<option value="${k}"${k === cur ? html` selected` : ""}>${all[k]}</option>`)}</select>`;
      return html`<div class="chips" role="group" aria-label="Что показать">${(Object.keys(LOG_FILTERS) as LogFilter[]).map((k) => html`<a href="${base}?tab=logs&amp;show=${k}&amp;range=${o.logRange}"${k === o.logFilter ? html` aria-current="true"` : ""}>${LOG_FILTERS[k]}</a>`)}</div>
<form method="get" action="${base}" class="log-bar"><input type="hidden" name="tab" value="logs"><input type="hidden" name="show" value="${o.logFilter}"><label class="sr" for="log-q">Поиск в логах</label><input id="log-q" type="search" placeholder="Найти в логах" autocomplete="off">${pick("range", "За какое время", { "1h": LOG_RANGES["1h"][0], "24h": LOG_RANGES["24h"][0], "7d": LOG_RANGES["7d"][0] }, o.logRange)}<a class="btn line" href="${base}/logs?file=1&amp;show=${o.logFilter}&amp;range=${o.logRange}" download>Скачать</a><button type="button" id="log-copy" class="btn line" hidden>Копировать</button><noscript><button class="btn line">Показать</button></noscript></form>
<div class="term"><ol id="logs" data-src="${base}/logs?show=${o.logFilter}">${logLines(o.logs)}</ol><p id="log-empty"${o.logs.length ? html` hidden` : ""}>За это время записей нет. Новые появятся здесь сами.</p><button type="button" id="log-down" class="btn" hidden>К новым записям</button></div>
<p class="log-foot"><span class="dot" role="status">Обновляется</span><span>Время Астаны, хранятся 7 дней</span>${services.some((x) => isCode(x.type)) && html`<span>Вывод серверного кода: ${services.filter((x) => isCode(x.type)).map((x, n) => html`${n > 0 && ", "}<a href="${base}/services/${x.name}">${x.name}</a>`)}</span>`}</p>`; },
    settings: () => html`<h2>Название</h2><form method="post" action="${base}/rename" class="inline narrow">${field("Название проекта", "title", html`required maxlength="100" value="${p.title}"`)}<button class="btn line">Сохранить</button></form><p><small>Адрес сайта ${p.slug} не меняется. Проект создан ${fmtWhen(p.created_at)}.</small></p>
<section class="block"><h2>Временно закрыть сайт</h2>${p.paused ? html`<p>Сейчас сайт закрыт. Посетители видят: «${p.paused_text || "Скоро откроемся снова."}»</p><form method="post" action="${base}/pause"><input type="hidden" name="on" value="0"><button class="btn">Открыть сайт</button></form>` : html`<p>Пригодится на выходные или пока нет товара. Файлы и версии сохранятся.</p><form method="post" action="${base}/pause" class="inline narrow"><input type="hidden" name="on" value="1">${field("Что увидят посетители", "text", html`maxlength="300" placeholder="Мы в отпуске до 5 января"`)}<button class="btn line">Закрыть сайт</button></form>`}</section>
${!p.blocked && html`<div class="danger-zone"><h2>Удалить проект</h2><p>Сайт и все его версии будут удалены навсегда. Для подтверждения введите <b>${p.slug}</b>.</p><form method="post" action="${base}/delete" class="inline">${field("Адрес проекта", "confirm", html`required autocomplete="off" autocapitalize="none"`)}<button class="btn danger">Удалить навсегда</button></form></div>`}`,
  };
  const blocked = p.blocked && html`<p class="flash err">Проект заблокирован за нарушение правил. Напишите в поддержку.</p>`;
  const now = versions.find((x) => x.live), l = o.load;
  return html`${tab !== "logs" && liveMark(o.stamp)}${blocked}<div class="pj-head${tab && " in"}" data-part="head"><div class="title"><div><h1>${p.title} <span data-st="${p.id}">${state}</span></h1>${p.active_version_id && html`<p class="addr"><a href="${url}" target="_blank" rel="noopener">${domain ?? config.siteLabel(p.slug)}</a><button type="button" class="ico" data-copy="${url}" data-quiet aria-label="Скопировать ссылку" title="Скопировать ссылку">${line(COPY)}</button></p>`}</div>${o.editable && html`<a class="btn line" href="${base}/edit">Изменить содержание</a>`}
<div class="row">${p.active_version_id && html`<a class="btn line" href="${url}" target="_blank" rel="noopener">Открыть сайт <span aria-hidden="true">↗</span></a>`}<a class="btn" href="${askClaude(`Открой мой проект ${p.slug} на ${B} и измени: `)}" target="_blank" rel="noopener">Изменить в Claude</a></div></div>
${facts([["Версия", now ? html`<code>v${now.number}</code> <small>${fmtAgo(now.created_at)}</small>` : "нет"], ["Ответ, среднее", l.ms === null ? "нет данных" : `${l.ms} мс`], ["HTTPS", p.active_version_id ? html`<a href="${base}?tab=domain">Включён</a>` : "после публикации"], ["Ошибки, 24 ч", o.errors ? html`<a class="bad" href="${base}/errors">${o.errors}</a>` : "0"], ["Запросы, 24 ч", String(l.hits)], ["Посетители сегодня", String(o.stats.days.at(-1)?.people ?? 0)], ["Тип", ["Static", ...new Set(services.map((x) => (x.runtime ? RUNTIME[x.runtime] : TYPES[x.type].title)))].slice(p.active_version_id || !services.length ? 0 : 1).join(", ")], config.serverInKz ? ["Регион", config.region] : ["Размер", now ? fmtSize(now.size) : "0 Б"]])}</div>
${projectTabs({ slug: p.slug, title: p.title, tab })}
${body[tab]!()}`;
};

const KIND: Record<Change["kind"], [string, string]> = { added: ["+", "добавлен"], changed: ["~", "изменён"], removed: ["-", "удалён"] };
export const deployPage = (p: Project, d: Deploy & { changes: Change[] }, logs: LogLine[]) => html`<div class="title"><div><h1>${d.note || `Версия ${d.number}`} ${d.live ? html`<span class="live">На сайте</span>` : html`<span class="tag">Заменена</span>`}</h1><p> Опубликовано ${fmtWhen(d.created_at)}${by(d.source) && ` ${by(d.source)}`}</p></div>
<div class="row">${d.live ? html`<a class="btn" href="${config.sitesUrl(p.slug)}" target="_blank" rel="noopener">Открыть сайт</a>` : rollbackForm(p.slug, d.number, "")}</div></div>
${facts([["Версия", html`<code>v${d.number}</code>`], ["Файлов", String(d.files)], ["Размер", fmtSize(d.size)], ["Источник", d.source === "claude" ? "Claude" : d.source === "github" ? "GitHub" : "Панель"]])}
${logs.length > 0 && html`<section class="block"><h2>Логи публикации</h2><div class="term box"><ol>${logLines(logs)}</ol></div></section>`}
<section class="block"><h2>Что изменилось</h2><p>${d.has_prev ? "По сравнению с предыдущей версией." : "Это самая ранняя из сохранённых версий, поэтому показаны все её файлы."}</p>
${d.changes.length ? html`<pre class="log diff">${d.changes.map((c) => html`<span class="${c.kind}">${KIND[c.kind][0]} ${c.path}  <i>${KIND[c.kind][1]}</i>\n</span>`)}</pre>${d.changes.length === 300 && html`<p><small>Показаны первые 300 файлов.</small></p>`}` : html`<p>Файлы не менялись: сайт опубликован ещё раз в том же виде.</p>`}</section>`;

export const statusTag = (st: string) => st === "live" ? live : html`<span class="tag ${st === "failed" || st === "crashing" ? "bad" : st === "building" || st === "starting" ? "go" : ""}">${STATUS[st] ?? st}</span>`;
const ICONS: Record<ServiceType | "static", string> = {
  static: "M3 5h18v14H3zM3 9h18", web: "M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18", private: "M5 11h14v9H5zM8 11V8a4 4 0 018 0v3",
  worker: "M4 6h12M4 11h12M4 16h7M15 14l5 3-5 3z", cron: "M12 6a7.500 7.500 0 100 15 7.500 7.500 0 000-15zM12 9v5l3 2M10 3h4", postgres: "M5 6c0-4 14-4 14 0v12c0 4-14 4-14 0zM5 6c0 4 14 4 14 0M5 12c0 4 14 4 14 0", keyvalue: "M12 3l9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5",
  workflow: "M12 3l7.800 4.500v9L12 21l-7.800-4.500v-9zM12 8.500l3 1.750v3.500l-3 1.750-3-1.750v-3.500zM12 3v5.500M19.800 16.500L15 13.750M4.200 16.500L9 13.750", sandbox: "M12 3l4 2.300v4.600l-4 2.300-4-2.300V5.300zM8 12l4 2.300v4.500L8 21l-4-2.200v-4.500zM16 12l4 2.300v4.500L16 21l-4-2.200v-4.500zM8 5.300l4 2.300 4-2.300M12 7.600v4.600M4 14.300l4 2.300 4-2.300 4 2.300 4-2.300M8 16.600V21M16 16.600V21",
};
export const icon = (t: ServiceType | "static") => html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[t]}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/></svg>`;

/** Клиентке қарапайым тілмен: бұл не үшін керек. */
export const PLAIN: Record<ServiceType, [string, string]> = {
  web: ["Сервер", "Сайт с регистрацией, личным кабинетом, API. Node.js или Python."], postgres: ["База данных", "Хранит заказы, клиентов, товары. Каждый день делается копия."],
  worker: ["Постоянная программа", "Например, Telegram-бот, который отвечает круглосуточно."], cron: ["Задача по расписанию", "Отчёт каждое утро, напоминание вечером."],
  keyvalue: ["Быстрая память", "Ускоряет большие проекты, хранит временные данные."], private: ["Внутренний сервер", "Работает только внутри проекта, из интернета не виден."],
  workflow: ["Процесс из шагов", "Обработка заказа по шагам. Если шаг не удался, он повторится сам."], sandbox: ["Песочница для кода", "Запускает чужой код отдельно от проекта: без интернета и доступа к данным."],
};
/** Жобаның бүкіл құрамы: сайт, серверлік код, деректер. */
const servicesTab = (p: Project, services: Service[], m: { used: number; total: number }, d: Deploy | undefined) => {
  const row = (href: string, ic: V, name: string, type: string, st: V, run: string, at: Date | null) => html`<tr><td><a class="name" href="${href}">${ic}<span><b>${name}</b><small>${type}</small></span></a></td><td>${st}</td><td>${run}</td>${config.serverInKz && html`<td>${config.region}</td>`}<td>${at ? fmtWhen(at) : ""}</td></tr>`;
  const open = config.appsEnabled && m.total > 0;
  return html`<div class="scroll"><table class="grid svcs"><thead><tr><th>Сервис</th><th>Статус</th><th>Среда</th>${config.serverInKz && html`<th>Регион</th>`}<th>Обновлён</th></tr></thead><tbody>
${row(`/projects/${p.slug}`, icon("static"), p.slug, "Сайт", d ? (p.paused ? html`<span class="tag">Закрыт вами</span>` : live) : html`<span class="tag">Не опубликован</span>`, "HTML, CSS, JavaScript", d?.created_at ?? null)}
${services.map((x) => row(`/projects/${p.slug}/services/${x.name}`, icon(x.type), x.name, PLAIN[x.type][0], statusTag(x.status), runtimeOf(x), x.created_at))}</tbody></table></div>
<section class="block"><h2>Что ещё можно добавить в проект</h2>${open ? html`<p>Память: занято ${m.used} из ${m.total} МБ. Проще всего попросить Claude: «Добавь в проект базу данных и приём заказов».</p>`
    : html`<div class="callout"><p><b>Входит в платные тарифы.</b> Сервер, база данных, боты и задачи по расписанию в одном проекте.</p><a class="btn" href="/plan">Выбрать тариф</a></div>`}
<ul class="kinds">${(Object.keys(PLAIN) as ServiceType[]).map((t) => html`<li>${icon(t)}<div><b>${PLAIN[t][0]}</b> <small>${TYPES[t].title}</small><p>${PLAIN[t][1]}</p></div><span class="tag ${open ? "go" : ""}">${open ? "Доступно" : "Платный тариф"}</span></li>`)}</ul>
${open && html`<details data-key="add"><summary>Добавить сервис вручную</summary><form method="post" action="/projects/${p.slug}/services" class="stack" data-service><label>Тип<select name="type">${(Object.keys(TYPES) as ServiceType[]).map((t) => html`<option value="${t}">${TYPES[t].title}: ${TYPES[t].hint} (${holdMb(t)} МБ)</option>`)}</select></label>
${field("Имя", "name", html`required pattern="[a-z][a-z0-9\\-]{0,18}[a-z0-9]" placeholder="api" autocapitalize="none"`)}
<div data-for="web private worker cron workflow sandbox"><label>Среда<select name="runtime"><option value="node">Node.js 22</option><option value="python">Python 3.13</option></select></label></div><div data-for="web private worker cron">${field("Команда запуска", "start", html`placeholder="node server.js" autocapitalize="none"`)}</div>
<div data-for="cron workflow">${field("Расписание", "schedule", html`placeholder="0 9 * * *" data-free="workflow"`, "Минута, час, день, месяц, день недели. Время Астаны. Процессу расписание не обязательно")}</div><button class="btn">Создать сервис</button></form></details>`}</section>`;
};

const FILE_STATE: Record<Exclude<FileState, "">, [string, string]> = { new: ["Новый", "go"], changed: ["Изменён", "warn"], removed: ["Удалён", "bad"] };
/* ---------- GitHub ---------- */
export type GitHubView = { ready: boolean; admin: boolean; account: Account | undefined; link: Link | undefined; add: string };
const branchIcon = html`<svg class="octo" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 8.500v7M17 8.500c0 4.500-3.500 4.500-6 5-2 .400-4 1-4 2M7 3.500a2.500 2.500 0 100 5 2.500 2.500 0 000-5zM7 15.500a2.500 2.500 0 100 5 2.500 2.500 0 000-5zM17 3.500a2.500 2.500 0 100 5 2.500 2.500 0 000-5z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const githubCard = (p: Project, g: GitHubView): Html => {
  const base = `/projects/${p.slug}/github`, l = g.link, a = g.account;
  const card = (body: Html) => html`<section class="gh" id="github">${body}</section>`;
  if (!g.ready) return g.admin ? card(html`<div class="gh-top">${branchIcon}<div><h2>GitHub</h2><p>Один раз создайте приложение GitHub для платформы, и связь с репозиториями появится у всех клиентов.</p></div><a class="btn" href="/admin?tab=setup">Настроить</a></div>`) : html``;
  if (l) return card(html`<div class="gh-top">${branchIcon}<div><h2><a href="${config.githubWeb}/${l.repo}/tree/${l.branch}" target="_blank" rel="noopener">${l.repo}</a></h2><p>Ветка ${l.branch}${l.dir && `, папка ${l.dir}`}${l.synced_at ? `. Последний обмен ${fmtWhen(l.synced_at)}` : ". Обмена ещё не было"}</p></div></div>
${l.error && html`<p class="flash err">${l.error}</p>`}
<div data-gh="${base}/status" aria-live="polite"><p class="gh-wait">Сверяем файлы с GitHub</p></div>
<form method="post" action="${base}/auto" class="gh-auto"><label class="check"><input type="checkbox" name="pull" value="1"${l.auto_pull ? html` checked` : ""}><span><b>Публиковать при каждом push</b><small>Новый коммит в ветке ${l.branch} сам появится на сайте</small></span></label><label class="check"><input type="checkbox" name="push" value="1"${l.auto_push ? html` checked` : ""}><span><b>Отправлять публикации в GitHub</b><small>Каждая версия, которую опубликует Claude или вы, станет коммитом</small></span></label><button class="btn line">Сохранить</button></form>
<details><summary>Сменить репозиторий или отвязать</summary><form method="post" action="${base}/unlink" data-confirm="Отвязать ${l.repo}? Файлы останутся и здесь, и в GitHub."><button class="btn line">Отвязать репозиторий</button></form></details>`);
  if (!a) return card(html`<div class="gh-top">${branchIcon}<div><h2>GitHub</h2><p>Свяжите проект с репозиторием: забирайте оттуда файлы, отправляйте изменения коммитом, публикуйте сайт при каждом push.</p></div><a class="btn" href="${base}/connect">Подключить GitHub</a></div>`);
  return card(html`<div class="gh-top">${branchIcon}<div><h2>GitHub</h2><p>Вы вошли как ${a.login}. Выберите репозиторий для этого проекта.</p></div></div>
${a.repos.length ? html`<form method="post" action="${base}/link" class="gh-link"><label>Репозиторий<select name="repo" required>${a.repos.map((r) => html`<option value="${r.id}" data-branch="${r.default_branch}">${r.full_name}${r.private && " (закрытый)"}</option>`)}</select></label>${field("Ветка", "branch", html`placeholder="${a.repos[0]!.default_branch}" autocomplete="off" autocapitalize="none" spellcheck="false"`)}${field("Папка с сайтом", "dir", html`placeholder="найдём сами" autocomplete="off" autocapitalize="none" spellcheck="false"`)}<button class="btn">Связать</button></form>` : html`<p>Нет репозиториев, доступных для записи. Создайте новый на <a href="${config.githubWeb}/new" target="_blank" rel="noopener">github.com</a> или откройте доступ к существующему.</p>`}
<div class="row"><a class="btn line" href="${g.add}" target="_blank" rel="noopener">Открыть доступ к другим</a><a class="btn line" href="${base}/connect">Обновить список</a></div>
<details><summary>Отключить GitHub от аккаунта</summary><form method="post" action="/github/disconnect" data-confirm="Отключить GitHub? Связь с репозиториями пропадёт во всех проектах, файлы останутся."><input type="hidden" name="slug" value="${p.slug}"><button class="btn line">Отключить GitHub</button></form></details>`);
};
const names = (l: string[], max = 8) => html`<ul>${l.slice(0, max).map((x) => html`<li>${x}</li>`)}${l.length > max && html`<li>и ещё ${l.length - max}</li>`}</ul>`;
/** GitHub жауабы келген соң карточка ішіне қойылатын бөлік. */
export const githubStatus = (slug: string, l: Link, s: Status): Html => {
  const base = `/projects/${slug}/github`, clash = s.conflicts.length > 0;
  return html`${clash && html`<div class="callout"><div><p><b>Изменены и в GitHub, и здесь: ${files_(s.conflicts.length)}.</b> Выберите, какую версию оставить.</p>${names(s.conflicts)}</div><div class="row"><form method="post" action="${base}/pull" data-confirm="Взять версию из GitHub? Правки этих файлов здесь пропадут."><input type="hidden" name="force" value="1"><button class="btn line">Взять из GitHub</button></form><form method="post" action="${base}/push" data-confirm="Отправить вашу версию? В GitHub она ляжет новым коммитом поверх, история сохранится."><input type="hidden" name="force" value="1"><button class="btn line">Оставить мою</button></form></div></div>`}
<div class="gh-two"><div><h3>Из GitHub</h3>${s.behind.length ? html`<p>Новое в репозитории: ${files_(s.behind.length)}</p>${names(s.behind, 5)}${!clash && html`<form method="post" action="${base}/pull"><label class="check"><input type="checkbox" name="deploy" value="1" checked><span>Сразу опубликовать</span></label><button class="btn">Забрать изменения</button></form>`}` : html`<p>${s.empty ? "Ветка пока пустая" : clash ? "Сначала разберите общие файлы" : "Всё забрано"}</p>`}</div>
<div><h3>В GitHub</h3>${s.ahead.length ? html`<p>Не отправлено: ${files_(s.ahead.length)}</p>${names(s.ahead, 5)}${!clash && html`<form method="post" action="${base}/push"><label><span class="sr">Описание коммита</span><input name="message" maxlength="200" placeholder="Что изменилось" autocomplete="off"></label><button class="btn">Отправить (push)</button></form>`}` : html`<p>${clash ? "Сначала разберите общие файлы" : "Всё отправлено"}</p>`}</div></div>
${s.commits.length > 0 && html`<h3>Последние коммиты</h3><ul class="gh-log">${s.commits.map((c) => html`<li><a href="${c.url}" target="_blank" rel="noopener"><code>${c.sha.slice(0, 7)}</code></a><span>${c.message}</span><small>${c.author}, ${fmtWhen(c.at)}</small></li>`)}</ul>`}`;
};
const ERR: Record<number, string> = { 400: "Запрос составлен неверно", 401: "Нужен вход", 403: "Доступ закрыт", 404: "Страница или файл не найдены", 405: "Такой запрос не поддерживается", 413: "Слишком большой запрос", 429: "Слишком много запросов", 500: "Ошибка в серверном коде", 502: "Сервер не ответил", 503: "Сервер временно недоступен", 504: "Сервер отвечал слишком долго" };
/** Қателердің түсінікті тізімі және оларды Claude-қа тапсыру. */
export const errorsPage = (p: Project, errors: SiteError[], prompt: (e: SiteError[]) => string) => {
  const todo = errors.filter((e) => !e.note), skip = errors.filter((e) => e.note), all = todo.length ? prompt(todo) : "";
  const row = (e: SiteError) => html`<li><div><b>${e.status ? ERR[e.status] ?? `Ошибка ${e.status}` : e.text}</b>${e.status > 0 && html`<code>${e.path.slice(0, 160)}</code>`}<small>${e.status > 0 && `Код ${e.status}, `}${plural(e.count, "раз", "раза", "раз")}, последний ${fmtWhen(e.last)}${/favicon/i.test(e.path) ? ". Это значок сайта на вкладке браузера" : ""}</small></div>${e.note ? html`<span class="tag">${{ fixed: "Файл уже есть", bot: "Бот-сканер", off: "Сайт был остановлен", old: "Не повторялась" }[e.note]}</span>` : html`<a class="btn line" href="${askClaude(prompt([e]))}" target="_blank" rel="noopener">Исправить</a>`}</li>`;
  return html`<div data-part="err"><div class="title"><div><h1>Ошибки за 24 часа</h1><p>${todo.length ? "Что не открылось на страницах сайта или не сработало после последней публикации. Адреса, которые наугад перебирают боты, сюда не попадают." : "Исправлять нечего."}</p></div><div class="row"><a class="btn line" href="/projects/${p.slug}?tab=logs&amp;show=error&amp;range=24h">Все записи в логах</a></div></div>
${todo.length > 0 && html`<ul class="errs">${todo.map(row)}</ul>
<section class="fix"><h2>Передать Claude</h2><p>Готовая задача на английском: так Claude точнее понимает ошибки. Чат откроется с этим текстом, останется нажать «Отправить».</p><div class="row"><a class="btn" href="${askClaude(all)}" target="_blank" rel="noopener">${claudeMark(17)} Исправить всё в Claude</a><button type="button" class="btn line" data-copy="${all}">Скопировать текст</button></div><details><summary>Посмотреть текст</summary><pre class="prompt" lang="en">${all}</pre></details></section>`}
${skip.length > 0 && html`<section class="block"><h2>Решено или не требует правки</h2><p>Ошибки, которые не повторялись после последней публикации, и адреса, которые перебирал бот.</p><ul class="errs">${skip.map(row)}</ul></section>`}
${!errors.length && html`<div class="empty"><p>За последние сутки ошибок не было.</p></div>`}</div>`;
};
/** Бір файлды көру және түзету. */
export const filePage = (p: Project, path: string, f: { size: number; text: string | null; image: string | null }) => {
  const base = `/projects/${p.slug}`;
  return html`<div class="title"><div><h1 class="path-h">${path}</h1><p>${fmtSize(f.size)}</p></div><div class="row"><a class="btn line" href="${base}/file/raw?path=${encodeURIComponent(path)}">Скачать</a><form method="post" action="${base}/file/delete" data-confirm="Удалить ${path}? На сайте он останется до следующей публикации."><input type="hidden" name="path" value="${path}"><button class="btn line">Удалить</button></form></div></div>
${f.text !== null ? html`<form method="post" action="${base}/file" class="code"><input type="hidden" name="path" value="${path}"><label><span class="sr">Содержимое файла</span><textarea name="text" spellcheck="false" autocapitalize="none" autocomplete="off" wrap="off">\n${f.text}</textarea></label><div class="row"><button class="btn">Сохранить</button><button class="btn line" name="deploy" value="1">Сохранить и опубликовать</button></div></form>` : f.image ? html`<p class="pic"><img src="${f.image}" alt="${path}"></p>` : html`<p>Этот файл здесь не открывается. Скачайте его на компьютер.</p>`}`;
};
export const githubAdmin = (app: App | null, state: string, manifest: string) => html`<section class="block" id="github"><h2>GitHub</h2>${app ? html`<p>Приложение <a href="${app.html_url}" target="_blank" rel="noopener">${app.name}</a> работает. Клиенты подключают репозитории в проекте, раздел «Файлы».</p><details><summary>Создать приложение заново</summary><p>Нужно при смене домена платформы. Клиентам придётся подключить GitHub ещё раз.</p>${create(state, manifest)}</details>` : config.envEnabled ? html`<p>Чтобы клиенты могли связывать проекты с репозиториями, платформе нужно своё приложение GitHub. Ключи придут и сохранятся сами, копировать ничего не надо.</p>${create(state, manifest)}` : html`<p>Сначала задайте SECRETS_KEY: им шифруются ключи.</p>`}</section>`;
const create = (state: string, manifest: string) => html`<form method="post" action="${config.githubWeb}/settings/apps/new?state=${state}"><input type="hidden" name="manifest" value="${manifest}"><button class="btn">Создать приложение GitHub</button></form>`;

/** Құпия мәндер бетке жазылмайды: көз белгісі басылғанда ғана сұралады. */
const envTab = (p: Project, services: Service[], env: { key: string; updated_at: Date }[], edit: boolean) => {
  const base = `/projects/${p.slug}`, code = services.some((x) => isCode(x.type));
  if (!config.envEnabled) return html`<p>Переменные временно недоступны. Напишите в поддержку, мы их включим.</p>`;
  const auto: [string, string][] = [...(services.some((x) => x.type === "postgres") ? [["DATABASE_URL", "адрес базы данных"] as [string, string]] : []), ...(services.some((x) => x.type === "keyvalue") ? [["REDIS_URL", "адрес быстрой памяти"] as [string, string]] : []), ["APP_SECRET", "секрет для входа пользователей"], ["PUBLIC_URL", "адрес проекта"], ["TAPCLOUD_API", "адрес внутреннего API"], ["TAPCLOUD_TOKEN", "ключ внутреннего API"], ["PORT", "порт сервера"]];
  const blank = html`<div class="env-row"><label><span class="sr">Имя</span><input name="key" placeholder="BOT_TOKEN" autocomplete="off" autocapitalize="characters" spellcheck="false"></label><label><span class="sr">Значение</span><textarea name="value" rows="1" placeholder="Значение" autocomplete="off" autocapitalize="none" spellcheck="false"></textarea></label></div>`;
  const head = (third: string) => html`<div class="env-row env-head"><span>Имя</span><span>Значение</span>${third && html`<span>${third}</span>`}</div>`;
  const form = edit || !env.length;
  return html`<div class="env-top"><div><p>${code ? "Ключи и пароли для вашего кода, например токен бота. Они общие для всех сервисов проекта и хранятся зашифрованными. Claude видит только имена." : "Ключи и пароли проекта: токен бота, ключ оплаты, доступ к почте. Хранятся зашифрованными, открыть их можно только из вашего аккаунта."}</p></div>${!form && html`<div class="row"><a class="btn line" href="${base}/env" download>Скачать .env</a><a class="btn" href="${base}?tab=env&amp;edit=1">Изменить</a></div>`}</div>
${form ? html`<form method="post" action="${base}/env" id="env-form">${env.length > 0 && html`<div class="env">${head("Удалить")}${env.map((e) => html`<div class="env-row"><label><span class="sr">Имя</span><input name="old_key" value="${e.key}" readonly></label><label><span class="sr">Новое значение ${e.key}</span><textarea name="old_value" rows="1" placeholder="Оставить как есть" autocomplete="off" autocapitalize="none" spellcheck="false"></textarea></label><label class="env-del"><input type="checkbox" name="remove" value="${e.key}"><span>Удалить</span></label></div>`)}</div><h3>Новые переменные</h3>`}
<div class="env" id="env-new">${head("")}${blank}</div><p><button type="button" class="btn line" id="env-add" hidden>+ Ещё одна</button></p>
<details><summary>Вставить сразу весь файл .env</summary><label>Каждая переменная с новой строки<textarea name="file" rows="6" placeholder="BOT_TOKEN=123:abc" autocomplete="off" autocapitalize="none" spellcheck="false"></textarea></label><p><small>Имена, которые ${B} задаёт сам, пропустим.</small></p></details>
<div class="row env-save"><button class="btn">Сохранить</button>${env.length > 0 && html`<a class="btn line" href="${base}?tab=env">Отмена</a>`}</div><p><small>${code ? "После сохранения сервисы проекта перезапустятся, это займёт несколько секунд." : "Серверного кода в проекте пока нет. Значения сохранятся и подключатся, когда он появится."}</small></p></form>`
    : html`<div class="env" data-env="${base}/env/value">${head("")}${env.map((e) => html`<div class="env-row"><code>${e.key}</code><code class="val" data-hidden>••••••••••••</code><span class="env-act"><button type="button" class="ico" data-env-copy="${e.key}" aria-label="Скопировать ${e.key}" title="Скопировать">${line(COPY)}</button><button type="button" class="ico" data-env-show="${e.key}" aria-label="Показать ${e.key}" aria-pressed="false" title="Показать">${line(EYE)}</button></span></div>`)}</div><p class="sr" role="status" id="env-status"></p>`}
${!code && html`<p class="note">Обычный сайт (HTML, CSS, JavaScript) эти значения не читает: всё, что лежит в его файлах, видит любой посетитель. Переменные использует серверный код и боты, они входят в платные тарифы. <a href="/plan">Тарифы</a></p>`}
${services.length > 0 && html`<section class="block"><h2>${B} добавляет сам</h2><p>Эти имена уже доступны коду, вводить их не нужно.</p><ul class="files">${auto.map(([k, t]) => html`<li><code>${k}</code><span>${t}</span></li>`)}</ul></section>`}`;
};

const BUILD: Record<string, string> = { queued: "В очереди", building: "Собирается", starting: "Запускается", live: "Опубликовано", failed: "Ошибка" };
const RUN: Record<string, string> = { queued: "В очереди", running: "Выполняется", ok: "Выполнено", failed: "Ошибка", skipped: "Пропущено" };
const FLOW: Record<string, [string, string]> = { queued: ["В очереди", ""], running: ["Выполняется", "go"], waiting: ["Ждёт повтора", "warn"], ok: ["Выполнено", "ok"], failed: ["Ошибка", "bad"], cancelled: ["Отменён", ""], pending: ["Впереди", ""], timeout: ["Время вышло", "bad"] };
const flowTag = (st: string) => { const [t, c] = FLOW[st] ?? [st, ""]; return html`<span class="${c === "ok" ? "live" : `tag ${c}`}">${t}</span>`; };
const pretty = (json: string) => { try { return JSON.stringify(JSON.parse(json), null, 2); } catch { return json; } };
/** Workflow: іске қосу және әр қадамның күйі. */
const flowPart = (base: string, s: Service, runs: WorkflowRun[]) => html`<section class="block" data-part="start"><h2>Запустить процесс</h2>${s.image ? html`<form method="post" action="${base}/start" class="stack"><label>Входные данные, JSON<textarea name="input" rows="3" placeholder='{"order": 15}' spellcheck="false" autocapitalize="none"></textarea></label><button class="btn">Запустить</button></form><p><small>Из кода проекта: POST на <code>$TAPCLOUD_API/v1/workflows/${s.name}/runs</code>. <a href="/docs#workflows">Как это сделать</a></small></p>` : html`<p>Сначала опубликуйте код. Шаги описаны в файле <code>services/${s.name}/workflow.json</code>.</p>`}</section>
<section class="block" data-part="out"><h2>Запуски</h2>${runs.length ? runs.map((r, n) => html`<details class="flow" data-key="w${r.number}"${n === 0 ? html` open` : ""}><summary>№${r.number} ${flowTag(r.status)} <small>${fmtDateTime(r.created_at)}${r.source && `, ${r.source}`}</small></summary>
<ol class="flow-steps">${r.steps.map((x, i) => { const y = r.done.find((z) => z.idx === i), st = r.status === "cancelled" && y?.status !== "ok" ? "cancelled" : y?.status ?? "pending"; return html`<li class="${st}"><div><b>${x.name}</b>${flowTag(st)}${(y?.attempt ?? 0) > 1 && html`<small>Попыток: ${y!.attempt}</small>`}</div>${y?.log && html`<details data-key="w${r.number}-${i}"><summary>Журнал шага</summary><pre class="log small">${y.log.trim()}</pre></details>`}</li>`; })}</ol>
${r.input !== "null" && html`<p><small>Вход</small></p><pre class="log small">${pretty(r.input)}</pre>`}${r.output !== "null" && html`<p><small>Результат</small></p><pre class="log small">${pretty(r.output)}</pre>`}${["queued", "running"].includes(r.status) && html`<form method="post" action="${base}/cancel"><input type="hidden" name="number" value="${r.number}"><button class="btn line">Отменить</button></form>`}</details>`) : html`<p>Запусков пока не было.</p>`}</section>`;
/** Sandbox: кодты осы жерден орындап көру. */
const boxPart = (base: string, s: Service, runs: Awaited<ReturnType<typeof listSandboxRuns>>) => html`<section class="block"><h2>Выполнить код</h2><form method="post" action="${base}/exec" class="stack wide-form"><label>Код, ${RUNTIME[s.runtime!]}<textarea name="code" rows="8" required class="mono-in" spellcheck="false" autocapitalize="none" placeholder="${s.runtime === "python" ? "print(2 + 2)" : "console.log(2 + 2)"}">${runs[0]?.source === "панель" ? `\n${runs[0].code}` : ""}</textarea></label><label>Входные данные (stdin), если нужны<textarea name="stdin" rows="2" class="mono-in" spellcheck="false" autocapitalize="none"></textarea></label><button class="btn">Выполнить</button></form>
<p><small>Каждый запуск идёт в новом контейнере: без интернета, без доступа к базе и переменным, до 256 МБ памяти. Из кода проекта: POST на <code>$TAPCLOUD_API/v1/sandboxes/${s.name}/run</code>. <a href="/docs#sandboxes">Как это сделать</a></small></p></section>
<section class="block" data-part="out"><h2>Запуски</h2>${runs.length ? runs.map((r, n) => html`<details class="flow" data-key="x${r.id}"${n === 0 ? html` open` : ""}><summary>${flowTag(r.status)} <small>${fmtDateTime(r.created_at)}, ${r.ms} мс, код выхода ${r.exit_code}, ${r.source}</small></summary><pre class="log small">${r.output || "Вывода нет"}</pre><details data-key="c${r.id}"><summary>Код</summary><pre class="log small">${r.code}</pre></details></details>`) : html`<p>Запусков пока не было.</p>`}</section>`;
export const servicePage = (p: Project, s: Service, d: { builds: Build[]; runs: { status: string; log: string; scheduled_at: Date }[]; logs: string; backups: string[]; flows: WorkflowRun[]; boxes: Awaited<ReturnType<typeof listSandboxRuns>> }) => {
  const base = `/projects/${p.slug}/services/${s.name}`;
  const post = (path: string, label: string, cls = "line", ask?: string) => html`<form method="post" action="${base}/${path}"${ask ? html` data-confirm="${ask}"` : ""}><button class="btn ${cls}">${label}</button></form>`;
  const code = isCode(s.type);
  const busy = d.builds.some((b) => ["queued", "building", "starting"].includes(b.status));
  return html`<div class="svc-head"><h1>${s.name}</h1></div>
<div data-part="svc">${facts([["Статус", statusTag(s.status)], ["Тип", `${PLAIN[s.type][0]} (${TYPES[s.type].title})`], ["Среда", runtimeOf(s)], ["Память", `${TYPES[s.type].mb} МБ`], ...(config.serverInKz ? [["Регион", config.region] as [string, V]] : []), ["Обновлён", fmtWhen(d.builds[0]?.created_at ?? s.created_at)]])}
${s.type === "web" && html`<p><a href="${serviceUrl(p.slug, s.name)}" target="_blank" rel="noopener">${s.name}--${p.slug}.${config.sitesDomain}</a></p>`}
${s.type === "private" && html`<p>Другие сервисы проекта открывают его по адресу <code>http://${s.name}:${PORT}</code></p>`}
${s.detail && html`<pre class="log small">${s.detail}</pre>`}
<div class="row">${code && (busy ? html`<span class="tag go">Публикуется</span>` : post("deploy", "Опубликовать последние файлы", ""))}${s.type === "cron" && s.image && post("run", "Запустить сейчас")}${code && !isJob(s.type) && s.image && !s.suspended && post("restart", "Перезапустить")}${s.suspended ? post("resume", "Запустить") : post("suspend", "Остановить", "line", `Остановить сервис ${s.name}? Он перестанет работать, данные сохранятся.`)}</div></div>
${s.type === "postgres" && html`<section class="block"><h2>База данных</h2><p>Код проекта получает доступ сам через переменную <code>DATABASE_URL</code>. Из интернета база закрыта.</p><p>Занято ${fmtSize(Number(s.db_bytes))} из ${config.dbMaxMb} МБ.</p><h3>Копии</h3>${d.backups.length ? html`<p>Создаются каждую ночь и хранятся 7 дней.</p><ul class="files">${d.backups.map((f) => html`<li><a href="${base}/backups/${f}">${f}</a></li>`)}</ul>` : html`<p>Первая копия появится в течение нескольких минут после запуска.</p>`}</section>`}
${s.type === "workflow" && flowPart(base, s, d.flows)}${s.type === "sandbox" && boxPart(base, s, d.boxes)}
${s.type === "keyvalue" && html`<section class="block"><h2>Кэш</h2><p>Код проекта получает доступ сам через переменную <code>REDIS_URL</code>. Это кэш на 64 МБ: при перезапуске данные стираются, важное храните в Postgres.</p></section>`}
${code && html`<section class="block"><h2>Переменные</h2><p>Токены и ключи общие для всего проекта. <a href="/projects/${p.slug}?tab=env">Открыть переменные</a></p></section>
${s.type === "cron" ? html`<section class="block" data-part="out"><h2>Запуски</h2>${d.runs.length ? d.runs.map((r) => html`<details data-key="r${r.scheduled_at.getTime()}"><summary>${fmtDateTime(r.scheduled_at)}: ${RUN[r.status]}</summary><pre class="log small">${r.log || "Вывода нет"}</pre></details>`) : html`<p>Запусков пока не было.</p>`}</section>` : s.type !== "workflow" && html`<section class="block" data-part="out"><h2>Журнал</h2>${d.logs ? html`<pre class="log small">${d.logs}</pre>` : html`<p>Записей пока нет.</p>`}</section>`}
<section class="block" data-part="builds"><h2>Публикации</h2>${d.builds.length ? d.builds.map((b) => html`<details data-key="b${b.number}"><summary>№${b.number}, ${fmtDateTime(b.created_at)}: ${BUILD[b.status]}${b.image === s.image && b.image && ", сейчас работает"}</summary><pre class="log small">${b.log || "Журнал пуст"}</pre>${b.status === "live" && b.image && b.image !== s.image && html`<form method="post" action="${base}/rollback"><input type="hidden" name="number" value="${b.number}"><button class="btn line">Откатить к этой версии</button></form>`}</details>`) : html`<p>Код должен лежать в папке <code>services/${s.name}/</code>. Обычно его записывает Claude.</p>`}</section>
<section class="block"><h2>Настройки</h2><form method="post" action="${base}/settings" class="stack">${s.type !== "workflow" && field("Команда запуска", "start", html`required value="${s.start_cmd}" autocapitalize="none"`)}${isJob(s.type) && field("Расписание", "schedule", html`${s.type === "cron" && html`required `}value="${s.schedule}" placeholder="0 9 * * *"`, `Минута, час, день, месяц, день недели. Время Астаны${s.type === "workflow" ? ". Пустое поле: запуск только вручную или из кода" : ""}`)}<button class="btn line">${isJob(s.type) ? "Сохранить" : "Сохранить и перезапустить"}</button></form></section>`}
<section class="block"><details><summary>Удалить сервис</summary><p>${s.type === "postgres" ? "Все данные базы будут удалены. Сначала скачайте копию." : "Сервис перестанет работать."} Для подтверждения введите <b>${s.name}</b>.</p><form method="post" action="${base}/delete" class="inline">${field("Имя сервиса", "confirm", html`required autocomplete="off" autocapitalize="none"`)}<button class="btn danger">Удалить сервис</button></form></details></section>`;
};

export const COMPUTE = [0, 256, 512, 1024, 1536, 2048, 4096, 8192];
export const accountPage = (u: User, wa: { ok: boolean; stopped: boolean; number: string } | null = null, ask = false) => html`${planBar(u)}<h1>Настройки аккаунта</h1><p>${u.name}, ${u.email}, +${u.phone}${u.phone_ok_at ? html` <span class="live">Номер подтверждён</span>` : ask && html` <a href="/verify?next=/account">Подтвердить номер</a>`}</p>
<section class="block" id="password"><h2>Сменить пароль</h2><form method="post" action="/account/password" class="stack">${field("Текущий пароль", "current", html`required type="password" autocomplete="current-password"`)}${field("Новый пароль", "password", html`required type="password" minlength="8" autocomplete="new-password"`, "Вы выйдете на всех устройствах, Claude отключится")}<button class="btn">Сменить пароль</button></form></section>
${wa && html`<section class="block" id="whatsapp"><h2>Сообщения в WhatsApp</h2>${wa.stopped ? html`<p>Вы ответили «Стоп», поэтому мы не пишем. Чтобы вернуть сообщения, напишите «Старт» на номер <a href="https://wa.me/${wa.number}" target="_blank" rel="noopener noreferrer">+${wa.number}</a>.</p>` : html`<form method="post" action="/account/whatsapp" class="stack"><label class="check"><input type="checkbox" name="on" value="1"${wa.ok ? html` checked` : ""}><span>Присылайте инструкции, напоминания и новости на +${u.phone}</span></label><button class="btn line">Сохранить</button></form>`}</section>`}
<section class="block"><details><summary>Удалить аккаунт</summary><p>Все проекты, сайты и личные данные будут удалены навсегда. Восстановить их нельзя.</p><form method="post" action="/account/delete" class="stack">${field("Пароль", "password", html`required type="password" autocomplete="current-password"`)}<button class="btn danger">Удалить аккаунт навсегда</button></form></details></section>`;

/* ---------- Админ: беттері admin-views.ts ішінде ---------- */
export const resetLinkPage = (link: string, u: User) => html`<h1>Ссылка для пароля</h1><p>Для клиента ${u.name} (${u.email}). Действует 24 часа, срабатывает один раз. Убедитесь, что вам пишут с номера <b>+${u.phone}</b>, указанного при регистрации, и отправьте ссылку только на него.</p>${copyBox(link)}<p><a href="/admin?tab=clients">Вернуться</a></p>`;

/* ---------- Құқықтық мәтіндер (заңгер қарауы керек жоба) ---------- */

export const guidePage = (g: Guide) => html`<article class="read"${g.lang === "kk" ? html` lang="kk"` : ""}>${g.body()}</article>`;
export const termsPage = () => html`<article class="text"><h1>Условия использования</h1>
<h2>Услуга</h2><p>${config.legalName || B} (далее «Сервис») размещает сайты${config.appsEnabled && ", серверный код и базы данных"} в интернете. Первые ${trial} бесплатны. Дальше услуга платная: стоимость и срок сообщаются клиенту до оплаты. Оплата вносится вперёд, автоматических списаний нет. Возможности каждого тарифа описаны на странице «Тариф» в панели.</p>
<h2>Когда срок закончился</h2><p>Без оплаты сайт перестаёт показываться. Файлы можно скачать архивом в панели.</p>
<h2>Запрещено</h2><ul><li>мошенничество, сбор паролей и данных карт обманом;</li><li>сайты от имени банков, госорганов и чужих брендов;</li><li>вредоносный код, спам, майнинг, VPN и прокси;</li><li>материалы, нарушающие законы Республики Казахстан и чужие авторские права.</li></ul><p>Такие сайты закрываются без предупреждения.</p>
<h2>Ответственность</h2><p>За содержание сайта отвечает его владелец. Проверяйте код, написанный Claude, перед публикацией и храните у себя копию важных данных.</p>
<h2>О Claude</h2><p>Claude разрабатывает компания Anthropic. Сервис с ней не связан, на Claude действуют отдельные условия.</p></article>`;

export const privacyPage = () => html`<article class="text"><h1>Конфиденциальность</h1>
<h2>Что мы храним</h2><ul><li>данные регистрации: имя, email, телефон;</li><li>хеш пароля, из которого нельзя получить сам пароль;</li><li>файлы и версии ваших проектов${config.appsEnabled && ", данные ваших баз"}${config.envEnabled && ", зашифрованные переменные"};</li>${wabaOn() && html`<li>если вы согласились получать сообщения в WhatsApp: ваш номер и имя передаются Gupshup, сервису отправки, и Meta, владельцу WhatsApp. Переписку в WhatsApp мы храним 180 дней, присланные файлы 90 дней. Чтобы отказаться, ответьте «Стоп» или снимите отметку в настройках аккаунта;</li>`}<li>отметки об оплате и журнал действий;</li><li>когда вы последний раз открывали кабинет, с какого типа устройства зарегистрировались и с какого сайта или рекламы пришли. Для этого в браузере на 30 дней сохраняется название источника;</li><li>если вы подключили GitHub: ваш логин и список репозиториев, к которым вы открыли доступ. Пароль и личный токен GitHub мы не получаем и не храним;</li><li>страна по IP-адресу, чтобы подставить код телефона. Сам адрес для этого не сохраняется. Данные о странах: <a href="https://lite.ip2location.com" target="_blank" rel="noopener">IP2Location LITE</a>;</li><li>число посетителей ваших сайтов. IP-адреса посетителей мы не сохраняем;</li><li>логи сайтов: какие страницы открывали и какие были ошибки, 7 дней.</li></ul>
<h2>Где</h2><p>Данные хранятся на сервере: ${config.region}.</p>
<h2>Зачем</h2><p>Чтобы оказывать услугу, учитывать оплату, помогать вам и защищать сервис. Мы не продаём данные и не передаём их для рекламы.</p>
<h2>Claude</h2><p>Если вы подключите Claude, файлы проектов будут передаваться в чат вашего аккаунта Claude. Содержание чатов мы не видим и пароль от Claude не спрашиваем.</p>
<h2>Удаление</h2><p>Удалить все данные можно на странице аккаунта. Из резервных копий они исчезнут в течение 14 дней.</p></article>`;
