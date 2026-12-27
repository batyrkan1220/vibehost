import { config } from "./config.js";
import { isUp, product, type ProductId } from "./products.js";
import { plural } from "./util.js";
import { html, icon } from "./views.js";

const B = config.brand;
/** Идеялар: қосылу бетіндегі дайын тапсырма осыдан шығады. ask – адамнан не сұрау керек, server – сервер мен база керек. */
export interface Idea { name: string; say: string; ask: string; more?: string; server?: boolean }
const KEY = (what: string) => `${what} я добавлю сам в панели, в разделе «Переменные», в чат его не проси.`;
export const IDEAS = new Map<string, Idea>([
  ["site", { name: "Сайт", say: "Сделай сайт", ask: "о чём он, для кого, какие нужны разделы и контакты" }],
  ["app", { name: "Мобильное приложение", say: "Сделай мобильное приложение", ask: "что оно должно делать и какие нужны экраны", more: "Оно должно открываться по ссылке на телефоне и хранить записи на самом устройстве." }],
  ["shop", { name: "Интернет-магазин", say: "Сделай интернет-магазин с заказами в WhatsApp", ask: "название, товары и цены, номер WhatsApp" }],
  ["crm", { name: "CRM-система", say: "Сделай CRM-систему", ask: "какие данные вести и кто будет пользоваться", more: "Вход по паролю.", server: true }],
  ["bot", { name: "Telegram-бот", say: "Сделай Telegram-бота", ask: "что он должен делать и куда присылать заявки", more: KEY("Токен бота"), server: true }],
  ["ai", { name: "ИИ-сервис", say: "Сделай ИИ-сервис", ask: "какую задачу он решает и для кого", more: KEY("Ключ ИИ"), server: true }],
]);
export const low = (i: Idea) => (/^(CRM|Telegram|ИИ)/.test(i.name) ? i.name : i.name[0]!.toLowerCase() + i.name.slice(1));
/** Claude-қа дайын мәтін: жетпегенін ойлап таппай, алдымен сұрайды. */
export const task = (i: Idea) => `${i.say}. ${i.more ? `${i.more} ` : ""}Опубликуй на ${B}. Сначала спроси у меня то, чего не хватает: ${i.ask}. Ничего не придумывай.`;
/** Серверлік идеялар: сервисте қосулы болса «Про», әйтпесе «Скоро». */
export const soon = (i: Idea) => !!i.server && !config.appsEnabled;

/** Платформа панелі: кабинеттегі нақты бөліктер (күй, нұсқалар, логтар) дәл сол түрінде. Сандары мысал ретінде. */
const VERSIONS: [string, string, string, boolean][] = [["Новая коллекция на главной", "v7", "2 мин назад", true], ["Добавлена страница доставки", "v6", "вчера", false], ["Первая версия сайта", "v5", "3 дня назад", false]];
const LOG: [string, string, string, string?][] = [["14:02:11", "INFO", "Начинаем публикацию"], ["14:02:11", "INFO", "Файлы проверены"], ["14:02:12", "INFO", "Версия 7: 12 файлов, 84 КБ"], ["14:02:12", "OK", "Версия 7 опубликована"], ["14:02:40", "200", "GET /", "12 мс"], ["14:02:41", "200", "GET /css/style.css", "4 мс"], ["14:03:05", "200", "GET /dostavka.html", "9 мс"]];
const control = () => html`<section id="panel" class="wrap band tint joined"><div class="link" aria-hidden="true"><i></i><b></b><b></b></div><p class="node"><span class="live mono">${config.siteLabel("store")}</span></p><div class="intro"><h2>Каждый деплой под&nbsp;вашим&nbsp;контролем</h2><p>Статус, версии, логи и скорость ответа в одной панели. <span class="nw">Что-то</span> пошло не так? Вернитесь к прошлой версии одной кнопкой.</p></div>
<figure class="pan"><figcaption class="sr">Панель проекта: статус, версии с откатом и логи</figcaption><div aria-hidden="true">
<div class="pan-top"><div><b>Store</b><span class="live mono">Live · 200 OK</span></div><code>${config.siteLabel("store")}</code></div>
<dl class="facts">${[["Версия", "v7"], ["Ответ, среднее", "12 мс"], ["Ошибки, 24 ч", "0"], ["HTTPS", "Включён"]].map(([k, x]) => html`<div><dt>${k}</dt><dd>${x}</dd></div>`)}</dl>
<div class="pan-in"><div><h3>Версии</h3><ul>${VERSIONS.map(([t, n, at, on]) => html`<li><div><b>${t}</b><small><code>${n}</code>${at}</small></div>${on ? html`<span class="live">На сайте</span>` : html`<span class="pan-back">Откатить</span>`}</li>`)}</ul></div>
<div><h3>Логи</h3><div class="term box"><ol>${LOG.map(([t, k, x, ms]) => html`<li class="${k === "OK" ? "ok" : ""}"><time>${t}</time><i>${k}</i><span>${x}</span>${ms && html`<small>${ms}</small>`}</li>`)}</ol></div></div></div></div></figure><p class="go-free"><a class="btn big" href="/signup?next=%2Fconnect">Начать бесплатно <span aria-hidden="true">→</span></a><small>${plural(config.trialDays, "день", "дня", "дней")} бесплатно, карта не нужна</small></p></section>`;

