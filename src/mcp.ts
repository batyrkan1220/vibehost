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

const instructions = `${config.brand} — қазақстандық хостинг. Осы құралдар арқылы пайдаланушының сайтын интернетке шығарасың.

Жаңа сайт: create_project → write_files → deploy. Соңында пайдаланушыға дайын сілтемені бер.
Бар сайтты өзгерту: list_projects → list_files → read_file → edit_file немесе write_files → deploy. Файлды оқымай тұрып үстінен жазба.

Шектеулер:
- Тек статикалық сайт: HTML, CSS, JavaScript, сурет, қаріп. Сервер жағындағы код (Node, PHP, Python) мен дерекқор жұмыс істемейді. Пайдаланушы тіркелу, себеттегі тапсырысты сақтау сияқты нәрсе сұраса, оның әзірге болмайтынын бірден айт та, балама ұсын: мысалы, тапсырысты WhatsApp-қа дайын мәтінмен жіберу (https://wa.me/НӨМІР?text=...).
- Build қадамы жоқ: React/Vite жобасының бастапқы кодын емес, браузерде бірден ашылатын файлдарды жібер. Басты бет түбірдегі index.html болуы керек.
- Бір файл ${config.maxFileBytes / 1048576} МБ, бір жоба ${config.maxProjectBytes / 1048576} МБ дейін. Көп файлды бірнеше write_files шақыруына бөл.
- Фотоны пайдаланушы өзі жүктейді: ${config.origin}/dashboard бетінде жобаны ашып, «Сурет жүктеу» бөлімінен. Содан кейін list_files арқылы images/... жолдарын көріп, HTML-ге қос.
- Клиент кодына құпия кілт (API key, пароль) ешқашан жазба: сайт файлдары бәріне ашық.
- Сайт телефонда жақсы көрінетін болсын. Пайдаланушы бермеген мекенжай, баға, телефон, пікірді ойдан шығарма, сұра.`;

type Result = { content: { type: "text"; text: string }[]; isError?: boolean };
const text = (t: string): Result => ({ content: [{ type: "text", text: t }] });

