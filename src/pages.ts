/** Ашық ақпарат беттері: өнімдер, құжаттама, қауіпсіздік, платформа күйі. */
import { config } from "./config.js";
import { isUp, product, PRODUCTS, type Product } from "./products.js";
import { CHECKS, type SelfTest, type TestLog } from "./selftest.js";
import { API_URL, holdMb, MAX_SECONDS, TYPES, type ServiceType } from "./services.js";
import { fmtDate, fmtDateTime, plural } from "./util.js";
import { type PlanId, PAID, PLANS, trafficText } from "./plans.js";
import { needsServer, type Prompt, promptText, PROMPTS, SPHERES } from "./prompts.js";
import { fmtSize } from "./util.js";
import { askClaude, html, icon } from "./views.js";

const B = config.brand, MBS = 1048576;
type H = ReturnType<typeof html>;
const badge = (up: boolean) => (up ? html`<span class="live">Live</span>` : html`<span class="tag">Скоро</span>`);
const code = (file: string, text: string) => html`<figure class="src"><figcaption><code>${file}</code><button type="button" data-copy="${text}">Копировать</button></figcaption><pre tabindex="0"><code>${text}</code></pre></figure>`;
const say = (text: string) => html`<div class="say"><p>${text}</p><button type="button" class="btn line" data-copy="${text}">Копировать</button></div>`;
const cta = (title: string, text: string) => html`<section class="p-end"><div><h2>${title}</h2><p>${text}</p></div><a class="btn big inv" href="/signup?next=%2Fconnect">Начать бесплатно</a></section>`;
const table = (rows: [string, string][]) => html`<dl class="p-facts">${rows.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>`;

export const productsPage = () => html`<div class="info"><header class="p-top"><h1>Сервисы ${B}</h1><p class="lead">Из этих частей собирается проект: от одной страницы до магазина с базой, ботом и фоновой обработкой. Их создаёт Claude, а управляете вы из панели.</p></header>
<ul class="p-grid">${PRODUCTS.map((p) => html`<li><a href="/products/${p.slug}"><span class="p-ic">${icon(p.id)}</span>${badge(isUp(p.id))}<b>${p.name}</b><small>${p.en}</small><p>${p.lead}</p></a></li>`)}</ul>
${cta("Попробуйте на своём проекте", "Начните с сайта, остальное добавите, когда понадобится.")}</div>`;

export const productPage = (p: Product) => html`<div class="info"><nav class="crumbs" aria-label="Путь"><a href="/products">Сервисы</a><span>${p.name}</span></nav>
<header class="p-hero"><div><p class="p-kind"><span class="p-ic">${icon(p.id)}</span>${p.en} ${badge(isUp(p.id))}</p><h1>${p.title}</h1><p class="lead">${p.lead}</p><p class="row"><a class="btn big" href="/signup?next=%2Fconnect">Начать бесплатно</a><a class="btn big line" href="/docs#${p.slug}">Документация</a></p>${!isUp(p.id) ? html`<p><small>Сервис готов и проходит последнюю проверку на сервере. Статические сайты работают уже сейчас.</small></p>` : p.id !== "static" && html`<p><small>Входит в платные тарифы.</small></p>`}</div>
${p.code ? code(p.file!, p.code) : html`<div class="p-ask"><h2>Напишите в чате Claude</h2>${say(p.ask)}</div>`}</header>
<section><h2>Для чего подходит</h2><ul class="p-uses">${p.uses.map((x) => html`<li>${x}</li>`)}</ul></section>
<section><h2>Как это работает</h2><ol class="p-how">${p.how.map(([t, d]) => html`<li><b>${t}</b><p>${d}</p></li>`)}</ol></section>
<section class="p-two"><div><h2>Характеристики</h2>${table(p.facts)}</div><div>${p.code && html`<h2>Напишите в чате Claude</h2>${say(p.ask)}`}<h2>На что обратить внимание</h2><p>${p.not}</p></div></section>
<section><h2>Хорошо сочетается</h2><ul class="p-next">${p.next.map((id) => { const x = product(id); return html`<li><a href="/products/${x.slug}"><span class="p-ic">${icon(id)}</span><span><b>${x.name}</b><small>${x.short}</small></span></a></li>`; })}</ul></section>
${cta("Попробуйте на своём проекте", `${plural(config.trialDays, "день", "дня", "дней")} бесплатно, карта не нужна.`)}</div>`;

