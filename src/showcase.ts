import { config } from "./config.js";
import type { ServiceType } from "./services.js";
import { claudeMark, html, icon } from "./views.js";

const B = config.brand;
/** Жобаның бөліктері: кім кімге сұраныс жібереді. */
type Part = [ServiceType | "static", string, string, string];
const DB: Part = ["postgres", "db", "Postgres 16", "хранит записи, копия каждый день"];

const crm = () => html`<div class="ap-head"><b>Заявки</b><span>Новых: <b data-new>2</b></span></div>
<table class="ap-table"><tbody>${([["Айгерим", "+7 701 ••• 12 45", "Консультация", 0], ["Тимур", "+7 747 ••• 80 02", "Расчёт сметы", 0], ["Данияр", "+7 705 ••• 33 19", "Замер", 1], ["Ольга", "+7 777 ••• 64 70", "Договор", 2]] as const).map(([n, t, w, s]) => html`<tr><td><b>${n}</b><small>${t}</small></td><td>${w}</td><td><button type="button" class="stt" data-st="${s}">${["Новая", "В работе", "Готово"][s]}</button></td></tr>`)}</tbody></table>
<p class="ap-tip">Нажмите на статус, он сменится</p>`;
const TAKEN = new Set(["0-1", "1-0", "1-3", "2-2", "3-1", "3-2", "4-0"]);
const booking = () => html`<div class="ap-head"><b>Выберите время</b><span>30 минут</span></div>
<div class="slots">${["Пн", "Вт", "Ср", "Чт", "Пт"].map((d, x) => html`<div><b>${d}</b>${["10:00", "11:30", "14:00", "16:30"].map((t, y) => html`<button type="button" data-slot="${d}, ${t}"${TAKEN.has(`${x}-${y}`) ? " disabled" : ""}>${t}</button>`)}</div>`)}</div>
<p class="ap-tip" data-picked role="status">Свободное время можно нажать</p>`;
const report = () => html`<div class="ap-head"><b>Заявки за неделю</b><span>обновлено в 09:00</span></div>
<ol class="bars">${([["Пн", 31, 3], ["Вт", 44, 4], ["Ср", 38, 4], ["Чт", 57, 6], ["Пт", 63, 6], ["Сб", 72, 7], ["Вс", 48, 5]] as const).map(([d, n, h]) => html`<li class="h${h}"><b>${n}</b><i></i><span>${d}</span></li>`)}</ol><p class="ap-tip">Всего 353, больше всего в субботу</p>`;
const siteUi = () => html`<div class="ap-nav" aria-hidden="true"><b>Стена</b><span>Каталог</span><span>Замер</span><span>Контакты</span></div><div class="ap-head"><b>Сколько нужно обоев</b><span>рулон 0,53 × 10 м</span></div>
<div class="calc">${([["Длина комнаты", "l", 2, 10, 5], ["Ширина", "w", 2, 10, 4], ["Высота стен", "h", 2.4, 3.4, 2.7]] as const).map(([t, k, a, b, v]) => html`<label><span>${t}</span><output data-o="${k}">${String(v).replace(".", ",")} м</output><input type="range" data-k="${k}" min="${a}" max="${b}" step="0.1" value="${v}"></label>`)}<p><b data-rolls>12</b><span>рулонов без запаса на рисунок</span></p></div>`;
const quiz = () => html`<div class="ap-head"><b>Тест по информатике</b><span>вопрос 3 из 10</span></div>
<div class="quiz"><p>Какая команда покажет файлы в папке?</p>${([["cd", ""], ["ls", "1"], ["pwd", ""]] as const).map(([t, ok]) => html`<button type="button" data-ok="${ok}">${t}</button>`)}<p class="ap-tip" role="status" data-said>Выберите ответ</p></div>`;

/** Дүкендегі зат: аты, түрі, сызбасы. */
const GOODS: [string, string, string, string][] = [
  ["Кресло", "Мебель", "дуб, серый", "M14 30V14a6 6 0 016-6h8a6 6 0 016 6v16M9 22h30v10H9zM13 32v8M35 32v8"], ["Лампа", "Свет", "латунь", "M16 8h16l5 14H11zM24 22v16M16 40h16"], ["Стол", "Мебель", "ясень", "M6 16h36M11 16l-3 24M37 16l3 24M14 28h20"],
  ["Торшер", "Свет", "чёрный", "M17 6h14l4 11H13zM24 17v24M17 42h14"], ["Полка", "Мебель", "сосна", "M8 8v32M40 8v32M8 14h32M8 25h32M8 36h32"], ["Подвес", "Свет", "стекло", "M24 4v14M12 32a12 12 0 0124 0zM20 36h8"]];
