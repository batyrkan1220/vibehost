import { hookWaba, verifyHook } from "./waba.js";
import express from "express";
import { rateLimit } from "express-rate-limit";
import { fileURLToPath } from "node:url";
import { getOAuthProtectedResourceMetadataUrl, mcpAuthRouter } from "@modelcontextprotocol/sdk/server/auth/router.js";
import { requireBearerAuth } from "@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js";
import { config } from "./config.js";
import { q } from "./db.js";
import { webhook } from "./github.js";
import { handleMcp } from "./mcp.js";
import { provider, SCOPE } from "./oauth.js";
import { serveSite, tlsAllowed } from "./sites.js";
import { isCurrent, speculation, textAssets } from "./assets.js";
import { web } from "./web.js";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  // Алдында дәл бір прокси (Caddy) тұр: клиент IP-і мен хосты содан алынады.
  app.set("trust proxy", 1);
  app.set("query parser", "simple");

  // Docker желісінің ішкі сұраулары (Caddy және healthcheck).
  const internal = express.Router();
  internal.get("/healthz", async (_q, res) => { await q("select 1"); res.send("ok"); });
  internal.get("/tls-check", async (req, res) => {
    const d = typeof req.query.domain === "string" ? req.query.domain.toLowerCase() : "";
    res.status((await tlsAllowed(d)) ? 200 : 404).end();
  });

  const platform = express.Router();
  // Claude сұраулары Anthropic серверлерінен, ортақ IP-лерден келеді, сондықтан IP бойынша шек кең.
  platform.use(mcpAuthRouter({
    provider,
    issuerUrl: new URL(config.origin),
    resourceServerUrl: config.mcpUrl,
    scopesSupported: [SCOPE],
    resourceName: config.brand,
    clientRegistrationOptions: { clientSecretExpirySeconds: 0, rateLimit: { windowMs: 3600_000, limit: 500 } },
    tokenOptions: { rateLimit: { windowMs: 900_000, limit: 3000 } },
  }));
  platform.post("/mcp",
    requireBearerAuth({ verifier: provider, requiredScopes: [SCOPE], resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(config.mcpUrl) }),
    rateLimit({ windowMs: 60_000, limit: 120, legacyHeaders: false, keyGenerator: (r) => "u:" + String(r.auth!.extra!.userId) }),
    express.json({ limit: Math.ceil(config.maxFileBytes * 1.5) }),
    handleMcp);
  platform.all("/mcp", (_q, res) => void res.status(405).set("Allow", "POST").end());
  // Қолтаңба дененің дәл өзінен есептеледі, сондықтан ол өңделмей келеді.
  platform.post("/github/webhook", rateLimit({ windowMs: 60_000, limit: 600, legacyHeaders: false }), express.raw({ type: () => true, limit: "5mb" }), async (req, res) => {
    const r = await webhook(String(req.headers["x-github-event"] ?? ""), String(req.headers["x-hub-signature-256"] ?? ""), Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0));
    res.status(r.status).end();
    await r.done;
  });
  platform.get("/waba/webhook", (req, res) => { const c = verifyHook(req.query as Record<string, unknown>); if (c === null) res.status(403).end(); else res.type("text").send(c); });
  platform.post("/waba/webhook", rateLimit({ windowMs: 60_000, limit: 1200, legacyHeaders: false }), express.raw({ type: () => true, limit: "3mb" }), async (req, res) => {
    res.status(await hookWaba(String(req.headers["x-hub-signature-256"] ?? ""), Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0))).end();
  });
  platform.get("/favicon.ico", (_q, res) => res.sendFile(fileURLToPath(new URL("../public/favicon.ico", import.meta.url)), { maxAge: "1d" }));
  // Мазмұнының таңбасы бар сілтеме өзгермейді, браузер оны қайта сұрамайды. Таңба сәйкес келмесе (жаңарту сәті), ұзақ сақтатпаймыз.
  platform.use("/assets", (req, res, next) => {
    if (req.path.startsWith("/fonts/") || isCurrent(req.originalUrl, req.path.slice(1))) res.set("Cache-Control", "public, max-age=31536000, immutable");
    next();
  });
  platform.get("/assets/next.json", (_q, res) => void res.type("application/speculationrules+json").send(speculation));
  platform.use("/assets", textAssets);
  platform.use("/assets", express.static(fileURLToPath(new URL("../public", import.meta.url)), { maxAge: "1h" }));
  platform.use(web);

  app.use((req, res, next) => {
    const host = (req.hostname ?? "").toLowerCase();
    if (host === config.baseUrl.hostname) return platform(req, res, next);
    if (host === "www." + config.baseUrl.hostname) return void res.redirect(301, config.origin + req.originalUrl);
    if (host === "app") return internal(req, res, next);
    serveSite(req, res).catch(next);
  });
  app.use((_req, res) => void res.status(404).end());
  app.use((e: any, _req: express.Request, res: express.Response, _n: express.NextFunction) => {
    const status = e?.status >= 400 && e?.status < 500 ? e.status : 500;
    if (status === 500) console.error(e);
    if (!res.headersSent) res.status(status).type("text").send("Произошла ошибка");
  });
  return app;
}
