import { config } from "./config.js";
import { plural } from "./util.js";
import { claudeMark, html, icon } from "./views.js";

const B = config.brand;
/** Бірінші рет келген адамға: не жасауға болады және ол үшін чатқа не жазу керек. Техникалық сөз жоқ.
 *  Суреттері қарапайым сызба: ішіндегі жазуы оқылмаса да, мағынасы көрініп тұрады. */
const T = (x: number, y: number, w: number, c = "d") => html`<rect class="${c}" x="${x}" y="${y}" width="${w}" height="7" rx="3.5"/>`;
const TEE = "M9 2L1 7l3 7 4-2v16h16V12l4 2 3-7-8-5c-2 4-12 4-14 0z";
/** Идеялар: карточка да, қосылу бетіндегі дайын тапсырма да осыдан шығады. ask – адамнан не сұрау керек, server – сервер мен база керек. */
export interface Idea { name: string; text: string; say: string; ask: string; more?: string; time?: string; server?: boolean }
const KEY = (what: string) => `${what} я добавлю сам в панели, в разделе «Переменные», в чат его не проси.`;
export const IDEAS = new Map<string, Idea>([
  ["site", { name: "Сайт", text: "Лендинг для бизнеса, услуг или события", time: "~3 мин", say: "Сделай сайт", ask: "о чём он, для кого, какие нужны разделы и контакты" }],
  ["app", { name: "Мобильное приложение", text: "Открывается на телефоне по ссылке без установки", time: "~5 мин", say: "Сделай мобильное приложение", ask: "что оно должно делать и какие нужны экраны", more: "Оно должно открываться по ссылке на телефоне и хранить записи на самом устройстве." }],
  ["shop", { name: "Интернет-магазин", text: "Каталог, корзина и приём заказов в WhatsApp", time: "~5 мин", say: "Сделай интернет-магазин с заказами в WhatsApp", ask: "название, товары и цены, номер WhatsApp" }],
  ["crm", { name: "CRM-система", text: "Клиенты, заявки, воронка и аналитика продаж", say: "Сделай CRM-систему", ask: "какие данные вести и кто будет пользоваться", more: "Вход по паролю.", server: true }],
  ["bot", { name: "Telegram-бот", text: "Отвечает клиентам и принимает заказы 24/7", say: "Сделай Telegram-бота", ask: "что он должен делать и куда присылать заявки", more: KEY("Токен бота"), server: true }],
  ["ai", { name: "ИИ-сервис", text: "Пишет тексты, консультирует и автоматизирует рутину", say: "Сделай ИИ-сервис", ask: "какую задачу он решает и для кого", more: KEY("Ключ ИИ"), server: true }],
]);
export const low = (i: Idea) => (/^(CRM|Telegram|ИИ)/.test(i.name) ? i.name : i.name[0]!.toLowerCase() + i.name.slice(1));
/** Claude-қа дайын мәтін: жетпегенін ойлап таппай, алдымен сұрайды. */
export const task = (i: Idea) => `${i.say}. ${i.more ? `${i.more} ` : ""}Опубликуй на ${B}. Сначала спроси у меня то, чего не хватает: ${i.ask}. Ничего не придумывай.`;
/** Серверлік идеялар: сервисте қосулы болса «Про», әйтпесе «Скоро». */
export const soon = (i: Idea) => !!i.server && !config.appsEnabled;