const shop = () => html`<div class="ap-head"><b>Каталог</b><span>В корзине: <b data-cart>0</b></span></div>
<div class="chips-s">${["Всё", "Мебель", "Свет"].map((c, n) => html`<button type="button" data-cat="${c}" aria-pressed="${n ? "false" : "true"}">${c}</button>`)}</div>
<ul class="goods">${GOODS.map(([n, c, d, path]) => html`<li data-c="${c}"><svg viewBox="0 0 48 48" aria-hidden="true"><path d="${path}"/></svg><div><b>${n}</b><small>${d}</small></div><button type="button" data-add aria-label="В корзину: ${n}">+</button></li>`)}</ul>`;
const mini = () => html`<div class="tg-top"><b>Кофейня</b><small>мини-приложение</small></div>
<ul class="tg-list">${([["Капучино", "300 мл"], ["Латте", "400 мл"], ["Раф", "300 мл"], ["Круассан", "с миндалём"]] as const).map(([n, d], i) => html`<li><div><b>${n}</b><small>${d}</small></div><div class="qty"><button type="button" data-q="-1" aria-label="Убрать: ${n}">−</button><output>${i ? 0 : 1}</output><button type="button" data-q="1" aria-label="Добавить: ${n}">+</button></div></li>`)}</ul><button type="button" class="tg-main" data-order>Заказать: 1</button>`;
/** Сұрақ, агенттің жасаған әрекеті, жауабы. */
const SAY: [string, string, string][] = [["Где мой заказ?", "Ищет заказ в базе", "Заказ 218 собран. Курьер приедет сегодня до 18:00."], ["Запишите на замер", "Проверяет свободное время", "Записал вас на четверг, 14:00. Мастер позвонит за час."], ["Верните деньги", "Зовёт менеджера", "Такие вопросы решает человек. Я передал ему ваш заказ и переписку."]];
const bot = () => html`<div class="tg-top"><b>Помощник магазина</b><small>ИИ-агент</small></div><ol class="tg-chat" data-chat aria-live="polite"><li>Здравствуйте! Что подсказать?</li></ol><div class="tg-keys">${SAY.map(([q, act, a]) => html`<button type="button" data-act="${act}" data-say="${a}">${q}</button>`)}</div>`;

const site = (what: string): Part => ["static", "site", "HTML, CSS, JS", what];
const PROJECTS: { id: string; name: string; slug: string; text: string; ui: () => ReturnType<typeof html>; parts: Part[]; pro: boolean; phone?: boolean; also: string }[] = [
  { id: "site", name: "Сайт", slug: "stena", ui: siteUi, pro: false, text: "Сайт компании с калькулятором. Посетитель двигает ползунки и сразу видит результат.", also: "лендинг, визитка, портфолио, меню кафе, приглашение",
    parts: [site("весь расчёт идёт в браузере посетителя")] },
  { id: "shop", name: "Магазин", slug: "mebel", ui: shop, pro: false, text: "Покупатель собирает корзину, а заказ приходит вам в WhatsApp готовым текстом.", also: "каталог, оптовый прайс, доставка еды, предзаказ",
    parts: [site("каталог, корзина и отправка в WhatsApp")] },
  { id: "crm", name: "CRM", slug: "crm", ui: crm, pro: true, text: "Клиент заполняет форму на сайте, менеджер видит заявку в списке и меняет её статус.", also: "клиенты и сделки, склад, задачи команды, договоры",
    parts: [site("форма для клиента и список для менеджера"), ["web", "api", "Node.js 22", "принимает заявку, проверяет вход"], DB] },
  { id: "mini", name: "Telegram Mini App", slug: "coffee", ui: mini, pro: true, phone: true, text: "Приложение открывается прямо в Telegram. Клиент заказывает и не вводит имя: его уже знает Telegram.", also: "запись на услугу, бонусная карта, розыгрыш, тест",
    parts: [site("экран, который открывается в Telegram"), ["web", "api", "Node.js 22", "проверяет, кто открыл приложение"], DB, ["worker", "bot", "Node.js 22", "сообщает, что заказ готов"]] },
  { id: "agent", name: "ИИ-агент", slug: "", ui: bot, pro: true, phone: true, text: "Агент сам отвечает клиентам: смотрит в базу, записывает на услугу и зовёт человека, если вопрос не его.", also: "разбор заявок, ответы по документам, помощник отдела, проверка текстов",
    parts: [["worker", "agent", "Python 3.13", "обращается к Claude API по вашему ключу"], DB, ["web", "api", "Python 3.13", "принимает сообщения с сайта и из Telegram"]] },
  { id: "book", name: "Онлайн-запись", slug: "zapis", ui: booking, pro: true, text: "Клиент сам выбирает свободное время. Занятое сразу закрывается для остальных.", also: "салон, врач, репетитор, аренда зала, столик",
    parts: [site("календарь со свободным временем"), ["web", "api", "Node.js 22", "не даёт занять одно время дважды"], DB, ["cron", "clean", "раз в сутки", "ночью убирает прошедшие дни"]] },
  { id: "quiz", name: "Обучение", slug: "test", ui: quiz, pro: true, text: "Ученик отвечает со своего телефона, учитель видит результаты всего класса.", also: "курс с уроками, домашние задания, пробный экзамен",
    parts: [site("вопросы и проверка ответа"), ["web", "api", "Node.js 22", "записывает результат ученика"], DB] },
  { id: "report", name: "Дашборд", slug: "otchet", ui: report, pro: true, text: "Каждое утро программа считает данные за неделю и обновляет страницу с графиком.", also: "продажи, расходы, показатели отдела, посещаемость",
    parts: [["cron", "count", "Python 3.13", "запускается каждый день в 09:00"], DB, ["web", "api", "Python 3.13", "отдаёт готовые цифры"], site("рисует график")] },
];