/* ---------- Құжаттама ---------- */
const FLOW_API = `const headers = {
  "content-type": "application/json",
  authorization: "Bearer " + process.env.TAPCLOUD_TOKEN,
};
const api = process.env.TAPCLOUD_API;

// Запустить процесс
const { run } = await (await fetch(api + "/v1/workflows/orders/runs", {
  method: "POST", headers, body: JSON.stringify({ order: 15 }),
})).json();

// Узнать состояние
const state = await (await fetch(api + "/v1/workflows/orders/runs/" + run, { headers })).json();
// { run: 1, status: "ok", output: {...}, steps: [{ name: "check", status: "ok", attempts: 1 }] }`;
const STEP = `// check.js: один шаг процесса
const input = JSON.parse(process.env.WORKFLOW_INPUT); // вход всего процесса
const prev = JSON.parse(process.env.STEP_INPUT);      // результат прошлого шага

if (!input.order) {
  console.error("Нет номера заказа");
  process.exit(1); // ошибка: шаг повторится
}
// Последняя строка вывода в JSON становится результатом шага
console.log(JSON.stringify({ order: input.order, checked: true }));`;
const TREE = `index.html              главная страница сайта
css/style.css
images/logo.webp
services/
  api/                  Web service
    package.json
    server.js
  bot/                  Background worker
    requirements.txt
    bot.py
  orders/               Workflow
    workflow.json
    check.js`;
