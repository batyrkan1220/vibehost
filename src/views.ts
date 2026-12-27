import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { config } from "./config.js";
import type { Change, Deploy, Project } from "./projects.js";
import type { listProjects } from "./projects.js";
import { limits, monthly, PAID, PLANS, priceFor, type PlanId } from "./plans.js";
import { type Health, LOG_FILTERS, LOG_RANGES, type LogRange, type LogFilter, type LogLine } from "./logs.js";
import type { Visits } from "./stats.js";
import { DB_PACK_GB, GB, MB, type Meter } from "./usage.js";
import { isCode, PORT, serviceUrl, STATUS, TYPES, type Build, type Service, type ServiceType } from "./services.js";
import { extraPrice, plan, type User } from "./users.js";
import { fmtAgo, fmtDate, fmtDateTime, fmtKzt, fmtSize, fmtWhen, plural } from "./util.js";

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


/** Мәзір белгілері. */
const GLYPH: Record<string, string> = {
  projects: "M12 3l9 5-9 5-9-5zM3 12.500l9 5 9-5M3 17l9 5 9-5", plan: "M3 6h18v12H3zM3 10h18M7 14.500h4", account: "M12 4a4 4 0 100 8 4 4 0 000-8zM4 21c1-8 15-8 16 0", faq: "M12 3a9 9 0 100 18 9 9 0 000-18zM9.500 9.500c0-3.500 5-3.500 5 0 0 2-2.500 2-2.500 4M12 16.800v.01", admin: "M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z",
  "": "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z", logs: "M4 5h16v14H4zM7.500 9.500l2.500 2.500-2.500 2.500M12.500 15h4", visits: "M4 4v16h16M8 16v-4M12 16V8M16 16v-6", photos: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M9 8.500h.01", files: "M6 3h8l5 5v13H6zM14 3v5h5",
  services: "M4 4h16v6H4zM4 14h16v6H4zM7.500 7h.01M7.500 17h.01", env: "M15.500 3.500a5 5 0 11-4.500 7.200L4 17.700V21h3v-2h2v-2h2l1.700-1.900M16.500 7.500h.01", domain: "M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18", settings: "M4 7h9M17 7h3M15 5a2 2 0 100 4 2 2 0 000-4zM4 17h3M11 17h9M9 15a2 2 0 100 4 2 2 0 000-4z",
};
/** Жоба бөлімдері. */
const SECTION = new Map<string, string>([["", "Обзор"], ["logs", "Логи"], ["visits", "Посетители"], ["photos", "Фото"], ["files", "Файлы"], ["services", "Сервисы"], ["env", "Переменные"], ["domain", "Свой домен"], ["settings", "Настройки"]]);
export const tabOf = (t: string) => (SECTION.has(t) ? t : "");
const EYE = "M2 12s4-6.500 10-6.500S22 12 22 12s-4 6.500-10 6.500S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z", COPY = "M9 9h11v11H9zM5 15H4V4h11v1";
export interface ProjectNav { slug: string; title: string; tab: string; page?: string }
const line = (d: string) => html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
const tabUrl = (n: ProjectNav, t: string) => `/projects/${n.slug}${t && `?tab=${t}`}`;
export interface Flash { kind: "ok" | "err"; text: string }

export function layout(o: { title: string; user?: User | undefined; body: Html; project?: ProjectNav; flash?: Flash | undefined; bare?: boolean; description?: string }): string {
  const u = o.user;
  const flash = o.flash && html`<p class="flash ${o.flash.kind}" role="status">${o.flash.text}</p>`;
  const links = html`<a href="/terms">Условия</a><a href="/privacy">Конфиденциальность</a><a href="/report">Пожаловаться на сайт</a>${config.whatsapp && html`<a href="${wa("Здравствуйте! ")}">WhatsApp</a>`}`;
  const page = u && !o.bare
    ? html`<div class="shell"><aside class="side">${logo("/dashboard")}
<nav aria-label="Панель"><a href="/dashboard">${line(GLYPH.projects!)}Проекты</a><a href="/connect">${claudeMark(17)}${u.claude?.state === "on" ? html`Claude<span class="dot">Подключён</span>` : "Подключить Claude"}</a><a href="/plan">${line(GLYPH.plan!)}Тариф</a><a href="/account">${line(GLYPH.account!)}Аккаунт</a><a href="/faq">${line(GLYPH.faq!)}FAQ</a>${u.is_admin && html`<a href="/admin">${line(GLYPH.admin!)}Администратор</a>`}</nav>
${o.project && html`<nav class="sub" aria-label="Разделы проекта"><b>${o.project.title}</b>${[...SECTION].map(([t, name]) => html`<a href="${tabUrl(o.project!, t)}"${t === o.project!.tab ? html` aria-current="page"` : ""}>${line(GLYPH[t]!)}${name}</a>`)}</nav>`}
<div class="side-foot">${links}</div></aside>
<div class="body"><header class="rail"><p class="path">${o.project ? html`<a href="/dashboard">Проекты</a>${o.project.tab || o.project.page ? html`<a href="${tabUrl(o.project, "")}">${o.project.slug}</a>` : html`<span>${o.project.slug}</span>`}${o.project.page && o.project.tab && html`<a href="${tabUrl(o.project, o.project.tab)}">${SECTION.get(o.project.tab)}</a>`}${o.project.page ? html`<span>${o.project.page}</span>` : o.project.tab && html`<span>${SECTION.get(o.project.tab)}</span>`}` : html`<span>${o.title.split(" | ")[0]}</span>`}</p><span class="who">${u.email}</span></header>
<main id="main" class="work">${flash}${o.body}</main></div></div>`
    : html`<header class="head"><div class="top wrap">${logo("/")}<nav><a class="opt" href="/connect">Подключить Claude</a><a class="opt" href="/#speed">Скорость</a><a class="opt" href="/#services">Сервисы</a><a class="opt" href="/#specs">Характеристики</a><a class="opt" href="/faq">FAQ</a></nav><div class="top-end">${u ? html`<a class="btn" href="/dashboard">Панель</a>` : html`<a href="/login">Войти</a><a class="btn" href="/signup">Начать</a>`}</div></div></header>
<main id="main"${o.bare ? "" : html` class="wrap page"`}>${flash}${o.body}</main>
<footer class="foot wrap"><p>${config.legalName || B}</p><nav>${links}</nav></footer>`;
  return "<!doctype html>" + html`<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${o.title}</title>${o.description && html`<meta name="description" content="${o.description}">`}
<link rel="icon" href="${asset("icon.svg")}" type="image/svg+xml"><link rel="apple-touch-icon" href="${asset("icon-180.png")}"><link rel="stylesheet" href="${asset("style.css")}">${["cyrillic", "latin"].map((x) => html`<link rel="preload" href="/assets/fonts/onest-${x}-wght-normal.woff2" as="font" type="font/woff2" crossorigin>`)}<script src="${asset("app.js")}" defer></script></head><body>
<a class="skip" href="#main">К содержанию</a>${page}</body></html>`.s;
}

/** Клиент домендерінде көрсетілетін дербес бет. */
export const notice = (title: string, body: string) => "<!doctype html>" + html`<html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-content:center;padding:24px;box-sizing:border-box;font:18px/1.5 system-ui,sans-serif;color:#000;background:#fff}h1{font-size:32px;font-weight:600;letter-spacing:-.03em;line-height:1.15;margin:0 0 8px}p{margin:0;max-width:46ch}a{color:#0d0d0d}footer{margin-top:32px;font-size:15px}</style>
<h1>${title}</h1><p>${body}</p><footer><a href="${config.origin}">${B}</a></footer></html>`.s;

/* ---------- Ашық беттер ---------- */

