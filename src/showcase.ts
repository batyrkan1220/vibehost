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

const fix = () => html`<section id="fix" class="wrap band"><div class="intro"><h2>Напишите «не работает». Claude сам откроет логи</h2><p>Не нужно искать ошибку и пересказывать её. Claude читает журнал сервиса, находит строку в коде, исправляет и публикует.</p></div>
<div class="fx" id="fx"><div class="fx-chat"><h3>Чат с Claude</h3><ol>
<li data-s="1" class="me">Форма заявок перестала работать</li>
<li data-s="2" class="tool"><code>service_status</code> api</li>
<li data-s="4" class="tool"><code>read_file</code> services/api/server.js</li>
<li data-s="5" class="tool"><code>edit_file</code> services/api/server.js<pre><del>insert into orders (name, phone)</del>
<ins>insert into orders (name, tel)</ins></pre></li>
<li data-s="6" class="tool"><code>deploy_service</code> api</li>
<li data-s="9" class="said">${claudeMark(18)}<span>Исправил. Колонка в базе называется tel, а код писал в phone. Форма снова принимает заявки.</span></li></ol></div>
<div class="fx-log"><h3>Логи сервиса api <span class="fx-state" data-state>Работает</span></h3><ol>
<li data-s="0"><time>14:02:11</time><b class="e">500</b><span>POST /api/orders</span></li>
<li data-s="0"><time>14:02:11</time><b class="e">ERR</b><span>column "phone" of relation "orders" does not exist</span></li>
<li data-s="6"><time>14:03:41</time><b>INFO</b><span>Собираем версию 8</span></li>
<li data-s="7"><time>14:03:58</time><b>INFO</b><span>Версия 8 запущена, проверяем</span></li>
<li data-s="7"><time>14:04:02</time><b class="o">OK</b><span>Версия 8 опубликована</span></li>
<li data-s="8"><time>14:04:15</time><b class="o">201</b><span>POST /api/orders</span></li></ol>
<p>Пока версия 8 не запустилась, отвечает версия 7. Если запуск не удастся, версия 7 так и останется на месте.</p><button type="button" id="fx-again" hidden>Показать ещё раз</button></div></div></section>`;

const CMDS: [string, string, string][] = [
  ["apt install nginx postgresql nodejs", "Сервер уже собран", "Node.js 22, Python 3.13 и Postgres 16 стоят и ждут код."],
  ["certbot --nginx -d zayavki.kz", "https включается вместе с адресом", "Сертификат выпускается и продлевается без вашего участия."],
  ["git pull && npm ci && pm2 restart api", "Claude вызывает deploy_service", "Если новая версия не запустится, отвечать продолжит прежняя."],
  ["crontab -e", "Расписание словами", "«Каждое утро в девять» Claude сам переведёт в строку расписания."],
  ["pg_dump app > backup.sql", "Копия базы раз в сутки", "Делается сама, лежит отдельно от базы."],
  ["tail -f /var/log/nginx/error.log", "Логи в панели", "Фильтры по ошибкам, посещениям и публикациям, поиск, скачивание файлом."],
  ["export PAY_KEY=••••••••", "Ключ вводите вы, в панели", "Он хранится зашифрованным и попадает в код при запуске."],
];
const cmds = () => html`<section id="cmds" class="wrap band"><div class="intro"><h2>Эти команды вам больше не понадобятся</h2><p>Обычно, чтобы проект заработал на своём сервере, их выполняют вручную. Вот что происходит вместо каждой.</p></div>
<dl class="cmds">${CMDS.map(([c, t, d]) => html`<div><dt><code>${c}</code></dt><dd><b>${t}</b><span>${d}</span></dd></div>`)}</dl></section>`;

const CAN: [string, string][] = [
  ["create_project", "создаёт проект и адрес"], ["write_files", "записывает файлы"], ["edit_file", "меняет один фрагмент в файле"], ["read_file", "читает файл перед правкой"],
  ["list_files", "видит список файлов"], ["delete_files", "убирает файлы из рабочей копии"], ["deploy", "публикует новую версию сайта"], ["rollback", "возвращает прошлую версию"],
  ["list_projects", "показывает ваши проекты"], ["create_service", "добавляет сервер, базу, расписание"], ["update_service", "меняет запуск и расписание"], ["deploy_service", "собирает и запускает код"], ["service_status", "читает состояние и логи"],
];
const access = () => html`<section id="access" class="wrap band"><div class="intro"><h2>Что именно разрешено Claude</h2><p>Он работает с ${B} только через эти ${CAN.length} команд. Других дверей у него нет.</p></div>
<div class="acc"><ul class="can">${CAN.map(([c, d]) => html`<li><code>${c}</code><span>${d}</span></li>`)}</ul>
<div class="cannot"><h3>Чего он не может</h3><ul><li><b>Удалить проект или базу</b><span>Такой команды нет. Это делаете только вы, в панели.</span></li><li><b>Увидеть пароли и ключи</b><span>Ему доступны только имена, например PAY_KEY.</span></li><li><b>Открыть чужие проекты</b><span>Доступ выдан одному аккаунту, вашему.</span></li><li><b>Работать после отключения</b><span>Нажмите «Отключить» в панели, и доступ закроется. Сайты продолжат работать.</span></li></ul></div></div></section>`;

export const showcase = () => html`${projects()}${fix()}${cmds()}${access()}`;