const DOC: [string, string, () => H][] = [
  ["start", "Быстрый старт", () => html`<ol><li><a href="/signup">Создайте аккаунт</a>, карта не нужна.</li><li>В кабинете откройте «Подключить Claude» и пройдите короткие шаги. Это делается один раз.</li><li>Напишите в чате Claude, что нужно создать.</li></ol>${say(`Сделай сайт моей кофейни и опубликуй на ${B}. Чего не хватает, сначала спроси у меня.`)}<p>Через несколько секунд после публикации Claude пришлёт ссылку вида <code>${config.siteLabel("my-cafe")}</code>.</p>`],
  ["project", "Из чего состоит проект", () => html`<p>Проект хранит файлы сайта и код сервисов. Код каждого сервиса лежит в своей папке <code>services/имя/</code> и наружу как файлы не отдаётся.</p>${code("проект", TREE)}<p>Если в проекте есть и сайт, и Web service, на адресе сайта путь <code>/api/</code> ведёт в сервис. Настраивать CORS не нужно.</p>`],
  ["deploy", "Публикация и откат", () => html`<p>Сайт публикуется целиком: посетители видят либо старую версию, либо новую. Хранятся последние ${config.keepVersions} версий, вернуться к любой можно в разделе «Версии».</p><p>Сервисы собираются отдельно. Для Node.js выполняются <code>npm ci</code> и <code>npm run build</code>, если такой скрипт есть. Для Python устанавливается <code>requirements.txt</code>. Сборка занимает до 8 минут и до 800 МБ. Новая версия включается, только когда она ответила, иначе продолжает работать прежняя.</p>`],
  ["env", "Переменные", () => html`<p>Токены и ключи вводите в проекте, раздел «Переменные». Они хранятся зашифрованными, Claude видит только имена. После изменения сервисы перезапускаются сами.</p><p>Эти переменные ${B} добавляет сам:</p>${table([["PORT", "порт, который слушает Web service"], ["DATABASE_URL", "адрес Postgres"], ["REDIS_URL", "адрес Key Value"], ["APP_SECRET", "постоянный секрет для подписи сессий"], ["PUBLIC_URL", "адрес проекта"], ["TAPCLOUD_API", "адрес внутреннего API"], ["TAPCLOUD_TOKEN", "ключ внутреннего API"]])}`],
  ...PRODUCTS.map((p): [string, string, () => H] => [p.slug, p.name, () => html`<p>${p.lead}</p>${p.code && code(p.file!, p.code)}${p.id === "workflow" && html`<p>Шаг получает данные через переменные и возвращает результат последней строкой вывода:</p>${code("services/orders/check.js", STEP)}<p>Запустить процесс можно и из кода проекта:</p>${code("services/api/server.js", FLOW_API)}<p>Между повторами проходит 2, 4, 8, 16 и 32 секунды. Одновременно выполняется один запуск процесса, остальные ждут в очереди, до 100.</p>`}${p.id === "sandbox" && html`<p>В ответе приходят поля <code>ok</code>, <code>exit_code</code>, <code>timed_out</code>, <code>stdout</code>, <code>stderr</code> и <code>ms</code>. Входные данные передавайте в поле <code>stdin</code>.</p>`}${table(p.facts)}<p>${p.not} <a href="/products/${p.slug}">Подробнее о сервисе</a></p>`]),
  ["api", "Внутренний API", () => html`<p>Код проекта обращается к ${B} по адресу <code>${API_URL}</code>. Он открыт только внутри проекта, ключ лежит в <code>TAPCLOUD_TOKEN</code>. Не передавайте ключ в браузер.</p>${table([["POST /v1/workflows/имя/runs", "запустить процесс, тело запроса станет входом"], ["GET /v1/workflows/имя/runs/номер", "состояние процесса и шагов"], ["POST /v1/sandboxes/имя/run", "выполнить код: code, stdin, timeout"]])}<p>Ограничение: 300 запросов в минуту на проект. При ошибке приходит поле <code>error</code> с объяснением.</p>`],
  ["limits", "Лимиты", () => html`<div class="scroll"><table class="grid"><thead><tr><th>Сервис</th><th>Память сервиса</th><th>Учитывается в тарифе</th></tr></thead><tbody>${(Object.keys(TYPES) as ServiceType[]).map((t) => html`<tr><td>${TYPES[t].title}</td><td>до ${TYPES[t].mb} МБ</td><td>${holdMb(t)} МБ</td></tr>`)}</tbody></table></div><p>Процессор: до половины ядра на сервис. Файл до ${config.maxFileBytes / MBS} МБ, проект до ${config.maxProjectBytes / MBS} МБ. Логи хранятся 7 дней. Исходящая почта через порт 25 закрыта, используйте почтовый API.</p>`],
];
export const docsPage = () => html`<div class="docs"><nav class="docs-nav" aria-label="Разделы документации"><details open><summary>Разделы</summary><ul>${DOC.map(([id, t]) => html`<li><a href="#${id}">${t}</a></li>`)}</ul></details></nav>
<article class="docs-body"><h1>Документация</h1><p class="lead">Как устроен проект на ${B}, что умеют сервисы и какие у них ограничения. Знать всё это не обязательно: Claude уже знает правила и настроит сам.</p>
${DOC.map(([id, t, body]) => { const p = PRODUCTS.find((x) => x.slug === id); return html`<section id="${id}"><h2>${t}${p && html` <small>${p.en}</small>${!isUp(p.id) && badge(false)}`}</h2>${body()}</section>`; })}</article></div>`;