const live = html`<span class="live">Работает</span>`;
/** Claude белгісі: иесі берген файл, өзгертілмей қолданылады. */
const claudeMark = (n: number) => html`<img src="${asset("claude.png")}" width="${n}" height="${n}" alt="">`;
/** Іске қосуға болатын түрлер: соңғысы true болса, «Про» тарифінде. */
const OFFER: [string, string, string, boolean][] = [
  ["Static", "Сайт, лендинг, каталог, калькулятор, отчёт, мини-приложение", "HTML, CSS, JavaScript", false],
  ["Web service", "API, личный кабинет, CRM, сайт с регистрацией", "Node.js 22, Python 3.13", true],
  ["Background worker", "Telegram-бот, очередь, постоянный процесс", "Node.js 22, Python 3.13", true],
  ["Cron job", "Задача по расписанию: отчёт, рассылка, выгрузка", "раз в 5 минут и реже", true],
  ["Postgres", "База данных с ежедневной копией", "PostgreSQL 16", true],
  ["Key Value", "Кэш и очереди", "совместим с Redis", true],
];
/** Басты беттегі тірі көрініс: Claude код жазады, код серверге ұшады, сервер жанады, сұраулар келеді. JS жоқ болса, дайын күйі тұрады. */
const SCENES: { file: string; unit: string; ask: string; code: string; run: string[]; hits: string[] }[] = [
  { file: "server.js", unit: "api", ask: "Сделай сервер для заявок с базой данных", code: `import http from "node:http";
import pg from "pg";

const db = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
});

http.createServer(async (req, res) => {
  const { rows } = await db.query(
    "select * from orders order by id desc"
  );
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify(rows));
}).listen(process.env.PORT, "0.0.0.0");`, run: ["deploy_service api", "Среда: Node.js 22", "npm install", "Запускаем на порту 8080", "Сервис api работает"], hits: ["GET /api/orders", "POST /api/orders", "GET /api/orders"] },
  { file: "report.py", unit: "cron", ask: "Каждое утро считай заявки за вчера", code: `import os
import psycopg

# запускается каждый день в 09:00
with psycopg.connect(os.environ["DATABASE_URL"]) as db:
    row = db.execute(
        """
        select count(*), sum(total)
        from orders
        where created_at >= current_date - 1
        """
    ).fetchone()

print(f"Заявок: {row[0]}, сумма: {row[1]}")`, run: ["deploy_service report", "Среда: Python 3.13", "pip install -r requirements.txt", "Расписание: 0 9 * * *", "Задача report включена"], hits: ["Заявок: 48", "Следующий запуск 09:00"] },
  { file: "index.html", unit: "site", ask: "Покажи заявки на странице", code: `<main>
  <h1>Заявки</h1>
  <ul id="list"></ul>
</main>

<script type="module">
  const res = await fetch("/api/orders");
  const orders = await res.json();

  for (const o of orders) {
    const li = document.createElement("li");
    li.textContent = o.name + ", " + o.phone;
    list.append(li);
  }
</script>`, run: ["deploy zayavki", "Проверяем файлы", "Создана версия 7", "Включаем https", "Версия 7 опубликована"], hits: ["GET /", "GET /api/orders", "GET /"] },
];
const stage = () => {
  const s = SCENES[0]!, lamps = html`<span class="lamps">${Array.from({ length: 14 }, () => html`<i></i>`)}</span>`;
  const unit = (id: string, name: string, env: string) => html`<li data-unit="${id}" class="lit"><b>${name}</b><small>${env}</small>${lamps}<em>работает</em></li>`;
  return html`<figure class="live-code" id="stage" data-scenes="${JSON.stringify(SCENES)}"><figcaption class="sr">Пример: Claude пишет код, код отправляется на ${B}, сервер запускается и отвечает на запросы.</figcaption>
<div class="lc-top"><ol class="lc-steps">${["Код", "Отправка", "Запуск", "Запросы"].map((t) => html`<li class="done">${t}</li>`)}</ol><button type="button" id="st-pause" hidden>Пауза</button></div>
<div class="lc-body" aria-hidden="true"><div class="lc-ed"><p class="lc-ask">${claudeMark(18)}<span>${s.ask}</span></p><div class="lc-file"><span>${s.file}</span><small>Claude</small></div><pre>${s.code}</pre></div>
<div class="lc-side"><div class="rack"><p><b>zayavki</b><span>Пример проекта</span></p><ul>${unit("site", "site", "HTML, CSS, JS")}${unit("api", "api", "Node.js 22")}${unit("cron", "report", "Python 3.13")}${unit("db", "db", "Postgres 16")}</ul></div>
<div class="lc-term"><ol>${s.run.map((t, n) => html`<li class="${n === 0 ? "cmd" : n === s.run.length - 1 ? "ok" : ""}">${t}</li>`)}</ol></div></div></div><canvas aria-hidden="true"></canvas></figure>`;
};
/** Қазақстан картасы: нүктелері бөлек файлда. Қалалардан серверге сызық сервер шынымен елде тұрғанда ғана тартылады. */
const CITIES: [string, number, number, "s" | "m" | "e"][] = [["Алматы", 765, 446, "s"], ["Астана", 604, 171, "s"], ["Шымкент", 573, 495, "e"], ["Караганда", 646, 218, "s"], ["Актобе", 276, 192, "s"], ["Атырау", 133, 286, "s"], ["Актау", 90, 406, "s"], ["Костанай", 430, 98, "s"], ["Усть-Каменогорск", 865, 182, "m"]];
const kzMap = () => { const [hub, ...rest] = CITIES, [, hx, hy] = hub!;
  return html`<svg class="kz-map" viewBox="0 0 1000 578" role="img" aria-label="${config.serverInKz ? "Карта Казахстана: запросы из городов приходят на сервер внутри страны" : "Карта Казахстана с городами"}"><image href="${asset("kz.svg")}" width="1000" height="578"/><defs><linearGradient id="beam"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><mask id="kzdots" mask-type="alpha" maskUnits="userSpaceOnUse" x="0" y="0" width="1000" height="578"><image href="${asset("kz.svg")}" width="1000" height="578"/></mask></defs><g mask="url(#kzdots)"><rect class="beam" x="-320" width="320" height="578" fill="url(#beam)"/></g>
${config.serverInKz && rest.map(([, x, y], n) => { const d = `M${x} ${y}Q${Math.round((x + hx) / 2)} ${Math.round(Math.min(y, hy) - Math.abs(hx - x) * 0.16 - 26)} ${hx} ${hy}`; return html`<path class="arc" d="${d}"/><path class="ray r${n}" pathLength="100" d="${d}"/>`; })}
${CITIES.map(([name, x, y, at], n) => html`<g class="city c${n}${n === 0 && config.serverInKz ? " hub" : ""}"><circle class="ring" cx="${x}" cy="${y}" r="7"/><circle cx="${x}" cy="${y}" r="${n === 0 && config.serverInKz ? 9 : 5.5}"/><text x="${at === "m" ? x : at === "e" ? x - 14 : x + 14}" y="${at === "m" ? y - 18 : y + 6}" text-anchor="${at === "m" ? "middle" : at === "e" ? "end" : "start"}">${n === 0 && config.serverInKz ? B : name}</text></g>`)}</svg>`; };
const CSS_SIZE = (() => { const css = readFileSync(new URL("../public/style.css", import.meta.url)); return `${Math.round(css.length / 1024)} КБ → ${Math.round(gzipSync(css).length / 1024)} КБ`; })();
export const landing = () => html`
<section class="hero wrap"><p class="with">${claudeMark(18)}Работает вместе с Claude<i></i>${config.serverInKz ? "Сервер в Казахстане" : "Сделано в Казахстане"}</p><h1>Облачная платформа для проектов, созданных с Claude</h1>
<p class="lead">Опишите проект в чате Claude. Он напишет код и развернёт его на ${B}: с адресом, версиями, логами и статусом работы.</p>
<p class="cta"><a class="btn big" href="/signup">Начать бесплатно</a><a class="btn big line with-c" href="/connect">Подключить ${claudeMark(18)} Claude</a><small>${trial} бесплатно, карта не нужна</small></p>
${stage()}</section>
<section id="how" class="wrap band"><h2>Пишете в чат. Проект работает.</h2><ol class="flow">
<li><h3>Поставьте задачу</h3><p>Опишите в чате Claude, что нужно. Обычными словами, на русском или казахском.</p>
<div class="shot chat" aria-hidden="true"><p>Сделай панель учёта заявок и опубликуй на ${B}</p><span>${claudeMark(16)}Создаю проект zayavki</span></div></li>
<li><h3>Claude пишет код</h3><p>Он создаёт файлы, проверяет их и сам запускает публикацию. Терминал не нужен.</p>
<pre class="shot con" aria-hidden="true"><b>create_project</b> zayavki
<b>write_files</b>    index.html, app.js
<b>deploy</b>         версия 1
<i>Версия 1 опубликована</i></pre></li>
<li><h3>${B} держит в работе</h3><p>Выдаёт адрес с https, хранит версии, пишет логи и показывает статус.</p>
<div class="shot card3" aria-hidden="true"><p><b>zayavki</b>${live}</p><code>${config.siteLabel("zayavki")}</code><dl><div><dt>Версия</dt><dd>v1</dd></div><div><dt>Ответ</dt><dd>8 мс</dd></div><div><dt>Ошибки</dt><dd>0</dd></div></dl></div></li></ol></section>
<section class="wrap band"><div class="cells">
<div><h2>Вернуть прошлую версию можно одной кнопкой</h2><p>Хранятся последние ${config.keepVersions} версий. Неудачная правка не страшна.</p>
<ul class="mini-rows" aria-hidden="true"><li><code>v14</code><span>Новая форма заявки</span><span class="live">На сайте</span></li><li><code>v13</code><span>Исправлен телефон</span><em>Вернуть</em></li><li><code>v12</code><span>Добавлен фильтр</span><em>Вернуть</em></li></ul></div>
<div><h2>Логи идут в реальном времени</h2><p>Видно каждую публикацию, каждый запрос и причину каждой ошибки.</p>
<pre class="con" aria-hidden="true">12:04:31 INFO  Начинаем публикацию
12:04:32 <i>OK</i>    Версия 14 опубликована
12:04:40 200   GET /
12:04:52 <u>404</u>   GET /old  такой страницы нет</pre></div>
<div><h2>Сервер, база и боты в одном проекте</h2><p>Код на Node.js или Python, Postgres, задачи по расписанию. Тариф «Про».</p>
<ul class="mini-rows" aria-hidden="true">${(["web", "postgres", "worker", "cron"] as const).map((t) => html`<li>${icon(t)}<span>${PLAIN[t][0]}</span><code>${TYPES[t].title}</code></li>`)}</ul></div>
<div><h2>Ключи и пароли хранятся отдельно от кода</h2><p>Значения зашифрованы. Claude видит только имена переменных.</p>
<ul class="mini-rows" aria-hidden="true"><li><code>BOT_TOKEN</code><span class="dots">••••••••••••</span></li><li><code>PAY_KEY</code><span class="dots">••••••••••••</span></li><li><code>SMTP_PASSWORD</code><span class="dots">••••••••••••</span></li></ul></div></div></section>
<section id="speed" class="wrap band speed"><h2>Скорость можно проверить</h2>
<div class="meter" id="meter" hidden><div class="mt-top"><p><b id="mt-load"></b>эта страница открылась у вас</p><p id="mt-app-box"><b id="mt-app"></b>сервер готовил ответ</p><p><b id="mt-size"></b><span id="mt-size-note"></span></p></div>
<div class="mt-body"><div class="mt-files"><h3>Как загружалась страница</h3><ol id="mt-rows"></ol><p class="mt-key"><span>Ждём ответ</span><span>Получаем файл</span></p></div>
<div class="mt-ping"><h3>Ответ сервера прямо сейчас</h3><p class="mt-now"><b id="mt-ms">0 мс</b><span id="mt-note" role="status">Отправляем запросы</span></p><ol id="mt-bars" aria-hidden="true">${Array.from({ length: 24 }, () => html`<li></li>`)}</ol><button type="button" id="mt-again">Проверить ещё раз</button></div></div>
<p class="mt-foot">Это не пример. Числа измеряет ваш браузер, поэтому они зависят и от вашего интернета.</p></div>
<ul class="fast"><li><b>Из памяти</b><h3>Файлы уже наготове</h3><p>Страницы и картинки лежат в памяти сервера, а не читаются с диска при каждом заходе.</p></li><li><b>${CSS_SIZE}</b><h3>Файлы сжимаются</h3><p>Код и стили приходят в несколько раз меньше. Пример: стили этой страницы.</p></li><li><b>0 КБ</b><h3>Второй заход ещё быстрее</h3><p>Если файл не менялся, браузер берёт его у себя и не скачивает заново.</p></li></ul></section>
<section class="wrap kz-band"><div class="kz"><div class="kz-text"><h2>${config.serverInKz ? "Сервер в Казахстане" : "Сделано в Казахстане"}</h2><p>${config.serverInKz ? "Посетитель получает ответ внутри страны. Запрос не ездит в Европу и обратно, поэтому сайт открывается быстро." : "Платформа для посетителей со всей страны. Сайт открывается быстро с телефона и компьютера."}</p></div>${kzMap()}</div></section>
<section id="services" class="wrap band"><h2>Что можно запустить</h2><div class="scroll"><table class="grid"><thead><tr><th>Тип</th><th>Для чего</th><th>Среда</th><th>Тариф</th></tr></thead><tbody>${OFFER.map(([t, w, e, server]) => html`<tr><td><b>${t}</b></td><td>${w}</td><td><code>${e}</code></td><td>${server ? "Про" : "Любой"}</td></tr>`)}</tbody></table></div></section>
<section id="specs" class="wrap band"><h2>Характеристики</h2><dl class="specs">
<div><dt>Подключение</dt><dd>MCP, вход через OAuth 2.1</dd></div>${config.serverInKz ? html`<div><dt>Регион</dt><dd>${config.region}</dd></div>` : html`<div><dt>Скорость</dt><dd>Кэш в памяти и сжатие файлов</dd></div>`}
<div><dt>Сертификат https</dt><dd>Выпускается и продлевается сам</dd></div><div><dt>Версии</dt><dd>${config.keepVersions} последних, возврат одной кнопкой</dd></div>
<div><dt>Логи</dt><dd>В реальном времени, хранятся 7 дней</dd></div><div><dt>Размер проекта</dt><dd>До ${fmtSize(config.maxProjectBytes)}, файл до ${fmtSize(config.maxFileBytes)}</dd></div>
<div><dt>Свой домен</dt><dd>На тарифах «Бизнес» и «Про»</dd></div><div><dt>Перенос</dt><dd>Загрузка и выгрузка архивом ZIP</dd></div></dl></section>
<section id="faq" class="wrap band faq"><h2>Вопросы</h2><div>
${GENERAL()}<p><a href="/faq">Все вопросы и ответы</a></p></div></section>
<section class="end"><div class="wrap"><h2>Разверните первый проект сегодня</h2><p class="cta"><a class="btn big inv" href="/signup">Начать бесплатно</a><a class="btn big ghost" href="/connect">Подключить Claude</a></p></div></section><div class="wrap"><p class="legal">${B} является независимым сервисом. Claude и его логотип принадлежат компании Anthropic, она не участвует в работе ${B}.</p></div>`;

