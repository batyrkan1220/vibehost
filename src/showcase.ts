import { config } from "./config.js";
import { claudeMark, html } from "./views.js";

const B = config.brand;
/** Бірінші рет келген адамға: не жасауға болады және ол үшін чатқа не жазу керек. Техникалық сөз жоқ.
 *  Суреттері қарапайым сызба: ішіндегі жазуы оқылмаса да, мағынасы көрініп тұрады. */
const T = (x: number, y: number, w: number, c = "d") => html`<rect class="${c}" x="${x}" y="${y}" width="${w}" height="7" rx="3.5"/>`;
const TEE = "M9 2L1 7l3 7 4-2v16h16V12l4 2 3-7-8-5c-2 4-12 4-14 0z";
/** Идеялар: карточка да, қосылу бетіндегі дайын тапсырма да осыдан шығады. ask – адамнан не сұрау керек, server – сервер мен база керек. */
export interface Idea { name: string; say: string; ask: string; more?: string; server?: boolean }
const KEY = (what: string) => `${what} я добавлю сам в панели, в разделе «Переменные», в чат его не проси.`;
export const IDEAS = new Map<string, Idea>([
  ["dashboard", { name: "Учёт продаж", say: "Сделай панель для заявок и выручки", ask: "какие данные вести и кто будет пользоваться", more: "Вход по паролю.", server: true }],
  ["app", { name: "Приложение", say: "Сделай трекер привычек для телефона", ask: "какие привычки и разделы нужны", more: "Оно должно открываться по ссылке на телефоне и хранить записи на самом устройстве." }],
  ["shop", { name: "Магазин", say: "Сделай магазин одежды, заказы в WhatsApp", ask: "название, товары и цены, номер WhatsApp" }],
  ["bot", { name: "Бот в Telegram", say: "Сделай бота, который принимает заказы", ask: "что продаём, цены и куда присылать заказы", more: KEY("Токен бота"), server: true }],
  ["calc", { name: "Калькулятор", say: "Сделай расчёт цены ремонта для клиентов", ask: "виды работ, цены и номер WhatsApp для заявок" }],
  ["ai", { name: "ИИ-сервис", say: "Сделай генератор описаний товаров", ask: "какие товары и в каком стиле писать", more: KEY("Ключ ИИ"), server: true }],
]);
/** Claude-қа дайын мәтін: жетпегенін ойлап таппай, алдымен сұрайды. */
export const task = (i: Idea) => `${i.say}. ${i.more ? `${i.more} ` : ""}Опубликуй на ${B}. Сначала спроси у меня то, чего не хватает: ${i.ask}. Ничего не придумывай.`;
/** Серверлік идеялар: сервисте қосулы болса «Про», әйтпесе «Скоро». */
export const soon = (i: Idea) => !!i.server && !config.appsEnabled;

