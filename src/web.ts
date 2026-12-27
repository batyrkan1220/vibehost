import express, { type NextFunction, type Request, type Response, Router } from "express";
import { rateLimit } from "express-rate-limit";
import { strToU8, zipSync } from "fflate";
import { randomBytes } from "node:crypto";
import { config } from "./config.js";
import { audit, one, q, tx } from "./db.js";
import * as P from "./projects.js";
import * as U from "./users.js";
import * as V from "./views.js";
import { answerAuthRequest, getAuthRequest } from "./oauth.js";
import { fmtDate, UserError } from "./util.js";

declare global { namespace Express { interface Request { user?: U.User } } }

export const web = Router();
const form = express.urlencoded({ extended: false, limit: "50kb" });
const s = (v: unknown) => (typeof v === "string" ? v : "");
/** Тек өз сайтымыздың ішкі жолы: ашық redirect болмауы керек. */
const safeNext = (v: unknown) => {
  const n = s(v);
  if (!n.startsWith("/") || !URL.canParse(n, config.origin)) return "/dashboard";
  const u = new URL(n, config.origin);
  return u.origin === config.origin ? u.pathname + u.search : "/dashboard";
};

function csp(res: Response, formAction = "'self'") {
  res.set("Content-Security-Policy", `default-src 'none'; style-src 'self'; script-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; form-action ${formAction}; base-uri 'none'; frame-ancestors 'none'`);
}
web.use((req, res, next) => {
  csp(res);
  res.set({ "X-Content-Type-Options": "nosniff", "Referrer-Policy": "same-origin", "Cache-Control": "no-store" });
  // CSRF: өзгерту сұрауы тек өз беттерімізден келуі керек.
  if (req.method !== "GET" && req.method !== "HEAD" && req.headers.origin !== config.origin) {
    return void res.status(403).send(V.layout({ title: "Рұқсат жоқ", body: V.errorPage("Сұрау қабылданбады", "Бетті жаңартып, қайталап көріңіз.") }));
  }
  next();
});
web.use(async (req, _res, next) => { const u = await U.sessionUser(req); if (u) req.user = u; next(); });

const page = (req: Request, res: Response, title: string, body: ReturnType<typeof V.landing>, o: { flash?: V.Flash; status?: number; bare?: boolean; description?: string } = {}) => {
  const code = s(req.query.ok);
  const flash = o.flash ?? (Object.hasOwn(OK, code) ? { kind: "ok" as const, text: OK[code]! } : undefined);
  res.status(o.status ?? 200).send(V.layout({ title: `${title} – ${config.brand}`, user: req.user, body, flash, ...(o.bare && { bare: true }), ...(o.description && { description: o.description }) }));
};
const OK: Record<string, string> = {
  password: "Құпиясөз ауысты. Жаңасымен кіріңіз.", project: "Жоба ашылды.", deploy: "Сайт шығарылды.", rollback: "Сайт таңдалған нұсқаға қайтарылды.",
  deleted: "Жоба өшірілді.", domain: "Домен қосылды. Енді DNS жазбаларын енгізіп, «Тексеру» басыңыз.", verified: "Домен расталды. DNS-тегі A жазбасы дұрыс болса, сайт сол адресте ашылады.",
  removed: "Домен алып тасталды.", revoked: "Claude ажыратылды.", report: "Рақмет, шағымыңыз түсті. Тексереміз.", paid: "Төлем белгіленді.", done: "Орындалды.", bye: "Аккаунт пен барлық дерек өшірілді.",
};
const authed = (req: Request, res: Response, next: NextFunction) => (req.user ? next() : res.redirect(303, `/login?next=${encodeURIComponent(req.method === "GET" ? req.originalUrl : "/dashboard")}`));
const admin = (req: Request, res: Response, next: NextFunction) => (req.user?.is_admin ? next() : void page(req, res, "Бет табылмады", V.errorPage("Бет табылмады", "Адресті тексеріңіз."), { status: 404 }));
const limit = (minutes: number, max: number, key?: (r: Request) => string) =>
  rateLimit({ windowMs: minutes * 60_000, limit: max, standardHeaders: true, legacyHeaders: false, ...(key && { keyGenerator: key }),
    handler: (req, res) => page(req, res, "Күте тұрыңыз", V.errorPage("Тым көп әрекет", "Біраз күтіп, қайталап көріңіз."), { status: 429 }) });
const isConnected = async (id: string) => !!(await one("select 1 from oauth_tokens where user_id = $1 and kind = 'refresh' and expires_at > now() limit 1", [id]));