function buildServer(user: User): McpServer {
  const s = new McpServer({ name: config.brand.toLowerCase(), title: config.brand, version: "0.1.0" }, { instructions });
  const uid = user.id;

  /** Қатені түсінікті мәтінге айналдырады, ал ішкі қатені сыртқа шығармайды. */
  const run = (fn: () => Promise<string>, write = false) => async (): Promise<Result> => {
    const pl = plan(user);
    try {
      if (write && !pl.active) throw new UserError(`${pl.notice} Төлеу жолы: ${config.origin}/dashboard`);
      const out = await fn();
      return text(pl.notice ? `${out}\n\nЕскерту, пайдаланушыға айт: ${pl.notice}` : out);
    } catch (e) {
      if (e instanceof UserError) return { ...text(e.message), isError: true };
      console.error("MCP қатесі", e);
      return { ...text("Серверде қате болды. Бір минуттан кейін қайталап көр"), isError: true };
    }
  };
  const project = z.string().describe("Жоба адресі, мысалы: gul-dukeni");
  const ro = { readOnlyHint: true, openWorldHint: false };

  s.registerTool("list_projects", { title: "Жобалар тізімі", description: "Пайдаланушының барлық жобасын, сілтемесін және күйін көрсетеді.", inputSchema: {}, annotations: ro }, () =>
    run(async () => {
      const list = await P.listProjects(uid);
      if (!list.length) return "Жоба әлі жоқ. create_project арқылы ашуға болады.";
      return list.map((p) => {
        const url = p.domain ? `https://${p.domain}` : config.sitesUrl(p.slug);
        return `${p.slug} | ${p.title} | ${p.blocked ? "бұғатталған" : p.number ? `v${p.number}, ${fmtDate(p.deployed_at!)}, ${url}` : "әлі шығарылмаған"}`;
      }).join("\n");
    })());

  s.registerTool("create_project", {
    title: "Жоба ашу", description: `Жаңа сайтқа орын ашады. Адресі https://<slug>.${config.sitesDomain} болады.`,
    inputSchema: { slug: z.string().describe("Латын әріпі, сан, сызықша. 3–40 таңба. Мысалы: gul-dukeni"), title: z.string().describe("Сайттың адамға түсінікті атауы") },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  }, (a) => run(async () => {
    const p = await P.createProject(uid, a.slug, a.title);
    return `"${p.slug}" жобасы ашылды. Енді write_files арқылы файлдарды жаз, сосын deploy шақыр. Болашақ адресі: ${config.sitesUrl(p.slug)}`;
  }, true)());

  s.registerTool("write_files", {
    title: "Файл жазу", description: "Файлдарды жобаға жазады (бар болса ауыстырады). Сайт deploy шақырылғанша өзгермейді.",
    inputSchema: {
      project,
      files: z.array(z.object({
        path: z.string().describe("Мысалы: index.html, css/style.css"),
        content: z.string(),
        encoding: z.enum(["utf8", "base64"]).default("utf8").describe("Мәтін үшін utf8, шағын екілік файл үшін base64"),
      })).min(1).max(50),
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  }, (a) => run(async () => {
    await P.writeFiles(uid, a.project, a.files.map((f) => ({ path: f.path, data: Buffer.from(f.content, f.encoding) })));
    return `${a.files.length} файл жазылды: ${a.files.map((f) => f.path).join(", ")}. Бәрі дайын болса, deploy шақыр.`;
  }, true)());

  s.registerTool("edit_file", {
    title: "Файлды түзету", description: "Файлдағы дәл бір үзіндіні ауыстырады. Шағын түзетуге write_files-тен тиімді. old_text файлда бір-ақ рет кездесуі керек.",
    inputSchema: { project, path: z.string(), old_text: z.string().min(1), new_text: z.string() },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  }, (a) => run(async () => {
    await P.editFile(uid, a.project, a.path, a.old_text, a.new_text);
    return `"${a.path}" түзетілді. Сайтта көріну үшін deploy шақыр.`;
  }, true)());

  s.registerTool("delete_files", {
    title: "Файл өшіру", description: "Файлдарды жұмыс көшірмесінен өшіреді. Сайтта келесі deploy-дан кейін жоғалады.",
    inputSchema: { project, paths: z.array(z.string()).min(1).max(200) },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  }, (a) => run(async () => `${await P.deleteFiles(uid, a.project, a.paths)} файл өшірілді.`, true)());

  s.registerTool("list_files", { title: "Файлдар тізімі", description: "Жобаның файлдары мен көлемін көрсетеді, пайдаланушы жүктеген суреттерді қоса.", inputSchema: { project }, annotations: ro }, (a) =>
    run(async () => {
      const files = await P.listFiles((await P.getProject(uid, a.project)).id);
      return files.length ? files.map((f) => `${f.path} (${f.size} байт)`).join("\n") : "Жобада файл жоқ.";
    })());

  s.registerTool("read_file", { title: "Файлды оқу", description: "Мәтіндік файлдың мазмұнын қайтарады.", inputSchema: { project, path: z.string() }, annotations: ro }, (a) =>
    run(async () => {
      const p = await P.getProject(uid, a.project);
      if (!TEXT.has(P.ext(a.path))) throw new UserError("Бұл мәтіндік файл емес, оны оқу мүмкін емес, бірақ HTML-де жолын көрсетіп қолдануға болады");
      const data = await P.readDraft(p.id, a.path);
      if (data.length > 400_000) throw new UserError("Файл оқуға тым үлкен");
      return data.toString("utf8");
    })());

  s.registerTool("deploy", {
    title: "Сайтты шығару", description: "Жазылған файлдарды интернетке шығарады да, сілтемесін қайтарады.",
    inputSchema: { project, note: z.string().optional().describe("Не өзгергені туралы қысқа жазба") },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  }, (a) => run(async () => {
    const r = await P.deploy(uid, a.project, a.note);
    return `Сайт шықты (v${r.number}): ${config.sitesUrl(r.project.slug)}\nБірінші рет ашқанда қауіпсіздік сертификаты алынып, бірнеше секунд кетуі мүмкін.`;
  }, true)());

  s.registerTool("rollback", {
    title: "Алдыңғы нұсқаға қайтару", description: "Сайтты және жұмыс файлдарын бұрынғы нұсқаға қайтарады. Нұсқа берілмесе, алдыңғысына. Шығарылмаған өзгерістер жоғалады.",
    inputSchema: { project, version: z.number().int().positive().optional() },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
  }, (a) => run(async () => {
    const r = await P.rollback(uid, a.project, a.version);
    return `Сайт v${r.number} нұсқасына қайтарылды: ${config.sitesUrl(r.project.slug)}`;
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