/** Басты бетте де, FAQ-та да тұратын сұрақтар. */
const GENERAL = () => html`<details><summary>Сколько это стоит?</summary><p>Первые ${trial} бесплатно, карта не нужна. Дальше платно: тарифы видны в панели после регистрации${config.whatsapp && html`, её можно <a href="${wa(`Здравствуйте! Сколько стоит ${B}?`)}">узнать в WhatsApp</a>`}. Автоматических списаний нет.</p></details>
<details><summary>Нужно ли отдельно платить за Claude?</summary><p>Начать можно с бесплатным аккаунтом Claude, но у него небольшие лимиты. Для частой работы может понадобиться платный тариф Claude. Его оплачивают напрямую компании Anthropic.</p></details>
<details><summary>Что будет, если не продлить тариф?</summary><p>Сайт остановится, но код сохранится. Его можно скачать архивом, а после оплаты сайт сразу заработает снова.</p></details>
<details><summary>${B} связан с Anthropic?</summary><p>Нет. Мы независимая платформа, а Claude разрабатывает компания Anthropic.</p></details>`;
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
<details><summary>Можно ли поставить свой домен?</summary><p>${config.sitesPathMode ? "Да, на тарифах «Бизнес» и «Про». Купите домен у регистратора и отправьте заявку в разделе «Тариф», мы поможем его подключить." : "Да. Купите домен у регистратора, затем добавьте его в проекте, в разделе «Свой домен». Там же написано, какие записи внести."}</p></details>
<details><summary>Как временно закрыть сайт?</summary><p>Откройте проект, раздел «Настройки», и нажмите «Закрыть сайт». Файлы и версии сохранятся, открыть можно в любой момент.</p></details>
<details><summary>Можно ли сделать регистрацию, базу данных или Telegram-бота?</summary><p>Да, для этого нужен серверный код. Он входит в тариф «Про».</p></details></section>
<section id="data"><h2>Файлы и данные</h2>
<details><summary>У меня уже есть готовый сайт. Как его перенести?</summary><p>Создайте пустой проект, откройте раздел «Файлы» и загрузите архив ZIP. Подойдёт сайт на HTML, CSS и JavaScript, до ${fmtSize(config.maxProjectBytes)}.</p></details>
<details><summary>Как скачать свой сайт?</summary><p>В проекте, раздел «Файлы», есть кнопка «Скачать всё архивом».</p></details>
${config.serverInKz && html`<details><summary>Где находится сервер?</summary><p>${config.region}. Посетителям из Казахстана не нужно ждать ответа из-за границы.</p></details>`}
<details><summary>Кто видит мои проекты?</summary><p>В панели их видите только вы. Сам сайт открыт всем, у кого есть ссылка, поэтому не храните в его файлах пароли и секретные ключи.</p></details>
<details><summary>Как удалить аккаунт?</summary><p>В разделе <a href="/account">«Аккаунт»</a>. Все проекты и личные данные удалятся навсегда.</p></details></section>
<section class="ask"><h2>Не нашли ответ?</h2>${config.whatsapp ? html`<p>Напишите нам, поможем.</p><a class="btn" href="${wa(`Здравствуйте! У меня вопрос про ${B}.`)}">Написать в WhatsApp</a>` : html`<p>Спросите у Claude прямо в чате: он видит ваши проекты и подскажет.</p>${u?.claude?.state === "on" && html`<a class="btn" href="https://claude.ai/new" target="_blank" rel="noopener">Открыть Claude</a>`}`}</section></div>`;

const field = (label: string, name: string, attrs: Html, hint?: string) => html`<label>${label}<input name="${name}" ${attrs}>${hint && html`<small>${hint}</small>`}</label>`;

/** Claude ішінен келген адам қай қадамда тұрғанын көреді. */
const fromClaude = (next: string) => next.startsWith("/connect/approve");
const joinSteps = (now: 1 | 2) => html`<ol class="join" aria-label="Подключение Claude, шаг ${now} из 2"><li${now === 1 ? html` aria-current="step"` : html` class="done"`}>Аккаунт ${B}</li><li${now === 2 ? html` aria-current="step"` : ""}>Доступ для Claude</li></ol>`;
export const registerPage = (v: Record<string, string>, next: string) => html`<div class="form-page">${fromClaude(next) && joinSteps(1)}<h1>Создать аккаунт</h1>${fromClaude(next) && html`<p>Claude почти подключён. Создайте аккаунт ${B}, в нём будут храниться ваши проекты.</p><p class="have">Уже есть аккаунт? <a class="btn line" href="/login?next=${encodeURIComponent(next)}">Войти</a></p>`}<p>${trial} бесплатно. Дальше платно, тарифы увидите в панели. Если не продлите, ничего не спишется, сайт просто остановится.</p>
<form method="post" action="/signup"><input type="hidden" name="next" value="${next}">
${field("Имя", "name", html`required maxlength="80" autocomplete="name" value="${v.name}"`)}
${field("Email", "email", html`required type="email" autocomplete="email" value="${v.email}"`)}
${field("Телефон", "phone", html`required type="tel" autocomplete="tel" placeholder="+7 701 123 45 67" value="${v.phone}"`, "Напишем в WhatsApp по вопросам оплаты и помощи")}
${field("Пароль", "password", html`required type="password" minlength="8" autocomplete="new-password"`, "Не короче 8 символов")}
<label class="check"><input type="checkbox" name="terms" value="1" required><span>Принимаю <a href="/terms" target="_blank">условия использования</a> и согласен на <a href="/privacy" target="_blank">обработку персональных данных</a></span></label>
<button class="btn big">${fromClaude(next) ? "Создать и продолжить" : "Создать аккаунт"}</button></form>${!fromClaude(next) && html`<p>Уже есть аккаунт? <a href="/login?next=${encodeURIComponent(next)}">Войти</a></p>`}</div>`;

export const loginPage = (email: string, next: string) => html`<div class="form-page">${fromClaude(next) && joinSteps(1)}<h1>Войти</h1>${fromClaude(next) && html`<p>Войдите в ${B}, чтобы закончить подключение Claude.</p>`}<form method="post" action="/login"><input type="hidden" name="next" value="${next}">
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
export const planPage = (u: User, use: Meter[], disks: { slug: string; title: string; size: number; versions: number }[], projects: number) => {
  const p = plan(u);
  const has = (id: PlanId): [string, "yes" | "no"][] => [
    [plural(PLANS[id].projects, "сайт", "сайта", "сайтов"), "yes"], [`${fmtSize(PLANS[id].diskMb * MB)} для файлов`, "yes"], [`${PLANS[id].trafficGb} ГБ трафика в месяц`, "yes"], ["Публикация через Claude", "yes"], [`Возврат к любой из ${config.keepVersions} версий`, "yes"], ["Статистика посетителей", "yes"],
    ["Свой домен, например myshop.kz", PLANS[id].domain ? "yes" : "no"],
    ["Сервер, база данных, боты", id === "pro" ? "yes" : "no"],
  ];
  return html`<h1>Тариф</h1>
${u.is_admin ? html`<p>Вы администратор, ограничений нет.</p>` : facts([["Сейчас", p.paid ? PLANS[u.plan].name : "Пробный период"], [p.active ? "Действует до" : "Закончился", fmtDate(p.until)], ["Осталось", p.active ? plural(p.daysLeft, "день", "дня", "дней") : "0 дней"], ["Сайтов", `${projects} из ${limits(u).projects}`]])}
${u.wants_plan && html`<p class="note">Вы выбрали тариф <b>«${PLANS[u.wants_plan].name}»</b> на ${u.wants_months === 12 ? "год" : "месяц"}. Напишем в WhatsApp на <b>+${u.phone}</b>, пришлём счёт на <b>${fmtKzt(priceFor(u.wants_plan, u.wants_months ?? 1, u.plan === "pro" ? u : undefined))}</b> и подскажем, как оплатить.${config.whatsapp && html` Не хотите ждать? <a href="${wa(`Здравствуйте! Хочу тариф «${PLANS[u.wants_plan].name}» на ${u.wants_months === 12 ? "год" : "месяц"}. Мой email: ${u.email}`)}">Напишите сами</a>.`}</p>`}
<section class="usage" id="usage"><h2>Использование ресурсов</h2>${meters(use)}
${disks.some((d) => d.versions > 3) && html`<details><summary>Освободить место</summary><p>Больше всего места занимают старые версии. Удалим их, но оставим две последние и ту, что сейчас на сайте.</p><ul class="files">${disks.map((d) => html`<li><span>${d.title}: ${fmtSize(d.size)}, ${plural(d.versions, "версия", "версии", "версий")}</span>${d.versions > 3 && html`<form method="post" action="/projects/${d.slug}/trim" data-confirm="Удалить старые версии «${d.title}»? Вернуться к ним будет нельзя."><button class="btn line">Удалить старые версии</button></form>`}</li>`)}</ul></details>`}
${u.plan === "pro" && p.active && config.appsEnabled && html`<div class="packs"><p>${u.wants_extra ? html`Заявка на пакет «${u.wants_extra === "memory" ? "Память" : "База данных"}» отправлена. Напишем в WhatsApp.` : "Не хватает? Добавьте к тарифу:"}</p>${!u.wants_extra && html`<form method="post" action="/plan/extra" class="row"><button class="btn line" name="kind" value="memory">+1 ГБ памяти, ${fmtKzt(config.prices.memory)} в месяц</button><button class="btn line" name="kind" value="database">+${DB_PACK_GB} ГБ для базы, ${fmtKzt(config.prices.database)} в месяц</button></form>`}</div>`}</section>
<h2>Выберите тариф</h2>
<ul class="plans">${PAID.map((id) => { const cur = p.paid && u.plan === id; return html`<li class="${cur ? "cur" : ""}"><h2>${PLANS[id].name}${cur && html` <span class="live">Ваш тариф</span>`}</h2><p>${PLANS[id].for}</p><p class="price"><b>${fmtKzt(PLANS[id].price)}</b> в месяц<small>${fmtKzt(priceFor(id, 12))} за год</small></p>
<ul>${has(id).map(([t, st]) => html`<li class="${st}">${t}${st === "no" && html`<span class="sr"> нет</span>`}</li>`)}</ul>
${html`<form method="post" action="/plan"><input type="hidden" name="plan" value="${id}"><button class="btn" name="months" value="1">${cur ? "Продлить на месяц" : "На месяц"}</button><button class="btn line" name="months" value="12">На год, 2 месяца в подарок</button></form>`}</li>`; })}</ul>
<p>Проект больше тарифа «Про»? Поставим отдельный сервер только для вас. ${config.whatsapp ? html`<a href="${wa(`Здравствуйте! Нужен отдельный сервер на ${B}. Мой email: ${u.email}`)}">Обсудить в WhatsApp</a>` : "Напишите в поддержку."}</p>
<p><small>Оплата вперёд, автоматических списаний нет. ${!p.paid && `Пробный период: ${plural(PLANS.trial.projects, "сайт", "сайта", "сайтов")}, ${fmtSize(PLANS.trial.diskMb * MB)} для файлов, ${PLANS.trial.trafficGb} ГБ трафика. `}Когда срок закончится, сайты остановятся, но код сохранится. При смене тарифа оставшиеся дни пересчитаем.</small></p>`;
};
const copyBox = (text: string) => html`<div class="copy"><code>${text}</code><button type="button" class="btn line" data-copy="${text}">Копировать</button></div>`;

