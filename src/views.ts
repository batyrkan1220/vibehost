import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { config } from "./config.js";
import type { Change, Deploy, Project } from "./projects.js";
import { limits, monthly, PAID, PLANS, priceFor, type PlanId } from "./plans.js";
import { LOG_FILTERS, LOG_RANGES, type LogRange, type LogFilter, type LogLine } from "./logs.js";
import type { Visits } from "./stats.js";
import { DB_PACK_GB, GB, MB, type Meter } from "./usage.js";
import { isCode, PORT, serviceUrl, STATUS, TYPES, type Build, type Service, type ServiceType } from "./services.js";
import { extraPrice, plan, type User } from "./users.js";
import { fmtDate, fmtDateTime, fmtKzt, fmtSize, fmtWhen, plural } from "./util.js";

// Әр файлдың мазмұнынан белгі: файл өзгерсе сілтеме де өзгереді, браузер ескісін көрсетпейді.
const stamps = new Map<string, string>();
export function asset(name: string) {
  let v = stamps.get(name);
  if (!v) {
    v = createHash("sha256").update(readFileSync(new URL(`../public/${name}`, import.meta.url))).digest("hex").slice(0, 10);
    stamps.set(name, v);
  }
  return `/assets/${name}?v=${v}`;
}

/** Экрандалған HTML. html`` ішіне қойылған кез келген мәтін автоматты түрде экрандалады. */
class Html { constructor(readonly s: string) {} toString() { return this.s; } }
type V = Html | string | number | false | null | undefined | V[];
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const render = (v: V): string => (Array.isArray(v) ? v.map(render).join("") : v instanceof Html ? v.s : v === false || v == null ? "" : esc(String(v)));
export const html = (t: TemplateStringsArray, ...vals: V[]) => new Html(t.reduce((a, s, i) => a + s + (i < vals.length ? render(vals[i]) : ""), ""));

const B = config.brand;
const wa = (text: string) => `https://wa.me/${config.whatsapp}?text=${encodeURIComponent(text)}`;
const trial = plural(config.trialDays, "день", "дня", "дней");
const logo = (href: string) => html`<a class="logo" href="${href}"><img src="${asset("logo.svg")}" width="134" height="28" alt="${B}"></a>`;


/** Жоба бөлімдері. */
const SECTION = new Map<string, string>([["", "Обзор"], ["logs", "Логи"], ["visits", "Посетители"], ["photos", "Фото"], ["files", "Файлы"], ["services", "Сервисы"], ["env", "Переменные"], ...(config.sitesPathMode ? [] : [["domain", "Свой домен"] as [string, string]]), ["settings", "Настройки"]]);
export const tabOf = (t: string) => (SECTION.has(t) ? t : "");
const EYE = "M2 12s4-6.500 10-6.500S22 12 22 12s-4 6.500-10 6.500S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z", COPY = "M9 9h11v11H9zM5 15H4V4h11v1";
export interface ProjectNav { slug: string; title: string; tab: string; page?: string }
const line = (d: string) => html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
const tabUrl = (n: ProjectNav, t: string) => `/projects/${n.slug}${t && `?tab=${t}`}`;
const roomHead = (n: ProjectNav) => html`<div class="room"><p class="path"><a href="/dashboard">Проекты</a>${n.tab || n.page ? html`<a href="${tabUrl(n, "")}">${n.title}</a>` : html`<span>${n.title}</span>`}${n.page && html`${n.tab && html`<a href="${tabUrl(n, n.tab)}">${SECTION.get(n.tab)}</a>`}<span>${n.page}</span>`}</p>
<nav class="tabs" aria-label="Разделы проекта">${[...SECTION].map(([t, name]) => html`<a href="${tabUrl(n, t)}"${t === n.tab ? html` aria-current="page"` : ""}>${name}</a>`)}</nav></div>`;
/** Логотиптің қабаты: ромб. Нұсқалар да қабат-қабат жиналады. */
const LAYER = "M29.500 3.200Q34 .8 38.500 3.200L63 16.200Q67 18.500 63 20.800L38.500 33.800Q34 36.200 29.500 33.800L5 20.800Q1 18.500 5 16.200z";
const layer = (n: number | string, cls = "") => html`<svg class="lay ${cls}" viewBox="0 0 68 46" aria-hidden="true"><path class="lo" d="${LAYER}" transform="translate(0 8)"/><path class="hi" d="${LAYER}"/><text x="34" y="24" text-anchor="middle">${n}</text></svg>`;
/** Сайттың өзі, кішірейтіліп көрсетіледі. Скрипті бұл бетке жете алмайды: домені бөлек әрі sandbox. */
const peek = (slug: string, on: boolean, empty: string) => html`<div class="peek">${on ? html`<iframe src="${config.sitesUrl(slug).replace(/\/?$/, "/")}?_preview=1" title="Как выглядит сайт" loading="lazy" tabindex="-1" sandbox="allow-scripts allow-same-origin"></iframe>` : html`<div>${layer("", "ghost")}<span>${empty}</span></div>`}</div>`;

export interface Flash { kind: "ok" | "err"; text: string }

export function layout(o: { title: string; user?: User | undefined; body: Html; project?: ProjectNav; flash?: Flash | undefined; bare?: boolean; description?: string }): string {
  const u = o.user;
  const flash = o.flash && html`<p class="flash ${o.flash.kind}" role="status">${o.flash.text}</p>`;
  const links = html`<a href="/terms">Условия</a><a href="/privacy">Конфиденциальность</a><a href="/report">Пожаловаться на сайт</a>${config.whatsapp && html`<a href="${wa("Здравствуйте! ")}">WhatsApp</a>`}`;
  const page = u && !o.bare
    ? html`<div class="app"><header class="rail">${logo("/dashboard")}<nav aria-label="Панель"><a href="/dashboard">Проекты</a><a href="/connect">${u.claude?.state === "on" ? html`Claude<span class="dot">Подключён</span>` : "Подключить Claude"}</a><a href="/plan">Тариф</a><a href="/faq">FAQ</a>${u.is_admin && html`<a href="/admin">Администратор</a>`}</nav><a class="btn" href="/dashboard#new">Создать</a><a class="me" href="/account" aria-label="Аккаунт"><span class="ava">${(u.name.trim()[0] ?? "?").toUpperCase()}</span></a></header>
${o.project && roomHead(o.project)}<main id="main" class="work">${flash}${o.body}</main><footer class="tail">${links}</footer></div>`
    : html`<header class="head"><div class="top wrap">${logo("/")}<nav><a class="opt" href="/connect">Подключить Claude</a><a class="opt" href="/#projects">Что можно создать</a><a class="opt" href="/faq">FAQ</a></nav><div class="top-end">${u ? html`<a class="btn" href="/dashboard">Панель</a>` : html`<a href="/login">Войти</a><a class="btn" href="/signup">Начать</a>`}</div></div></header>
<main id="main"${o.bare ? "" : html` class="wrap page"`}>${flash}${o.body}</main>
<footer class="foot wrap"><p>${config.legalName || B}</p><nav>${links}</nav></footer>`;
  return "<!doctype html>" + html`<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${o.title}</title>${o.description && html`<meta name="description" content="${o.description}">`}
<link rel="icon" href="${asset("icon.svg")}" type="image/svg+xml"><link rel="apple-touch-icon" href="${asset("icon-180.png")}"><link rel="stylesheet" href="${asset("style.css")}"><script src="${asset("app.js")}" defer></script></head><body>
<a class="skip" href="#main">К содержанию</a>${page}</body></html>`.s;
}

/** Клиент домендерінде көрсетілетін дербес бет. */
export const notice = (title: string, body: string) => "<!doctype html>" + html`<html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-content:center;padding:24px;box-sizing:border-box;font:18px/1.5 system-ui,sans-serif;color:#000;background:#fff}h1{font-size:32px;font-weight:600;letter-spacing:-.03em;line-height:1.15;margin:0 0 8px}p{margin:0;max-width:46ch}a{color:#463cd3}footer{margin-top:32px;font-size:15px}</style>
<h1>${title}</h1><p>${body}</p><footer><a href="${config.origin}">${B}</a></footer></html>`.s;

/* ---------- Ашық беттер ---------- */