const HOOD = "M9 4c1-5 11-5 12 0l6 4 3 17-5 1-2-9v12H7V17l-2 9-5-1L3 8z", PANTS = "M7 2h14l3 27h-7l-3-17-3 17H4z";
/** Әр сурет өз пішімінде: экран, телефон, тауарлар, чат, жүгірткі, сұрау өрісі. */
const pictures = (): [string, ReturnType<typeof html>][] => [
  ["dashboard", html`<rect class="p" x="22" y="22" width="236" height="170" rx="9"/><path class="k" d="M31 22h21v148H22V31a9 9 0 019-9z"/><g class="w"><circle cx="37" cy="40" r="5"/></g><g class="u"><rect x="31" y="58" width="12" height="4" rx="2"/><rect x="31" y="72" width="12" height="4" rx="2"/><rect x="31" y="86" width="12" height="4" rx="2"/></g>
<rect class="s" x="64" y="34" width="86" height="42" rx="5"/><rect class="s" x="158" y="34" width="88" height="42" rx="5"/>${T(73, 42, 30)}${T(167, 42, 38)}<text x="73" y="68">128</text><text x="167" y="68">1,2 млн</text>
${[30, 42, 36, 54, 48, 66].map((h, n) => html`<rect class="${n === 5 ? "g" : "k"}" x="${68 + n * 30}" y="${154 - h}" width="19" height="${h}" rx="3"/>`)}<path class="l" d="M64 154h182"/>`],
  ["app", html`<rect class="k" x="84" y="12" width="112" height="190" rx="21"/><rect class="p" x="90" y="18" width="100" height="184" rx="15"/><rect class="k" x="124" y="24" width="32" height="8" rx="4"/><circle class="ring" cx="140" cy="68" r="22"/><path class="arc" d="M140 46a22 22 0 11-20.9 15.2"/><text class="c" x="140" y="74">5/7</text>
${[104, 126, 148].map((y, n) => html`<rect class="${n < 2 ? "g" : "s"}" x="101" y="${y}" width="15" height="15" rx="4.5"/>${n < 2 && html`<path class="y" d="M104.8 ${y + 7.8}l2.8 2.8 4.8-5.3"/>`}${T(124, y + 4, [44, 34, 50][n]!, n < 2 ? "d" : "k")}`)}`],
  ["shop", html`${([["k", TEE, 15, 32, 1.35], ["g", HOOD, 102, 31, 1.2], ["k", PANTS, 190, 32, 1.25]] as const).map(([c, d, x, y, z], n) => html`<rect class="p" x="${14 + n * 86}" y="20" width="80" height="130" rx="8"/><path class="${c}" transform="translate(${x + 18} ${y}) scale(${z})" d="${d}"/>${T(23 + n * 86, 86, [42, 34, 40][n]!)}<rect class="k" x="${23 + n * 86}" y="100" width="${[34, 40, 30][n]}" height="9" rx="4.5"/><rect class="${n === 1 ? "g" : "k"}" x="${23 + n * 86}" y="120" width="62" height="19" rx="4"/>${n === 1 ? html`<path class="y" d="M${23 + n * 86 + 25.5} 129.5l4 4 7-8"/>` : html`<path class="y" d="M${23 + n * 86 + 31} 125v9M${23 + n * 86 + 26.5} 129.5h9"/>`}`)}`],
  ["bot", html`<path class="k" d="M150 20h92a14 14 0 0114 14v10a14 14 0 01-14 14h-92a14 14 0 01-14-14V34a14 14 0 0114-14z"/><text class="i" x="150" y="45">2 капучино</text>
<circle class="g" cx="38" cy="96" r="17"/><rect class="w" x="28" y="89" width="20" height="14" rx="4"/><path class="y" d="M38 89v-5"/><g class="k"><circle cx="34" cy="96" r="2"/><circle cx="42" cy="96" r="2"/></g>
<rect class="p" x="63" y="70" width="142" height="52" rx="14"/><text x="77" y="92">Принял заказ</text><text class="m" x="77" y="111">Заберите в 14:30</text>
<rect class="p" x="63" y="131" width="66" height="28" rx="8"/><rect class="p" x="137" y="131" width="68" height="28" rx="8"/><text class="n" x="96" y="150">Меню</text><text class="n" x="171" y="150">Оплатить</text>`],
  ["calc", html`<rect class="p" x="42" y="20" width="196" height="172" rx="10"/>${[[36, 62, 108], [70, 40, 66]].map(([y, a, b]) => html`${T(58, y!, a!)}<rect class="s" x="58" y="${y! + 15}" width="164" height="6" rx="3"/><rect class="k" x="58" y="${y! + 15}" width="${b}" height="6" rx="3"/><circle class="k" cx="${58 + b!}" cy="${y! + 18}" r="8"/><circle class="w" cx="${58 + b!}" cy="${y! + 18}" r="3"/>`)}<rect class="g" x="58" y="112" width="164" height="42" rx="6"/><text class="b" x="140" y="140">Итого 450 000</text>`],
  ["ai", html`<rect class="p" x="28" y="22" width="224" height="38" rx="19"/><path class="g" d="M50 30c1.5 7 4 9.5 11 11-7 1.5-9.5 4-11 11-1.5-7-4-9.5-11-11 7-1.5 9.5-4 11-11z"/><text x="70" y="46">Белая футболка</text><circle class="k" cx="233" cy="41" r="13"/><path class="y" d="M233 47V35M228 40l5-5 5 5"/>
<rect class="p" x="28" y="74" width="224" height="110" rx="10"/><rect class="k" x="44" y="90" width="112" height="10" rx="5"/>${T(44, 111, 190)}${T(44, 125, 176)}${T(44, 139, 122)}<rect class="g" x="171" y="138" width="3" height="10" rx="1.5"/>`],
];
const projects = () => html`<section id="examples" class="wrap band"><div class="intro"><h2>Что можно сделать</h2><p>Не только сайты. Нажмите на идею или напишите Claude свою обычными словами.</p></div>
<ul class="ideas">${pictures().map(([id, art]) => { const i = IDEAS.get(id)!; return html`<li><a href="/connect?idea=${id}"><svg viewBox="0 0 280 170" aria-hidden="true">${art}</svg><h3>${i.name}${i.server && html`<em${soon(i) ? html` class="soon"` : ""}>${soon(i) ? "Скоро" : "Про"}</em>`}</h3><p><span>${i.say}</span><svg class="go" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg></p></a></li>`; })}</ul>
<p class="ideas-end"><a class="btn big" href="/signup">Начать бесплатно</a><small>${config.appsEnabled ? "Идеи с пометкой «Про» работают на тарифе «Про», остальные на любом." : "Идеи с пометкой «Скоро» ещё готовим, остальные работают уже сейчас."} Сайт компании, меню и приглашение тоже можно.</small></p></section>`;