const HOOD = "M9 4c1-5 11-5 12 0l6 4 3 17-5 1-2-9v12H7V17l-2 9-5-1L3 8z", PANTS = "M7 2h14l3 27h-7l-3-17-3 17H4z";
/** Әр сурет өз пішімінде: экран, телефон, тауарлар, чат, жүгірткі, сұрау өрісі. */
const pictures = (): [string, ReturnType<typeof html>][] => [
  ["site", html`<rect class="p" x="22" y="22" width="236" height="190" rx="9"/><path class="l" d="M22 42h236"/><g class="d"><circle cx="35" cy="32" r="3"/><circle cx="45" cy="32" r="3"/><circle cx="55" cy="32" r="3"/></g><circle class="g beat" cx="214" cy="32" r="3.5"/><text class="m" x="222" y="36">Live</text><rect class="k" x="38" y="60" width="94" height="13" rx="5"/><rect class="k" x="38" y="79" width="68" height="13" rx="5"/>${T(38, 103, 88)}${T(38, 116, 70)}<rect class="g" x="38" y="136" width="66" height="24" rx="5"/><rect class="s" x="148" y="58" width="94" height="104" rx="6"/><circle class="z" cx="218" cy="82" r="10"/><path class="k" d="M148 140l28-34 22 25 14-15 30 32v8a6 6 0 01-6 6h-82a6 6 0 01-6-6z"/>`],
  ["app", html`<rect class="k" x="84" y="14" width="112" height="230" rx="21"/><rect class="p" x="90" y="20" width="100" height="224" rx="15"/><rect class="k" x="124" y="24" width="32" height="8" rx="4"/><circle class="ring" cx="140" cy="68" r="22"/><path class="arc" d="M140 46a22 22 0 11-20.9 15.2"/><text class="c" x="140" y="74">5/7</text>
${[104, 126, 148].map((y, n) => html`<rect class="${n < 2 ? "g" : "s"}" x="101" y="${y}" width="15" height="15" rx="4.5"/>${n < 2 && html`<path class="y" d="M104.8 ${y + 7.8}l2.8 2.8 4.8-5.3"/>`}${T(124, y + 4, [44, 34, 50][n]!, n < 2 ? "d" : "k")}`)}`],
  ["shop", html`<g transform="translate(0 11)">${([["k", TEE, 15, 32, 1.35], ["z", HOOD, 102, 31, 1.2], ["k", PANTS, 190, 32, 1.25]] as const).map(([c, d, x, y, z], n) => html`<rect class="p" x="${14 + n * 86}" y="20" width="80" height="130" rx="8"/><path class="${c}" transform="translate(${x + 18} ${y}) scale(${z})" d="${d}"/>${T(23 + n * 86, 86, [42, 34, 40][n]!)}<rect class="k" x="${23 + n * 86}" y="100" width="${[34, 40, 30][n]}" height="9" rx="4.5"/><rect class="${n === 1 ? "g" : "k"}" x="${23 + n * 86}" y="120" width="62" height="19" rx="4"/>${n === 1 ? html`<path class="y" d="M${23 + n * 86 + 25.5} 129.5l4 4 7-8"/>` : html`<path class="y" d="M${23 + n * 86 + 31} 125v9M${23 + n * 86 + 26.5} 129.5h9"/>`}`)}</g>`],
  ["crm", html`<rect class="p" x="22" y="22" width="236" height="190" rx="9"/><path class="k" d="M31 22h21v180H22V31a9 9 0 019-9z"/><g class="w"><circle cx="37" cy="40" r="5"/></g><g class="u"><rect x="31" y="58" width="12" height="4" rx="2"/><rect x="31" y="72" width="12" height="4" rx="2"/><rect x="31" y="86" width="12" height="4" rx="2"/></g>
<rect class="s" x="64" y="34" width="86" height="42" rx="5"/><rect class="s" x="158" y="34" width="88" height="42" rx="5"/>${T(73, 42, 30)}${T(167, 42, 38)}<text x="73" y="68">128</text><text x="167" y="68">1,2 млн</text>
${[30, 42, 36, 54, 48, 66].map((h, n) => html`<rect class="${n === 5 ? "g" : "k"}" x="${68 + n * 30}" y="${154 - h}" width="19" height="${h}" rx="3"/>`)}<path class="l" d="M64 154h182"/>`],
  ["bot", html`<g transform="translate(2 6)"><path class="k" d="M150 20h92a14 14 0 0114 14v10a14 14 0 01-14 14h-92a14 14 0 01-14-14V34a14 14 0 0114-14z"/><text class="i" x="150" y="45">2 капучино</text>
<circle class="g" cx="38" cy="96" r="17"/><rect class="w" x="28" y="89" width="20" height="14" rx="4"/><path class="y" d="M38 89v-5"/><g class="k"><circle cx="34" cy="96" r="2"/><circle cx="42" cy="96" r="2"/></g>
<rect class="p" x="63" y="70" width="142" height="52" rx="14"/><text x="77" y="92">Принял заказ</text><text class="m" x="77" y="111">Заберите в 14:30</text>
<rect class="p" x="63" y="131" width="66" height="28" rx="8"/><rect class="p" x="137" y="131" width="68" height="28" rx="8"/><text class="n" x="96" y="150">Меню</text><text class="n" x="171" y="150">Оплатить</text></g>`],
  ["ai", html`<rect class="p" x="28" y="22" width="224" height="38" rx="19"/><path class="g" d="M50 30c1.5 7 4 9.5 11 11-7 1.5-9.5 4-11 11-1.5-7-4-9.5-11-11 7-1.5 9.5-4 11-11z"/><text x="70" y="46">Белая футболка</text><circle class="k" cx="233" cy="41" r="13"/><path class="y" d="M233 47V35M228 40l5-5 5 5"/>
<rect class="p" x="28" y="74" width="224" height="140" rx="10"/><rect class="k" x="44" y="90" width="112" height="10" rx="5"/>${T(44, 111, 190)}${T(44, 125, 176)}${T(44, 139, 122)}<rect class="g" x="171" y="138" width="3" height="10" rx="1.5"/>`],
];
const arrow = () => html`<svg class="go" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>`;
const projects = () => html`<section id="examples" class="wrap band"><div class="intro"><h2>Что можно сделать</h2><p>Выберите сценарий — Claude соберёт проект, а ${B} сразу выведет его в онлайн.</p></div>
<ul class="ideas">${pictures().map(([id, art]) => { const i = IDEAS.get(id)!, later = soon(i); return html`<li class="${later ? "later" : "ready"}"><a href="/connect?idea=${id}"><div class="i-pic"><svg viewBox="0 0 280 192" aria-hidden="true">${art}</svg></div><h3>${i.name}${i.server && html`<em>${later ? "Скоро" : "Про"}</em>`}</h3><p>${i.text}</p><div class="i-end"><span>${later ? "Скоро" : i.server ? "Тариф «Про»" : html`<code>${config.siteLabel(id)} · ${i.time}</code>`}</span>${arrow()}</div></a></li>`; })}</ul>
<div class="launch"><div><h3>Запустите первый проект за 5 минут</h3><p>${plural(config.trialDays, "день", "дня", "дней")} бесплатно, карта не нужна</p></div><a class="btn" href="/signup?next=%2Fconnect">Начать бесплатно</a></div></section>`;