/* ---------- Қауіпсіздік ---------- */
export const securityPage = () => html`<div class="info"><header class="p-top"><h1>Безопасность</h1><p class="lead">Как ${B} отделяет проекты друг от друга, хранит ключи и ограничивает доступ Claude.</p></header>
<div class="sec">${([
  ["Проекты изолированы", ["У каждого проекта своя закрытая сеть: соседний проект не может обратиться к вашей базе или сервису.", "Код работает без прав администратора, с диском только для чтения и с ограничением памяти и процессора.", "Песочницы дополнительно отключены от интернета и от данных проекта."]],
  ["Ключи зашифрованы", ["Переменные проекта хранятся в базе в зашифрованном виде, AES-256-GCM.", "Claude видит имена переменных, но не значения.", "От пароля аккаунта хранится только хеш."]],
  ["Соединение защищено", ["Каждый сайт и каждый домен получает сертификат HTTPS автоматически.", "Базы данных и кэш из интернета недоступны."]],
  ["Доступ Claude ограничен", ["Claude может создавать проекты, менять файлы и публиковать.", "Claude не может удалить проект, увидеть пароли и оплату, сменить домен.", "Отключить доступ можно одной кнопкой, сайты продолжат работать."]],
  ["Есть копии", [`Последние ${config.keepVersions} версий сайта доступны для отката.`, "Базы клиентов копируются каждую ночь и хранятся 7 дней.", "Удалённую базу можно восстановить в течение 7 дней."]],
  ["Данные под вашим контролем", [`Сервер: ${config.region}.`, "Проект можно скачать архивом, базу одной копией.", "При удалении аккаунта удаляются все проекты."]],
] as [string, string[]][]).map(([t, l]) => html`<section><h2>${t}</h2><ul>${l.map((x) => html`<li>${x}</li>`)}</ul></section>`)}</div>
<p>Нашли мошеннический сайт на ${B}? <a href="/report">Сообщите нам</a>, мы его закроем. Как мы обращаемся с личными данными, описано на странице <a href="/privacy">«Конфиденциальность»</a>.</p></div>`;

/* ---------- Статус ---------- */
const state = (id: (typeof CHECKS)[number], t: SelfTest | null): [string, string] => {
  if (!isUp(id)) return ["tag", "Скоро"];
  const c = t?.checks[id];
  return !c ? ["tag", "Ждёт проверки"] : c.ok ? ["live", "Работает"] : ["tag bad", "Сбой"];
};
export const statusPage = (t: SelfTest | null, log: TestLog[]) => {
  const on = CHECKS.filter(isUp), bad = on.filter((id) => t?.checks[id] && !t.checks[id]!.ok), wait = on.filter((id) => !t?.checks[id]);
  return html`<div class="info"><header class="p-top"><h1>${bad.length ? "Есть сбой в работе" : wait.length ? "Идёт проверка" : "Все сервисы работают"}</h1><p class="lead">${t?.finished ? html`Последняя проверка: <time datetime="${t.finished}">${fmtDateTime(new Date(t.finished))}</time>.` : "Первая проверка скоро закончится."} ${B} сам создаёт проверочный проект, запускает в нём каждый сервис и смотрит, что он действительно отвечает.</p></header>
<ul class="st">${CHECKS.map((id) => { const p = product(id), [cls, text] = state(id, t), c = t?.checks[id]; return html`<li><span class="p-ic">${icon(id)}</span><div><b><a href="/products/${p.slug}">${p.name}</a></b><small>${p.en}</small></div>${c?.ok && isUp(id) && html`<small class="ms">${c.ms < 1000 ? `${c.ms} мс` : `${(c.ms / 1000).toFixed(1).replace(".", ",")} с`}</small>`}<span class="${cls}">${text}</span></li>`; })}</ul>
<p><small>Время показывает, за сколько проверка получила правильный ответ. Для веб-сервиса сюда входит полная сборка и запуск.</small></p>
${log.length > 0 && html`<section><h2>История проверок</h2><ul class="st-log">${[...log].reverse().map((x) => html`<li><time datetime="${x.at}">${fmtDateTime(new Date(x.at))}</time><span class="${x.ok === x.total ? "live" : "tag bad"}">${x.ok} из ${x.total}</span></li>`)}</ul></section>`}</div>`;
};
export const lastCheck = (t: SelfTest | null) => (t?.finished ? fmtDate(new Date(t.finished)) : "");

