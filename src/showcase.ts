import { config } from "./config.js";
import { claudeMark, html } from "./views.js";

const B = config.brand;
/** Бірінші рет келген адамға: не жасауға болады және ол үшін чатқа не жазу керек. Техникалық сөз жоқ.
 *  Суреттері қарапайым сызба: ішіндегі жазуы оқылмаса да, мағынасы көрініп тұрады. */
const T = (x: number, y: number, w: number, c = "d") => html`<rect class="${c}" x="${x}" y="${y}" width="${w}" height="7" rx="3.5"/>`;
const win = () => html`<rect class="p" x="34" y="24" width="212" height="160" rx="9"/><path class="l" d="M34 42h212"/><g class="d"><circle cx="46" cy="33" r="2.6"/><circle cx="55" cy="33" r="2.6"/><circle cx="64" cy="33" r="2.6"/></g>`;
const TEE = "M9 2L1 7l3 7 4-2v16h16V12l4 2 3-7-8-5c-2 4-12 4-14 0z", CUP = "M2 4h18v9a7 7 0 01-7 7H9a7 7 0 01-7-7zM20 7h3a4 4 0 010 8h-3";
const ideas = (): [string, string, ReturnType<typeof html>][] => [
  ["Сайт компании", "Сделай сайт для моей мастерской", html`${win()}<rect class="k" x="50" y="58" width="92" height="11" rx="5"/>${T(50, 78, 74)}${T(50, 91, 60)}<rect class="g" x="50" y="112" width="58" height="22" rx="4"/><rect class="s" x="156" y="54" width="76" height="86" rx="5"/><path class="o" d="M174 118V90l20-15 20 15v28zM187 118v-16h14v16"/>`],
  ["Магазин", "Сделай магазин одежды, заказы в WhatsApp", html`${win()}${[50, 111, 172].map((x, n) => html`<rect class="s" x="${x}" y="54" width="54" height="50" rx="5"/><path class="${n === 1 ? "g" : "k"}" transform="translate(${x + 11} 64)" d="${TEE}"/>${T(x, 111, 32)}`)}<rect class="k" x="50" y="126" width="176" height="24" rx="4"/><rect class="w" x="112" y="135" width="52" height="6" rx="3"/>`],
  ["Меню кафе", "Сделай меню для моей кофейни", html`<rect class="p" x="84" y="16" width="112" height="180" rx="15"/><rect class="k" x="100" y="34" width="50" height="10" rx="5"/>${[56, 90, 124].map((y, n) => html`<rect class="s" x="100" y="${y}" width="26" height="26" rx="5"/><path class="o" transform="translate(104.5 ${y + 5.5}) scale(.7)" d="${CUP}"/>${T(134, y + 5, [28, 22, 26][n]!, "k")}${T(134, y + 17, 18)}<rect class="g" x="170" y="${y + 8}" width="13" height="7" rx="3.5"/>`)}`],
  ["Приглашение", "Сделай приглашение на свадьбу", html`<rect class="p" x="84" y="16" width="112" height="180" rx="15"/><g class="o"><circle cx="131" cy="62" r="14"/><circle cx="149" cy="62" r="14"/></g><rect class="k" x="112" y="92" width="56" height="10" rx="5"/>${T(120, 110, 40)}<rect class="g" x="108" y="130" width="64" height="22" rx="4"/>`],
  ["Онлайн-запись", "Сделай запись к мастеру", html`${win()}<rect class="k" x="50" y="54" width="70" height="10" rx="5"/>${[0, 1, 2].map((r) => [0, 1, 2, 3, 4].map((c) => html`<rect class="${r === 1 && c === 2 ? "g" : (r * 5 + c) % 4 === 1 ? "d" : "s"}" x="${50 + c * 37}" y="${74 + r * 26}" width="31" height="20" rx="4"/>`))}<path class="y" d="M133 110l5 5 9-10"/>`],
  ["Бот в Telegram", "Сделай бота, который отвечает клиентам", html`<rect class="p" x="84" y="16" width="112" height="180" rx="15"/><rect class="s" x="98" y="34" width="62" height="24" rx="8"/>${T(107, 43, 42)}<rect class="k" x="122" y="66" width="60" height="24" rx="8"/><rect class="w" x="131" y="75" width="40" height="6" rx="3"/><rect class="s" x="98" y="98" width="74" height="36" rx="8"/>${T(107, 107, 54)}${T(107, 119, 36)}<rect class="g" x="138" y="142" width="44" height="22" rx="8"/><path class="y" d="M153 153l5 5 9-10"/>`],
];
const projects = () => html`<section id="examples" class="wrap band"><div class="intro"><h2>Что можно сделать</h2><p>Напишите Claude обычными словами, что вам нужно. Например, так:</p></div>
<ul class="ideas">${ideas().map(([name, say, art]) => html`<li><svg viewBox="0 0 280 170" aria-hidden="true">${art}</svg><h3>${name}</h3><p>«${say}»</p></li>`)}</ul>
<p class="ideas-end"><a class="btn big" href="/signup">Начать бесплатно</a><small>Для онлайн-записи и бота нужен тариф «Про», для остального подойдёт любой.</small></p></section>`;