const live = html`<span class="live">Работает</span>`;
/** Claude белгісі: иесі берген файл, өзгертілмей қолданылады. */
const claudeMark = (n: number) => html`<img src="${asset("claude.png")}" width="${n}" height="${n}" alt="">`;
/** Басты беттегі тірі мысалдар. Бәрі қазірдің өзінде статикалық жоба ретінде жұмыс істейді. */
const DEMOS: { name: string; say: string; slug: string; body: Html }[] = [
  { name: "Магазин", slug: "lavka", say: "Claude, сделай магазин цветов, заказы пусть приходят в WhatsApp", body: html`<div class="d-shop"><p>Цветочная лавка</p><small>Тюльпаны, срезанные утром</small><svg viewBox="0 0 320 120"><g fill="none" stroke="#2f7d4f" stroke-width="5" stroke-linecap="round"><path d="M50 120V66M105 120V48M160 120V70M215 120V42M270 120V64"/><path d="M50 112q-18-6-22-26M105 106q18-8 22-28M160 114q-18-6-22-26M215 104q18-8 22-28M270 112q-18-6-22-26"/></g><path fill="#e8436a" d="M28 30l11 12 11-16 11 16 11-12v20a22 22 0 0 1-44 0zM193 6l11 12 11-16 11 16 11-12v20a22 22 0 0 1-44 0z"/><path fill="#ffb92e" d="M83 12l11 12 11-16 11 16 11-12v20a22 22 0 0 1-44 0zM248 28l11 12 11-16 11 16 11-12v20a22 22 0 0 1-44 0z"/><path fill="#f4703a" d="M138 34l11 12 11-16 11 16 11-12v20a22 22 0 0 1-44 0z"/></svg></div>` },
  { name: "Калькулятор", slug: "plitka", say: "Claude, нужен калькулятор: клиент двигает площадь и видит, сколько плитки купить", body: html`<div class="d-calc"><p>Сколько нужно плитки?</p><label for="d-area">Площадь <output id="d-m">60 м²</output></label><input id="d-area" type="range" min="20" max="200" step="5" value="60"><small>Плитка 30×30 см, с запасом 10%</small><strong id="d-sum">734 штуки</strong></div>` },
  { name: "Игра", slug: "igra", say: "Claude, сделай крестики-нолики против компьютера", body: html`<div class="d-game"><p id="d-msg">Ваш ход</p><div>${Array.from({ length: 9 }, (_, n) => html`<button type="button" data-cell="${n}" aria-label="Клетка ${n + 1}"></button>`)}</div></div>` },
  { name: "Отчёт", slug: "otchet", say: "Claude, преврати мою таблицу продаж в страницу с графиками", body: html`<div class="d-rep"><p>Продажи за неделю</p><strong>486 заказов</strong><svg viewBox="0 0 280 130" aria-hidden="true"><g fill="#c9c5fb"><rect x="4" y="70" width="30" height="56" rx="6"/><rect x="44" y="52" width="30" height="74" rx="6"/><rect x="84" y="62" width="30" height="64" rx="6"/><rect x="124" y="40" width="30" height="86" rx="6"/><rect x="204" y="34" width="30" height="92" rx="6"/><rect x="244" y="58" width="30" height="68" rx="6"/></g><rect x="164" y="10" width="30" height="116" rx="6" fill="#463cd3"/></svg><small>Лучший день: пятница</small></div>` },
];
const KINDS: { title: string; text: string; server?: boolean }[] = [
  { title: "Сайт или лендинг", text: "Визитка, страница услуги, курса или компании." }, { title: "Магазин и меню", text: "Каталог с ценами, заказы приходят в WhatsApp." },
  { title: "Калькулятор или тест", text: "Клиент сам считает стоимость или проходит опрос." }, { title: "Игра и мини-приложение", text: "Открывается по ссылке, ставить ничего не нужно." },
  { title: "Отчёт с графиками", text: "Цифры из таблицы становятся понятной страницей." }, { title: "Презентация и портфолио", text: "Вместо файла вы отправляете ссылку." },
  { title: "Telegram-бот", text: "Отвечает клиентам круглосуточно.", server: true }, { title: "CRM и личный кабинет", text: "Регистрация, заявки и клиенты в своей базе данных.", server: true }, { title: "Автоматизация", text: "Отчёт каждое утро, напоминание вечером.", server: true },
];
export const landing = () => html`
<div class="wrap"><section class="hero"><div><p class="with">${claudeMark(24)}Работает вместе с Claude</p><h1>Вы придумали. Claude создал. ${B} запустил</h1>
<p class="lead">Создавайте с Claude не только сайты, но и магазины, калькуляторы, игры, отчёты, мини-приложения. Опишите идею обычными словами в чате и получите ссылку на готовый проект.</p>
<p class="cta"><a class="btn big" href="/signup">Создать первый проект</a><a class="btn big line" href="/connect">Как это работает</a></p><p class="free">${trial} бесплатно, карта не нужна</p></div>
<div class="demo" id="demo"><div class="chips" role="group" aria-label="Примеры проектов" hidden>${DEMOS.map((d, n) => html`<button type="button" aria-pressed="${n ? "false" : "true"}">${d.name}</button>`)}</div>
<div class="pile"><svg class="base" viewBox="0 0 68 60" aria-hidden="true"><path class="l3" d="${LAYER}" transform="translate(0 22)"/><path class="l2" d="${LAYER}" transform="translate(0 11)"/><path class="l1" d="${LAYER}"/></svg>
${DEMOS.map((d, n) => html`<div class="scene"${n ? html` hidden` : ""}><div class="card"><div class="bar"><span>${config.siteLabel(d.slug)}</span>${live}</div>${d.body}</div><p class="say">${claudeMark(22)}<span>${d.say}</span></p></div>`)}</div></div></section></div>
<section id="how" class="wrap band"><h2>Вся работа проходит в чате Claude</h2><ol class="flow">
<li><b>Вы</b><h3>Пишете, что нужно</h3><p class="msg">Сделай калькулятор плитки и опубликуй на ${B}</p><p>Обычными словами, на русском или казахском. Программировать не нужно.</p></li>
<li><b>${claudeMark(26)}Claude</b><h3>Создаёт проект</h3><p class="msg">Какого размера плитка?</p><p>Пишет код, уточняет детали и вносит правки: «поменяй цвет», «добавь телефон».</p></li>
<li><b>${layer("", "now")}${B}</b><h3>Запускает в интернете</h3><p class="msg link">${config.siteLabel("plitka")}</p><p>Даёт ссылку, хранит версии, показывает посетителей и логи.</p></li></ol>
<p class="after"><a class="btn big" href="/connect">Подключить Claude</a><span>Один раз, по видео на 25 секунд. Подойдёт и бесплатный аккаунт Claude.</span></p></section>
<section id="projects" class="wrap band"><h2>Что можно создать</h2><ul class="made">${KINDS.map((k) => html`<li class="${k.server ? "srv" : ""}"><h3>${k.title}</h3><p>${k.text}</p>${k.server && html`<span class="tag">${config.appsEnabled ? "Тариф «Про»" : "Скоро"}</span>`}</li>`)}</ul></section>
<section id="features" class="wrap band"><h2>Всё для запуска уже внутри</h2><dl class="feats">
<div><dt>Публикация из чата</dt><dd>Claude сам записывает файлы и возвращает ссылку. Серверы и терминал не нужны.</dd></div>
<div><dt>Возврат к прошлой версии</dt><dd>Хранятся последние ${config.keepVersions} версий. Не понравилась правка, верните любую из них.</dd></div>
<div><dt>Посетители и логи</dt><dd>Видно, сколько людей зашло, что они открывали и где была ошибка.</dd></div>
${!config.sitesPathMode && html`<div><dt>Свой домен</dt><dd>Подключите адрес вида myshop.kz. Подскажем, какие записи внести.</dd></div>`}
<div><dt>Защищённый адрес</dt><dd>Сертификат https выпускается и продлевается сам.</dd></div>
<div><dt>Готовый проект переедет</dt><dd>Уже сделали что-то раньше? Загрузите архив ZIP, и он откроется здесь.</dd></div>
<div><dt>Код остаётся вашим</dt><dd>Скачайте проект одним архивом и перенесите куда угодно.</dd></div></dl></section>
<section id="faq" class="wrap band faq"><h2>Вопросы</h2><div>
${GENERAL()}<p><a href="/faq">Все вопросы и ответы</a></p></div></section>
<div class="wrap"><section class="end"><div><h2>Какая у вас идея?</h2><p>Расскажите её Claude, а мы запустим.</p><a class="btn big inv" href="/signup">Создать первый проект</a></div><svg viewBox="0 0 68 60" aria-hidden="true"><path class="l3" d="${LAYER}" transform="translate(0 22)"/><path class="l2" d="${LAYER}" transform="translate(0 11)"/><path class="l1" d="${LAYER}"/></svg></section><p class="legal">${B} является независимым сервисом. Claude и его логотип принадлежат компании Anthropic, она не участвует в работе ${B}.</p></div>`;

/** Басты бетте де, FAQ-та да тұратын сұрақтар. */
const GENERAL = () => html`<details><summary>Сколько это стоит?</summary><p>Первые ${trial} бесплатно, карта не нужна. Дальше хостинг платный: тарифы видны в панели после регистрации${config.whatsapp && html`, её можно <a href="${wa(`Здравствуйте! Сколько стоит хостинг ${B}?`)}">узнать в WhatsApp</a>`}. Автоматических списаний нет.</p></details>
<details><summary>Нужно ли отдельно платить за Claude?</summary><p>Начать можно с бесплатным аккаунтом Claude, но у него небольшие лимиты. Для частой работы может понадобиться платный тариф Claude. Его оплачивают напрямую компании Anthropic.</p></details>
<details><summary>Что будет, если не продлить хостинг?</summary><p>Сайт остановится, но код сохранится. Его можно скачать архивом, а после оплаты сайт сразу заработает снова.</p></details>
<details><summary>${B} связан с Anthropic?</summary><p>Нет. Мы независимый хостинг, а Claude разрабатывает компания Anthropic.</p></details>`;
export const faqPage = (u: User | undefined) => html`<div class="faq-page"><h1>Вопросы и ответы</h1>
<nav class="chips" aria-label="Темы"><a href="#start">Начало и оплата</a><a href="#claude">Claude</a><a href="#site">Мой сайт</a><a href="#data">Файлы и данные</a></nav>
<section id="start"><h2>Начало и оплата</h2>${GENERAL()}
<details><summary>Как оплатить?</summary><p>Откройте <a href="/plan">раздел «Тариф»</a>, выберите подходящий и отправьте заявку. Мы свяжемся с вами по телефону из аккаунта. Оплата вперёд, на месяц или на год.</p></details></section>
<section id="claude"><h2>Claude</h2>
<details><summary>Как подключить Claude?</summary><p>На странице <a href="/connect">подключения</a> есть кнопка и видео на 25 секунд. Это делается один раз.</p></details>
<details><summary>Claude не видит ${B} в чате</summary><p>В окне чата нажмите «+», откройте «Коннекторы» (Connectors) и включите ${B}. Затем повторите просьбу.</p></details>
<details><summary>Claude спрашивает разрешение на каждое действие</summary><p>Это обычная защита. Нажмите «Разрешить» (Allow). Если доверяете ${B}, выберите «Разрешать всегда» (Allow always), и вопросов станет меньше.</p></details>
<details><summary>Не добавляется новый коннектор</summary><p>На бесплатном тарифе Claude доступен только один свой коннектор. Удалите старый или перейдите на платный тариф Claude.</p></details>
<details><summary>Страница входа долго открывается или выдаёт ошибку</summary><p>Откройте <a href="/">главную страницу ${B}</a>, дождитесь загрузки и нажмите «Подключить» (Connect) в Claude ещё раз.</p></details>
<details><summary>Я работаю в Claude Code</summary><p>Выполните команду, затем введите /mcp и войдите:</p>${copyBox(`claude mcp add --transport http ${B.toLowerCase().replace(/[^a-z0-9]+/g, "-")} ${config.mcpUrl.href}`)}</details></section>
<section id="site"><h2>Мой сайт</h2>
<details><summary>Как изменить сайт?</summary><p>Напишите в чате Claude обычными словами, например: «Поменяй телефон на сайте и опубликуй на ${B}». Сайт обновится сразу после публикации.</p></details>
<details><summary>Сайт испортился после правки. Что делать?</summary><p>Откройте проект и нажмите «Вернуть» рядом с нужной версией. Хранятся последние ${config.keepVersions} версий.</p></details>
<details><summary>Claude внёс правки, а на сайте всё по-старому</summary><p>Скорее всего, правки не опубликованы. Откройте проект: если есть неопубликованные изменения, нажмите «Опубликовать». Потом обновите страницу сайта.</p></details>
<details><summary>Как добавить свои фото?</summary><p>Откройте проект, раздел «Фото», и загрузите снимки. Затем напишите Claude: «Добавь новые фото на сайт».</p></details>
<details><summary>Можно ли поставить свой домен?</summary><p>${config.sitesPathMode ? "Пока нет, эта возможность появится позже. Сейчас сайт работает на нашем адресе." : "Да. Купите домен у регистратора, затем добавьте его в проекте, в разделе «Свой домен». Там же написано, какие записи внести."}</p></details>
<details><summary>Как временно закрыть сайт?</summary><p>Откройте проект, раздел «Настройки», и нажмите «Закрыть сайт». Файлы и версии сохранятся, открыть можно в любой момент.</p></details>
<details><summary>Можно ли сделать регистрацию, базу данных или Telegram-бота?</summary><p>${config.appsEnabled ? html`Да, для этого нужен серверный код. Он входит в тариф «Про».` : "Пока нет, сейчас работают сайты на HTML, CSS и JavaScript. Заказы можно принимать в WhatsApp: попросите Claude сделать такую кнопку."}</p></details></section>
<section id="data"><h2>Файлы и данные</h2>
<details><summary>У меня уже есть готовый сайт. Как его перенести?</summary><p>Создайте пустой проект, откройте раздел «Файлы» и загрузите архив ZIP. Подойдёт сайт на HTML, CSS и JavaScript, до ${fmtSize(config.maxProjectBytes)}.</p></details>
<details><summary>Как скачать свой сайт?</summary><p>В проекте, раздел «Файлы», есть кнопка «Скачать всё архивом».</p></details>
<details><summary>Где находится сервер?</summary><p>${config.region}.</p></details>
<details><summary>Кто видит мои проекты?</summary><p>В панели их видите только вы. Сам сайт открыт всем, у кого есть ссылка, поэтому не храните в его файлах пароли и секретные ключи.</p></details>
<details><summary>Как удалить аккаунт?</summary><p>В разделе <a href="/account">«Аккаунт»</a>. Все проекты и личные данные удалятся навсегда.</p></details></section>
<section class="ask"><h2>Не нашли ответ?</h2>${config.whatsapp ? html`<p>Напишите нам, поможем.</p><a class="btn" href="${wa(`Здравствуйте! У меня вопрос про ${B}.`)}">Написать в WhatsApp</a>` : html`<p>Спросите у Claude прямо в чате: он видит ваши проекты и подскажет.</p>${u?.claude?.state === "on" && html`<a class="btn" href="https://claude.ai/new" target="_blank" rel="noopener">Открыть Claude</a>`}`}</section></div>`;

const field = (label: string, name: string, attrs: Html, hint?: string) => html`<label>${label}<input name="${name}" ${attrs}>${hint && html`<small>${hint}</small>`}</label>`;

export const registerPage = (v: Record<string, string>, next: string) => html`<div class="form-page"><h1>Создать аккаунт</h1><p>${trial} бесплатно. Дальше хостинг платный, тарифы увидите в панели. Если не продлите, ничего не спишется, сайт просто остановится.</p>
<form method="post" action="/signup"><input type="hidden" name="next" value="${next}">
${field("Имя", "name", html`required maxlength="80" autocomplete="name" value="${v.name}"`)}
${field("Email", "email", html`required type="email" autocomplete="email" value="${v.email}"`)}
${field("Телефон", "phone", html`required type="tel" autocomplete="tel" placeholder="+7 701 123 45 67" value="${v.phone}"`, "Напишем в WhatsApp по вопросам оплаты и помощи")}
${field("Пароль", "password", html`required type="password" minlength="8" autocomplete="new-password"`, "Не короче 8 символов")}
<label class="check"><input type="checkbox" name="terms" value="1" required><span>Принимаю <a href="/terms" target="_blank">условия использования</a> и согласен на <a href="/privacy" target="_blank">обработку персональных данных</a></span></label>
<button class="btn big">Создать аккаунт</button></form><p>Уже есть аккаунт? <a href="/login?next=${encodeURIComponent(next)}">Войти</a></p></div>`;

