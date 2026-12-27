/** Клиент сайттарының кіреберісі: статикалық файлды береді немесе сұрауды қызметке өткізеді. */
import express from "express";
import { api, isApi } from "./api.js";
import { q } from "./db.js";
import { flushVisits } from "./stats.js";
import { proxyUpgrade, serveSite } from "./sites.js";

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use((req, res, next) => {
  if (req.hostname === "gateway" && req.path === "/healthz") return void q("select 1").then(() => res.send("ok"), next);
  if (isApi(req)) return void api(req, res, next);
  serveSite(req, res).catch(next);
});
app.use((e: any, _req: express.Request, res: express.Response, _n: express.NextFunction) => {
  console.error(e);
  if (!res.headersSent) res.status(500).type("text").send("Произошла ошибка"); else res.end();
});
const server = app.listen(3000, () => console.log("gateway іске қосылды"));
// Санақ осы процестің жадында жиналады, сондықтан базаға да өзі жазады.
setInterval(() => void flushVisits().catch((e) => console.error("Санақ қатесі", e.message)), 5_000).unref();
server.on("upgrade", (req, socket, head) => void proxyUpgrade(req, socket, head).catch(() => socket.destroy()));
for (const s of ["SIGTERM", "SIGINT"] as const) process.once(s, () => { server.close(() => void flushVisits().catch(() => {}).then(() => process.exit(0))); setTimeout(() => process.exit(0), 8000).unref(); });
