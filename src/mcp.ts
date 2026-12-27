import type { Request, Response } from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { config } from "./config.js";
import { one } from "./db.js";
import * as P from "./projects.js";
import * as S from "./services.js";
import { plan, type User } from "./users.js";
import { fmtDate, UserError } from "./util.js";

const TEXT = new Set([...P.SOURCE_EXT, "html", "css", "js", "mjs", "json", "webmanifest", "txt", "md", "xml", "csv", "map", "svg"]);

const siteInstructions = `${config.brand} — хостинг${config.serverInKz ? " в Казахстане" : ""}. Этими инструментами ты публикуешь сайт пользователя в интернете. Отвечай на языке пользователя.

Новый сайт: create_project → write_files → deploy. В конце дай пользователю готовую ссылку.
Изменить сайт: list_projects → list_files → read_file → edit_file или write_files → deploy. Не перезаписывай файл, не прочитав его.

Ограничения:
- deploy публикует только статический сайт: HTML, CSS, JavaScript, изображения, шрифты. Сборки для него нет: отправляй не исходники React/Vite, а файлы, которые браузер откроет сразу. Главная страница — index.html в корне.
- Файл до ${config.maxFileBytes / 1048576} МБ, проект до ${config.maxProjectBytes / 1048576} МБ. Много файлов дели на несколько вызовов write_files.
- Если у пользователя уже есть готовый большой сайт, предложи загрузить его архивом ZIP: панель, проект, раздел “Файлы”. Потом работай с файлами через list_files.
- Фото, которые пользователь прислал в чат: если у тебя есть доступ к самому файлу (например, инструмент для работы с файлами), уменьши его до 1600 пикселей и WebP или JPG примерно до 200 КБ, запиши через write_files с encoding base64 в images/ и вставь в HTML. Если к файлу доступа нет, честно скажи об этом и предложи собрать фото в ZIP и загрузить: ${config.origin}/dashboard, проект, раздел “Файлы”. Потом найди их через list_files. Не подставляй вместо фото пользователя чужие картинки.
- Никогда не пиши в код сайта секретные ключи (API key, пароль): файлы сайта видны всем.
- Для текста на казахском сразу бери шрифт с буквами ә, ғ, қ, ң, ө, ұ, ү, һ, і, например Onest, Golos Text, Manrope или Inter. Если в шрифте их нет, буквы выпадают из строки.
- Сайт должен хорошо выглядеть на телефоне. Не выдумывай адреса, цены, телефоны и отзывы, спроси у пользователя.`;