export const loginPage = (email: string, next: string) => html`<div class="form-page"><h1>Войти</h1><form method="post" action="/login"><input type="hidden" name="next" value="${next}">
${field("Email", "email", html`required type="email" autocomplete="email" value="${email}"`)}${field("Пароль", "password", html`required type="password" autocomplete="current-password"`)}
<button class="btn big">Войти</button></form><p>Нет аккаунта? <a href="/signup?next=${encodeURIComponent(next)}">Создать</a></p>
<p>Забыли пароль? ${config.whatsapp ? html`<a href="${wa("Здравствуйте! Я забыл пароль. Мой email: ")}">Напишите в WhatsApp</a>, пришлём ссылку для нового.` : "Напишите в поддержку."}</p></div>`;

export const resetPage = (t: string) => html`<div class="form-page"><h1>Новый пароль</h1><form method="post" action="/reset"><input type="hidden" name="token" value="${t}">${field("Новый пароль", "password", html`required type="password" minlength="8" autocomplete="new-password"`, "Не короче 8 символов")}<button class="btn big">Сохранить пароль</button></form></div>`;

export const reportPage = (site: string) => html`<div class="form-page"><h1>Пожаловаться на сайт</h1><p>Сообщите о мошенничестве, чужом бренде или незаконном содержании. Мы проверим сайт и закроем его, если он нарушает правила.</p><form method="post" action="/report">
${field("Адрес сайта", "site", html`required maxlength="300" value="${site}"`)}<label>Что случилось?<textarea name="reason" required maxlength="2000" rows="5"></textarea></label>${field("Как с вами связаться (необязательно)", "contact", html`maxlength="200"`)}<button class="btn big">Отправить жалобу</button></form></div>`;

export const errorPage = (title: string, text: string) => html`<div class="form-page"><h1>${title}</h1><p>${text}</p><p><a href="/">На главную</a></p></div>`;

/* ---------- Панель ---------- */