/* ---------- Ашық ---------- */
web.get("/", (req, res) => page(req, res, "Claude арқылы сайт шығару", V.landing(), { bare: true, description: `Claude-қа қазақша айтасыз, дайын сайт интернетте ашылады. ${config.trialDays} күн тегін.` }));
web.get("/terms", (req, res) => page(req, res, "Қолдану шарты", V.termsPage()));
web.get("/privacy", (req, res) => page(req, res, "Құпиялық", V.privacyPage()));
web.get("/report", (req, res) => page(req, res, "Сайтқа шағымдану", V.reportPage(s(req.query.site))));
web.post("/report", limit(60, 5), form, async (req, res) => {
  const site = s(req.body?.site).trim(), reason = s(req.body?.reason).trim();
  if (!site || !reason) throw new UserError("Сайт адресі мен себебін жазыңыз");
  await q("insert into reports (site, reason, contact) values ($1,$2,$3)", [site.slice(0, 300), reason.slice(0, 2000), s(req.body.contact).slice(0, 200)]);
  res.redirect(303, "/report?ok=report");
});

web.get("/signup", (req, res) => (req.user ? res.redirect(303, safeNext(req.query.next)) : page(req, res, "Тіркелу", V.registerPage({}, s(req.query.next)))));
web.post("/signup", limit(60, 10), form, async (req, res) => {
  const b = req.body ?? {};
  try {
    if (!b.terms) throw new UserError("Жалғастыру үшін шартпен келісу керек");
    const u = await U.createUser({ email: s(b.email), name: s(b.name), phone: s(b.phone), password: s(b.password) });
    await U.startSession(res, u.id);
    res.redirect(303, b.next ? safeNext(b.next) : "/connect");
  } catch (e) {
    if (!(e instanceof UserError)) throw e;
    page(req, res, "Тіркелу", V.registerPage({ email: s(b.email), name: s(b.name), phone: s(b.phone) }, s(b.next)), { status: 400, flash: { kind: "err", text: e.message } });
  }
});
web.get("/login", (req, res) => (req.user ? res.redirect(303, safeNext(req.query.next)) : page(req, res, "Кіру", V.loginPage("", s(req.query.next)))));
web.post("/login", limit(15, 30), form, limit(15, 10, (r) => "e:" + s(r.body?.email).trim().toLowerCase()), async (req, res) => {
  const b = req.body ?? {};
  try {
    const u = await U.login(s(b.email), s(b.password));
    await U.startSession(res, u.id);
    res.redirect(303, safeNext(b.next));
  } catch (e) {
    if (!(e instanceof UserError)) throw e;
    page(req, res, "Кіру", V.loginPage(s(b.email), s(b.next)), { status: 400, flash: { kind: "err", text: e.message } });
  }
});
web.post("/logout", async (req, res) => { await U.endSession(req, res); res.redirect(303, "/"); });
web.get("/reset", (req, res) => page(req, res, "Жаңа құпиясөз", V.resetPage(s(req.query.token))));
web.post("/reset", limit(15, 10), form, async (req, res) => { await U.useReset(s(req.body?.token), s(req.body?.password)); res.redirect(303, "/login?ok=password"); });

/* ---------- Claude қосу ---------- */
web.get("/connect", authed, async (req, res) => page(req, res, "Claude-қа қосу", V.connectPage(await isConnected(req.user!.id))));
web.post("/connect/revoke", authed, async (req, res) => { await q("delete from oauth_tokens where user_id = $1", [req.user!.id]); res.redirect(303, "/connect?ok=revoked"); });
web.get("/connect/approve", authed, async (req, res) => {
  const id = s(req.query.id);
  const r = await getAuthRequest(id);
  const target = new URL(r.redirectUri);
  // Браузер form-action ережесін redirect-ке де қолданады, сондықтан қайтатын адресті қосамыз.
  csp(res, `'self' ${target.origin}`);
  page(req, res, "Claude-қа рұқсат", V.approvePage(req.user!, id, r.clientName, target.hostname));
});
web.post("/connect/approve", authed, form, async (req, res) => res.redirect(303, await answerAuthRequest(s(req.body?.id), req.user!.id, req.body?.answer === "yes")));

/* ---------- Кабинет ---------- */
const paidOnly = (req: Request, _res: Response, next: NextFunction) => { const p = U.plan(req.user!); if (!p.active) throw new UserError(p.notice); next(); };
const slugOf = (req: Request) => s(req.params.slug);
const uid = (req: Request) => req.user!.id;