/* ---------- Ресурстар: дайын промпттар ---------- */
const kind = (p: Prompt) => (needsServer(p) ? html`<span class="pr-kind">Платный тариф</span>` : html`<span class="pr-kind">Любой тариф</span>`);
const STEPS = () => html`<ol class="p-how"><li><b>Подключите Claude</b><p>Один раз, в <a href="/signup?next=%2Fconnect">личном кабинете ${B}</a>.</p></li><li><b>Скопируйте промпт</b><p>И вставьте его в новый чат Claude.</p></li><li><b>Ответьте на вопросы</b><p>Claude спросит о вашем деле, сделает проект и пришлёт ссылку.</p></li></ol>`;
export const promptsPage = () => html`<div class="info"><header class="p-top"><h1>Готовые промпты для проектов</h1><p class="lead">${plural(PROMPTS.length, "задача", "задачи", "задач")} для Claude из ${SPHERES.length} сфер. Скопируйте подходящую, вставьте в чат и ответьте на вопросы: Claude сделает проект под ваше дело и опубликует на ${B}.</p></header>
<div class="pr-bar" id="prompts" hidden><div class="find">${html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.500 4a6.500 6.500 0 100 13 6.500 6.500 0 000-13zM15.500 15.500L20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`}<label class="sr" for="pr-find">Найти промпт</label><input id="pr-find" type="search" placeholder="Например, запись, магазин, бот" autocomplete="off"></div><div class="pr-chips" role="group" aria-label="Сфера"><button type="button" data-sphere="" aria-pressed="true">Все</button>${SPHERES.map((x) => html`<button type="button" data-sphere="${x.id}" aria-pressed="false">${x.name}</button>`)}</div></div>
${SPHERES.map((x) => html`<section class="pr-group" id="${x.id}"><h2>${x.name}</h2><ul class="pr-list">${PROMPTS.filter((p) => p.sphere === x.id).map((p) => html`<li data-text="${`${p.name} ${p.result} ${p.make} ${x.name}`.toLowerCase()}"><h3><a href="/prompts/${p.slug}">${p.name}</a></h3><p>${p.result}</p><div>${kind(p)}<button type="button" class="btn line" data-copy="${promptText(p)}" aria-label="Скопировать промпт: ${p.name}">Скопировать</button></div></li>`)}</ul></section>`)}
<p id="pr-none" hidden>Такого промпта пока нет. Опишите задачу своими словами: о том, как это сделать, рассказано в статье <a href="/guide/vibecoding">«Что такое вайбкодинг»</a>.</p>
<section><h2>Как пользоваться</h2>${STEPS()}</section></div>`;
export const promptPage = (p: Prompt) => { const x = SPHERES.find((s) => s.id === p.sphere)!, text = promptText(p), near = [...PROMPTS.filter((o) => o.sphere === p.sphere && o !== p), ...PROMPTS.filter((o) => o.sphere !== p.sphere && needsServer(o) === needsServer(p))].slice(0, 3); return html`<div class="info"><nav class="crumbs" aria-label="Путь"><a href="/prompts">Промпты</a><a href="/prompts#${x.id}">${x.name}</a><span>${p.name}</span></nav>
<header class="p-top"><h1>${p.name}</h1><p class="lead">${p.result}</p></header>
<div class="pr-page"><figure class="src pr-text"><figcaption><span>Промпт для Claude</span><button type="button" data-copy="${text}">Копировать</button></figcaption><pre tabindex="0">${text}</pre></figure>
<aside><button type="button" class="btn big" data-copy="${text}">Скопировать промпт</button><a class="btn big line" href="${askClaude(text)}" target="_blank" rel="noopener">Открыть в Claude</a><h2>Подготовьте</h2><p>${p.ask[0]!.toUpperCase() + p.ask.slice(1)}. Чего не знаете, Claude предложит сам.</p><h2>Что понадобится</h2>${needsServer(p) ? html`<ul class="pr-needs">${p.needs.map((id) => { const o = product(id); return html`<li><a href="/products/${o.slug}">${icon(id)}${o.name}</a></li>`; })}</ul><p>Эти сервисы входят в <a href="/tariffs">платные тарифы</a>.</p>` : html`<p>Обычный сайт, подойдёт <a href="/tariffs">любой тариф</a> и пробный период.</p>`}</aside></div>
<section><h2>Как пользоваться</h2>${STEPS()}</section>
<section><h2>Похожие промпты</h2><ul class="pr-list">${near.map((o) => html`<li><h3><a href="/prompts/${o.slug}">${o.name}</a></h3><p>${o.result}</p></li>`)}</ul></section></div>`; };

/* ---------- Тарифтер: ашық бет, бағасыз ---------- */
export const tariffsPage = (signedIn: boolean, free: number) => { const ids: PlanId[] = ["trial", ...PAID], yes = html`<span class="t-yes">Есть</span>`, no = html`<span class="t-no">Нет</span>`;
  const rows: [string, (id: PlanId) => unknown][] = [["Сайтов", (i) => PLANS[i].projects], ["Место для файлов", (i) => fmtSize(PLANS[i].diskMb * MBS)], ["Трафик в месяц", (i) => trafficText(PLANS[i].trafficGb)], ["Публикация через Claude", () => yes], ["HTTPS и готовый адрес", () => yes], [`Откат, ${config.keepVersions} версий`, () => yes], ["Статистика и логи", () => yes], ["Свой домен", (i) => (PLANS[i].domain ? yes : no)], ["Память для сервисов", (i) => (PLANS[i].computeMb ? fmtSize(PLANS[i].computeMb * MBS) : no)], ["Серверы, базы данных, боты", (i) => (PLANS[i].computeMb ? yes : no)]];
  const go = signedIn ? "/plan" : "/signup?next=%2Fplan";
  return html`<div class="info"><header class="p-top"><h1>Тарифы</h1><p class="lead">Первые ${plural(config.trialDays, "день", "дня", "дней")} бесплатно, карта не нужна. Стоимость видна в личном кабинете сразу после регистрации.</p></header>