/** Жоба картасы: тоғыз бөлік және олардың байланысы. Соңғы өріс – сызықтар: r оңға, d төмен. Реті бағанмен. */
const PARTS: [string, ProductId, string][] = [
  ["Storefront", "static", "r"], ["Orders", "workflow", "r d"], ["ETL", "cron", ""],
  ["API", "web", "r d"], ["Database", "postgres", "d"], ["Records", "private", ""],
  ["Agents", "worker", "d"], ["Code runner", "sandbox", "d"], ["Cache", "keyvalue", ""],
];
const map = () => html`<section id="map" class="wrap band"><div class="intro"><h2>Весь проект на одной платформе</h2><p>${config.appsEnabled ? "Сайт, сервер, база данных и фоновые задачи связаны между собой и управляются из одной панели." : "Статические сайты работают уже сейчас. Серверы, базы данных и фоновые задачи подключим следующими."}</p></div>
<div class="map"><ul>${PARTS.map(([name, id, lines]) => { const p = product(id), up = isUp(id); return html`<li class="${up ? "up" : "next"} ${lines}"><i>${icon(id)}</i><div><b><a href="/products/${p.slug}">${name}</a></b><small>${p.en}</small></div>${up ? html`<span class="live">Live</span>` : html`<em>Скоро</em>`}</li>`; })}</ul></div><p class="map-end"><a href="/products">Что умеет каждый сервис</a>${config.appsEnabled && html`<a href="/status">Результаты проверки сервисов</a>`}</p></section>`;

/** Техникалық деректер: әзірлеуші мен инвестор сұрайтын нақты сандар. */
const specs = () => { const row = (t: string, l: [string, string][]) => html`<div><h3>${t}</h3><dl>${l.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl></div>`; return html`<section id="specs" class="wrap band"><div class="intro"><h2>Что под капотом</h2><p>Стандартные технологии: код и данные можно в любой момент забрать с собой.</p></div>
<div class="specs">${row("Код", [["Node.js", "22"], ["Python", "3.13"], ["Сборка", "сама, без Dockerfile"], ["GitHub", "публикация при push"]])}${row("Данные", [["PostgreSQL", "16"], ["Key Value", "Valkey 8, протокол Redis"], ["Копии базы", "каждую ночь, 7 дней"], ["Переменные", "шифрование AES-256"]])}${row("Сеть", [["HTTPS", "включается сам"], ["WebSocket", "поддерживается"], ["Проекты", "изолированы друг от друга"], ["Свой домен", "подключается в панели"]])}${row("Работа", [["Обновление", "без остановки сервиса"], ["Откат", `последние ${config.keepVersions} версий сайта`], ["Логи", "7 дней"], ["Проверка", "все сервисы каждую ночь"]])}</div><p class="map-end"><a href="/docs">Открыть документацию</a><a href="/security">Как устроена безопасность</a></p></section>`; };

const access = () => { const tick = html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7"/></svg>`; return html`<section id="access" class="wrap band"><div class="safe"><h2>Главный здесь вы, а не Claude</h2>
<ul><li>${tick}<b>Claude не может удалить проект</b><span>Это делаете только вы.</span></li><li>${tick}<b>Claude не видит ваши пароли</b><span>Они хранятся в зашифрованном виде.</span></li><li>${tick}<b>Claude можно отключить в любой момент</b><span>Одной кнопкой. Сайт продолжит работать.</span></li></ul></div></section>`; };

export const showcase = () => html`${control()}${map()}${access()}${specs()}`;