const planBar = (u: User) => {
  const p = plan(u);
  if (u.is_admin) return null;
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
export const planPage = (u: User, use: Meter[], disks: { slug: string; title: string; size: number; versions: number }[], projects: number) => {
  const p = plan(u);
  const has = (id: PlanId): [string, "yes" | "no" | "soon"][] => [
    [plural(PLANS[id].projects, "сайт", "сайта", "сайтов"), "yes"], [`${fmtSize(PLANS[id].diskMb * MB)} для файлов`, "yes"], [`${PLANS[id].trafficGb} ГБ трафика в месяц`, "yes"], ["Публикация через Claude", "yes"], [`Возврат к любой из ${config.keepVersions} версий`, "yes"], ["Статистика посетителей", "yes"],
    ["Свой домен, например myshop.kz", !PLANS[id].domain ? "no" : config.sitesPathMode ? "soon" : "yes"],
    ["Сервер, база данных, боты", id !== "pro" ? "no" : config.appsEnabled ? "yes" : "soon"],
  ];
  return html`<h1>Тариф</h1>
${u.is_admin ? html`<p>Вы администратор, ограничений нет.</p>` : facts([["Сейчас", p.paid ? PLANS[u.plan].name : "Пробный период"], [p.active ? "Действует до" : "Закончился", fmtDate(p.until)], ["Осталось", p.active ? plural(p.daysLeft, "день", "дня", "дней") : "0 дней"], ["Сайтов", `${projects} из ${limits(u).projects}`]])}
${u.wants_plan && html`<p class="note">Вы выбрали тариф <b>«${PLANS[u.wants_plan].name}»</b> на ${u.wants_months === 12 ? "год" : "месяц"}. Напишем в WhatsApp на <b>+${u.phone}</b>, пришлём счёт на <b>${fmtKzt(priceFor(u.wants_plan, u.wants_months ?? 1, u.plan === "pro" ? u : undefined))}</b> и подскажем, как оплатить.${config.whatsapp && html` Не хотите ждать? <a href="${wa(`Здравствуйте! Хочу тариф «${PLANS[u.wants_plan].name}» на ${u.wants_months === 12 ? "год" : "месяц"}. Мой email: ${u.email}`)}">Напишите сами</a>.`}</p>`}
<section class="usage" id="usage"><h2>Использование ресурсов</h2>${meters(use)}
${disks.some((d) => d.versions > 3) && html`<details><summary>Освободить место</summary><p>Больше всего места занимают старые версии. Удалим их, но оставим две последние и ту, что сейчас на сайте.</p><ul class="files">${disks.map((d) => html`<li><span>${d.title}: ${fmtSize(d.size)}, ${plural(d.versions, "версия", "версии", "версий")}</span>${d.versions > 3 && html`<form method="post" action="/projects/${d.slug}/trim" data-confirm="Удалить старые версии «${d.title}»? Вернуться к ним будет нельзя."><button class="btn line">Удалить старые версии</button></form>`}</li>`)}</ul></details>`}
${u.plan === "pro" && p.active && config.appsEnabled && html`<div class="packs"><p>${u.wants_extra ? html`Заявка на пакет «${u.wants_extra === "memory" ? "Память" : "База данных"}» отправлена. Напишем в WhatsApp.` : "Не хватает? Добавьте к тарифу:"}</p>${!u.wants_extra && html`<form method="post" action="/plan/extra" class="row"><button class="btn line" name="kind" value="memory">+1 ГБ памяти, ${fmtKzt(config.prices.memory)} в месяц</button><button class="btn line" name="kind" value="database">+${DB_PACK_GB} ГБ для базы, ${fmtKzt(config.prices.database)} в месяц</button></form>`}</div>`}</section>
<h2>Выберите тариф</h2>
<ul class="plans">${PAID.map((id) => { const off = id === "pro" && !config.appsEnabled, cur = p.paid && u.plan === id; return html`<li class="${cur ? "cur" : ""}"><h2>${PLANS[id].name}${cur && html` <span class="live">Ваш тариф</span>`}${off && html` <span class="tag">Скоро</span>`}</h2><p>${PLANS[id].for}</p><p class="price"><b>${fmtKzt(PLANS[id].price)}</b> в месяц<small>${fmtKzt(priceFor(id, 12))} за год</small></p>
<ul>${has(id).map(([t, st]) => html`<li class="${st}">${t}${st === "soon" && html` <small>скоро</small>`}${st === "no" && html`<span class="sr"> нет</span>`}</li>`)}</ul>
${!off && html`<form method="post" action="/plan"><input type="hidden" name="plan" value="${id}"><button class="btn" name="months" value="1">${cur ? "Продлить на месяц" : "На месяц"}</button><button class="btn line" name="months" value="12">На год, 2 месяца в подарок</button></form>`}</li>`; })}</ul>
<p>Проект больше тарифа «Про»? Поставим отдельный сервер только для вас. ${config.whatsapp ? html`<a href="${wa(`Здравствуйте! Нужен отдельный сервер на ${B}. Мой email: ${u.email}`)}">Обсудить в WhatsApp</a>` : "Напишите в поддержку."}</p>
<p><small>Оплата вперёд, автоматических списаний нет. ${!p.paid && `Пробный период: ${plural(PLANS.trial.projects, "сайт", "сайта", "сайтов")}, ${fmtSize(PLANS.trial.diskMb * MB)} для файлов, ${PLANS.trial.trafficGb} ГБ трафика. `}Когда срок закончится, сайты остановятся, но код сохранится. При смене тарифа оставшиеся дни пересчитаем.</small></p>`;
};
const copyBox = (text: string) => html`<div class="copy"><code>${text}</code><button type="button" class="btn line" data-copy="${text}">Копировать</button></div>`;

/** Бет ашық тұрғанда Claude сайт шығарса, көрініс өзі жаңарады. */
const liveMark = (stamp: string) => html`<i hidden data-live="${stamp}"></i>`;
const by = (source: string) => (source === "claude" ? "через Claude" : source === "panel" ? "из панели" : "");
const siteUrl = (p: { slug: string; domain?: string | null }) => (p.domain ? `https://${p.domain}` : config.sitesUrl(p.slug));

export const dashboard = (u: User, projects: (Project & { people: number; number: number | null; deployed_at: Date | null; domain: string | null })[], recent: { slug: string; title: string; number: number; note: string; source: string; created_at: Date; live: boolean }[], stamp: string, use: Meter[]) => {
  const on = u.claude?.state === "on";
  const full = projects.length >= limits(u).projects;
  return html`${liveMark(stamp)}${planBar(u)}${!u.is_admin && nearLimit(use).map((m) => html`<p class="note warn"><b>${m.name}: ${pct(m) >= 100 ? "закончилось" : "скоро закончится"}.</b> Использовано ${fmtSize(m.used)} из ${fmtSize(m.limit)}. <a href="/plan#usage">Что можно сделать</a></p>`)}<h1>${projects.length ? "Проекты" : `Здравствуйте, ${u.name.split(" ")[0]}!`}</h1>
${projects.length > 0 && u.claude?.state === "lost" && html`<p class="note">Claude давно не обращался к ${B}, и доступ закрылся. Сайты работают. Чтобы снова менять их из чата, <a href="/connect">подключите Claude ещё раз</a>.</p>`}
${!projects.length && html`<ol class="start">
<li class="${on ? "done" : ""}"><div><b>${on ? "Claude подключён" : "Подключите Claude"}</b><p>${on ? "Этот шаг больше не понадобится." : "Нужно один раз. Займёт около минуты."}</p></div>${!on && html`<a class="btn" href="/connect">Подключить</a>`}</li>
<li><div><b>Попросите Claude сделать сайт</b><p>Выберите пример, Claude откроется с готовым текстом и сам задаст вопросы.</p>${on && html`<div class="row">${IDEAS.slice(0, 4).map((x, n) => html`<a class="btn ${n ? "line" : ""}" href="${askClaude(x.prompt)}" target="_blank" rel="noopener">${x.title}</a>`)}</div>`}</div></li>
<li><div><b>Сайт появится здесь</b><p>Страница обновится сама, как только Claude его опубликует.</p></div></li></ol>`}
${projects.length > 0 && html`<ul class="cards">${projects.map((p) => html`<li>${peek(p.slug, !!p.number && !p.blocked && !p.paused && plan(u).active, p.number ? "Сайт сейчас закрыт" : "Здесь появится сайт")}<b><a href="/projects/${p.slug}">${p.title}</a></b><small>${p.deployed_at ? `Обновлён ${fmtWhen(p.deployed_at)}` : "Ещё не опубликован"}</small><div class="state">${p.blocked ? html`<span class="tag bad">Заблокирован</span>` : !p.number ? html`<span class="tag">Черновик</span>` : p.paused ? html`<span class="tag">Закрыт вами</span>` : plan(u).active ? live : html`<span class="tag bad">Остановлен</span>`}${p.deployed_at && html`<small>Сегодня ${plural(p.people, "посетитель", "посетителя", "посетителей")}</small>`}</div></li>`)}${full ? html`<li class="add"><a href="/plan">${layer("+", "ghost")}Больше сайтов на другом тарифе</a></li>` : html`<li class="add"><a href="${on ? askClaude(`Сделай новый проект и опубликуй на ${B}. Сначала спроси, что именно я хочу создать.`) : "#new"}"${on ? html` target="_blank" rel="noopener"` : ""}>${layer("+", "now")}Новый проект${on && " в Claude"}</a></li>`}</ul>`}
${recent.length > 0 && html`<section class="recent"><h2>Последние публикации</h2><ul class="log-list">${recent.map((d) => html`<li><a href="/projects/${d.slug}/deploys/${d.number}">${layer(d.number, d.live ? "now" : "")}<span class="what"><b>${d.note || `Версия ${d.number}`}</b><small>${d.title}, версия ${d.number}${by(d.source) && `, ${by(d.source)}`}</small></span><time>${fmtWhen(d.created_at)}</time></a></li>`)}</ul></section>`}
${!full && html`<details class="new" id="new"><summary>Создать пустой проект</summary><p>Обычно Claude создаёт проект сам. Вручную это нужно, если хотите заранее загрузить фото.</p><form method="post" action="/projects" class="inline">${field("Название", "title", html`required maxlength="100"`)}${field("Адрес", "slug", html`required pattern="[a-z0-9\\-]{3,40}" placeholder="my-shop" autocapitalize="none"`)}<button class="btn">Создать проект</button></form><p><small>Сайт откроется по адресу вида ${config.siteLabel("my-shop")}</small></p></details>`}`;
};

/** Claude-тың ресми сілтемесі: коннектор терезесін толтырылған күйде ашады, растауды адам өзі басады. */
const addToClaude = `https://claude.ai/customize/connectors?${new URLSearchParams({ modal: "add-custom-connector", connectorName: B, connectorUrl: config.mcpUrl.href })}`;
const askClaude = (prompt: string) => `https://claude.ai/new?${new URLSearchParams({ q: prompt })}`;

/** Дайын промттар. Сурет – болашақ сайттың нобайы. */
const IDEAS: { title: string; prompt: string; bg: string; art: Html }[] = [
  { title: "Сайт-визитка", bg: "#eceafe", art: html`<circle cx="160" cy="62" r="26" fill="#463cd3"/><rect x="100" y="100" width="120" height="13" rx="3" fill="#1e1468"/><rect x="118" y="122" width="84" height="8" rx="3" fill="#a49bf3"/><rect x="118" y="142" width="84" height="20" rx="3" fill="#463cd3"/>`,
    prompt: `Сделай мне сайт-визитку и опубликуй на ${B}. Сначала спроси имя, профессию, услуги и телефон.` },
  { title: "Магазин с заказами в WhatsApp", bg: "#fff1ee", art: html`<g fill="#fff"><rect x="34" y="42" width="76" height="98" rx="4"/><rect x="122" y="42" width="76" height="98" rx="4"/><rect x="210" y="42" width="76" height="98" rx="4"/></g><path fill="#e8436a" d="M50 62l11 12 11-16 11 16 11-12v20a22 22 0 0 1-44 0z"/><path fill="#ffb92e" d="M138 62l11 12 11-16 11 16 11-12v20a22 22 0 0 1-44 0z"/><path fill="#f4703a" d="M226 62l11 12 11-16 11 16 11-12v20a22 22 0 0 1-44 0z"/><g fill="#23683f"><rect x="46" y="118" width="52" height="12" rx="3"/><rect x="134" y="118" width="52" height="12" rx="3"/><rect x="222" y="118" width="52" height="12" rx="3"/></g>`,
    prompt: `Сделай интернет-магазин и опубликуй на ${B}. Заказ должен приходить мне в WhatsApp готовым текстом. Сначала спроси название, товары с ценами и номер WhatsApp.` },
  { title: "Меню кафе", bg: "#23312a", art: html`<circle cx="92" cy="90" r="42" fill="#f3ede0"/><circle cx="92" cy="90" r="27" fill="#d9773c"/><circle cx="84" cy="84" r="7" fill="#f7d98b"/><circle cx="101" cy="97" r="6" fill="#6f9a4c"/><g fill="#f3ede0"><rect x="160" y="58" width="76" height="9" rx="3"/><rect x="160" y="85" width="62" height="9" rx="3"/><rect x="160" y="112" width="84" height="9" rx="3"/></g><g fill="#f7c04a"><rect x="258" y="58" width="28" height="9" rx="3"/><rect x="258" y="85" width="28" height="9" rx="3"/><rect x="258" y="112" width="28" height="9" rx="3"/></g>`,
    prompt: `Сделай онлайн-меню для кафе и опубликуй на ${B}. Раздели блюда по категориям, чтобы удобно было открывать с телефона по QR-коду. Сначала спроси название и список блюд с ценами.` },
  { title: "Страница курса", bg: "#ffd96b", art: html`<rect x="34" y="44" width="150" height="18" rx="3" fill="#2a1e00"/><rect x="34" y="70" width="104" height="18" rx="3" fill="#2a1e00"/><rect x="34" y="112" width="78" height="26" rx="4" fill="#e0452f"/><rect x="204" y="42" width="82" height="98" rx="5" fill="#fff"/><path d="M232 74l30 17-30 17z" fill="#e0452f"/>`,
    prompt: `Сделай продающую страницу курса и опубликуй на ${B}. Нужны программа, автор, отзывы и кнопка записи в WhatsApp. Сначала спроси детали, отзывы не придумывай.` },
  { title: "Приглашение", bg: "#f3e9f7", art: html`<rect x="88" y="26" width="144" height="128" rx="5" fill="#fff"/><path d="M160 74c-9-19-36-8-26 11 5 9 26 23 26 23s21-14 26-23c10-19-17-30-26-11z" fill="#a4549f"/><rect x="112" y="120" width="96" height="8" rx="3" fill="#5a2a6e"/><rect x="128" y="135" width="64" height="7" rx="3" fill="#cdaed8"/>`,
    prompt: `Сделай сайт-приглашение на той и опубликуй на ${B}. Добавь дату, место с ссылкой на карту, программу и кнопку «Приду» через WhatsApp. Сначала спроси имена и детали.` },
  { title: "Портфолио", bg: "#e4f2ea", art: html`<rect x="34" y="34" width="120" height="74" rx="4" fill="#0b6b43"/><rect x="166" y="34" width="120" height="44" rx="4" fill="#f4a63a"/><rect x="34" y="118" width="54" height="34" rx="4" fill="#87c5a4"/><rect x="100" y="118" width="54" height="34" rx="4" fill="#e8436a"/><rect x="166" y="88" width="120" height="64" rx="4" fill="#2f62d9"/>`,
    prompt: `Сделай сайт-портфолио и опубликуй на ${B}. Сначала спроси, чем я занимаюсь и какие работы показать. Фото я загружу в панели.` },
  { title: "Калькулятор стоимости", bg: "#e3edff", art: html`<rect x="80" y="30" width="160" height="120" rx="10" fill="#fff"/><rect x="98" y="48" width="124" height="22" rx="5" fill="#1b2a5c"/><rect x="98" y="88" width="124" height="6" rx="3" fill="#c3d2f7"/><rect x="98" y="88" width="74" height="6" rx="3" fill="#2f62d9"/><circle cx="172" cy="91" r="10" fill="#2f62d9"/><rect x="98" y="114" width="70" height="18" rx="5" fill="#ffc64a"/>`,
    prompt: `Сделай калькулятор стоимости для моих клиентов и опубликуй на ${B}. Сначала спроси, какую услугу считаем, цены и куда отправлять заявку.` },
  { title: "Игра", bg: "#d9f5e6", art: html`<g fill="#fff"><rect x="100" y="30" width="36" height="36" rx="7"/><rect x="142" y="30" width="36" height="36" rx="7"/><rect x="184" y="30" width="36" height="36" rx="7"/><rect x="100" y="72" width="36" height="36" rx="7"/><rect x="142" y="72" width="36" height="36" rx="7"/><rect x="184" y="72" width="36" height="36" rx="7"/><rect x="100" y="114" width="36" height="36" rx="7"/><rect x="142" y="114" width="36" height="36" rx="7"/><rect x="184" y="114" width="36" height="36" rx="7"/></g><g fill="none" stroke-width="5" stroke-linecap="round"><path stroke="#0b6b43" d="M110 40l16 16M126 40l-16 16M152 82l16 16M168 82l-16 16M194 124l16 16M210 124l-16 16"/><g stroke="#e8436a"><circle cx="202" cy="48" r="9"/><circle cx="118" cy="132" r="9"/></g></g>`,
    prompt: `Сделай простую игру, которая открывается в браузере и на телефоне, и опубликуй на ${B}. Сначала предложи три идеи на выбор.` },
  { title: "Отчёт с графиками", bg: "#fdebd8", art: html`<rect x="60" y="28" width="200" height="124" rx="10" fill="#fff"/><g fill="#f4b57a"><rect x="82" y="98" width="22" height="36" rx="4"/><rect x="114" y="80" width="22" height="54" rx="4"/><rect x="146" y="90" width="22" height="44" rx="4"/><rect x="210" y="74" width="22" height="60" rx="4"/></g><rect x="178" y="52" width="22" height="82" rx="4" fill="#c2410c"/>`,
    prompt: `Преврати мои данные в страницу с графиками и опубликуй на ${B}. Сначала попроси таблицу и спроси, какие цифры важнее. Страницу увидит каждый, у кого есть ссылка, предупреди меня об этом.` },
];

const guide = (u: User | undefined) => html`<section class="guide"><div class="guide-text"><h1>Создавайте сайты прямо в Claude</h1>
<ol class="tour">
<li data-at="0"><b>Откройте «Плагины» в Claude</b><span>Пункт в меню слева или <a href="https://claude.ai/customize/connectors" target="_blank" rel="noopener">claude.ai/customize/connectors</a></span></li>
<li data-at="3"><b>Добавьте пользовательский коннектор</b><span>Назовите его ${B} и вставьте ссылку: <button type="button" class="link" data-copy="${config.mcpUrl.href}" title="Скопировать ссылку">${config.mcpUrl.href.replace("https://", "")}</button></span></li>
<li data-at="11.6"><b>${u ? "Разрешите доступ" : "Войдите и разрешите доступ"}</b><span>${u ? "Нажмите «Разрешить» на странице, которая откроется" : `Войдите в ${B} или создайте аккаунт, затем нажмите «Разрешить»`}</span></li>
<li data-at="16.3"><b>Напишите, какой сайт нужен</b><span>Claude сделает его и пришлёт ссылку</span></li></ol>
<p class="quick"><a class="btn big" href="${addToClaude}" target="_blank" rel="noopener">Добавить ${B} в Claude</a></p></div>
<figure class="film"><video id="tour" src="${asset("video/connect.mp4")}" poster="${asset("video/connect.jpg")}" width="960" height="540" autoplay muted loop playsinline disablepictureinpicture preload="auto" aria-label="Видео без звука, 25 секунд: как подключить ${B} к Claude и опубликовать первый сайт"></video></figure></section>
<p class="fine">Кнопка сразу выполнит шаги 1 и 2: останется проверить поля и нажать «Добавить». Окно Claude в видео показано схематично. Если у вас английский интерфейс, ищите Plugins, Add и Add custom connector.</p>`;

export const connectPage = (u: User | undefined, stamp: string) => {
  const c = u?.claude, on = c?.state === "on";
  return html`<div class="connect">${u && liveMark(stamp)}
${on ? html`<section class="linked"><div><h1>Claude подключён</h1><p>Всё готово. Пишите в обычном чате Claude, что сделать, и добавляйте «на ${B}». Подключать ещё раз не нужно.</p><p><small>Аккаунт ${u!.email}${c!.since && `. Подключён ${fmtWhen(c!.since)}`}</small></p></div><div class="row"><a class="btn big" href="https://claude.ai/new" target="_blank" rel="noopener">Открыть Claude</a><form method="post" action="/connect/revoke" data-confirm="Отключить Claude от ${B}? Сайты продолжат работать."><button class="btn big line">Отключить</button></form></div></section>` : guide(u)}
<section class="ideas-wrap" id="ideas"><h2>С чего начать</h2><p>Выберите пример. Claude откроется с готовым текстом и сам задаст вопросы.</p><ul class="ideas">${IDEAS.map((x) => html`<li><svg viewBox="0 0 320 180" aria-hidden="true"><rect width="320" height="180" fill="${x.bg}"/>${x.art}</svg><h3>${x.title}</h3><p>${x.prompt}</p><div class="row"><a class="btn" href="${askClaude(x.prompt)}" target="_blank" rel="noopener">Открыть в Claude</a><button type="button" class="btn line" data-copy="${x.prompt}">Копировать</button></div></li>`)}</ul></section>
<section><h2>Что ещё можно попросить</h2><dl class="say-list">
<div><dt>«Поменяй телефон на +7 701…»</dt><dd>Исправит нужное место и сразу обновит сайт.</dd></div>
<div><dt>«Верни как было вчера»</dt><dd>Вернёт одну из последних ${config.keepVersions} версий.</dd></div>
<div><dt>«Добавь новые фото на сайт»</dt><dd>Возьмёт снимки, которые вы загрузили в <a href="/dashboard">панели</a>.</dd></div>
<div><dt>«Какие у меня сайты?»</dt><dd>Покажет список со ссылками.</dd></div>
${config.appsEnabled && html`<div><dt>«Сохраняй заказы в базу»</dt><dd>Добавит базу данных и серверный код, если они включены для вас.</dd></div>`}</dl></section>
<p>Что-то не получается? <a href="/faq#claude">Ответы в FAQ</a></p>
${on && html`<details class="again"><summary>Подключить другой аккаунт Claude</summary>${guide(u)}</details>`}</div>`;
};

export const approvePage = (u: User, id: string, client: string, host: string) => html`<div class="form-page"><h1>Подключить ${client}?</h1><p>Вы вошли как <b>${u.email}</b>. Все сайты, созданные в этом Claude, попадут в этот аккаунт. Приложение просит доступ к его проектам. Оно сможет:</p>
<ul><li>видеть ваши проекты и файлы;</li><li>создавать проекты и менять файлы;</li><li>публиковать сайты в интернете.</li></ul><p>Доступа к оплате, доменам и паролю у него не будет. После разрешения откроется <b>${host}</b>.</p>
<form method="post" action="/connect/approve" class="row"><input type="hidden" name="id" value="${id}"><button class="btn big" name="answer" value="yes">Разрешить</button><button class="btn big line" name="answer" value="no">Отказать</button></form></div>`;

const EVENTS: Record<string, (d: string) => string> = {
  "проект создан": () => "Проект создан", "сайт опубликован": (d) => `Опубликована версия ${d.split(" v")[1]}`, "возврат к версии": (d) => `Сайт возвращён к версии ${d.split(" v")[1]}`,
  "домен подключён": (d) => `Подключён домен ${d.split(": ")[1]}`, "сайт временно закрыт": () => "Сайт временно закрыт", "сайт открыт": () => "Сайт снова открыт", "сервис создан": (d) => `Создан сервис ${d.split("/")[1]}`, "сервис удалён": (d) => `Удалён сервис ${d.split("/")[1]}`, "сервис публикуется": (d) => `Публикация сервиса ${d.split("/")[1]}`,
};
const files_ = (n: number) => plural(n, "файл", "файла", "файлов");
/** Қысқаша: 1 файл добавлен, 2 изменены. */
const summary = (d: Deploy) => !d.has_prev ? files_(d.files) : [d.added && `добавлено ${d.added}`, d.changed && `изменено ${d.changed}`, d.removed && `удалено ${d.removed}`].filter(Boolean).join(", ").replace(/^(?=.)/, "файлы: ") || "без изменений в файлах";
const rollbackForm = (slug: string, n: number, cls = "line") => html`<form method="post" action="/projects/${slug}/rollback" data-confirm="Вернуть сайт к версии ${n}? Неопубликованные изменения пропадут."><input type="hidden" name="number" value="${n}"><button class="btn ${cls}">Вернуть эту версию</button></form>`;
const isImage = (f: string) => /\.(jpe?g|png|webp|gif|svg|avif)$/i.test(f);

/** Статус, түрі, сервер орны, жаңарған уақыты: кез келген жоба мен сервиске ортақ жол. */
const facts = (rows: [string, V][]) => html`<dl class="facts">${rows.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>`;
const RUNTIME = { node: "Node.js 22", python: "Python 3.13" } as const;
const runtimeOf = (x: Service) => (x.runtime ? RUNTIME[x.runtime] : x.type === "postgres" ? "PostgreSQL 16" : "Valkey, совместим с Redis");

const chart = (days: Visits["days"]) => {
  const max = Math.max(4, ...days.map((d) => d.people)), day = (x: string) => `${x.slice(8)}.${x.slice(5, 7)}`;
  return html`<figure class="chart"><svg viewBox="0 0 900 180" role="img" aria-label="Посетители по дням за 30 дней, максимум за день: ${Math.max(...days.map((d) => d.people))}"><path d="M0 159.5H900" stroke="#d7d7df"/>${days.map((d, i) => { const h = Math.round((d.people / max) * 145); return html`<rect x="${i * 30 + 4}" y="${159 - Math.max(h, d.people ? 3 : 0)}" width="22" height="${Math.max(h, d.people ? 3 : 0)}" fill="#463cd3"><title>${day(d.day)}: ${plural(d.people, "посетитель", "посетителя", "посетителей")}</title></rect>`; })}</svg><figcaption><span>${day(days[0]!.day)}</span><span>${day(days[14]!.day)}</span><span>сегодня</span></figcaption></figure>`;
};

const logTime = (d: Date) => new Intl.DateTimeFormat("ru-RU", { timeZone: "Asia/Almaty", hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(d);
const logDay = (d: Date) => new Intl.DateTimeFormat("ru-RU", { timeZone: "Asia/Almaty", day: "numeric", month: "long" }).format(d);
/** Сілтемені басуға болатын етеді. Мәтін бәрібір экрандалады. */
const linkify = (t: string) => t.split(/(https?:\/\/[^\s«»]+)/).map((x, i) => (i % 2 ? html`<a href="${x}" target="_blank" rel="noopener">${x}</a>` : x));
const SRC: Record<string, string> = { "Claude: ": "Claude", "Панель: ": "вы" };
/** Журнал жолы кәдімгі тілмен: сайтқа келген сұрау да сөйлемге айналады. */
export const logLines = (rows: LogLine[]) => html`${rows.map((l) => {
  const from = Object.keys(SRC).find((k) => l.text.startsWith(k)), t = from ? l.text.slice(from.length) : l.text;
  const hit = /^([A-Z]+) (\S+) (\d{3}) (\d+ мс)(?:: (.*))?$/.exec(t);
  const where = hit?.[2] === "/" ? "главную страницу" : hit?.[2];
  const text = !hit ? t.charAt(0).toUpperCase() + t.slice(1) : hit[5] ? `Не открылось ${hit[2]}: ${hit[5]}` : hit[1] === "GET" ? `Открыли ${where}` : `Запрос ${hit[1]} ${hit[2]}`;
  return html`<li class="${l.kind}${hit ? " hit" : ""}" data-id="${l.id}" data-day="${logDay(l.at)}"><time datetime="${l.at.toISOString()}">${logTime(l.at)}</time><span>${linkify(text)}</span><small>${hit ? `${hit[3]}, ${hit[4]}` : from ? SRC[from] : ""}</small></li>`;
})}`;

const eventTime = (d: Date) => new Intl.DateTimeFormat("ru-RU", { timeZone: "Asia/Almaty", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(d).replace(" г.", "").replace(" в ", ", ");
/** Бір оқиға: белгі, тақырып, қай жолмен жасалғаны, уақыты, батырма. */
interface Event { at: Date; num?: number; mark: "now" | "old" | "fail" | "info"; title: V; sub?: V; action?: V }
const feed = (p: Project, versions: Deploy[], events: { action: string; detail: string; created_at: Date }[], failed: { at: Date; text: string }[]): Event[] => {
  const base = `/projects/${p.slug}`, out: Event[] = [];
  for (const e of events) {
    const n = Number(/ v(\d+)$/.exec(e.detail)?.[1]), v = versions.find((x) => x.number === n);
    const name = v ? html`<a href="${base}/deploys/${n}">${v.note || `Версия ${n}`}</a>` : `Версия ${n}`;
    if (e.action === "сайт опубликован") out.push({ at: e.created_at, num: n, mark: v?.live ? "now" : "old", title: name, sub: v ? `${summary(v)}, ${fmtSize(v.size)}${by(v.source) && `, ${by(v.source)}`}` : "Эта версия уже не хранится", action: v && (v.live ? html`<span class="live">Сейчас на сайте</span>` : html`<form method="post" action="${base}/rollback" data-confirm="Вернуть сайт к версии ${n}? Неопубликованные изменения пропадут."><input type="hidden" name="number" value="${n}"><button class="btn line">Вернуть</button></form>`) });
    else if (e.action === "возврат к версии") out.push({ at: e.created_at, mark: "info", title: `Сайт возвращён к версии ${n}` });
    else out.push({ at: e.created_at, mark: "info", title: (EVENTS[e.action] ?? ((d: string) => `${e.action} ${d}`))(e.detail) });
  }
  for (const f of failed) out.push({ at: f.at, mark: "fail", title: "Публикация не удалась", sub: f.text.replace(/^[^:]*: /, "") });
  return out.sort((a, b) => b.at.getTime() - a.at.getTime());
};

export const projectPage = (o: { p: Project; logs: LogLine[]; logFilter: LogFilter; logRange: LogRange; failed: { at: Date; text: string }[]; stats: Visits; files: { path: string; size: number }[]; versions: Deploy[]; domains: { id: string; domain: string; token: string; verified_at: Date | null }[]; services: Service[]; env: { key: string; updated_at: Date }[]; edit: boolean; pending: number; events: { action: string; detail: string; created_at: Date }[]; active: boolean; memory: { used: number; total: number }; tab: string; stamp: string }) => {
  const { p, files, versions, domains, services } = o;
  const base = `/projects/${p.slug}`;
  const total = files.reduce((a, f) => a + f.size, 0);
  const domain = domains.find((d) => d.verified_at)?.domain;
  const url = siteUrl({ slug: p.slug, domain: domain ?? null });
  const state = p.blocked ? html`<span class="tag bad">Заблокирован</span>` : p.paused ? html`<span class="tag">Закрыт вами</span>` : !p.active_version_id && !services.some((x) => x.type === "web" && x.status === "live") ? html`<span class="tag">Черновик</span>` : o.active ? live : html`<span class="tag bad">Остановлен</span>`;
  const tab = o.tab;
  const ready = files.some((f) => f.path === "index.html");
  const body: Record<string, () => Html> = {
    "": () => html`${o.pending > 0 && ready && html`<div class="callout"><p><b>Есть неопубликованные изменения</b>, ${files_(o.pending)}. Посетители их пока не видят.</p><form method="post" action="${base}/deploy"><button class="btn">Опубликовать</button></form></div>`}
${versions.length ? "" : html`<div class="empty"><p>Сайт ещё не опубликован. Напишите в чате Claude:</p>${copyBox(`Сделай сайт в проекте ${p.slug} на ${B} и опубликуй его.`)}<p>Уже есть готовый сайт? <a href="${base}?tab=files">Загрузите его архивом ZIP</a>.</p></div>`}
<h2>Версии и события</h2><ol class="feed">${feed(p, versions, o.events, o.failed).map((e) => html`<li class="${e.mark}">${e.num ? layer(e.num, e.mark) : html`<i class="ev"></i>`}<div><p><b>${e.title}</b></p>${e.sub && html`<p class="sub">${e.sub}</p>`}</div><time datetime="${e.at.toISOString()}">${eventTime(e.at)}</time>${e.action && html`<div class="do">${e.action}</div>`}</li>`)}</ol>
<p><small>Вернуть можно любую из последних ${config.keepVersions} версий. <a href="${base}?tab=logs">Подробности в логах</a></small></p>`,
    visits: () => {
      const d = o.stats.days, sum = (n: number, k: "people" | "views") => d.slice(-n).reduce((a, x) => a + x[k], 0);
      return html`<dl class="stats"><div><dt>Сегодня</dt><dd>${sum(1, "people")}</dd></div><div><dt>За 7 дней</dt><dd>${sum(7, "people")}</dd></div><div><dt>За 30 дней</dt><dd>${sum(30, "people")}</dd></div><div><dt>Просмотров за 30 дней</dt><dd>${sum(30, "views")}</dd></div></dl>
${chart(d)}${o.stats.pages.length ? html`<h2>Что смотрят</h2><ul class="files">${o.stats.pages.map((x) => html`<li><span>${x.path === "index.html" ? "Главная страница" : x.path}</span><span>${plural(x.views, "просмотр", "просмотра", "просмотров")}</span></li>`)}</ul>` : html`<p>Пока никто не заходил. Отправьте ссылку на сайт клиентам.</p>`}
<p><small>Один человек считается один раз в день. Поисковые роботы не учитываются. Страницы, которые отдаёт ваш серверный код, сюда не входят.</small></p>`;
    },
    services: () => servicesTab(p, services, o.memory, versions.find((v) => v.live)),
    env: () => envTab(p, services, o.env, o.edit, o.memory.total > 0),
    photos: () => { const img = files.filter((f) => isImage(f.path)); return html`<p>Загрузите фото, затем напишите Claude: «Добавь новые фото на сайт».</p>
<form class="upload" data-upload="${base}/upload" data-max="${config.maxFileBytes}"><label class="btn">Выбрать фото<input type="file" multiple accept="image/jpeg,image/png,image/webp,image/gif,image/svg+xml"></label><p role="status"></p></form>
${img.length ? html`<ul class="photos">${img.slice(0, 60).map((f) => html`<li><img src="${base}/photo?path=${encodeURIComponent(f.path)}" alt="" loading="lazy"><small>${f.path}<br>${fmtSize(f.size)}</small></li>`)}</ul>${img.length > 60 && html`<p><small>Показаны первые 60 из ${img.length}.</small></p>`}` : html`<p>Фотографий пока нет.</p>`}`; },
    files: () => html`<form class="upload zip" data-import="${base}/import" data-max="${config.maxProjectBytes}"><label class="btn ${files.length ? "line" : ""}">Загрузить сайт архивом ZIP<input type="file" accept=".zip,application/zip"></label><p role="status">До ${fmtSize(config.maxProjectBytes)} и ${config.maxFiles} файлов. Файлы с такими же именами заменятся, на сайте они появятся после публикации.</p></form>
${files.length ? html`<div class="bar-row"><p>${files_(files.length)}, ${fmtSize(total)}</p><a class="btn line" href="${base}/zip">Скачать всё архивом</a></div><ul class="files">${files.map((f) => html`<li><span>${f.path}</span><span>${fmtSize(f.size)}</span></li>`)}</ul>` : html`<p>Файлов пока нет. Их запишет Claude, или загрузите готовый сайт сами.</p>`}`,
    domain: () => html`<p>Сначала купите домен у регистратора, например PS.kz, затем добавьте его здесь.</p>
${domains.map((d) => html`<div class="domain"><p><b>${d.domain}</b> ${d.verified_at ? html`<span class="live">Подтверждён</span>` : html`<span class="tag">Нужно подтвердить</span>`}</p>
<p>Внесите эти записи в настройках DNS домена:</p><div class="scroll"><table><tr><th>Тип</th><th>Имя</th><th>Значение</th></tr><tr><td>A</td><td>${d.domain}</td><td>${config.serverIp || "IP-адрес сервера"}</td></tr>${!d.verified_at && html`<tr><td>TXT</td><td>_vibehost.${d.domain}</td><td><code>${d.token}</code></td></tr>`}</table></div>
<div class="row">${!d.verified_at && html`<form method="post" action="${base}/domains/${d.id}/verify"><button class="btn">Проверить</button></form>`}<form method="post" action="${base}/domains/${d.id}/delete" data-confirm="Отключить ${d.domain} от сайта?"><button class="btn line">Отключить домен</button></form></div></div>`)}
<form method="post" action="${base}/domains" class="inline">${field("Домен", "domain", html`required placeholder="myshop.kz" autocapitalize="none"`)}<button class="btn line">Добавить домен</button></form>`,
    logs: () => { const pick = <K extends string>(id: string, label: string, all: Record<K, V>, cur: K) => html`<label class="sr" for="${id}">${label}</label><select id="${id}" name="${id}">${(Object.keys(all) as K[]).map((k) => html`<option value="${k}"${k === cur ? html` selected` : ""}>${all[k]}</option>`)}</select>`;
      return html`<div class="chips" role="group" aria-label="Что показать">${(Object.keys(LOG_FILTERS) as LogFilter[]).map((k) => html`<a href="${base}?tab=logs&amp;show=${k}&amp;range=${o.logRange}"${k === o.logFilter ? html` aria-current="true"` : ""}>${LOG_FILTERS[k]}</a>`)}</div>
<form method="get" action="${base}" class="log-bar"><input type="hidden" name="tab" value="logs"><input type="hidden" name="show" value="${o.logFilter}"><label class="sr" for="log-q">Поиск в логах</label><input id="log-q" type="search" placeholder="Найти в логах" autocomplete="off">${pick("range", "За какое время", { "1h": LOG_RANGES["1h"][0], "24h": LOG_RANGES["24h"][0], "7d": LOG_RANGES["7d"][0] }, o.logRange)}<a class="btn line" href="${base}/logs?file=1&amp;show=${o.logFilter}&amp;range=${o.logRange}" download>Скачать</a><noscript><button class="btn line">Показать</button></noscript></form>
<div class="term"><ol id="logs" data-src="${base}/logs?show=${o.logFilter}">${logLines(o.logs)}</ol><p id="log-empty"${o.logs.length ? html` hidden` : ""}>За это время записей нет. Новые появятся здесь сами.</p><button type="button" id="log-down" class="btn" hidden>К новым записям</button></div>
<p class="log-foot"><span class="dot" role="status">Обновляется</span><span>Время Астаны, хранятся 7 дней</span>${services.some((x) => isCode(x.type)) && html`<span>Вывод серверного кода: ${services.filter((x) => isCode(x.type)).map((x, n) => html`${n > 0 && ", "}<a href="${base}/services/${x.name}">${x.name}</a>`)}</span>`}</p>`; },
    settings: () => html`<h2>Название</h2><form method="post" action="${base}/rename" class="inline narrow">${field("Название проекта", "title", html`required maxlength="100" value="${p.title}"`)}<button class="btn line">Сохранить</button></form><p><small>Адрес сайта ${p.slug} не меняется. Проект создан ${fmtWhen(p.created_at)}.</small></p>
<section class="block"><h2>Временно закрыть сайт</h2>${p.paused ? html`<p>Сейчас сайт закрыт. Посетители видят: «${p.paused_text || "Скоро откроемся снова."}»</p><form method="post" action="${base}/pause"><input type="hidden" name="on" value="0"><button class="btn">Открыть сайт</button></form>` : html`<p>Пригодится на выходные или пока нет товара. Файлы и версии сохранятся.</p><form method="post" action="${base}/pause" class="inline narrow"><input type="hidden" name="on" value="1">${field("Что увидят посетители", "text", html`maxlength="300" placeholder="Мы в отпуске до 5 января"`)}<button class="btn line">Закрыть сайт</button></form>`}</section>
${!p.blocked && html`<div class="danger-zone"><h2>Удалить проект</h2><p>Сайт и все его версии будут удалены навсегда. Для подтверждения введите <b>${p.slug}</b>.</p><form method="post" action="${base}/delete" class="inline">${field("Адрес проекта", "confirm", html`required autocomplete="off" autocapitalize="none"`)}<button class="btn danger">Удалить навсегда</button></form></div>`}`,
  };
  const blocked = p.blocked && html`<p class="flash err">Проект заблокирован за нарушение правил. Напишите в поддержку.</p>`;
  if (tab) return html`${tab !== "logs" && liveMark(o.stamp)}${blocked}${tab !== "env" && html`<h1>${SECTION.get(tab)}</h1>`}<div class="${["visits", "services", "logs"].includes(tab) ? "" : "sheet"}">${body[tab]!()}</div>`;
  const people = o.stats.days.at(-1)?.people ?? 0;
  return html`${liveMark(o.stamp)}${blocked}<div class="show">${peek(p.slug, !!p.active_version_id && o.active && !p.blocked && !p.paused, p.active_version_id ? "Сайт сейчас закрыт" : "Здесь появится сайт")}
<div class="about"><p>${state}</p><h1>${p.title}</h1>${p.active_version_id && html`<p class="addr"><a href="${url}" target="_blank" rel="noopener">${domain ?? config.siteLabel(p.slug)}</a><button type="button" class="ico" data-copy="${url}" data-quiet aria-label="Скопировать ссылку" title="Скопировать ссылку">${line(COPY)}</button></p>`}
<dl><div><dt>Обновлён</dt><dd>${versions[0] ? fmtWhen(versions.find((v) => v.live)?.created_at ?? versions[0].created_at) : "ещё не публиковался"}</dd></div><div><dt>Сегодня</dt><dd>${plural(people, "посетитель", "посетителя", "посетителей")}</dd></div><div><dt>Тип</dt><dd>${["Статический сайт", ...new Set(services.map((x) => (x.runtime ? RUNTIME[x.runtime] : TYPES[x.type].title)))].slice(p.active_version_id || !services.length ? 0 : 1).join(", ")}</dd></div><div><dt>Где сервер</dt><dd>${config.region}</dd></div></dl>
<div class="row"><a class="btn" href="${askClaude(`Открой мой проект ${p.slug} на ${B} и измени: `)}" target="_blank" rel="noopener">Изменить в Claude</a>${p.active_version_id && html`<a class="btn line" href="${url}" target="_blank" rel="noopener">Открыть сайт</a>`}</div></div></div>
${body[""]!()}`;
};

const KIND: Record<Change["kind"], [string, string]> = { added: ["+", "добавлен"], changed: ["~", "изменён"], removed: ["-", "удалён"] };
export const deployPage = (p: Project, d: Deploy & { changes: Change[] }, logs: LogLine[]) => html`<div class="proj">${layer(d.number, d.live ? "now" : "")}<div><h1>${d.note || `Версия ${d.number}`}</h1><p>${d.live ? html`<span class="live">Сейчас на сайте</span>` : html`<span class="tag">Прошлая версия</span>`} Опубликовано ${fmtWhen(d.created_at)}${by(d.source) && ` ${by(d.source)}`}</p></div>
<div class="row">${d.live ? html`<a class="btn" href="${config.sitesUrl(p.slug)}" target="_blank" rel="noopener">Открыть сайт</a>` : rollbackForm(p.slug, d.number, "")}</div></div>
<dl class="stats"><div><dt>Версия</dt><dd>${d.number}</dd></div><div><dt>Файлов на сайте</dt><dd>${d.files}</dd></div><div><dt>Размер</dt><dd>${fmtSize(d.size)}</dd></div></dl>
${logs.length > 0 && html`<section class="block"><h2>Логи публикации</h2><div class="term box"><ol>${logLines(logs)}</ol></div></section>`}
<section class="block"><h2>Что изменилось</h2><p>${d.has_prev ? "По сравнению с предыдущей версией." : "Это самая ранняя из сохранённых версий, поэтому показаны все её файлы."}</p>
${d.changes.length ? html`<pre class="log diff">${d.changes.map((c) => html`<span class="${c.kind}">${KIND[c.kind][0]} ${c.path}  <i>${KIND[c.kind][1]}</i>\n</span>`)}${d.live && html`<b>Сайт открыт: ${config.siteLabel(p.slug)}</b>`}</pre>${d.changes.length === 300 && html`<p><small>Показаны первые 300 файлов.</small></p>`}` : html`<p>Файлы не менялись: сайт опубликован ещё раз в том же виде.</p>`}</section>`;

const statusTag = (st: string) => st === "live" ? live : html`<span class="tag ${st === "failed" || st === "crashing" ? "bad" : st === "building" || st === "starting" ? "go" : ""}">${STATUS[st] ?? st}</span>`;
const ICONS: Record<ServiceType | "static", string> = {
  static: "M3 5h18v14H3zM3 9h18", web: "M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18", private: "M5 11h14v9H5zM8 11V8a4 4 0 018 0v3",
  worker: "M4 6h12M4 11h12M4 16h7M15 14l5 3-5 3z", cron: "M12 6a7.500 7.500 0 100 15 7.500 7.500 0 000-15zM12 9v5l3 2M10 3h4", postgres: "M5 6c0-4 14-4 14 0v12c0 4-14 4-14 0zM5 6c0 4 14 4 14 0M5 12c0 4 14 4 14 0", keyvalue: "M12 3l9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5",
};
const icon = (t: ServiceType | "static") => html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[t]}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/></svg>`;

/** Клиентке қарапайым тілмен: бұл не үшін керек. */
const PLAIN: Record<ServiceType, [string, string]> = {
  web: ["Сервер", "Сайт с регистрацией, личным кабинетом, API. Node.js или Python."], postgres: ["База данных", "Хранит заказы, клиентов, товары. Каждый день делается копия."],
  worker: ["Постоянная программа", "Например, Telegram-бот, который отвечает круглосуточно."], cron: ["Задача по расписанию", "Отчёт каждое утро, напоминание вечером."],
  keyvalue: ["Быстрая память", "Ускоряет большие проекты, хранит временные данные."], private: ["Внутренний сервер", "Работает только внутри проекта, из интернета не виден."],
};
/** Жобаның бүкіл құрамы: сайт, серверлік код, деректер. */
const servicesTab = (p: Project, services: Service[], m: { used: number; total: number }, d: Deploy | undefined) => {
  const row = (href: string, ic: V, name: string, type: string, st: V, run: string, at: Date | null) => html`<tr><td><a class="name" href="${href}">${ic}<span><b>${name}</b><small>${type}</small></span></a></td><td>${st}</td><td>${run}</td><td>${config.region}</td><td>${at ? fmtWhen(at) : ""}</td></tr>`;
  const open = config.appsEnabled && m.total > 0;
  return html`<div class="scroll"><table class="grid"><thead><tr><th>Сервис</th><th>Статус</th><th>Среда</th><th>Где сервер</th><th>Обновлён</th></tr></thead><tbody>
${row(`/projects/${p.slug}`, icon("static"), p.slug, "Сайт", d ? (p.paused ? html`<span class="tag">Закрыт вами</span>` : live) : html`<span class="tag">Не опубликован</span>`, "HTML, CSS, JavaScript", d?.created_at ?? null)}
${services.map((x) => row(`/projects/${p.slug}/services/${x.name}`, icon(x.type), x.name, PLAIN[x.type][0], statusTag(x.status), runtimeOf(x), x.created_at))}</tbody></table></div>
<section class="block"><h2>Что ещё можно добавить в проект</h2>${open ? html`<p>Память: занято ${m.used} из ${m.total} МБ. Проще всего попросить Claude: «Добавь в проект базу данных и приём заказов».</p>`
    : config.appsEnabled ? html`<p>Для большого проекта подключаем по запросу. ${config.whatsapp ? html`<a href="${wa(`Здравствуйте! Хочу подключить серверный код и базу данных на ${B}. Проект: ${p.slug}`)}">Написать в WhatsApp</a>` : "Напишите в поддержку."}</p>`
    : html`<p>Эти сервисы для больших проектов откроются позже. Сейчас работают сайты на HTML, CSS и JavaScript.</p>`}
<ul class="kinds">${(Object.keys(PLAIN) as ServiceType[]).map((t) => html`<li>${icon(t)}<div><b>${PLAIN[t][0]}</b> <small>${TYPES[t].title}</small><p>${PLAIN[t][1]}</p></div><span class="tag ${open ? "go" : ""}">${open ? "Доступно" : config.appsEnabled ? "По запросу" : "Скоро"}</span></li>`)}</ul>
${open && html`<details><summary>Добавить сервис вручную</summary><form method="post" action="/projects/${p.slug}/services" class="stack" data-service><label>Тип<select name="type">${(Object.keys(TYPES) as ServiceType[]).map((t) => html`<option value="${t}">${TYPES[t].title}: ${TYPES[t].hint} (${TYPES[t].mb} МБ)</option>`)}</select></label>
${field("Имя", "name", html`required pattern="[a-z][a-z0-9\\-]{0,18}[a-z0-9]" placeholder="api" autocapitalize="none"`)}
<div data-for="web private worker cron"><label>Среда<select name="runtime"><option value="node">Node.js 22</option><option value="python">Python 3.13</option></select></label>${field("Команда запуска", "start", html`placeholder="node server.js" autocapitalize="none"`)}</div>
<div data-for="cron">${field("Расписание", "schedule", html`placeholder="0 9 * * *"`, "Минута, час, день, месяц, день недели. Время Астаны")}</div><button class="btn">Создать сервис</button></form></details>`}</section>`;
};

/** Құпия мәндер бетке жазылмайды: көз белгісі басылғанда ғана сұралады. */
const envTab = (p: Project, services: Service[], env: { key: string; updated_at: Date }[], edit: boolean, allowed: boolean) => {
  const base = `/projects/${p.slug}`, open = config.appsEnabled && (allowed || env.length > 0);
  if (!open) return html`<h1>Переменные</h1><p>Здесь хранятся ключи и пароли для серверного кода: токен Telegram-бота, ключ оплаты, доступ к почте. Код читает их сам, посетители сайта их не видят.</p>
<div class="callout"><p>${config.appsEnabled ? html`<b>Серверный код в вашем тарифе не включён.</b> Он входит в тариф «Про».` : html`<b>Откроется вместе с серверным кодом.</b> Сейчас в проекте обычный сайт, ему переменные не нужны.`}</p>${config.appsEnabled && html`<a class="btn" href="/plan">Посмотреть тарифы</a>`}</div>
<p><small>Не пишите секретные ключи в файлы сайта: их может открыть любой посетитель.</small></p>`;
  const auto: [string, string][] = [...(services.some((x) => x.type === "postgres") ? [["DATABASE_URL", "адрес базы данных"] as [string, string]] : []), ...(services.some((x) => x.type === "keyvalue") ? [["REDIS_URL", "адрес быстрой памяти"] as [string, string]] : []), ["APP_SECRET", "секрет для входа пользователей"], ["PUBLIC_URL", "адрес проекта"], ["PORT", "порт сервера"]];
  const blank = html`<div class="env-row"><label><span class="sr">Имя</span><input name="key" placeholder="BOT_TOKEN" autocomplete="off" autocapitalize="characters" spellcheck="false"></label><label><span class="sr">Значение</span><textarea name="value" rows="1" placeholder="Значение" autocomplete="off" autocapitalize="none" spellcheck="false"></textarea></label></div>`;
  const head = (third: string) => html`<div class="env-row env-head"><span>Имя</span><span>Значение</span>${third && html`<span>${third}</span>`}</div>`;
  const form = edit || !env.length;
  return html`<div class="env-top"><div><h1>Переменные</h1><p>Ключи и пароли для вашего кода, например токен бота. Они общие для всех сервисов проекта и хранятся зашифрованными. Claude видит только имена.</p></div>${!form && html`<div class="row"><a class="btn line" href="${base}/env" download>Скачать .env</a><a class="btn" href="${base}?tab=env&amp;edit=1">Изменить</a></div>`}</div>
${form ? html`<form method="post" action="${base}/env" id="env-form">${env.length > 0 && html`<div class="env">${head("Удалить")}${env.map((e) => html`<div class="env-row"><label><span class="sr">Имя</span><input name="old_key" value="${e.key}" readonly></label><label><span class="sr">Новое значение ${e.key}</span><textarea name="old_value" rows="1" placeholder="Оставить как есть" autocomplete="off" autocapitalize="none" spellcheck="false"></textarea></label><label class="env-del"><input type="checkbox" name="remove" value="${e.key}"><span>Удалить</span></label></div>`)}</div><h3>Новые переменные</h3>`}
<div class="env" id="env-new">${head("")}${blank}</div><p><button type="button" class="btn line" id="env-add" hidden>+ Ещё одна</button></p>
<details><summary>Вставить сразу весь файл .env</summary><label>Каждая переменная с новой строки<textarea name="file" rows="6" placeholder="BOT_TOKEN=123:abc" autocomplete="off" autocapitalize="none" spellcheck="false"></textarea></label><p><small>Имена, которые ${B} задаёт сам, пропустим.</small></p></details>
<div class="row env-save"><button class="btn">Сохранить</button>${env.length > 0 && html`<a class="btn line" href="${base}?tab=env">Отмена</a>`}</div><p><small>${services.some((x) => isCode(x.type)) ? "После сохранения сервисы проекта перезапустятся, это займёт несколько секунд." : "Серверного кода в проекте пока нет. Значения сохранятся и подключатся, когда он появится."}</small></p></form>`
    : html`<div class="env" data-env="${base}/env/value">${head("")}${env.map((e) => html`<div class="env-row"><code>${e.key}</code><code class="val" data-hidden>••••••••••••</code><span class="env-act"><button type="button" class="ico" data-env-copy="${e.key}" aria-label="Скопировать ${e.key}" title="Скопировать">${line(COPY)}</button><button type="button" class="ico" data-env-show="${e.key}" aria-label="Показать ${e.key}" aria-pressed="false" title="Показать">${line(EYE)}</button></span></div>`)}</div><p class="sr" role="status" id="env-status"></p>`}
<section class="block"><h2>${B} добавляет сам</h2><p>Эти имена уже доступны коду, вводить их не нужно.</p><ul class="files">${auto.map(([k, t]) => html`<li><code>${k}</code><span>${t}</span></li>`)}</ul></section>`;
};

const BUILD: Record<string, string> = { queued: "В очереди", building: "Собирается", starting: "Запускается", live: "Опубликовано", failed: "Ошибка" };
const RUN: Record<string, string> = { queued: "В очереди", running: "Выполняется", ok: "Выполнено", failed: "Ошибка", skipped: "Пропущено" };
export const servicePage = (p: Project, s: Service, d: { builds: Build[]; runs: { status: string; log: string; scheduled_at: Date }[]; logs: string; backups: string[] }) => {
  const base = `/projects/${p.slug}/services/${s.name}`;
  const post = (path: string, label: string, cls = "line", ask?: string) => html`<form method="post" action="${base}/${path}"${ask ? html` data-confirm="${ask}"` : ""}><button class="btn ${cls}">${label}</button></form>`;
  const code = isCode(s.type);
  const busy = d.builds.some((b) => ["queued", "building", "starting"].includes(b.status));
  return html`<div class="svc-head"><h1>${s.name}</h1></div>
${facts([["Статус", statusTag(s.status)], ["Тип", `${PLAIN[s.type][0]} (${TYPES[s.type].title})`], ["Среда", runtimeOf(s)], ["Память", `${TYPES[s.type].mb} МБ`], ["Где сервер", config.region], ["Обновлён", fmtWhen(d.builds[0]?.created_at ?? s.created_at)]])}
${s.type === "web" && html`<p><a href="${serviceUrl(p.slug, s.name)}" target="_blank" rel="noopener">${s.name}--${p.slug}.${config.sitesDomain}</a></p>`}
${s.type === "private" && html`<p>Другие сервисы проекта открывают его по адресу <code>http://${s.name}:${PORT}</code></p>`}
${s.detail && html`<pre class="log small">${s.detail}</pre>`}
<div class="row">${code && (busy ? html`<span class="tag go">Публикуется</span>` : post("deploy", "Опубликовать последние файлы", ""))}${s.type === "cron" && s.image && post("run", "Запустить сейчас")}${code && s.type !== "cron" && s.image && !s.suspended && post("restart", "Перезапустить")}${s.suspended ? post("resume", "Запустить") : post("suspend", "Остановить", "line", `Остановить сервис ${s.name}? Он перестанет работать, данные сохранятся.`)}</div>
${s.type === "postgres" && html`<section class="block"><h2>База данных</h2><p>Код проекта получает доступ сам через переменную <code>DATABASE_URL</code>. Из интернета база закрыта.</p><p>Занято ${fmtSize(Number(s.db_bytes))} из ${config.dbMaxMb} МБ.</p><h3>Копии</h3>${d.backups.length ? html`<p>Создаются каждую ночь и хранятся 7 дней.</p><ul class="files">${d.backups.map((f) => html`<li><a href="${base}/backups/${f}">${f}</a></li>`)}</ul>` : html`<p>Первая копия появится в течение нескольких минут после запуска.</p>`}</section>`}
${s.type === "keyvalue" && html`<section class="block"><h2>Кэш</h2><p>Код проекта получает доступ сам через переменную <code>REDIS_URL</code>. Это кэш на 64 МБ: при перезапуске данные стираются, важное храните в Postgres.</p></section>`}
${code && html`<section class="block"><h2>Переменные</h2><p>Токены и ключи общие для всего проекта. <a href="/projects/${p.slug}?tab=env">Открыть переменные</a></p></section>
${s.type === "cron" ? html`<section class="block"><h2>Запуски</h2>${d.runs.length ? d.runs.map((r) => html`<details><summary>${fmtDateTime(r.scheduled_at)}: ${RUN[r.status]}</summary><pre class="log small">${r.log || "Вывода нет"}</pre></details>`) : html`<p>Запусков пока не было.</p>`}</section>` : html`<section class="block"><h2>Журнал</h2>${d.logs ? html`<pre class="log small">${d.logs}</pre>` : html`<p>Записей пока нет.</p>`}</section>`}
<section class="block"><h2>Публикации</h2>${d.builds.length ? d.builds.map((b) => html`<details><summary>№${b.number}, ${fmtDateTime(b.created_at)}: ${BUILD[b.status]}${b.image === s.image && b.image && ", сейчас работает"}</summary><pre class="log small">${b.log || "Журнал пуст"}</pre>${b.status === "live" && b.image && b.image !== s.image && html`<form method="post" action="${base}/rollback"><input type="hidden" name="number" value="${b.number}"><button class="btn line">Вернуть эту версию</button></form>`}</details>`) : html`<p>Код должен лежать в папке <code>services/${s.name}/</code>. Обычно его записывает Claude.</p>`}</section>
<section class="block"><h2>Настройки</h2><form method="post" action="${base}/settings" class="stack">${field("Команда запуска", "start", html`required value="${s.start_cmd}" autocapitalize="none"`)}${s.type === "cron" && field("Расписание", "schedule", html`required value="${s.schedule}"`, "Минута, час, день, месяц, день недели. Время Астаны")}<button class="btn line">Сохранить и перезапустить</button></form></section>`}
<section class="block"><details><summary>Удалить сервис</summary><p>${s.type === "postgres" ? "Все данные базы будут удалены. Сначала скачайте копию." : "Сервис перестанет работать."} Для подтверждения введите <b>${s.name}</b>.</p><form method="post" action="${base}/delete" class="inline">${field("Имя сервиса", "confirm", html`required autocomplete="off" autocapitalize="none"`)}<button class="btn danger">Удалить сервис</button></form></details></section>`;
};

export const COMPUTE = [0, 256, 512, 1024, 2048, 4096, 8192];
export const accountPage = (u: User) => html`${planBar(u)}<h1>Аккаунт</h1><p>${u.name}, ${u.email}, +${u.phone}</p>
<section class="block"><h2>Сменить пароль</h2><form method="post" action="/account/password" class="stack">${field("Текущий пароль", "current", html`required type="password" autocomplete="current-password"`)}${field("Новый пароль", "password", html`required type="password" minlength="8" autocomplete="new-password"`, "Вы выйдете на всех устройствах, Claude отключится")}<button class="btn">Сменить пароль</button></form></section>
<section class="block"><form method="post" action="/logout"><button class="btn line">Выйти</button></form></section>
<section class="block"><details><summary>Удалить аккаунт</summary><p>Все проекты, сайты и личные данные будут удалены навсегда. Восстановить их нельзя.</p><form method="post" action="/account/delete" class="stack">${field("Пароль", "password", html`required type="password" autocomplete="current-password"`)}<button class="btn danger">Удалить аккаунт навсегда</button></form></details></section>`;

/* ---------- Админ ---------- */

export const adminPage = (d: { stats: any; users: (User & { projects: number; disk: number; traffic: number })[]; reports: any[]; recent: any[]; log: any[]; search: string }) => html`<h1>Администратор</h1>
<dl class="stats"><div><dt>Клиенты</dt><dd>${d.stats.users}</dd></div><div><dt>Платят сейчас</dt><dd>${d.stats.paying}</dd></div><div><dt>Поступления за месяц</dt><dd>${fmtKzt(d.stats.revenue)}</dd></div><div><dt>Сайты</dt><dd>${d.stats.sites}</dd></div>${config.appsEnabled && html`<div><dt>Продано памяти</dt><dd>${Math.round((d.stats.compute / config.serverComputeMb) * 100)}%</dd></div>`}<div><dt>Файлы всех клиентов</dt><dd>${fmtSize(d.stats.disk)}</dd></div><div><dt>Трафик за месяц</dt><dd>${fmtSize(d.stats.traffic)}</dd></div></dl>
${config.appsEnabled && d.stats.compute >= config.serverComputeMb * 0.8 && html`<p class="note warn"><b>Память сервера почти распродана:</b> ${d.stats.compute} из ${config.serverComputeMb} МБ. Увеличьте сервер до того, как брать новых клиентов на «Про».</p>`}
${d.reports.length > 0 && html`<section class="block"><h2>Новые жалобы</h2><ul class="rows">${d.reports.map((r) => html`<li><div><b>${r.site}</b><br>${r.reason}<br><small>${fmtDateTime(r.created_at)} ${r.contact}</small></div><form method="post" action="/admin/reports/${r.id}/resolve"><button class="btn line">Рассмотрено</button></form></li>`)}</ul></section>`}
<section class="block"><h2>Клиенты</h2><form class="inline" action="/admin">${field("Email, имя или телефон", "q", html`type="search" value="${d.search}"`)}<button class="btn line">Найти</button></form>
<ul class="rows">${d.users.map((u) => { const p = plan(u); return html`<li><div><b>${u.name}</b>${u.blocked && html` <span class="tag bad">Заблокирован</span>`}<br>${u.email}, <a href="https://wa.me/${u.phone}">+${u.phone}</a><br><small>${u.is_admin ? "Администратор" : p.paid ? `Тариф «${PLANS[u.plan].name}»` : "Пробный период"} до ${fmtDate(p.until)}${!p.active && ", закончился"}. Сайтов: ${u.projects} из ${limits(u).projects}<br>Файлы ${fmtSize(u.disk)} из ${fmtSize(limits(u).diskMb * MB)}, трафик ${fmtSize(u.traffic)} из ${limits(u).trafficGb} ГБ</small>${!u.is_admin && (u.disk > limits(u).diskMb * MB * 0.8 || u.traffic > limits(u).trafficGb * GB * 0.8) && html`<br><span class="tag bad">Лимит почти исчерпан</span>`}${u.wants_extra && html`<br><span class="tag go">Хочет пакет: ${u.wants_extra === "memory" ? "память +1 ГБ" : `база +${DB_PACK_GB} ГБ`}</span>`}${u.wants_plan && html`<br><span class="tag go">Хочет «${PLANS[u.wants_plan].name}» на ${u.wants_months === 12 ? "год" : "месяц"}, ${fmtWhen(u.wants_at!)}</span>`}</div>
<div class="row"><form method="post" action="/admin/users/${u.id}/pay" class="row" data-pay data-confirm="${u.name}: отметить оплату?"><label class="mini">Тариф<select name="plan" class="wide">${PAID.map((id) => html`<option value="${id}" data-price="${monthly(id, u.plan === "pro" ? u : { extra_mem: 0, extra_db: 0 })}"${id === (u.wants_plan ?? (u.plan === "trial" ? "start" : u.plan)) ? html` selected` : ""}>${PLANS[id].name}</option>`)}</select></label><label class="mini">Месяцев<input name="months" type="number" min="1" max="24" value="${u.wants_months ?? 1}" required></label><label class="mini">Сумма, ₸<input name="amount" inputmode="numeric" pattern="[0-9 ]*" class="wide"></label><button class="btn">Оплата получена</button></form>
${u.plan === "trial" && !u.is_admin && html`<form method="post" action="/admin/users/${u.id}/trial"><button class="btn line">Пробный +7 дней</button></form>`}
${config.appsEnabled && u.plan === "pro" && html`<form method="post" action="/admin/users/${u.id}/extras" class="row" data-extras="${p.daysLeft}" data-mem="${u.extra_mem}" data-db="${u.extra_db}" data-pmem="${config.prices.memory}" data-pdb="${config.prices.database}" data-confirm="${u.name}: изменить пакеты?"><label class="mini">+ГБ памяти<input name="memory" type="number" min="0" max="64" value="${u.extra_mem}" required></label><label class="mini">Пакеты базы<input name="database" type="number" min="0" max="64" value="${u.extra_db}" required></label><label class="mini">Доплата, ₸<input name="amount" inputmode="numeric" pattern="[0-9 ]*" class="wide" placeholder="${extraPrice(u, u)}"></label><button class="btn line">Изменить пакеты</button></form>`}
${config.appsEnabled && u.plan !== "pro" && html`<form method="post" action="/admin/users/${u.id}/compute" class="row"><label class="mini">Память, МБ<select name="mb">${COMPUTE.map((n) => html`<option value="${n}"${n === u.compute_mb ? html` selected` : ""}>${n === 0 ? "Нет" : n}</option>`)}</select></label><button class="btn line">Выдать</button></form>`}
<form method="post" action="/admin/users/${u.id}/reset"><button class="btn line">Ссылка для пароля</button></form>${!u.is_admin && html`<form method="post" action="/admin/users/${u.id}/block" data-confirm="${u.blocked ? `Разблокировать клиента ${u.name}?` : `Заблокировать клиента ${u.name}? Все его сайты закроются.`}"><button class="btn line">${u.blocked ? "Разблокировать" : "Заблокировать"}</button></form>`}</div></li>`; })}</ul></section>
<section class="block"><h2>Последние публикации</h2><p>Просматривайте каждый день: быстро закрытый мошеннический сайт не успеет испортить репутацию домена.</p><ul class="rows">${d.recent.map((s) => html`<li><div><a href="${config.sitesUrl(s.slug)}" target="_blank" rel="noopener noreferrer">${s.slug}</a> ${s.title}<br><small>${s.email}, ${fmtDateTime(s.created_at)}</small></div><form method="post" action="/admin/projects/${s.id}/block" data-confirm="${s.blocked ? "Снова открыть" : "Закрыть"} сайт ${s.slug}?"><button class="btn line">${s.blocked ? "Открыть сайт" : "Закрыть сайт"}</button></form></li>`)}</ul></section>
<section class="block"><details><summary>Журнал действий</summary><ul class="files">${d.log.map((l) => html`<li><span>${fmtDateTime(l.created_at)} ${l.email ?? "Удалённый аккаунт"}: ${l.action} ${l.detail}</span></li>`)}</ul></details></section>`;

export const resetLinkPage = (link: string, u: User) => html`<h1>Ссылка для пароля</h1><p>Для клиента ${u.name} (${u.email}). Действует 24 часа, срабатывает один раз. Убедитесь, что вам пишут с номера <b>+${u.phone}</b>, указанного при регистрации, и отправьте ссылку только на него.</p>${copyBox(link)}<p><a href="/admin">Вернуться</a></p>`;

/* ---------- Құқықтық мәтіндер (заңгер қарауы керек жоба) ---------- */

export const termsPage = () => html`<article class="text"><h1>Условия использования</h1>
<h2>Услуга</h2><p>${config.legalName || B} (далее «Сервис») размещает сайты${config.appsEnabled && ", серверный код и базы данных"} в интернете. Первые ${trial} бесплатны. Дальше услуга платная: стоимость и срок сообщаются клиенту до оплаты. Оплата вносится вперёд, автоматических списаний нет. Возможности каждого тарифа описаны на странице «Тариф» в панели.</p>
<h2>Когда срок закончился</h2><p>Без оплаты сайт перестаёт показываться. Файлы можно скачать архивом в панели.</p>
<h2>Запрещено</h2><ul><li>мошенничество, сбор паролей и данных карт обманом;</li><li>сайты от имени банков, госорганов и чужих брендов;</li><li>вредоносный код, спам, майнинг, VPN и прокси;</li><li>материалы, нарушающие законы Республики Казахстан и чужие авторские права.</li></ul><p>Такие сайты закрываются без предупреждения.</p>
<h2>Ответственность</h2><p>За содержание сайта отвечает его владелец. Проверяйте код, написанный Claude, перед публикацией и храните у себя копию важных данных.</p>
<h2>О Claude</h2><p>Claude разрабатывает компания Anthropic. Сервис с ней не связан, на Claude действуют отдельные условия.</p></article>`;

export const privacyPage = () => html`<article class="text"><h1>Конфиденциальность</h1>
<h2>Что мы храним</h2><ul><li>данные регистрации: имя, email, телефон;</li><li>хеш пароля, из которого нельзя получить сам пароль;</li><li>файлы и версии ваших проектов${config.appsEnabled && ", данные ваших баз и зашифрованные переменные"};</li><li>отметки об оплате и журнал действий;</li><li>число посетителей ваших сайтов. IP-адреса посетителей мы не сохраняем;</li><li>логи сайтов: какие страницы открывали и какие были ошибки, 7 дней.</li></ul>
<h2>Зачем</h2><p>Чтобы оказывать услугу, учитывать оплату, помогать вам и защищать сервис. Мы не продаём данные и не передаём их для рекламы.</p>
<h2>Claude</h2><p>Если вы подключите Claude, файлы проектов будут передаваться в чат вашего аккаунта Claude. Содержание чатов мы не видим и пароль от Claude не спрашиваем.</p>
<h2>Удаление</h2><p>Удалить все данные можно на странице аккаунта. Из резервных копий они исчезнут в течение 14 дней.</p></article>`;