/** Бет ашық тұрғанда Claude сайт шығарса, көрініс өзі жаңарады. */
const liveMark = (stamp: string) => html`<i hidden data-live="${stamp}"></i>`;
const by = (source: string) => (source === "claude" ? "через Claude" : source === "panel" ? "из панели" : "");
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
  return p.number || p.states.includes("live") ? t("live", "Работает") : t("tag", "Черновик");
};
const KINDS: Record<string, string> = { node: "Node", python: "Python", postgres: "Postgres" };
const projectTable = (u: User, projects: Listed[]) => {
  const rows = projects.map((p) => ({ p, ...projectState(p, plan(u).active) })).sort((a, b) => b.p.updated_at.getTime() - a.p.updated_at.getTime());
  const on = rows.filter((x) => x.on).length, count: [string, string, number][] = [["on", "Активные", on], ["off", "Остановленные", rows.length - on], ["all", "Все", rows.length]];
  return html`<section id="projects"><div class="seg" role="group" aria-label="Какие проекты показать" hidden>${count.map(([k, name, n]) => html`<button type="button" data-seg="${k}" aria-pressed="${k === "all" ? "true" : "false"}">${name} (${n})</button>`)}</div>
<div class="find" hidden>${line("M10.500 4a6.500 6.500 0 100 13 6.500 6.500 0 000-13zM15.500 15.500L20 20")}<label class="sr" for="p-find">Найти проект</label><input id="p-find" type="search" placeholder="Найти проект" autocomplete="off"></div>
<div class="scroll plain"><table class="grid list"><thead><tr><th>Проект <span class="num">${rows.length}</span></th><th>Статус</th><th>Среда</th>${config.serverInKz && html`<th>Регион</th>`}<th><button type="button" id="p-sort" aria-label="Обновлён, изменить порядок">Обновлён ${line("M12 5v14M6 13l6 6 6-6")}</button></th><th><span class="sr">Действия</span></th></tr></thead><tbody>${rows.map(({ p, on, tag }) => { const url = `/projects/${p.slug}`; return html`<tr data-on="${on ? "on" : "off"}" data-text="${p.title} ${p.slug}"><td><span class="who-p">${line(GLYPH.domain!)}<a href="${url}">${p.title}</a><a class="ico" href="${url}?tab=logs" aria-label="Логи проекта ${p.title}" title="Логи">${line("M5 6h14M5 10h14M5 14h14M5 18h9")}</a></span></td><td><a class="st" href="${url}">${tag}</a></td><td>${[...(p.number || !p.kinds.length ? ["Static"] : []), ...p.kinds.map((k) => KINDS[k] ?? k)].map((k) => html`<span class="kind">${k}</span>`)}</td>${config.serverInKz && html`<td class="dim">${config.region}</td>`}<td class="dim"><time datetime="${p.updated_at.toISOString()}" title="${fmtWhen(p.updated_at)}">${fmtAgo(p.updated_at)}</time></td><td><button type="button" class="ico" popovertarget="m-${p.id}" aria-label="Действия: ${p.title}" title="Действия">${line("M6 12h.01M12 12h.01M18 12h.01")}</button><div popover id="m-${p.id}" class="menu"><a href="${url}">Открыть проект</a><a href="${url}?tab=logs">Логи</a><a href="${url}?tab=visits">Посетители</a><a href="${url}?tab=files">Файлы</a><a href="${url}?tab=settings">Настройки</a></div></td></tr>`; })}</tbody></table></div><p id="p-none" class="dim" hidden>Таких проектов нет.</p></section>`;
};
export const dashboard = (u: User, projects: Listed[], stamp: string, use: Meter[]) => {
  const on = u.claude?.state === "on";
  const full = projects.length >= limits(u).projects;
  return html`${liveMark(stamp)}${planBar(u)}${!u.is_admin && nearLimit(use).map((m) => html`<p class="note warn"><b>${m.name}: ${pct(m) >= 100 ? "закончилось" : "скоро закончится"}.</b> Использовано ${fmtSize(m.used)} из ${fmtSize(m.limit)}. <a href="/plan#usage">Что можно сделать</a></p>`)}<div class="title"><h1>Проекты</h1>${projects.length > 0 && (full ? html`<a class="btn line" href="/plan">Увеличить лимит</a>` : html`<a class="btn" href="${on ? askClaude(`Сделай новый проект и опубликуй на ${B}. Сначала спроси, что именно я хочу создать.`) : "/connect"}"${on ? html` target="_blank" rel="noopener"` : ""}>Новый проект</a>`)}</div>
${projects.length > 0 && facts([["Проекты", `${projects.length} из ${limits(u).projects}`], ["Работают", String(projects.filter((p) => p.number && !p.blocked && !p.paused && plan(u).active).length)], ["Посетители сегодня", String(projects.reduce((a, p) => a + p.people, 0))], ...use.filter((m) => m.key === "disk" || m.key === "traffic").map((m): [string, V] => [m.key === "disk" ? "Диск" : "Трафик, месяц", `${fmtSize(m.used)} из ${fmtSize(m.limit)}`]), ["Тариф", u.is_admin ? "Администратор" : html`<a href="/plan">${plan(u).paid ? PLANS[u.plan].name : "Пробный"}, ${plural(plan(u).daysLeft, "день", "дня", "дней")}</a>`]])}
${projects.length > 0 && u.claude?.state === "lost" && html`<p class="note">Claude давно не обращался к ${B}, и доступ закрылся. Сайты работают. Чтобы снова менять их из чата, <a href="/connect">подключите Claude ещё раз</a>.</p>`}
${!projects.length && html`<ol class="start">
<li class="${on ? "done" : ""}"><div><b>${on ? "Claude подключён" : "Подключите Claude"}</b><p>${on ? "Этот шаг больше не понадобится." : "Нужно один раз. Займёт около минуты."}</p></div>${!on && html`<a class="btn" href="/connect">Подключить</a>`}</li>
<li><div><b>Попросите Claude сделать сайт</b><p>Выберите пример, Claude откроется с готовым текстом и сам задаст вопросы.</p>${on && html`<div class="row">${IDEAS.slice(0, 4).map((x, n) => html`<a class="btn ${n ? "line" : ""}" href="${askClaude(x.prompt)}" target="_blank" rel="noopener">${x.title}</a>`)}</div>`}</div></li>
<li><div><b>Сайт появится здесь</b><p>Страница обновится сама, как только Claude его опубликует.</p></div></li></ol>`}
${projects.length > 0 && projectTable(u, projects)}
${!full && html`<details class="new" id="new"><summary>Создать пустой проект</summary><p>Обычно Claude создаёт проект сам. Вручную это нужно, если хотите заранее загрузить фото.</p><form method="post" action="/projects" class="inline">${field("Название", "title", html`required maxlength="100"`)}${field("Адрес", "slug", html`required pattern="[a-z0-9\\-]{3,40}" placeholder="my-shop" autocapitalize="none"`)}<button class="btn">Создать проект</button></form><p><small>Сайт откроется по адресу вида ${config.siteLabel("my-shop")}</small></p></details>`}`;
};

