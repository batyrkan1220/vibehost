import { config } from "./config.js";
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
const control = () => html`<section id="panel" class="wrap band tint joined"><div class="link" aria-hidden="true"><i></i><b></b><b></b></div><p class="node"><span class="live mono">${config.siteLabel("store")}</span></p><div class="intro"><h2>Каждый деплой под&nbsp;вашим&nbsp;контролем</h2><p>Статус, версии, логи и скорость ответа в одной панели. <span class="nw">Что-то</span> пошло не так? Вернитесь к прошлой версии одной кнопкой.</p><p class="go-free"><a class="btn big" href="/signup?next=%2Fconnect">Начать бесплатно <span aria-hidden="true">→</span></a><small>${plural(config.trialDays, "день", "дня", "дней")} бесплатно, карта не нужна</small></p></div>
<figure class="pan"><figcaption class="sr">Панель проекта: статус, версии с откатом и логи</figcaption><div aria-hidden="true">
<div class="pan-top"><div><b>Store</b><span class="live mono">Live · 200 OK</span></div><code>${config.siteLabel("store")}</code></div>
<dl class="facts">${[["Версия", "v7"], ["Ответ, среднее", "12 мс"], ["Ошибки, 24 ч", "0"], ["HTTPS", "Включён"]].map(([k, x]) => html`<div><dt>${k}</dt><dd>${x}</dd></div>`)}</dl>
<div class="pan-in"><div><h3>Версии</h3><ul>${VERSIONS.map(([t, n, at, on]) => html`<li><div><b>${t}</b><small><code>${n}</code>${at}</small></div>${on ? html`<span class="live">На сайте</span>` : html`<span class="pan-back">Откатить</span>`}</li>`)}</ul></div>
<div><h3>Логи</h3><div class="term box"><ol>${LOG.map(([t, k, x, ms]) => html`<li class="${k === "OK" ? "ok" : ""}"><time>${t}</time><i>${k}</i><span>${x}</span>${ms && html`<small>${ms}</small>`}</li>`)}</ol></div></div></div></div></figure></section>`;

/** Жоба картасы: тоғыз бөлік және олардың байланысы. Соңғы өріс – сызықтар: r оңға, d төмен. Реті бағанмен.
 *  Күйі: up – қазір жұмыс істейді, apps – серверлік бөлік (сервисте қосылғанда өзі «Live» болады), later – әлі жасалмаған. */
type Part = [name: string, kind: string, icon: ReturnType<typeof html>, state: "up" | "apps" | "later", lines: string];
const parts = (): Part[] => {
  const own = (d: string) => html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
  return [
    ["Storefront", "Static site", icon("static"), "up", "r"], ["Orders", "Workflows", own("M12 3l7.800 4.500v9L12 21l-7.800-4.500v-9zM12 8.500l3 1.750v3.500l-3 1.750-3-1.750v-3.500zM12 3v5.500M19.800 16.500L15 13.750M4.200 16.500L9 13.750"), "later", "r d"], ["ETL", "Cron job", icon("cron"), "apps", ""],
    ["API", "Web service", icon("web"), "apps", "r d"], ["Database", "Postgres", icon("postgres"), "apps", "d"], ["Records", "Private service", icon("private"), "apps", ""],
    ["Agents", "Background worker", icon("worker"), "apps", "d"], ["Code runner", "Sandboxes", own("M12 3l4 2.300v4.600l-4 2.300-4-2.300V5.300zM8 12l4 2.300v4.500L8 21l-4-2.200v-4.500zM16 12l4 2.300v4.500L16 21l-4-2.200v-4.500zM8 5.300l4 2.300 4-2.300M12 7.600v4.600M4 14.300l4 2.300 4-2.300 4 2.300 4-2.300M8 16.600V21M16 16.600V21"), "later", "d"], ["Cache", "Key Value", icon("keyvalue"), "apps", ""],
  ];
};
const map = () => { const on = config.appsEnabled; return html`<section id="map" class="wrap band"><div class="intro"><h2>Весь проект на одной платформе</h2><p>${on ? "Сайт, сервер, база данных и фоновые задачи связаны между собой и управляются из одной панели." : "Статические сайты работают уже сейчас. Серверы, базы данных и фоновые задачи подключим следующими."}</p></div>
<div class="map"><ul>${parts().map(([name, kind, ic, state, lines]) => { const up = state === "up" || (on && state === "apps"); return html`<li class="${up ? "up" : "next"} ${lines}"><i>${ic}</i><div><b>${name}</b><small>${kind}</small></div>${up ? html`<span class="live">Live</span>` : html`<em>Скоро</em>`}</li>`; })}</ul></div></section>`; };

const access = () => { const tick = html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7"/></svg>`; return html`<section id="access" class="wrap band"><div class="safe"><h2>Главный здесь вы, а не Claude</h2>
<ul><li>${tick}<b>Claude не может удалить проект</b><span>Это делаете только вы.</span></li><li>${tick}<b>Claude не видит ваши пароли</b><span>Они хранятся в зашифрованном виде.</span></li><li>${tick}<b>Claude можно отключить в любой момент</b><span>Одной кнопкой. Сайт продолжит работать.</span></li></ul></div></section>`; };

export const showcase = () => html`${control()}${map()}${access()}`;
