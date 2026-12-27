import type { Request, Response } from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { config } from "./config.js";
import { one } from "./db.js";
import * as P from "./projects.js";
import { plan, type User } from "./users.js";
import { fmtDate, UserError } from "./util.js";

const TEXT = new Set(["html", "css", "js", "mjs", "json", "webmanifest", "txt", "md", "xml", "csv", "map", "svg"]);

const instructions = `${config.brand} — хостинг в Казахстане. Этими инструментами ты публикуешь сайт пользователя в интернете. Отвечай на языке пользователя.

Новый сайт: create_project → write_files → deploy. В конце дай пользователю готовую ссылку.
Изменить сайт: list_projects → list_files → read_file → edit_file или write_files → deploy. Не перезаписывай файл, не прочитав его.

Ограничения:
- Только статические сайты: HTML, CSS, JavaScript, изображения, шрифты. Серверный код (Node, PHP, Python) и базы данных не работают. Если пользователь просит регистрацию, хранение заказов и подобное, сразу скажи, что пока это невозможно, и предложи замену: например, отправку заказа в WhatsApp готовым текстом (https://wa.me/НОМЕР?text=...).
- Сборки нет: отправляй не исходники React/Vite, а файлы, которые браузер откроет сразу. Главная страница — index.html в корне.
- Файл до ${config.maxFileBytes / 1048576} МБ, проект до ${config.maxProjectBytes / 1048576} МБ. Много файлов дели на несколько вызовов write_files.
- Фото пользователь загружает сам: ${config.origin}/dashboard, открыть проект, раздел «Изображения». Потом найди пути images/... через list_files и вставь их в HTML.
- Никогда не пиши в код сайта секретные ключи (API key, пароль): файлы сайта видны всем.
- Сайт должен хорошо выглядеть на телефоне. Не выдумывай адреса, цены, телефоны и отзывы, спроси у пользователя.`;

type Result = { content: { type: "text"; text: string }[]; isError?: boolean };
const text = (t: string): Result => ({ content: [{ type: "text", text: t }] });

function buildServer(user: User): McpServer {
  const s = new McpServer({ name: config.brand.toLowerCase(), title: config.brand, version: "0.1.0" }, { instructions });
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
      if (!list.length) return "Проектов пока нет. Создай первый через create_project.";
      return list.map((p) => {
        const url = p.domain ? `https://${p.domain}` : config.sitesUrl(p.slug);
        return `${p.slug} | ${p.title} | ${p.blocked ? "заблокирован" : p.number ? `v${p.number}, ${fmtDate(p.deployed_at!)}, ${url}` : "не опубликован"}`;
      }).join("\n");
    })());

  s.registerTool("create_project", {
    title: "Создать проект", description: `Создаёт место для нового сайта. Адрес будет https://<slug>.${config.sitesDomain}.`,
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
    await P.writeFiles(uid, a.project, a.files.map((f) => ({ path: f.path, data: Buffer.from(f.content, f.encoding) })));
    return `Записано файлов: ${a.files.length} (${a.files.map((f) => f.path).join(", ")}). Когда всё готово, вызови deploy.`;
  }, true)());

  s.registerTool("edit_file", {
    title: "Изменить файл", description: "Заменяет один точный фрагмент. Для мелких правок удобнее write_files. old_text должен встречаться в файле ровно один раз.",
    inputSchema: { project, path: z.string(), old_text: z.string().min(1), new_text: z.string() },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  }, (a) => run(async () => {
    await P.editFile(uid, a.project, a.path, a.old_text, a.new_text);
    return `Файл "${a.path}" изменён. Чтобы правка появилась на сайте, вызови deploy.`;
  }, true)());

  s.registerTool("delete_files", {
    title: "Удалить файлы", description: "Удаляет файлы из рабочей копии. С сайта они исчезнут после следующего deploy.",
    inputSchema: { project, paths: z.array(z.string()).min(1).max(200) },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  }, (a) => run(async () => `Удалено файлов: ${await P.deleteFiles(uid, a.project, a.paths)}.`, true)());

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
    const r = await P.deploy(uid, a.project, a.note);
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

  return s;
}

/** Әр сұрау тәуелсіз: сервер күй сақтамайды, қайта қосылғанда ештеңе үзілмейді. */
export async function handleMcp(req: Request, res: Response): Promise<void> {
  const user = await one<User>("select * from users where id = $1", [req.auth!.extra!.userId]);
  if (!user) return void res.status(401).end();
  const server = buildServer(user);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on("close", () => { void transport.close(); void server.close(); });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
}
