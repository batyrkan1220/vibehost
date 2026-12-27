import type { RequestHandler } from "express";
import { existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

const PUBLIC = new URL("../public/", import.meta.url), MIN = new URL("../dist/min/", import.meta.url);
const TYPES: Record<string, string> = { css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8", svg: "image/svg+xml" };
/** Құрастыру кезінде кішірейтілген нұсқасы болса, соны береміз. Әзірлеуде түпнұсқаның өзі. */
const read = (name: string) => readFileSync(process.env.NODE_ENV === "production" && existsSync(new URL(name, MIN)) ? new URL(name, MIN) : new URL(name, PUBLIC));

// Әр файлдың мазмұнынан белгі: файл өзгерсе сілтеме де өзгереді, браузер ескісін көрсетпейді.
const stamps = new Map<string, string>();
export function asset(name: string): string {
  let v = stamps.get(name);
  if (!v) stamps.set(name, (v = createHash("sha256").update(read(name)).digest("hex").slice(0, 10)));
  return `/assets/${name}?v=${v}`;
}

/** Сілтемедегі белгі файлдың қазіргі мазмұнына сай ма? Сонда браузер оны мәңгі сақтай алады. */
export function isCurrent(url: string, name: string): boolean {
  try { return url === asset(name); } catch { return false; }
}

type Packed = { type: string; raw: Buffer; br: Buffer; gzip: Buffer };
const packed = new Map<string, Packed>();
/** Мәтіндік файлдар бір рет ең күшті қысымен қысылып, жадтан беріледі: диск те, прокси де әр сұрауда жұмыс істемейді. */
export const textAssets: RequestHandler = (req, res, next) => {
  const name = req.path.slice(1), type = /^[a-z-]+\.(css|js|svg)$/.test(name) ? TYPES[name.split(".")[1]!] : undefined;
  if (!type || (req.method !== "GET" && req.method !== "HEAD")) return next();
  let f = packed.get(name);
  if (!f) {
    let raw: Buffer;
    try { raw = read(name); } catch { return next(); }
    f = { type, raw, br: brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: raw.length } }), gzip: gzipSync(raw, { level: 9 }) };
    packed.set(name, f);
  }
  const enc = ["br", "gzip"].find((e) => req.acceptsEncodings(e));
  res.set({ "Content-Type": f.type, Vary: "Accept-Encoding", "X-Content-Type-Options": "nosniff" });
  if (!res.getHeader("Cache-Control")) res.set("Cache-Control", "public, max-age=3600");
  if (enc) res.set("Content-Encoding", enc);
  res.end(req.method === "HEAD" ? undefined : enc === "br" ? f.br : enc === "gzip" ? f.gzip : f.raw);
};

/** Меңзер сілтеменің үстіне келгенде келесі бет алдын ала ашылады (Chrome, Edge). Әрекет жасайтын не ауыр сілтемелер кірмейді. */
const no = ["/projects/*/zip", "/projects/*/github/*", "/projects/*/env*", "/projects/*/file/raw*", "/projects/*/logs*", "/projects/*/services/*/backups/*", "/connect/approve*", "/reset*", "/events", "/live", "/assets/*", "/mcp", "/github/*", "/admin/*"];
const where = { and: [{ href_matches: "/*" }, ...no.map((p) => ({ not: { href_matches: p } })), { not: { selector_matches: "[download],[target=_blank]" } }] };
export const speculation = JSON.stringify({ prerender: [{ where, eagerness: "moderate" }] });