const projects = () => html`<section id="examples" class="wrap band"><div class="intro"><h2>Проекты, которые можно собрать и запустить</h2><p>Выберите категорию. Это примеры, но они живые: нажимайте прямо здесь. Рядом видно, из чего проект состоит на сервере.</p></div>
<div class="pj" id="pj"><div class="pj-tabs" role="tablist" aria-label="Категории проектов">${PROJECTS.map((p, n) => html`<button type="button" role="tab" id="t-${p.id}" aria-controls="p-${p.id}" aria-selected="${n ? "false" : "true"}"${n ? html` tabindex="-1"` : ""}>${p.name}</button>`)}</div>
${PROJECTS.map((p, n) => html`<div class="pj-body" role="tabpanel" id="p-${p.id}" aria-labelledby="t-${p.id}"${n ? " hidden" : ""}><div class="pj-app"><div class="win${p.phone ? " phone" : ""}">${!p.phone && html`<div class="win-bar"><i></i><i></i><i></i><code>${config.siteLabel(p.slug)}</code></div>`}<div class="ap">${p.ui()}</div></div></div>
<div class="pj-parts"><p>${p.text}</p><ol>${p.parts.map(([t, name, env, does]) => html`<li>${icon(t === "static" ? "web" : t)}<div><b>${name}</b><code>${env}</code><span>${does}</span></div></li>`)}</ol><dl><div><dt>Также</dt><dd>${p.also}</dd></div><div><dt>Тариф</dt><dd>${p.pro ? "«Про»" : "любой"}</dd></div></dl></div></div>`)}</div></section>`;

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
  ["list_files", "видит список файлов и фото"], ["delete_files", "убирает файлы из рабочей копии"], ["deploy", "публикует новую версию сайта"], ["rollback", "возвращает прошлую версию"],
  ["list_projects", "показывает ваши проекты"], ["create_service", "добавляет сервер, базу, расписание"], ["update_service", "меняет запуск и расписание"], ["deploy_service", "собирает и запускает код"], ["service_status", "читает состояние и логи"],
];
const access = () => html`<section id="access" class="wrap band"><div class="intro"><h2>Что именно разрешено Claude</h2><p>Он работает с ${B} только через эти ${CAN.length} команд. Других дверей у него нет.</p></div>
<div class="acc"><ul class="can">${CAN.map(([c, d]) => html`<li><code>${c}</code><span>${d}</span></li>`)}</ul>
<div class="cannot"><h3>Чего он не может</h3><ul><li><b>Удалить проект или базу</b><span>Такой команды нет. Это делаете только вы, в панели.</span></li><li><b>Увидеть пароли и ключи</b><span>Ему доступны только имена, например PAY_KEY.</span></li><li><b>Открыть чужие проекты</b><span>Доступ выдан одному аккаунту, вашему.</span></li><li><b>Работать после отключения</b><span>Нажмите «Отключить» в панели, и доступ закроется. Сайты продолжат работать.</span></li></ul></div></div></section>`;

export const showcase = () => html`${projects()}${fix()}${cmds()}${access()}`;
