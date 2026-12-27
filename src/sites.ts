import http from "node:http";
import type { Socket } from "node:net";
import type { Duplex } from "node:stream";
import type { Request, Response } from "express";
import { config } from "./config.js";
import { one } from "./db.js";
import { ext, MIME } from "./projects.js";
import { PORT } from "./services.js";
import { logRequest } from "./logs.js";
import { countBytes, countVisit } from "./stats.js";
import type { PlanId } from "./plans.js";
import { MB, thisMonth, trafficState } from "./usage.js";
import { notice } from "./views.js";

interface Site { id: string; user_id: string; plan: PlanId; is_admin: boolean; traffic: number; version: string | null; blocked: boolean; active: boolean; has_web: boolean; container: string | null; named: boolean; paused: boolean; paused_text: string }

/** $2 берілсе, сол атаулы web service, әйтпесе жобадағы ең бірінші ашылғаны. */
const lookup = (where: string) => `
  select p.id, p.user_id, u.plan, u.is_admin, coalesce((select bytes from traffic where user_id = u.id and month = $3::date), 0)::float8 as traffic, p.paused, p.paused_text, p.active_version_id as version, p.blocked or u.blocked as blocked,
         greatest(u.trial_ends_at, u.paid_until) > now() as active,
         w.id is not null as has_web, w.container, $2::text is not null as named
  from projects p join users u on u.id = p.user_id
  left join lateral (select id, container from services where project_id = p.id and type = 'web' and ($2::text is null or name = $2) order by id limit 1) w on true
  where ${where}`;

async function find(host: string): Promise<Site | undefined> {
  const suffix = "." + config.sitesDomain;
  if (!host.endsWith(suffix)) return one<Site>(lookup("p.id = (select project_id from domains where domain = $1 and verified_at is not null)"), [host, null, thisMonth()]);
  const label = host.slice(0, -suffix.length);
  const i = label.indexOf("--");
  if (i < 0) return one<Site>(lookup("p.slug = $1"), [label, null, thisMonth()]);
  const s = await one<Site>(lookup("p.slug = $1"), [label.slice(i + 2), label.slice(0, i), thisMonth()]);
  return s?.has_web ? s : undefined;
}

/** Сұрау серверлік кодқа бара ма? Статикалық сайт бар болса, сервиске тек /api/ беріледі. */
const goesToService = (s: Site, path: string) => s.named || (s.has_web && (!s.version || path === "/api" || path.startsWith("/api/")));

