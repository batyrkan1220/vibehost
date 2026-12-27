/** Ішкі API: жобаның өз коды процесті бастайды және оқшау код орындайды. Тек жоба желісінен, http://tapcloud:3000 арқылы ашылады. */
import express, { type NextFunction, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { timingSafeEqual } from "node:crypto";
import { one } from "./db.js";
import { apiToken, getService, listWorkflowRuns, MAX_CODE, queueWorkflow, runSandbox, jsonInput } from "./services.js";
import type { Project } from "./projects.js";
import { UserError } from "./util.js";

type Authed = Request & { project: Project };
export const api = express.Router();
/** Caddy арқылы келген сұрауда әрқашан x-forwarded-for болады, сондықтан сырттан бұл API-ге жетуге болмайды. */
export const isApi = (req: Request) => req.headers["x-forwarded-for"] === undefined && /^tapcloud(:\d+)?$/i.test(req.headers.host ?? "");

api.use(async (req, res, next) => {
  const token = /^Bearer (tc_(\d{1,18})_[0-9a-f]{40})$/.exec(req.headers.authorization ?? ""), id = token?.[2];
  if (!token || !id || !timingSafeEqual(Buffer.from(token[1]!), Buffer.from(apiToken(id)))) return void res.status(401).json({ error: "Нужен заголовок Authorization: Bearer <TAPCLOUD_TOKEN>" });
  const p = await one<Project>("select p.* from projects p join users u on u.id = p.user_id where p.id = $1 and not p.blocked and not u.blocked and greatest(u.trial_ends_at, u.paid_until) > now()", [id]);
  if (!p) return void res.status(403).json({ error: "Проект остановлен" });
  (req as Authed).project = p;
  next();
});
api.use(rateLimit({ windowMs: 60_000, limit: 300, legacyHeaders: false, keyGenerator: (r) => "p:" + (r as unknown as Authed).project.id, message: { error: "Больше 300 запросов в минуту" } }));
api.use(express.json({ limit: "3mb", strict: false, type: () => true }));

api.post("/v1/workflows/:name/runs", async (req, res) => {
  const s = await getService((req as unknown as Authed).project, String(req.params.name));
  const run = await queueWorkflow(s, jsonInput(req.body === undefined ? "" : JSON.stringify(req.body)), "код");
  res.status(202).json({ run, status: "queued" });
});
api.get("/v1/workflows/:name/runs/:number", async (req, res) => {
  const s = await getService((req as unknown as Authed).project, String(req.params.name)), n = Number(req.params.number);
  const [r] = Number.isInteger(n) && n > 0 && n < 2 ** 31 ? await listWorkflowRuns(s.id, 1, n) : [];
  if (!r) return void res.status(404).json({ error: "Такого запуска нет" });
  res.json({ run: r.number, status: r.status, input: JSON.parse(r.input), output: JSON.parse(r.output), steps: r.steps.map((x, i) => { const d = r.done.find((y) => y.idx === i); return { name: x.name, status: d?.status ?? "pending", attempts: d?.attempt ?? 0 }; }) });
});
api.post("/v1/sandboxes/:name/run", async (req, res) => {
  const s = await getService((req as unknown as Authed).project, String(req.params.name)), b = req.body ?? {};
  if (typeof b.code !== "string") throw new UserError(`Нужно поле code: текст программы до ${MAX_CODE / 1000} КБ`);
  res.json(await runSandbox(s, { code: b.code, stdin: b.stdin === undefined ? "" : String(b.stdin), timeout: b.timeout }, "код"));
});
api.use((_req, res) => void res.status(404).json({ error: "Такого адреса нет" }));
api.use((e: any, _req: Request, res: Response, _n: NextFunction) => {
  if (e instanceof UserError) return void res.status(400).json({ error: e.message });
  if (e?.status >= 400 && e?.status < 500) return void res.status(e.status).json({ error: "Тело запроса должно быть в формате JSON" });
  console.error("API қатесі", e);
  res.status(500).json({ error: "На сервере ошибка" });
});