/** Өзгерту де сол чатта: адам жазады, Claude жасайды. Код пен лог көрсетілмейді. */
const TALK: [string, string][] = [["Сделай кнопку зелёной", "Готово, сайт обновлён"], ["Страница с ценами не открывается", "Нашёл ошибку и исправил"], ["Верни как было раньше", "Вернул прошлую версию"]];
const change = () => html`<section id="talk" class="wrap band talk"><div><h2>Хотите изменить сайт? Просто напишите</h2><p>Отвечает и исправляет Claude. Сайт обновляется сам, ссылка остаётся прежней.</p></div>
<ol>${TALK.map(([me, ai]) => html`<li class="me">${me}</li><li class="ai">${claudeMark(22)}<span>${ai}</span></li>`)}</ol></section>`;

const SELF = (): [string, string, string][] => [
  ["Даёт адрес сайту", `Например, ${config.siteLabel("moy-magazin")}. Ссылку можно сразу отправить людям.`, "M10 14a4 4 0 005.7 0l3-3A4 4 0 0013 5.3l-1 1M14 10a4 4 0 00-5.7 0l-3 3A4 4 0 0011 18.7l1-1"],
  ["Держит сайт включённым", "Он открывается днём и ночью, даже если ваш компьютер выключен.", "M12 3v8M7.5 5.8a8 8 0 109 0"],
  ["Защищает соединение", "Браузер не напугает посетителя надписью «Не защищено».", "M7 11V8a5 5 0 0110 0v3M5 11h14v9H5z"],
  ["Хранит прошлые версии", `Последние ${config.keepVersions}. Не понравилось новое, вернитесь одной кнопкой.`, "M9 14l-5-5 5-5M4 9h10a6 6 0 010 12h-3"],
];
const self = () => html`<section id="self" class="wrap band"><h2>Остальное ${B} делает сам</h2>
<ul class="self">${SELF().map(([t, d, path]) => html`<li><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg><div><h3>${t}</h3><p>${d}</p></div></li>`)}</ul></section>`;

const access = () => { const tick = html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7"/></svg>`; return html`<section id="access" class="wrap band"><div class="safe"><h2>Главный здесь вы, а не Claude</h2>
<ul><li>${tick}<b>Claude не может удалить проект</b><span>Это делаете только вы.</span></li><li>${tick}<b>Claude не видит ваши пароли</b><span>Они хранятся в зашифрованном виде.</span></li><li>${tick}<b>Claude можно отключить в любой момент</b><span>Одной кнопкой. Сайт продолжит работать.</span></li></ul></div></section>`; };

export const showcase = () => html`${projects()}${change()}${self()}${access()}`;