const noApps = `

Серверный код и базы данных для этого аккаунта не включены. Если пользователю нужны регистрация, хранение заказов или бот, сразу скажи, что их включает поддержка ${config.brand}, и предложи замену: например, отправку заказа в WhatsApp готовым текстом (https://wa.me/НОМЕР?text=...).`;
const apps = (mb: number, used: number) => `

Серверный код и базы данных включены. Память аккаунта: занято ${used} из ${mb} МБ.
Типы сервисов (create_service): web — сервер с публичным адресом; private — внутренний сервер, доступен соседям по проекту как http://<имя>:${S.PORT}; worker — постоянный процесс (Telegram-бот через polling); cron — запуск по расписанию (время Астаны, не чаще раза в 5 минут, до 10 минут на запуск); postgres — база данных; keyvalue — кэш, совместимый с Redis, данные не сохраняются при перезапуске; workflow — процесс из шагов, где каждый шаг при ошибке повторяется, а состояние сохраняется (обработка заказа, рассылка, импорт); sandbox — изолированный запуск чужого или созданного ИИ кода без интернета и доступа к проекту.
Порядок: create_project → create_service (сначала postgres, если нужна база) → write_files в папку services/<имя>/ → deploy_service → service_status.
Правила для кода:
- Среда: Node.js 22 или Python 3.13. Зависимости в package.json или requirements.txt устанавливаются сами, для Node выполняется скрипт build, если он есть. Dockerfile не нужен.
- web и private должны слушать 0.0.0.0 и порт из переменной PORT.
- Платформа сама задаёт DATABASE_URL (без SSL), REDIS_URL, APP_SECRET (постоянный секрет проекта для подписи сессий) и PUBLIC_URL. Не проси их у пользователя.
- workflow: в папке сервиса нужен workflow.json: {"steps":[{"name":"check","run":"node check.js","retries":3,"timeout":60}]}. До 20 шагов, retries до 5, timeout до 600 секунд. Шаг читает WORKFLOW_INPUT (вход процесса) и STEP_INPUT (результат прошлого шага), оба в JSON. Результат шага — последняя строка stdout в JSON. Код выхода не 0 означает ошибку и повтор, поэтому шаги пиши так, чтобы повторный запуск не навредил. Проверка: run_workflow.
- sandbox: публиковать нечего, выполняй код через run_code. Стандартная библиотека, без сторонних пакетов.
- Код проекта может сам запускать процесс и песочницу: POST ${S.API_URL}/v1/workflows/<имя>/runs (тело — вход в JSON, ответ {"run":1}), GET ${S.API_URL}/v1/workflows/<имя>/runs/<номер>, POST ${S.API_URL}/v1/sandboxes/<имя>/run с телом {"code":"...","stdin":"","timeout":30}. Адрес бери из TAPCLOUD_API, заголовок Authorization: Bearer из TAPCLOUD_TOKEN. Никогда не передавай этот ключ в браузер.
- Таблицы создавай при запуске через create table if not exists. Прямого доступа к базе снаружи нет.
- Диск только для чтения, кроме /tmp (64 МБ, очищается). Данные храни в Postgres, SQLite не подойдёт. На сервис 256 МБ памяти.
- Токены и ключи (BOT_TOKEN и подобные) никогда не пиши в файлы и не проси прислать в чат. Пользователь вводит их сам: ${config.origin}/projects/<проект>?tab=env. Они общие для всех сервисов проекта, значения тебе не видны. Попроси сделать это до deploy_service, иначе сервис не запустится.
- Адрес сервиса: https://<сервис>--<проект>.${config.sitesDomain}. Если в проекте есть статический сайт, то на его адресе путь /api/... тоже ведёт в web-сервис, CORS не нужен. Если статического сайта нет, главный адрес проекта открывает web-сервис.
- Пароли пользователей хешируй (в Node: crypto.scrypt), запросы к базе только с параметрами, формы проверяй на сервере.`;

type Result = { content: { type: "text"; text: string }[]; isError?: boolean };
const text = (t: string): Result => ({ content: [{ type: "text", text: t }] });