<ul class="t-plans">${ids.map((id) => html`<li class="${id === "pro" ? "pro" : ""}"><h2>${PLANS[id].name}</h2><p>${PLANS[id].for}</p><ul><li>${plural(PLANS[id].projects, "сайт", "сайта", "сайтов")}</li><li>${fmtSize(PLANS[id].diskMb * MBS)} для файлов</li><li>${trafficText(PLANS[id].trafficGb)} трафика в месяц</li>${PLANS[id].domain && html`<li>Свой домен</li>`}${PLANS[id].computeMb > 0 && html`<li>${config.appsEnabled ? "Серверы, базы данных и боты" : "Серверы и базы данных, скоро"}</li>`}</ul><a class="btn${id === "pro" ? " inv" : id === "trial" ? "" : " line"}" href="${id === "trial" ? (signedIn ? "/dashboard" : "/signup") : go}">${id === "trial" ? "Начать бесплатно" : "Узнать стоимость"}</a></li>`)}</ul>
${free < PLANS.start.computeMb && html`<p class="note">Сайты работают сразу. Серверы, базы данных и боты сейчас подключаем по очереди: место на сервере закончилось, мы его расширяем.</p>`}
<section><h2>Сравнение</h2><div class="scroll"><table class="grid t-table"><thead><tr><th>Возможность</th>${ids.map((id) => html`<th>${PLANS[id].name}</th>`)}</tr></thead><tbody>${rows.map(([t, f]) => html`<tr><td>${t}</td>${ids.map((id) => html`<td>${f(id) as string}</td>`)}</tr>`)}</tbody></table></div></section>
<section class="p-two"><div><h2>Как проходит оплата</h2><p>Оплата вперёд, на месяц или на год. Автоматических списаний нет. При оплате за год два месяца в подарок.</p></div><div><h2>Если срок закончился</h2><p>Сайты остановятся, но файлы сохранятся. Их можно скачать архивом, а после оплаты всё сразу заработает.</p></div></section></div>`; };