/** Claude-тың ресми сілтемесі: коннектор терезесін толтырылған күйде ашады, растауды адам өзі басады. */
const addToClaude = `https://claude.ai/customize/connectors?${new URLSearchParams({ modal: "add-custom-connector", connectorName: B, connectorUrl: config.mcpUrl.href })}`;
const askClaude = (prompt: string) => `https://claude.ai/new?${new URLSearchParams({ q: prompt })}`;

/** Дайын промттар. */
const IDEAS: { title: string; prompt: string }[] = [
  { title: "Сайт-визитка",
    prompt: `Сделай мне сайт-визитку и опубликуй на ${B}. Сначала спроси имя, профессию, услуги и телефон.` },
  { title: "Магазин с заказами в WhatsApp",
    prompt: `Сделай интернет-магазин и опубликуй на ${B}. Заказ должен приходить мне в WhatsApp готовым текстом. Сначала спроси название, товары с ценами и номер WhatsApp.` },
  { title: "Меню кафе",
    prompt: `Сделай онлайн-меню для кафе и опубликуй на ${B}. Раздели блюда по категориям, чтобы удобно было открывать с телефона по QR-коду. Сначала спроси название и список блюд с ценами.` },
  { title: "Страница курса",
    prompt: `Сделай продающую страницу курса и опубликуй на ${B}. Нужны программа, автор, отзывы и кнопка записи в WhatsApp. Сначала спроси детали, отзывы не придумывай.` },
  { title: "Приглашение",
    prompt: `Сделай сайт-приглашение на той и опубликуй на ${B}. Добавь дату, место с ссылкой на карту, программу и кнопку «Приду» через WhatsApp. Сначала спроси имена и детали.` },
  { title: "Портфолио",
    prompt: `Сделай сайт-портфолио и опубликуй на ${B}. Сначала спроси, чем я занимаюсь и какие работы показать. Фото я загружу в панели.` },
  { title: "Калькулятор стоимости",
    prompt: `Сделай калькулятор стоимости для моих клиентов и опубликуй на ${B}. Сначала спроси, какую услугу считаем, цены и куда отправлять заявку.` },
  { title: "Игра",
    prompt: `Сделай простую игру, которая открывается в браузере и на телефоне, и опубликуй на ${B}. Сначала предложи три идеи на выбор.` },
  { title: "Отчёт с графиками",
    prompt: `Преврати мои данные в страницу с графиками и опубликуй на ${B}. Сначала попроси таблицу и спроси, какие цифры важнее. Страницу увидит каждый, у кого есть ссылка, предупреди меня об этом.` },
];