/** Өзгерту де сол чатта: адам жазады, Claude жасайды. Код пен лог көрсетілмейді. */
const TALK: [string, string][] = [["Сделай кнопку зелёной", "Готово, сайт обновлён"], ["Страница с ценами не открывается", "Нашёл ошибку и исправил"], ["Верни как было раньше", "Вернул прошлую версию"]];
const change = () => html`<section id="change" class="wrap band talk"><div><h2>Хотите изменить сайт? Просто напишите</h2><p>Отвечает и исправляет Claude. Сайт обновляется сам, ссылка остаётся прежней.</p></div>
<ol>${TALK.map(([me, ai]) => html`<li class="me">${me}</li><li class="ai">${claudeMark(22)}<span>${ai}</span></li>`)}</ol></section>`;

const SELF = (): [string, string, string][] => [
  ["Даёт адрес сайту", `Например, ${config.siteLabel("moy-magazin")}. Ссылку можно сразу отправить людям.`, "M10 14a4 4 0 005.7 0l3-3A4 4 0 0013 5.3l-1 1M14 10a4 4 0 00-5.7 0l-3 3A4 4 0 0011 18.7l1-1"],
  ["Держит сайт включённым", "Он открывается днём и ночью, даже если ваш компьютер выключен.", "M12 3v8M7.5 5.8a8 8 0 109 0"],
  ["Защищает соединение", "Браузер не напугает посетителя надписью «Не защищено».", "M7 11V8a5 5 0 0110 0v3M5 11h14v9H5z"],
  ["Хранит прошлые версии", `Последние ${config.keepVersions}. Не понравилось новое, вернитесь одной кнопкой.`, "M9 14l-5-5 5-5M4 9h10a6 6 0 010 12h-3"],
];
const self = () => html`<section id="self" class="wrap band"><h2>Остальное ${B} делает сам</h2>
<ul class="self">${SELF().map(([t, d, path]) => html`<li><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg><div><h3>${t}</h3><p>${d}</p></div></li>`)}</ul></section>`;

const access = () => html`<section id="access" class="wrap band"><div class="safe"><h2>Главный здесь вы, а не Claude</h2>
<ul><li><b>Claude не может удалить проект</b><span>Это делаете только вы.</span></li><li><b>Claude не видит ваши пароли</b><span>Они хранятся в зашифрованном виде.</span></li><li><b>Claude можно отключить в любой момент</b><span>Одной кнопкой. Сайт продолжит работать.</span></li></ul></div></section>`;

export const showcase = () => html`${projects()}${change()}${self()}${access()}`;
