import type { Request, Response } from "express";
import { config } from "./config.js";
import { one } from "./db.js";
import { ext, MIME } from "./projects.js";
import { notice } from "./views.js";

const LOOKUP = `
  select p.id, p.active_version_id as version, p.blocked or u.blocked as blocked,
         greatest(u.trial_ends_at, u.paid_until) > now() as active
  from projects p join users u on u.id = p.user_id`;

function find(host: string) {
  const suffix = "." + config.sitesDomain;
  if (host.endsWith(suffix)) return one(`${LOOKUP} where p.slug = $1`, [host.slice(0, -suffix.length)]);
  return one(`${LOOKUP} join domains d on d.project_id = p.id where d.domain = $1 and d.verified_at is not null`, [host]);
}

/** Caddy сертификат алар алдында сұрайды: бөтен доменге сертификат алынбауы үшін. */
export async function tlsAllowed(host: string): Promise<boolean> {
  return host === config.sitesDomain || !!(await find(host));
}

const file = (version: string, path: string) =>
  one<{ hash: string; data: Buffer }>("select hash, data from version_files join blobs using (hash) where version_id = $1 and path = $2", [version, path]);

export async function serveSite(req: Request, res: Response): Promise<void> {
  const host = req.hostname.toLowerCase();
  if (host === config.sitesDomain) return void res.redirect(302, config.origin);
  if (req.method !== "GET" && req.method !== "HEAD") return void res.status(405).set("Allow", "GET, HEAD").end();

  const site = await find(host);
  const page = (code: number, title: string, body: string) => void res.status(code).set("Cache-Control", "no-store").set("X-Robots-Tag", "noindex").type("html").send(notice(title, body));
  if (!site) return page(404, "По этому адресу нет сайта", "Проверьте, правильно ли написана ссылка.");
  if (site.blocked) return page(451, "Сайт заблокирован", "Он нарушил правила сервиса и больше не показывается.");
  if (!site.active) return page(402, "Сайт временно остановлен", "Он откроется, когда владелец продлит хостинг.");
  if (!site.version) return page(404, "Сайт ещё не опубликован", "Владелец его готовит. Загляните позже.");

  let path: string;
  try {
    path = decodeURIComponent(req.path).normalize("NFC").slice(1);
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

  res.status(status).set({
    "Content-Type": MIME[ext(name)] ?? "application/octet-stream",
    ETag: `"${f.hash}"`,
    "Cache-Control": "public, max-age=0, must-revalidate",
    "X-Content-Type-Options": "nosniff",
    "Accept-Ranges": "bytes",
  });
  // Safari видеоны бөліктеп сұрайды.
  const range = status === 200 && !req.headers["if-range"] ? req.range(f.data.length) : undefined;
  if (range === -1) return void res.status(416).set("Content-Range", `bytes */${f.data.length}`).end();
  if (Array.isArray(range) && range.type === "bytes" && range.length === 1) {
    const { start, end } = range[0]!;
    return void res.status(206).set("Content-Range", `bytes ${start}-${end}/${f.data.length}`).send(f.data.subarray(start, end + 1));
  }
  res.send(f.data);
}