const guide = (u: User | undefined) => html`<section class="guide"><div class="guide-text"><h1>Подключите Claude</h1>
<ol class="tour">
<li data-at="0"><b>Откройте «Плагины» в Claude</b><span>Пункт в меню слева или <a href="https://claude.ai/customize/connectors" target="_blank" rel="noopener">claude.ai/customize/connectors</a></span></li>
<li data-at="3"><b>Добавьте пользовательский коннектор</b><span>Назовите его ${B} и вставьте ссылку: <button type="button" class="link" data-copy="${config.mcpUrl.href}" title="Скопировать ссылку">${config.mcpUrl.href.replace("https://", "")}</button></span></li>
<li data-at="11.6"><b>${u ? "Разрешите доступ" : "Войдите и разрешите доступ"}</b><span>${u ? "Нажмите «Разрешить» на странице, которая откроется" : `Войдите в ${B} или создайте аккаунт, затем нажмите «Разрешить»`}</span></li>
<li data-at="16.3"><b>Напишите, что нужно создать</b><span>Claude сделает проект и пришлёт ссылку</span></li></ol>
<p class="quick"><a class="btn big" href="${addToClaude}" target="_blank" rel="noopener">Добавить ${B} в Claude</a></p></div>
<figure class="film"><video id="tour" src="${asset("video/connect.mp4")}" poster="${asset("video/connect.jpg")}" width="960" height="540" autoplay muted loop playsinline disablepictureinpicture preload="auto" aria-label="Видео без звука, 25 секунд: как подключить ${B} к Claude и опубликовать первый сайт"></video></figure></section>
<p class="fine">Кнопка сразу выполнит шаги 1 и 2: останется проверить поля и нажать «Добавить». Окно Claude в видео показано схематично. Если у вас английский интерфейс, ищите Plugins, Add и Add custom connector.</p>`;

