/** Тоғыз жүйенің сипаттамасы: мәзір, footer, басты бет, өнім беттері, құжаттама мен статус осыдан алады. Мұнда тек мәтін тұрады. */
import { config } from "./config.js";
import { MAX_SECONDS, type ServiceType } from "./services.js";

const B = config.brand, MBS = 1048576;
export type ProductId = "static" | ServiceType;
export interface Product {
  id: ProductId; slug: string; name: string; en: string; short: string; title: string; lead: string; description: string;
  uses: string[]; how: [string, string][]; facts: [string, string][]; file?: string; code?: string; ask: string; not: string; next: ProductId[];
}
const CODE: [string, string][] = [["Среда", "Node.js 22 или Python 3.13"], ["Память", "до 256 МБ на сервис"]];

export const PRODUCTS: Product[] = [
  {
    id: "static", slug: "static-sites", name: "Статические сайты", en: "Static site", short: "Лендинги, магазины, портфолио",
    title: "Сайт со ссылкой через несколько секунд", lead: `Claude пишет страницы, ${B} выдаёт адрес, включает HTTPS и хранит прошлые версии.`,
    description: `Публикация сайтов из Claude: готовая ссылка, HTTPS, версии с откатом и свой домен на ${B}.`,
    uses: ["Лендинг компании или мастерской", "Магазин с заказами в WhatsApp", "Меню, калькулятор, портфолио"],
    how: [["Claude записывает файлы", "HTML, CSS, JavaScript, картинки и шрифты попадают в проект."], ["Вы разрешаете публикацию", "Сайт получает адрес и сертификат HTTPS."], ["Каждая публикация сохраняется", "К прошлой версии можно вернуться одной кнопкой."]],
    facts: [["Файл", `до ${config.maxFileBytes / MBS} МБ`], ["Проект", `до ${config.maxProjectBytes / MBS} МБ`], ["Версии", `последние ${config.keepVersions}`], ["HTTPS", "включается сам"], ["Свой домен", "зависит от тарифа"], ["GitHub", "публикация при push"]],
    ask: `Сделай сайт для моей мастерской и опубликуй на ${B}. Чего не хватает, сначала спроси у меня.`,
    not: "Если нужны вход пользователей или хранение заказов, добавьте Web service и Postgres.", next: ["web", "postgres"],
  },
  {
    id: "web", slug: "web-services", name: "Веб-сервисы", en: "Web service", short: "API, личный кабинет, сервер сайта",
    title: "Сервер для сайта, API и личного кабинета", lead: "Программа на Node.js или Python с публичным адресом. Зависимости ставятся сами, Dockerfile не нужен.",
    description: `Запуск серверного кода на Node.js и Python: публичный адрес, HTTPS, WebSocket, обновление без остановки на ${B}.`,
    uses: ["Регистрация и личный кабинет", "API для сайта или мобильного приложения", "Приём платежей и заявок"],
    how: [["Код лежит в папке сервиса", "Claude записывает его в services/имя вместе с package.json или requirements.txt."], [`${B} собирает и запускает`, "Устанавливает зависимости и проверяет, что сервис отвечает."], ["Новая версия заменяет старую", "Только после того, как она ответила. Если не запустилась, работает прежняя."]],
    facts: [...CODE, ["Адрес", `имя--проект.${config.sitesDomain}`], ["WebSocket", "поддерживается"], ["Обновление", "без остановки"], ["Откат", "к прошлой сборке"]],
    file: "services/api/server.js", code: `const http = require("node:http");

http.createServer((req, res) => {
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify({ ok: true }));
}).listen(process.env.PORT, "0.0.0.0");`,
    ask: `Добавь в мой проект на ${B} сервер с регистрацией и входом. Данные храни в Postgres.`,
    not: "Диск сервиса только для чтения. Данные храните в Postgres, временные файлы в /tmp.", next: ["postgres", "private", "keyvalue"],
  },
  {
    id: "private", slug: "private-services", name: "Внутренние сервисы", en: "Private service", short: "Видны только вашему проекту",
    title: "Сервис, которого не видно из интернета", lead: "Работает как веб-сервис, но отвечает только соседям по проекту. Удобно для внутренней логики и чувствительных данных.",
    description: `Внутренние сервисы без публичного адреса: доступны только коду вашего проекта на ${B}.`,
    uses: ["Расчёт цен и скидок", "Доступ к внешним API с секретным ключом", "Общая логика для сайта и бота"],
    how: [["Создайте сервис типа private", "Публичного адреса у него не будет."], ["Обращайтесь по имени", "Соседние сервисы открывают http://имя:8080."], ["Остальные не достучатся", "У каждого проекта своя закрытая сеть."]],
    facts: [...CODE, ["Адрес", "http://имя:8080"], ["Доступ", "только внутри проекта"], ["Из интернета", "закрыт"], ["Обновление", "без остановки"]],
    file: "services/api/server.js", code: `// Соседний сервис открывается по имени
const res = await fetch("http://prices:8080/quote?item=42");
const quote = await res.json();`,
    ask: `Вынеси расчёт цен в моём проекте на ${B} в отдельный внутренний сервис.`,
    not: "Если к сервису обращается браузер, нужен Web service.", next: ["web", "postgres"],
  },
  {
    id: "worker", slug: "background-workers", name: "Фоновые программы", en: "Background worker", short: "Telegram-боты и очереди",
    title: "Программа, которая работает круглосуточно", lead: "Telegram-бот, обработчик очереди или ИИ-агент. Если программа упала, она запускается снова.",
    description: `Telegram-боты и фоновые программы на Node.js и Python: круглосуточная работа и автоматический перезапуск на ${B}.`,
    uses: ["Telegram-бот, который принимает заявки", "Обработка очереди сообщений", "ИИ-агент, который следит за данными"],
    how: [["Claude пишет программу", "Порт открывать не нужно: программа сама обращается наружу."], ["Токен вводите вы", "В разделе «Переменные». Claude видит только имя."], ["Программа работает постоянно", "После ошибки перезапускается сама, вывод виден в журнале."]],
    facts: [...CODE, ["Перезапуск", "автоматический"], ["Журнал", "в панели и в Claude"], ["Токены", "хранятся зашифрованными"], ["Копий", "всегда одна"]],
    file: "services/bot/bot.py", code: `import os, time, json, urllib.request

API = f"https://api.telegram.org/bot{os.environ['BOT_TOKEN']}"
offset = 0
while True:
    with urllib.request.urlopen(f"{API}/getUpdates?timeout=30&offset={offset}") as r:
        for update in json.load(r)["result"]:
            offset = update["update_id"] + 1
            print("Новое сообщение", update["update_id"], flush=True)
    time.sleep(1)`,
    ask: `Сделай Telegram-бота для заявок и запусти на ${B}. Токен я добавлю сам в панели.`,
    not: "Для работы по времени подойдёт Cron job: он занимает меньше памяти.", next: ["cron", "postgres", "workflow"],
  },
  {
    id: "cron", slug: "cron-jobs", name: "Задачи по расписанию", en: "Cron job", short: "Отчёты, напоминания, импорт",
    title: "Задача запускается сама в нужное время", lead: "Утренний отчёт, напоминание клиентам, ночной импорт цен. Программа запускается, выполняет работу и завершается.",
    description: `Запуск программ по расписанию: время Астаны, журнал каждого запуска, защита от повторов на ${B}.`,
    uses: ["Отчёт о продажах каждое утро", "Напоминание о записи за день", "Загрузка цен поставщика ночью"],
    how: [["Укажите расписание", "Например, 0 9 * * * означает каждый день в 9:00."], [`${B} запускает программу`, "По времени Астаны. Можно запустить и вручную."], ["Результат сохраняется", "Вывод и код выхода каждого запуска видны в панели."]],
    facts: [...CODE, ["Как часто", "не чаще раза в 5 минут"], ["Длительность", "до 10 минут"], ["Часовой пояс", "Астана, UTC+5"], ["История", "последние 50 запусков"]],
    file: "services/report/report.js", code: `// Расписание: 0 9 * * *
const { Client } = require("pg");

const db = new Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const { rows } = await db.query(
  "select count(*) from orders where created_at > now() - interval '1 day'"
);
console.log("Заказов за сутки:", rows[0].count);
await db.end();`,
    ask: `Каждое утро в 9:00 считай заказы за сутки и присылай мне в Telegram. Запусти на ${B}.`,
    not: "Если задача состоит из нескольких шагов и должна пережить сбой, возьмите Workflow.", next: ["workflow", "postgres"],
  },
  {
    id: "workflow", slug: "workflows", name: "Процессы", en: "Workflows", short: "Шаги с повторами при ошибке",
    title: "Процесс из шагов, который переживает сбои", lead: "Проверить заказ, списать остаток, отправить письмо. Каждый шаг сохраняется, а неудачный повторяется сам.",
    description: `Workflows на ${B}: процессы из шагов с сохранением состояния, повторами при ошибке и журналом каждого шага.`,
    uses: ["Обработка заказа от оплаты до доставки", "Импорт больших файлов по частям", "Цепочка запросов к ИИ"],
    how: [["Опишите шаги", "В файле workflow.json: имя, команда, число повторов и время."], ["Запустите процесс", "Из панели, из Claude, по расписанию или запросом из кода."], ["Следите за шагами", "После сбоя процесс продолжится с незавершённого шага, готовые не повторяются."]],
    facts: [["Среда", "Node.js 22 или Python 3.13"], ["Шагов", "до 20"], ["Повторов", "до 5 на шаг"], ["Время шага", "до 10 минут"], ["Данные между шагами", "JSON до 64 КБ"], ["История", "последние 100 запусков"]],
    file: "services/orders/workflow.json", code: `{
  "steps": [
    { "name": "check",  "run": "node check.js",  "retries": 3, "timeout": 60 },
    { "name": "stock",  "run": "node stock.js",  "retries": 3 },
    { "name": "notify", "run": "node notify.js", "retries": 5 }
  ]
}`,
    ask: `Сделай на ${B} процесс обработки заказа: проверка, списание остатка, сообщение клиенту.`,
    not: "Шаг может выполниться повторно, поэтому пишите его так, чтобы второй запуск не навредил.", next: ["cron", "postgres", "worker"],
  },
  {
    id: "postgres", slug: "postgres", name: "База данных", en: "Postgres", short: "Заказы, клиенты, товары",
    title: "PostgreSQL, подключённый к проекту", lead: "Создаётся одной просьбой. Адрес и пароль попадают в код сами, копия снимается каждую ночь.",
    description: `PostgreSQL для проектов из Claude: автоматическое подключение, ежедневные копии, закрытый доступ на ${B}.`,
    uses: ["Заказы и клиенты магазина", "Пользователи и их записи", "История сообщений бота"],
    how: [["Попросите Claude добавить базу", "Она запускается примерно за минуту."], ["Код подключается сам", "Через переменную DATABASE_URL, пароль вводить не нужно."], ["Копия создаётся каждую ночь", "Её можно скачать в панели."]],
    facts: [["Версия", "PostgreSQL 16"], ["Объём", `до ${config.dbMaxMb} МБ, можно расширить`], ["Копии", "каждую ночь, 7 дней"], ["Соединений", "до 30"], ["Из интернета", "закрыта"], ["Баз в проекте", "одна"]],
    file: "services/api/db.js", code: `const { Pool } = require("pg");
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });

await db.query(\`create table if not exists orders (
  id serial primary key,
  phone text not null,
  created_at timestamptz default now()
)\`);
await db.query("insert into orders (phone) values ($1)", [phone]);`,
    ask: `Добавь в мой магазин на ${B} базу данных и сохраняй в неё заказы.`,
    not: "Для временных данных и счётчиков быстрее Key Value.", next: ["web", "keyvalue", "workflow"],
  },
  {
    id: "keyvalue", slug: "key-value", name: "Быстрая память", en: "Key Value", short: "Кэш, совместимый с Redis",
    title: "Кэш, совместимый с Redis", lead: "Хранит временные данные в памяти и отвечает быстрее базы. Подходят обычные библиотеки Redis.",
    description: `Key Value на ${B}: кэш в памяти на Valkey, совместимый с библиотеками Redis.`,
    uses: ["Кэш тяжёлых запросов", "Счётчики и ограничение частоты", "Короткие очереди и сессии"],
    how: [["Попросите Claude добавить кэш", "Он готов через несколько секунд."], ["Код подключается сам", "Через переменную REDIS_URL."], ["Старые записи вытесняются", "Когда память заполнена, удаляются самые редкие."]],
    facts: [["Движок", "Valkey 8"], ["Протокол", "Redis"], ["Объём", "64 МБ"], ["При перезапуске", "данные стираются"], ["Из интернета", "закрыта"], ["Вытеснение", "давно не нужных записей"]],
    file: "services/api/cache.js", code: `const { createClient } = require("redis");
const cache = await createClient({ url: process.env.REDIS_URL }).connect();

await cache.set("rate:usd", "512.4", { EX: 600 });
const rate = await cache.get("rate:usd");`,
    ask: `Ускорь каталог в моём проекте на ${B}: храни результат в кэше 10 минут.`,
    not: "Важные данные храните в Postgres: кэш их не сохраняет.", next: ["postgres", "web"],
  },
  {
    id: "sandbox", slug: "sandboxes", name: "Песочницы", en: "Sandboxes", short: "Безопасный запуск чужого кода",
    title: "Чужой код выполняется отдельно от вашего", lead: "Код от пользователя или от ИИ запускается в новом контейнере без интернета и без доступа к вашим данным.",
    description: `Sandboxes на ${B}: изолированный запуск кода от пользователей и ИИ без доступа к сети и данным проекта.`,
    uses: ["ИИ-помощник, который считает кодом", "Проверка решений в учебном курсе", "Формулы и скрипты пользователей"],
    how: [["Отправьте код запросом", "Из своего сервиса, из панели или из Claude."], ["Он выполняется в новом контейнере", "Без интернета, базы, переменных и записи на диск."], ["Вы получаете ответ", "Вывод, ошибки, код выхода и время. Контейнер удаляется."]],
    facts: [["Среда", "Node.js 22 или Python 3.13"], ["Память", "256 МБ"], ["Время", `до ${MAX_SECONDS} секунд`], ["Код", "до 100 КБ"], ["Интернет", "закрыт"], ["Пакеты", "стандартная библиотека"]],
    file: "services/api/run.js", code: `const res = await fetch(process.env.TAPCLOUD_API + "/v1/sandboxes/box/run", {
  method: "POST",
  headers: {
    "content-type": "application/json",
    authorization: "Bearer " + process.env.TAPCLOUD_TOKEN,
  },
  body: JSON.stringify({ code: "print(6 * 7)", timeout: 10 }),
});
const { ok, stdout, stderr } = await res.json();`,
    ask: `Добавь в мой проект на ${B} песочницу, чтобы ИИ считал отчёты кодом на Python.`,
    not: "Сторонние пакеты в песочнице недоступны. Если они нужны, используйте Web service.", next: ["web", "worker"],
  },
];
export const product = (id: ProductId) => PRODUCTS.find((p) => p.id === id)!;
/** Статикалық сайт әрқашан жұмыс істейді, қалғаны серверлік бөлік қосылғанда ғана. */
export const isUp = (id: ProductId) => id === "static" || config.appsEnabled;