/** Кодтың қасына қарапайым түсіндірме. */
const WHY: Record<number, string> = { 400: "ошибка в адресе", 402: "срок хостинга закончился", 404: "такой страницы нет", 405: "сайт не принимает такие запросы", 451: "сайт заблокирован", 502: "ваш сервис не отвечает", 503: "сайт или файл временно закрыт" };
const HOP = new Set(["connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "proxy-connection", "te", "trailer", "transfer-encoding", "upgrade"]);
const strip = (h: http.IncomingHttpHeaders) => Object.fromEntries(Object.entries(h).filter(([k]) => !HOP.has(k)));

function proxy(req: Request, res: Response, container: string, userId: string): void {
  const up = http.request({ host: container, port: PORT, method: req.method, path: req.originalUrl, headers: { ...strip(req.headers), "x-forwarded-for": req.ip ?? "", "x-forwarded-proto": req.protocol, "x-forwarded-host": req.hostname }, timeout: 100_000 }, (r) => {
    const h = strip(r.headers) as http.OutgoingHttpHeaders;
    // Бір клиенттің коды ортақ доменге cookie қойып, көрші сайттар мен платформаға әсер ете алмайды.
    if (h["set-cookie"] && req.hostname.endsWith("." + config.sitesDomain)) h["set-cookie"] = (h["set-cookie"] as string[]).map((c) => c.replace(/;\s*domain=[^;]*/gi, ""));
    res.writeHead(r.statusCode ?? 502, h);
    r.on("data", (d: Buffer) => countBytes(userId, d.length));
    r.pipe(res);
    r.on("error", () => res.destroy());
  });
  up.on("timeout", () => up.destroy(new Error("timeout")));
  up.on("error", () => {
    if (res.headersSent) return void res.destroy();
    res.status(502).set("Cache-Control", "no-store").type("html").send(notice("Сервис не отвечает", "Он перезапускается или в нём ошибка. Попробуйте через минуту."));
  });
  res.on("close", () => up.destroy());
  req.pipe(up);
}

/** WebSocket */
export async function proxyUpgrade(req: http.IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
  socket.on("error", () => socket.destroy());
  const host = String(req.headers["x-forwarded-host"] ?? req.headers.host ?? "").split(":")[0]!.toLowerCase();
  const s = await find(host);
  if (!s || s.blocked || !s.active || s.paused || trafficState(s) === "stop" || !s.container || !goesToService(s, (req.url ?? "/").split("?")[0]!)) return void socket.end("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
  const up = http.request({ host: s.container, port: PORT, method: "GET", path: req.url, headers: req.headers });
  up.on("error", () => socket.destroy());
  up.on("response", () => socket.end("HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n"));
  up.on("upgrade", (r, peer, peerHead) => {
    const lines = Object.entries(r.headers).flatMap(([k, v]) => (Array.isArray(v) ? v : [v]).map((x) => `${k}: ${x}`));
    socket.write(`HTTP/1.1 101 Switching Protocols\r\n${lines.join("\r\n")}\r\n\r\n`);
    if (peerHead.length) socket.write(peerHead);
    if (head.length) peer.write(head);
    peer.on("error", () => socket.destroy()).on("close", () => socket.destroy());
    socket.on("close", () => { countBytes(s.user_id, (peer as Socket).bytesRead ?? 0); peer.destroy(); });
    peer.pipe(socket).pipe(peer);
  });
  up.end();
}

/** Caddy сертификат алар алдында сұрайды: бөтен доменге сертификат алынбауы үшін. */
export async function tlsAllowed(host: string): Promise<boolean> {
  return host === config.sitesDomain || !!(await find(host));
}

function refererSlug(req: Request): string | undefined {
  const r = req.headers.referer;
  if (!config.sitesPathMode || !r || !URL.canParse(r)) return undefined;
  const u = new URL(r);
  return u.hostname === config.sitesDomain ? /^\/([a-z0-9-]+)\//.exec(u.pathname)?.[1] : undefined;
}

type SiteFile = { hash: string; data: Buffer };
/** Жарияланған нұсқа ешқашан өзгермейді, сондықтан файлын жадта ұстай береміз. Ең көп ашылғаны қалады. */
const cache = new Map<string, SiteFile | undefined>();
const CACHE_MAX = 64 * MB, weigh = (f: SiteFile | undefined) => (f?.data.length ?? 0) + 300;
let cached = 0;
async function file(version: string, path: string): Promise<SiteFile | undefined> {
  const key = `${version}:${path}`;
  if (cache.has(key)) {
    const hit = cache.get(key);
    cache.delete(key); cache.set(key, hit);
    return hit;
  }
  const f = await one<SiteFile>("select hash, data from version_files join blobs using (hash) where version_id = $1 and path = $2", [version, path]);
  if (weigh(f) <= 4 * MB && !cache.has(key)) {
    cache.set(key, f); cached += weigh(f);
    for (const [k, old] of cache) { if (cached <= CACHE_MAX) break; cache.delete(k); cached -= weigh(old); }
  }
  return f;
}

export async function serveSite(req: Request, res: Response): Promise<void> {
  let host = req.hostname.toLowerCase();
  let sitePath = req.path;
  if (host === config.sitesDomain) {
    const m = config.sitesPathMode ? /^\/([a-z0-9-]+)(\/.*)?$/.exec(req.path) : null;
    if (!m) {
      // Сайт коды "/css/a.css" деп жазса, қай сайттан сұралғанын Referer арқылы табамыз.
      const from = refererSlug(req);
      return void res.redirect(302, from ? `/${from}${req.url}` : config.origin);
    }
    if (!(await find(`${m[1]}.${config.sitesDomain}`))) {
      const from = refererSlug(req);
      if (from && from !== m[1]) return void res.redirect(302, `/${from}${req.url}`);
    }
    if (!m[2]) return void res.redirect(301, `/${m[1]}/`);
    host = `${m[1]}.${config.sitesDomain}`;
    sitePath = m[2];
  }
  const site = await find(host);
  const page = (code: number, title: string, body: string) => void res.status(code).set("Cache-Control", "no-store").set("X-Robots-Tag", "noindex").type("html").send(notice(title, body));
  if (!site) return page(404, "По этому адресу нет сайта", "Проверьте, правильно ли написана ссылка.");
  // Клиент журналына: беттер мен қателер ғана. Сұрақ белгісінен кейінгісі жазылмайды, онда жеке дерек болуы мүмкін.
  const t0 = Date.now();
  res.on("finish", () => {
    const type = String(res.getHeader("content-type") ?? ""), code = res.statusCode;
    if (code >= 400 || type.startsWith("text/html") || goesToService(site, sitePath)) logRequest(site.id, `${req.method} ${sitePath} ${code} ${Date.now() - t0} мс${code >= 400 ? `: ${WHY[code] ?? "ошибка в вашем коде"}` : ""}`, code >= 400);
  });
  if (site.blocked) return page(451, "Сайт заблокирован", "Он нарушил правила сервиса и больше не показывается.");
  if (!site.active) return page(402, "Сайт временно остановлен", "Он откроется, когда владелец продлит хостинг.");
  if (site.paused) return page(503, "Сайт временно закрыт", site.paused_text || "Скоро откроемся снова.");
  const load = trafficState(site);
  if (load === "stop") return page(503, "Сайт временно остановлен", "Закончился трафик на этот месяц. Владелец может увеличить тариф.");
  if (goesToService(site, sitePath)) {
    return site.container ? proxy(req, res, site.container, site.user_id) : page(503, "Сервис ещё не запущен", "Владелец его готовит. Загляните позже.");
  }
  if (req.method !== "GET" && req.method !== "HEAD") return void res.status(405).set("Allow", "GET, HEAD").end();
  if (!site.version) return page(404, "Сайт ещё не опубликован", "Владелец его готовит. Загляните позже.");

  let path: string;
  try {
    path = decodeURIComponent(sitePath).normalize("NFC").slice(1);
  } catch {
    return page(400, "В адресе ошибка", "Проверьте ссылку и откройте её снова.");
  }
  if (path.includes("\0")) return page(400, "В адресе ошибка", "Проверьте ссылку и откройте её снова.");

  let status = 200;
  let name = path === "" || path.endsWith("/") ? path + "index.html" : path;
  let f = await file(site.version, name);
  if (!f && path && !path.endsWith("/")) {
    if ((f = await file(site.version, path + ".html"))) name = path + ".html";
    else if (await file(site.version, path + "/index.html")) {
      // Салыстырмалы сілтемелер бұзылмауы үшін соңына "/" қосамыз. "./" ашық redirect болдырмайды.
      const last = req.path.slice(req.path.lastIndexOf("/") + 1);
      return void res.redirect(301, `./${last}/${req.url.includes("?") ? req.url.slice(req.url.indexOf("?")) : ""}`);
    }
  }
  if (!f) {
    status = 404;
    name = "404.html";
    f = await file(site.version, name);
    if (!f) return page(404, "Страница не найдена", "Её удалили или она переехала на другой адрес.");
  }

  if (load === "heavy" && f.data.length >= MB) return page(503, "Файл временно недоступен", "У сайта закончился трафик на этот месяц.");
  if (status === 200 && ext(name) === "html") countVisit(req, site.id, name);
  res.status(status).set({
    "Content-Type": MIME[ext(name)] ?? "application/octet-stream",
    ETag: `"${f.hash}"`,
    // Сурет пен қаріп сирек өзгереді: бетті ауыстырған сайын қайта сұралмайды.
    "Cache-Control": status === 200 && /^(image|font)\//.test(MIME[ext(name)] ?? "") ? "public, max-age=300" : "public, max-age=0, must-revalidate",
    "X-Content-Type-Options": "nosniff",
    "Accept-Ranges": "bytes",
  });
  // Safari видеоны бөліктеп сұрайды.
  const range = status === 200 && !req.headers["if-range"] ? req.range(f.data.length) : undefined;
  if (range === -1) return void res.status(416).set("Content-Range", `bytes */${f.data.length}`).end();
  if (Array.isArray(range) && range.type === "bytes" && range.length === 1) {
    const { start, end } = range[0]!;
    if (req.method === "GET") countBytes(site.user_id, end + 1 - start);
    return void res.status(206).set("Content-Range", `bytes ${start}-${end}/${f.data.length}`).send(f.data.subarray(start, end + 1));
  }
  res.send(f.data);
  if (req.method === "GET" && res.statusCode !== 304) countBytes(site.user_id, f.data.length);
}