async function buildServer(user: User): Promise<McpServer> {
  const canApps = config.appsEnabled && user.compute_mb > 0;
  const instructions = siteInstructions + (canApps ? apps(user.compute_mb, await S.usedMb(user.id)) : noApps);
  const s = new McpServer({ name: config.brand.toLowerCase(), title: config.brand, version: "0.2.0", websiteUrl: config.origin, icons: [{ src: `${config.origin}/assets/icon-180.png`, mimeType: "image/png", sizes: ["180x180"] }, { src: `${config.origin}/assets/icon.svg`, mimeType: "image/svg+xml", sizes: ["any"] }] }, { instructions });
  const uid = user.id;

  /** Қатені түсінікті мәтінге айналдырады, ал ішкі қатені сыртқа шығармайды. */
  const run = (fn: () => Promise<string>, write = false) => async (): Promise<Result> => {
    const pl = plan(user);
    try {
      if (write && !pl.active) throw new UserError(`${pl.notice} Продлить: ${config.origin}/dashboard`);
      const out = await fn();
      return text(pl.notice ? `${out}\n\nПредупреди пользователя: ${pl.notice}` : out);
    } catch (e) {
      if (e instanceof UserError) return { ...text(e.message), isError: true };
      console.error("MCP қатесі", e);
      return { ...text("На сервере ошибка. Повтори через минуту"), isError: true };
    }
  };
  const project = z.string().describe("Адрес проекта, например: my-shop");
  const ro = { readOnlyHint: true, openWorldHint: false };

  s.registerTool("list_projects", { title: "Список проектов", description: "Показывает все проекты пользователя, их ссылки и состояние.", inputSchema: {}, annotations: ro }, () =>
    run(async () => {
      const list = await P.listProjects(uid);
      const who = `Аккаунт ${config.brand}: ${user.email}\n`;
      if (!list.length) return who + "Проектов пока нет. Создай первый через create_project.";
      return who + list.map((p) => {
        const url = p.domain ? `https://${p.domain}` : config.sitesUrl(p.slug);
        return `${p.slug} | ${p.title} | ${p.blocked ? "заблокирован" : p.number ? `v${p.number}, ${fmtDate(p.deployed_at!)}, ${url}` : "не опубликован"}`;
      }).join("\n");
    })());

  s.registerTool("create_project", {
    title: "Создать проект", description: `Создаёт место для нового сайта. Адрес будет https://${config.siteLabel("<slug>")}`,
    inputSchema: { slug: z.string().describe("Латинские буквы, цифры, дефис, 3–40 символов. Например: my-shop"), title: z.string().describe("Понятное название сайта") },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  }, (a) => run(async () => {
    const p = await P.createProject(uid, a.slug, a.title);
    return `Проект "${p.slug}" создан. Теперь запиши файлы через write_files, затем вызови deploy. Будущий адрес: ${config.sitesUrl(p.slug)}`;
  }, true)());

  s.registerTool("write_files", {
    title: "Записать файлы", description: "Записывает файлы в проект (существующие заменяет). Сайт не изменится до вызова deploy.",
    inputSchema: {
      project,
      files: z.array(z.object({
        path: z.string().describe("Например: index.html, css/style.css"),
        content: z.string(),
        encoding: z.enum(["utf8", "base64"]).default("utf8").describe("utf8 для текста, base64 для небольших двоичных файлов"),
      })).min(1).max(50),
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  }, (a) => run(async () => {
    await P.writeFiles(uid, a.project, a.files.map((f) => ({ path: f.path, data: Buffer.from(f.content, f.encoding) })), "claude");
    return `Записано файлов: ${a.files.length} (${a.files.map((f) => f.path).join(", ")}). Когда всё готово, вызови deploy.`;
  }, true)());

  s.registerTool("edit_file", {
    title: "Изменить файл", description: "Заменяет один точный фрагмент. Для мелких правок удобнее write_files. old_text должен встречаться в файле ровно один раз.",
    inputSchema: { project, path: z.string(), old_text: z.string().min(1), new_text: z.string() },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  }, (a) => run(async () => {
    await P.editFile(uid, a.project, a.path, a.old_text, a.new_text, "claude");
    return `Файл "${a.path}" изменён. Чтобы правка появилась на сайте, вызови deploy.`;
  }, true)());

  s.registerTool("delete_files", {
    title: "Удалить файлы", description: "Удаляет файлы из рабочей копии. С сайта они исчезнут после следующего deploy.",
    inputSchema: { project, paths: z.array(z.string()).min(1).max(200) },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  }, (a) => run(async () => `Удалено файлов: ${await P.deleteFiles(uid, a.project, a.paths, "claude")}.`, true)());

  s.registerTool("list_files", { title: "Список файлов", description: "Показывает файлы проекта и их размер, включая загруженные пользователем изображения.", inputSchema: { project }, annotations: ro }, (a) =>
    run(async () => {
      const files = await P.listFiles((await P.getProject(uid, a.project)).id);
      return files.length ? files.map((f) => `${f.path} (${f.size} байт)`).join("\n") : "В проекте нет файлов.";
    })());

  s.registerTool("read_file", { title: "Прочитать файл", description: "Возвращает содержимое текстового файла.", inputSchema: { project, path: z.string() }, annotations: ro }, (a) =>
    run(async () => {
      const p = await P.getProject(uid, a.project);
      if (!TEXT.has(P.ext(a.path))) throw new UserError("Это не текстовый файл, прочитать его нельзя, но можно указать его путь в HTML");
      const data = await P.readDraft(p.id, a.path);
      if (data.length > 400_000) throw new UserError("Файл слишком большой для чтения");
      return data.toString("utf8");
    })());

  s.registerTool("deploy", {
    title: "Опубликовать сайт", description: "Публикует записанные файлы в интернете и возвращает ссылку.",
    inputSchema: { project, note: z.string().optional().describe("Коротко, что изменилось") },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  }, (a) => run(async () => {
    const r = await P.deploy(uid, a.project, a.note, "claude");
    return `Сайт опубликован (v${r.number}): ${config.sitesUrl(r.project.slug)}\nПри первом открытии выпускается сертификат, это может занять несколько секунд.`;
  }, true)());

  s.registerTool("rollback", {
    title: "Вернуть прошлую версию", description: "Возвращает сайт и рабочие файлы к прежней версии. Если версия не указана, к предыдущей. Неопубликованные изменения пропадут.",
    inputSchema: { project, version: z.number().int().positive().optional() },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
  }, (a) => run(async () => {
    const r = await P.rollback(uid, a.project, a.version);
    return `Сайт возвращён к версии v${r.number}: ${config.sitesUrl(r.project.slug)}`;
  }, true)());

  if (canApps) registerServices(s, uid, run);
  return s;
}

type Run = (fn: () => Promise<string>, write?: boolean) => () => Promise<Result>;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function describe(p: P.Project, s: S.Service, withLogs: boolean): Promise<string> {
  const lines = [`${s.name} (${s.type}): ${S.STATUS[s.status] ?? s.status}`];
  if (s.type === "web") lines.push(`Адрес: ${S.serviceUrl(p.slug, s.name)}`);
  if (S.isJob(s.type) && s.schedule) lines.push(`Расписание: ${s.schedule}`);
  if (s.detail) lines.push(s.detail);
  if (withLogs && s.type === "sandbox") for (const r of (await S.listSandboxRuns(s.id)).slice(0, 3)) lines.push(`Запуск ${r.created_at.toISOString()}: ${r.status}, ${r.ms} мс\n${r.output.slice(-1000)}`);
  if (!withLogs || !S.isCode(s.type)) return lines.join("\n");
  const [builds, env] = [await S.listBuilds(s.id), (await S.listEnv(s.project_id)).map((e) => e.key)];
  if (s.start_cmd) lines.push(`Команда запуска: ${s.start_cmd}`);
  lines.push(`Переменные проекта: ${env.join(", ") || "нет"}`);
  if (builds[0]) lines.push(`Публикация №${builds[0].number}: ${builds[0].status}`, ...(builds[0].status === "failed" ? [builds[0].log.slice(-5000)] : []));
  if (s.type === "cron") for (const r of (await S.listRuns(s.id)).slice(0, 3)) lines.push(`Запуск ${r.scheduled_at.toISOString()}: ${r.status}\n${r.log.slice(-1500)}`);
  else if (s.type === "workflow") for (const r of await S.listWorkflowRuns(s.id, 3)) lines.push(describeRun(r));
  else lines.push(`Последние записи журнала:\n${(await S.runtimeLogs(s)).slice(-5000) || "пусто"}`);
  return lines.join("\n");
}

const describeRun = (r: S.WorkflowRun) => [`Запуск №${r.number}: ${r.status}`, ...r.steps.map((x, i) => { const d = r.done.find((y) => y.idx === i); return `- ${x.name}: ${d?.status ?? "pending"}${d ? `, попыток ${d.attempt}` : ""}${d && d.status !== "ok" ? `\n${d.log.trim().slice(-1500)}` : ""}`; }), ...(r.output !== "null" ? [`Результат: ${r.output.slice(0, 4000)}`] : [])].join("\n");

function registerServices(s: McpServer, uid: string, run: Run): void {
  const project = z.string().describe("Адрес проекта");
  const service = z.string().describe("Имя сервиса, например: api");
  s.registerTool("create_service", {
    title: "Создать сервис", description: "Добавляет в проект серверный код, базу данных или кэш.",
    inputSchema: {
      project, name: z.string().describe("Латинские буквы, цифры, дефис, 2–20 символов. Например: api, bot, db"),
      type: z.enum(["web", "private", "worker", "cron", "postgres", "keyvalue", "workflow", "sandbox"]),
      runtime: z.enum(["node", "python"]).optional().describe("Обязательно для всех, кроме postgres и keyvalue"),
      start: z.string().optional().describe('Команда запуска, например "node server.js". Обязательно для web, private, worker, cron'),
      schedule: z.string().optional().describe('Для cron обязательно, для workflow по желанию. Пять полей: "0 9 * * *"'),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  }, (a) => run(async () => {
    const x = await S.createService(uid, a.project, a);
    if (x.type === "sandbox") return `Песочница "${x.name}" создаётся. Через несколько секунд выполняй код командой run_code.`;
    return S.isCode(x.type) ? `Сервис "${x.name}" создан. Запиши код в services/${x.name}/${x.type === "workflow" ? " вместе с workflow.json" : ""} и вызови deploy_service.` : `Сервис "${x.name}" создаётся, это занимает до минуты. Переменная ${x.type === "postgres" ? "DATABASE_URL" : "REDIS_URL"} появится в коде сама.`;
  }, true)());
  s.registerTool("update_service", {
    title: "Изменить настройки сервиса", description: "Меняет команду запуска или расписание и перезапускает сервис.",
    inputSchema: { project, service, start: z.string().optional(), schedule: z.string().optional() },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  }, (a) => run(async () => { await S.updateService(uid, a.project, a.service, a); return "Настройки сохранены, сервис перезапускается."; }, true)());
  s.registerTool("deploy_service", {
    title: "Опубликовать сервис", description: "Собирает код из services/<имя>/ и запускает его. Если новая версия не запустится, продолжит работать прежняя.",
    inputSchema: { project, service }, annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  }, (a) => run(async () => {
    const id = await S.deployService(uid, a.project, a.service);
    for (let i = 0; i < 20; i++) {
      await sleep(2000);
      const b = await one("select status from builds where id = $1", [id]);
      if (b?.status === "live" || b?.status === "failed") break;
    }
    const p = await P.getProject(uid, a.project);
    const b = await one("select status from builds where id = $1", [id]);
    const text = await describe(p, await S.getService(p, a.service), true);
    if (b?.status === "failed") throw new UserError(`Публикация не удалась.\n${text}`);
    return b?.status === "live" ? `Сервис опубликован.\n${text}` : `Сборка ещё идёт. Проверь через минуту командой service_status.\n${text}`;
  }, true)());
  s.registerTool("run_workflow", {
    title: "Запустить процесс", description: "Запускает workflow и до 40 секунд ждёт результат. Показывает состояние каждого шага.",
    inputSchema: { project, service, input: z.string().optional().describe('Входные данные в JSON, например {"order": 15}') },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  }, (a) => run(async () => {
    const n = await S.startWorkflow(uid, a.project, a.service, a.input ?? "", "Claude"), x = await S.getService(await P.getProject(uid, a.project), a.service);
    let r: S.WorkflowRun | undefined;
    for (let i = 0; i < 20; i++) { await sleep(2000); [r] = await S.listWorkflowRuns(x.id, 1, n); if (!r || !["queued", "running"].includes(r.status)) break; }
    if (!r) return "Запуск не найден.";
    return ["queued", "running"].includes(r.status) ? `Процесс ещё идёт, проверь позже через service_status.\n${describeRun(r)}` : describeRun(r);
  }, true)());
  s.registerTool("run_code", {
    title: "Выполнить код в песочнице", description: "Выполняет код в сервисе sandbox: новый контейнер без интернета и доступа к проекту. Возвращает вывод программы.",
    inputSchema: { project, service, code: z.string().describe("Текст программы для среды этой песочницы: Node.js или Python"), stdin: z.string().optional(), timeout: z.number().int().min(1).max(S.MAX_SECONDS).optional().describe("Секунды, по умолчанию 30") },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  }, (a) => run(async () => {
    const r = await S.runSandbox(await S.getService(await P.getProject(uid, a.project), a.service), a, "Claude");
    return `${r.ok ? "Выполнено" : r.timed_out ? "Время вышло" : `Ошибка, код выхода ${r.exit_code}`} за ${r.ms} мс\nstdout:\n${r.stdout.slice(-20_000) || "(пусто)"}${r.stderr ? `\nstderr:\n${r.stderr.slice(-10_000)}` : ""}`;
  }, true)());
  s.registerTool("service_status", {
    title: "Состояние сервисов", description: "Без имени показывает все сервисы проекта, с именем — состояние, журнал сборки и работы.",
    inputSchema: { project, service: service.optional() }, annotations: { readOnlyHint: true, openWorldHint: false },
  }, (a) => run(async () => {
    const p = await P.getProject(uid, a.project);
    if (a.service) return describe(p, await S.getService(p, a.service), true);
    const list = await S.listServices(p.id);
    return list.length ? (await Promise.all(list.map((x) => describe(p, x, false)))).join("\n\n") : "Сервисов пока нет.";
  })());
}

/** Әр сұрау тәуелсіз: сервер күй сақтамайды, қайта қосылғанда ештеңе үзілмейді. */
export async function handleMcp(req: Request, res: Response): Promise<void> {
  const user = await one<User>("select * from users where id = $1", [req.auth!.extra!.userId]);
  if (!user) return void res.status(401).end();
  const server = await buildServer(user);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on("close", () => { void transport.close(); void server.close(); });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
}