/** Платформа панелі: кабинеттегі нақты бөліктер (күй, нұсқалар, логтар) дәл сол түрінде. Сандары мысал ретінде. */
const VERSIONS: [string, string, string, boolean][] = [["Новая коллекция на главной", "v7", "2 мин назад", true], ["Добавлена страница доставки", "v6", "вчера", false], ["Первая версия сайта", "v5", "3 дня назад", false]];
const LOG: [string, string, string, string?][] = [["14:02:11", "INFO", "Начинаем публикацию"], ["14:02:11", "INFO", "Файлы проверены"], ["14:02:12", "INFO", "Версия 7: 12 файлов, 84 КБ"], ["14:02:12", "OK", "Версия 7 опубликована"], ["14:02:40", "200", "GET /", "12 мс"], ["14:02:41", "200", "GET /css/style.css", "4 мс"], ["14:03:05", "200", "GET /dostavka.html", "9 мс"]];
const control = () => html`<section id="panel" class="wrap band tint"><div class="intro"><h2>Каждый деплой под&nbsp;вашим&nbsp;контролем</h2><p>Статус, версии, логи и скорость ответа в одной панели. Что-то пошло не так? Вернитесь к прошлой версии одной кнопкой.</p></div>
<figure class="pan"><figcaption class="sr">Панель проекта: статус, версии с откатом и логи</figcaption><div aria-hidden="true">
<div class="pan-top"><div><b>Магазин одежды</b><span class="live mono">Live · 200 OK</span></div><code>${config.siteLabel("odezhda")}</code></div>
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

export const showcase = () => html`${projects()}${control()}${map()}${access()}`;