export const connectPage = (u: User | undefined, stamp: string) => {
  const c = u?.claude, on = c?.state === "on";
  return html`<div class="connect">${u && liveMark(stamp)}
${on ? html`<section class="linked"><div><h1>Claude подключён</h1><p>Всё готово. Пишите в обычном чате Claude, что сделать, и добавляйте «на ${B}». Подключать ещё раз не нужно.</p><p><small>Аккаунт ${u!.email}${c!.since && `. Подключён ${fmtWhen(c!.since)}`}</small></p></div><div class="row"><a class="btn big" href="https://claude.ai/new" target="_blank" rel="noopener">Открыть Claude</a><form method="post" action="/connect/revoke" data-confirm="Отключить Claude от ${B}? Сайты продолжат работать."><button class="btn big line">Отключить</button></form></div></section>` : guide(u)}
<section class="ideas-wrap" id="ideas"><h2>Готовые запросы</h2><p>Выберите пример. Claude откроется с готовым текстом и сам задаст вопросы.</p><ul class="ideas">${IDEAS.map((x) => html`<li><div><h3>${x.title}</h3><p>${x.prompt}</p></div><div class="row"><a class="btn" href="${askClaude(x.prompt)}" target="_blank" rel="noopener">Открыть в Claude</a><button type="button" class="btn line" data-copy="${x.prompt}">Копировать</button></div></li>`)}</ul></section>
<section><h2>Что ещё можно попросить</h2><dl class="say-list">
<div><dt>«Поменяй телефон на +7 701…»</dt><dd>Исправит нужное место и сразу обновит сайт.</dd></div>
<div><dt>«Верни как было вчера»</dt><dd>Вернёт одну из последних ${config.keepVersions} версий.</dd></div>
<div><dt>«Добавь новые фото на сайт»</dt><dd>Возьмёт снимки, которые вы загрузили в <a href="/dashboard">панели</a>.</dd></div>
<div><dt>«Какие у меня сайты?»</dt><dd>Покажет список со ссылками.</dd></div>
${config.appsEnabled && html`<div><dt>«Сохраняй заказы в базу»</dt><dd>Добавит базу данных и серверный код, если они включены для вас.</dd></div>`}</dl></section>
<p>Что-то не получается? <a href="/faq#claude">Ответы в FAQ</a></p>
${on && html`<details class="again"><summary>Подключить другой аккаунт Claude</summary>${guide(u)}</details>`}</div>`;
};

export const approvePage = (u: User, id: string, client: string, host: string) => html`<div class="form-page">${joinSteps(2)}<h1>Подключить ${client}?</h1><p>Вы вошли как <b>${u.email}</b>. Все сайты, созданные в этом Claude, попадут в этот аккаунт. Приложение просит доступ к его проектам. Оно сможет:</p>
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
  return html`<figure class="chart"><svg viewBox="0 0 900 180" role="img" aria-label="Посетители по дням за 30 дней, максимум за день: ${Math.max(...days.map((d) => d.people))}"><path d="M0 159.5H900" stroke="#d7d7df"/>${days.map((d, i) => { const h = Math.round((d.people / max) * 145); return html`<rect x="${i * 30 + 4}" y="${159 - Math.max(h, d.people ? 3 : 0)}" width="22" height="${Math.max(h, d.people ? 3 : 0)}" fill="#0d0d0d"><title>${day(d.day)}: ${plural(d.people, "посетитель", "посетителя", "посетителей")}</title></rect>`; })}</svg><figcaption><span>${day(days[0]!.day)}</span><span>${day(days[14]!.day)}</span><span>сегодня</span></figcaption></figure>`;
};

const logTime = (d: Date) => new Intl.DateTimeFormat("ru-RU", { timeZone: "Asia/Almaty", hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(d);
const logDay = (d: Date) => new Intl.DateTimeFormat("ru-RU", { timeZone: "Asia/Almaty", day: "numeric", month: "long" }).format(d);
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
    if (e.action === "сайт опубликован") out.push({ at: e.created_at, num: n, mark: v?.live ? "now" : "old", title: name, sub: v ? `${summary(v)}, ${fmtSize(v.size)}${by(v.source) && `, ${by(v.source)}`}` : "Эта версия уже не хранится", action: v && !v.live && html`<form method="post" action="${base}/rollback" data-confirm="Вернуть сайт к версии ${n}? Неопубликованные изменения пропадут."><input type="hidden" name="number" value="${n}"><button class="btn line">Вернуть</button></form>` });
    else if (e.action === "возврат к версии") out.push({ at: e.created_at, mark: "info", title: `Сайт возвращён к версии ${n}` });
    else out.push({ at: e.created_at, mark: "info", title: (EVENTS[e.action] ?? ((d: string) => `${e.action} ${d}`))(e.detail) });
  }
  for (const f of failed) out.push({ at: f.at, mark: "fail", title: "Публикация не удалась", sub: f.text.replace(/^[^:]*: /, "") });
  return out.sort((a, b) => b.at.getTime() - a.at.getTime());
};

export const projectPage = (o: { p: Project; logs: LogLine[]; logFilter: LogFilter; logRange: LogRange; load: Health; failed: { at: Date; text: string }[]; stats: Visits; files: { path: string; size: number }[]; versions: Deploy[]; domains: { id: string; domain: string; token: string; verified_at: Date | null }[]; services: Service[]; env: { key: string; updated_at: Date }[]; edit: boolean; pending: number; events: { action: string; detail: string; created_at: Date }[]; active: boolean; memory: { used: number; total: number }; tab: string; stamp: string }) => {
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
<h2>Публикации и события</h2><div class="scroll"><table class="grid feed"><thead><tr><th>Событие</th><th>Статус</th><th>Версия</th><th>Время</th><th><span class="sr">Действие</span></th></tr></thead><tbody>${feed(p, versions, o.events, o.failed).map((e) => html`<tr class="${e.mark}"><td><b>${e.title}</b>${e.sub && html`<small>${e.sub}</small>`}</td><td>${e.mark === "now" ? html`<span class="live">На сайте</span>` : e.mark === "old" ? html`<span class="tag">Заменена</span>` : e.mark === "fail" ? html`<span class="tag bad">Ошибка</span>` : html`<span class="tag">Событие</span>`}</td><td>${e.num && html`<code>v${e.num}</code>`}</td><td><time datetime="${e.at.toISOString()}">${fmtWhen(e.at)}</time></td><td>${e.action}</td></tr>`)}</tbody></table></div>
<p><small>Вернуть можно любую из последних ${config.keepVersions} версий.</small></p>`,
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
    domain: () => config.sitesPathMode ? html`<p>Адрес вида myshop.kz вместо нашего. Купите домен у регистратора, например PS.kz, и отправьте заявку на тариф, мы поможем подключить.</p><div class="callout"><p><b>Входит в тарифы «Бизнес» и «Про».</b></p><a class="btn" href="/plan">Выбрать тариф</a></div>` : html`<p>Сначала купите домен у регистратора, например PS.kz, затем добавьте его здесь.</p>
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
  if (tab) return html`${tab !== "logs" && liveMark(o.stamp)}${blocked}${tab !== "env" && html`<h1>${SECTION.get(tab)}</h1>`}${body[tab]!()}`;
  const now = versions.find((x) => x.live), l = o.load;
  return html`${liveMark(o.stamp)}${blocked}<div class="title"><div><h1>${p.title} ${state}</h1>${p.active_version_id && html`<p class="addr"><a href="${url}" target="_blank" rel="noopener">${domain ?? config.siteLabel(p.slug)}</a><button type="button" class="ico" data-copy="${url}" data-quiet aria-label="Скопировать ссылку" title="Скопировать ссылку">${line(COPY)}</button></p>`}</div>