web.get("/dashboard", authed, async (req, res) => page(req, res, "Жобалар", V.dashboard(req.user!, await P.listProjects(uid(req)), await isConnected(uid(req)))));
web.post("/projects", authed, paidOnly, form, async (req, res) => { const p = await P.createProject(uid(req), s(req.body?.slug), s(req.body?.title)); res.redirect(303, `/projects/${p.slug}?ok=project`); });
web.get("/projects/:slug", authed, async (req, res) => {
  const p = await P.getProject(uid(req), slugOf(req));
  const [files, versions, domains] = await Promise.all([P.listFiles(p.id), P.listVersions(p.id), P.listDomains(p.id)]);
  page(req, res, p.title, V.projectPage(p, files, versions, domains));
});
web.post("/projects/:slug/deploy", authed, paidOnly, async (req, res) => { await P.deploy(uid(req), slugOf(req)); res.redirect(303, `/projects/${slugOf(req)}?ok=deploy`); });
web.post("/projects/:slug/rollback", authed, paidOnly, form, async (req, res) => {
  const n = Number(req.body?.number);
  if (!Number.isInteger(n)) throw new UserError("Нұсқа таңдалмаған");
  await P.rollback(uid(req), slugOf(req), n);
  res.redirect(303, `/projects/${slugOf(req)}?ok=rollback`);
});
web.post("/projects/:slug/delete", authed, form, async (req, res) => {
  if (s(req.body?.confirm).trim().toLowerCase() !== slugOf(req)) throw new UserError("Жоба адресі сәйкес келмеді, жоба өшірілген жоқ");
  await P.deleteProject(uid(req), slugOf(req));
  res.redirect(303, "/dashboard?ok=deleted");
});
web.post("/projects/:slug/upload", authed, async (req, res) => {
  try {
    const pl = U.plan(req.user!);
    if (!pl.active) throw new UserError(pl.notice);
    await P.getProject(uid(req), slugOf(req));
    await new Promise<void>((ok, bad) => express.raw({ type: () => true, limit: config.maxFileBytes })(req, res, (e?: any) => (e ? bad(e.type === "entity.too.large" ? new UserError("Сурет тым үлкен") : e) : ok())));
    const original = s(req.query.name);
    const type = P.ext(original);
    if (!["jpg", "jpeg", "png", "webp", "gif", "svg"].includes(type)) throw new UserError("JPG, PNG, WebP, GIF немесе SVG сурет таңдаңыз");
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new UserError("Файл бос");
    const base = original.slice(0, -type.length - 1).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "photo";
    const path = `images/${base}-${randomBytes(2).toString("hex")}.${type}`;
    await P.writeFiles(uid(req), slugOf(req), [{ path, data: req.body }]);
    res.json({ path });
  } catch (e) {
    if (!(e instanceof UserError)) throw e;
    res.status(400).json({ error: e.message });
  }
});
web.get("/projects/:slug/zip", authed, limit(10, 20), async (req, res) => {
  const p = await P.getProject(uid(req), slugOf(req));
  const files = await P.exportFiles(p.id);
  const zip = zipSync(files.length ? Object.fromEntries(files.map((f) => [f.path, new Uint8Array(f.data)])) : { "README.txt": strToU8("Жоба бос") }, { level: 1 });
  res.set("Content-Disposition", `attachment; filename="${p.slug}.zip"`).type("application/zip").send(Buffer.from(zip));
});
web.post("/projects/:slug/domains", authed, paidOnly, form, async (req, res) => { await P.addDomain(uid(req), slugOf(req), s(req.body?.domain)); res.redirect(303, `/projects/${slugOf(req)}?ok=domain`); });
const idParam = (v: unknown) => { if (!/^\d{1,18}$/.test(s(v))) throw new UserError("Жазба табылмады"); return s(v); };
web.post("/projects/:slug/domains/:id/verify", authed, limit(10, 20), async (req, res) => { await P.verifyDomain(uid(req), slugOf(req), idParam(req.params.id)); res.redirect(303, `/projects/${slugOf(req)}?ok=verified`); });
web.post("/projects/:slug/domains/:id/delete", authed, async (req, res) => { await P.removeDomain(uid(req), slugOf(req), idParam(req.params.id)); res.redirect(303, `/projects/${slugOf(req)}?ok=removed`); });