<div class="row">${p.active_version_id && html`<a class="btn line" href="${url}" target="_blank" rel="noopener">Открыть</a>`}<a class="btn" href="${askClaude(`Открой мой проект ${p.slug} на ${B} и измени: `)}" target="_blank" rel="noopener">Изменить в Claude</a></div></div>
${facts([["Версия", now ? html`<code>v${now.number}</code>` : "нет"], ["Обновлён", now ? fmtWhen(now.created_at) : "не публиковался"], ["Тип", ["Static", ...new Set(services.map((x) => (x.runtime ? RUNTIME[x.runtime] : TYPES[x.type].title)))].slice(p.active_version_id || !services.length ? 0 : 1).join(", ")], config.serverInKz ? ["Регион", config.region] : ["Размер", now ? fmtSize(now.size) : "0 Б"], ["Запросы, 24 ч", String(l.hits)], ["Ошибки, 24 ч", l.errors ? html`<span class="bad">${l.errors}</span>` : "0"], ["Ответ, среднее", l.ms === null ? "нет данных" : `${l.ms} мс`], ["Посетители сегодня", String(o.stats.days.at(-1)?.people ?? 0)]])}
${body[""]!()}`;
};

const KIND: Record<Change["kind"], [string, string]> = { added: ["+", "добавлен"], changed: ["~", "изменён"], removed: ["-", "удалён"] };
export const deployPage = (p: Project, d: Deploy & { changes: Change[] }, logs: LogLine[]) => html`<div class="title"><div><h1>${d.note || `Версия ${d.number}`} ${d.live ? html`<span class="live">На сайте</span>` : html`<span class="tag">Заменена</span>`}</h1><p> Опубликовано ${fmtWhen(d.created_at)}${by(d.source) && ` ${by(d.source)}`}</p></div>
<div class="row">${d.live ? html`<a class="btn" href="${config.sitesUrl(p.slug)}" target="_blank" rel="noopener">Открыть сайт</a>` : rollbackForm(p.slug, d.number, "")}</div></div>
${facts([["Версия", html`<code>v${d.number}</code>`], ["Файлов", String(d.files)], ["Размер", fmtSize(d.size)], ["Источник", d.source === "claude" ? "Claude" : "Панель"]])}
${logs.length > 0 && html`<section class="block"><h2>Логи публикации</h2><div class="term box"><ol>${logLines(logs)}</ol></div></section>`}
<section class="block"><h2>Что изменилось</h2><p>${d.has_prev ? "По сравнению с предыдущей версией." : "Это самая ранняя из сохранённых версий, поэтому показаны все её файлы."}</p>
${d.changes.length ? html`<pre class="log diff">${d.changes.map((c) => html`<span class="${c.kind}">${KIND[c.kind][0]} ${c.path}  <i>${KIND[c.kind][1]}</i>\n</span>`)}</pre>${d.changes.length === 300 && html`<p><small>Показаны первые 300 файлов.</small></p>`}` : html`<p>Файлы не менялись: сайт опубликован ещё раз в том же виде.</p>`}</section>`;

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
  const row = (href: string, ic: V, name: string, type: string, st: V, run: string, at: Date | null) => html`<tr><td><a class="name" href="${href}">${ic}<span><b>${name}</b><small>${type}</small></span></a></td><td>${st}</td><td>${run}</td>${config.serverInKz && html`<td>${config.region}</td>`}<td>${at ? fmtWhen(at) : ""}</td></tr>`;
  const open = config.appsEnabled && m.total > 0;
  return html`<div class="scroll"><table class="grid"><thead><tr><th>Сервис</th><th>Статус</th><th>Среда</th>${config.serverInKz && html`<th>Регион</th>`}<th>Обновлён</th></tr></thead><tbody>
${row(`/projects/${p.slug}`, icon("static"), p.slug, "Сайт", d ? (p.paused ? html`<span class="tag">Закрыт вами</span>` : live) : html`<span class="tag">Не опубликован</span>`, "HTML, CSS, JavaScript", d?.created_at ?? null)}
${services.map((x) => row(`/projects/${p.slug}/services/${x.name}`, icon(x.type), x.name, PLAIN[x.type][0], statusTag(x.status), runtimeOf(x), x.created_at))}</tbody></table></div>
<section class="block"><h2>Что ещё можно добавить в проект</h2>${open ? html`<p>Память: занято ${m.used} из ${m.total} МБ. Проще всего попросить Claude: «Добавь в проект базу данных и приём заказов».</p>`
    : html`<div class="callout"><p><b>Входит в тариф «Про».</b> Сервер, база данных, боты и задачи по расписанию в одном проекте.</p><a class="btn" href="/plan">Выбрать тариф</a></div>`}
<ul class="kinds">${(Object.keys(PLAIN) as ServiceType[]).map((t) => html`<li>${icon(t)}<div><b>${PLAIN[t][0]}</b> <small>${TYPES[t].title}</small><p>${PLAIN[t][1]}</p></div><span class="tag ${open ? "go" : ""}">${open ? "Доступно" : "Тариф «Про»"}</span></li>`)}</ul>
${open && html`<details><summary>Добавить сервис вручную</summary><form method="post" action="/projects/${p.slug}/services" class="stack" data-service><label>Тип<select name="type">${(Object.keys(TYPES) as ServiceType[]).map((t) => html`<option value="${t}">${TYPES[t].title}: ${TYPES[t].hint} (${TYPES[t].mb} МБ)</option>`)}</select></label>
${field("Имя", "name", html`required pattern="[a-z][a-z0-9\\-]{0,18}[a-z0-9]" placeholder="api" autocapitalize="none"`)}
<div data-for="web private worker cron"><label>Среда<select name="runtime"><option value="node">Node.js 22</option><option value="python">Python 3.13</option></select></label>${field("Команда запуска", "start", html`placeholder="node server.js" autocapitalize="none"`)}</div>
<div data-for="cron">${field("Расписание", "schedule", html`placeholder="0 9 * * *"`, "Минута, час, день, месяц, день недели. Время Астаны")}</div><button class="btn">Создать сервис</button></form></details>`}</section>`;
};

/** Құпия мәндер бетке жазылмайды: көз белгісі басылғанда ғана сұралады. */
const envTab = (p: Project, services: Service[], env: { key: string; updated_at: Date }[], edit: boolean, allowed: boolean) => {
  const base = `/projects/${p.slug}`, open = config.appsEnabled && (allowed || env.length > 0);
  if (!open) return html`<h1>Переменные</h1><p>Здесь хранятся ключи и пароли для серверного кода: токен Telegram-бота, ключ оплаты, доступ к почте. Код читает их сам, посетители сайта их не видят.</p>
<div class="callout"><p><b>Входит в тариф «Про».</b> Переменные нужны серверному коду и ботам.</p><a class="btn" href="/plan">Выбрать тариф</a></div>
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
${facts([["Статус", statusTag(s.status)], ["Тип", `${PLAIN[s.type][0]} (${TYPES[s.type].title})`], ["Среда", runtimeOf(s)], ["Память", `${TYPES[s.type].mb} МБ`], ...(config.serverInKz ? [["Регион", config.region] as [string, V]] : []), ["Обновлён", fmtWhen(d.builds[0]?.created_at ?? s.created_at)]])}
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
${(!config.appsEnabled || config.sitesPathMode) && html`<p class="note warn"><b>Сервер ещё не подключён.</b> Клиенты уже могут отправлять заявки, но ${config.appsEnabled ? "" : "серверный код, базы, боты"}${!config.appsEnabled && config.sitesPathMode ? " и " : ""}${config.sitesPathMode ? "свои домены" : ""} пока не заработают. Не принимайте за них оплату до переноса на свой сервер.</p>`}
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
<h2>Где</h2><p>Данные хранятся на сервере: ${config.region}.</p>
<h2>Зачем</h2><p>Чтобы оказывать услугу, учитывать оплату, помогать вам и защищать сервис. Мы не продаём данные и не передаём их для рекламы.</p>
<h2>Claude</h2><p>Если вы подключите Claude, файлы проектов будут передаваться в чат вашего аккаунта Claude. Содержание чатов мы не видим и пароль от Claude не спрашиваем.</p>
<h2>Удаление</h2><p>Удалить все данные можно на странице аккаунта. Из резервных копий они исчезнут в течение 14 дней.</p></article>`;