web.get("/account", authed, (req, res) => page(req, res, "Аккаунт", V.accountPage(req.user!)));
const needPassword = async (req: Request, value: unknown) => { if (!(await U.checkPassword(s(value).slice(0, 200), req.user!.password_hash))) throw new UserError("Құпиясөз қате"); };
web.post("/account/password", authed, limit(15, 10), form, async (req, res) => {
  await needPassword(req, req.body?.current);
  U.validatePassword(s(req.body?.password));
  const hash = await U.hashPassword(s(req.body.password));
  await tx(async (c) => { await q("update users set password_hash = $1 where id = $2", [hash, uid(req)], c); await U.revokeAll(uid(req), c); });
  res.redirect(303, "/login?ok=password");
});
web.post("/account/delete", authed, limit(15, 10), form, async (req, res) => {
  await needPassword(req, req.body?.password);
  if (req.user!.is_admin) throw new UserError("Админ аккаунтын осы жерден өшіруге болмайды");
  if (await one("select 1 from projects where user_id = $1 and blocked", [uid(req)])) throw new UserError("Бұғатталған жобаңыз бар. Қолдау қызметіне жазыңыз");
  await q("delete from users where id = $1", [uid(req)]);
  res.redirect(303, "/login?ok=bye");
});

/* ---------- Админ ---------- */
web.get("/admin", admin, async (req, res) => {
  const search = s(req.query.q).trim();
  const [stats, users, reports, recent, log] = await Promise.all([
    one(`select (select count(*)::int from users where not is_admin) users, (select count(*)::int from users where paid_until > now()) paying,
      (select coalesce(sum(amount_kzt),0)::int from payments where created_at >= date_trunc('month', now() at time zone 'Asia/Almaty') at time zone 'Asia/Almaty') revenue,
      (select count(*)::int from projects where active_version_id is not null) sites`),
    q(`select u.*, (select count(*)::int from projects where user_id = u.id) projects from users u
       where $1 = '' or strpos(email, lower($1)) > 0 or strpos(lower(name), lower($1)) > 0 or ($2 <> '' and strpos(phone, $2) > 0) order by created_at desc limit 100`, [search, search.replace(/\D/g, "")]),
    q("select * from reports where not resolved order by id desc limit 50"),
    q("select p.id, p.slug, p.title, p.blocked, u.email, v.created_at from projects p join versions v on v.id = p.active_version_id join users u on u.id = p.user_id order by v.created_at desc limit 30"),
    q("select a.*, u.email from audit a left join users u on u.id = a.user_id order by a.id desc limit 100"),
  ]);
  page(req, res, "Админ", V.adminPage({ stats, users, reports, recent, log, search }));
});
web.post("/admin/users/:id/pay", admin, form, async (req, res) => {
  const until = await U.recordPayment(idParam(req.params.id), Number(req.body?.months), uid(req));
  console.log(`төлем: клиент #${req.params.id}, ${fmtDate(until)} дейін`);
  res.redirect(303, "/admin?ok=paid");
});
web.post("/admin/users/:id/reset", admin, async (req, res) => {
  const u = await one<U.User>("select * from users where id = $1", [idParam(req.params.id)]);
  if (!u) throw new UserError("Клиент табылмады");
  await audit(uid(req), "құпиясөз сілтемесі берілді", u.email);
  page(req, res, "Құпиясөз сілтемесі", V.resetLinkPage(await U.createReset(u.id), u));
});
web.post("/admin/users/:id/block", admin, async (req, res) => {
  const u = await one("update users set blocked = not blocked where id = $1 and not is_admin returning email, blocked", [idParam(req.params.id)]);
  if (u) await audit(uid(req), u.blocked ? "клиент бұғатталды" : "клиент бұғаттан шықты", u.email);
  res.redirect(303, "/admin?ok=done");
});
web.post("/admin/projects/:id/block", admin, async (req, res) => {
  const p = await one("update projects set blocked = not blocked where id = $1 returning slug, blocked", [idParam(req.params.id)]);
  if (p) await audit(uid(req), p.blocked ? "сайт жабылды" : "сайт қайта ашылды", p.slug);
  res.redirect(303, "/admin?ok=done");
});
web.post("/admin/reports/:id/resolve", admin, async (req, res) => { await q("update reports set resolved = true where id = $1", [idParam(req.params.id)]); res.redirect(303, "/admin?ok=done"); });

web.use((req, res) => page(req, res, "Бет табылмады", V.errorPage("Бет табылмады", "Адресті тексеріңіз."), { status: 404 }));
web.use((e: any, req: Request, res: Response, _n: NextFunction) => {
  if (res.headersSent) return void res.end();
  const known = e instanceof UserError;
  if (!known && !(e?.status >= 400 && e?.status < 500)) console.error("Веб қатесі", req.method, req.path, e);
  page(req, res, "Қате", V.errorPage(known ? "Орындалмады" : "Қате болды", known ? e.message : "Бетті жаңартып, қайталап көріңіз."), { status: known ? 400 : e?.status >= 400 && e?.status < 500 ? e.status : 500 });
});
