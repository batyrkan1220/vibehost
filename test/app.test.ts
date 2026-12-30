import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import http from "node:http";
import { strToU8, zipSync } from "fflate";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

// Порт config-ке алдын ала керек, сондықтан бос портты бірінші аламыз.
const probe = http.createServer().listen(0);
await new Promise((r) => probe.once("listening", r));
const port = (probe.address() as AddressInfo).port;
await new Promise((r) => probe.close(r));
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://postgres@127.0.0.1:5432/vibehost_test";
Object.assign(process.env, { BASE_URL: `http://localhost:${port}`, SITES_DOMAIN: "sites.test", MAX_FILE_MB: "1", MAX_PROJECT_MB: "2" });

const { pool, q, one, migrate } = await import("../src/db.js");
const { createApp } = await import("../src/app.js");
const { cleanup } = await import("../src/jobs.js");
const P = await import("../src/projects.js");
const L = await import("../src/live.js");
const U = await import("../src/users.js");

const base = `http://localhost:${port}`;
let server: http.Server;
before(async () => {
  await pool.query("drop schema public cascade; create schema public");
  await migrate();
  await migrate(); // қайталау қауіпсіз
  server = createApp().listen(port);
  await L.startLive();
});
after(async () => { await L.stopLive(); server.close(); server.closeAllConnections(); await pool.end(); });

type R = { status: number; headers: http.IncomingHttpHeaders; body: string; raw: Buffer };
function raw(path: string, o: { host?: string; method?: string; headers?: Record<string, string>; body?: string | Buffer } = {}): Promise<R> {
  return new Promise((ok, bad) => {
    const r = http.request({ port, host: "127.0.0.1", path, method: o.method ?? "GET", headers: { host: o.host ?? `localhost:${port}`, ...o.headers } }, (res) => {
      const parts: Buffer[] = [];
      res.on("data", (d) => parts.push(d));
      res.on("end", () => { const b = Buffer.concat(parts); ok({ status: res.statusCode!, headers: res.headers, body: b.toString(), raw: b }); });
    });
    r.on("error", bad);
    r.end(o.body);
  });
}
const site = (slug: string, path = "/", headers = {}) => raw(path, { host: `${slug}.sites.test`, headers });
const post = (path: string, data: Record<string, string>, cookie = "", origin = base) =>
  raw(path, { method: "POST", headers: { origin, cookie, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(data).toString() });
const cookieOf = (r: R) => r.headers["set-cookie"]![0]!.split(";")[0]!;

let n = 0;
async function signup(): Promise<{ id: string; email: string; cookie: string }> {
  const email = `u${++n}@test.kz`;
  const u = await U.createUser({ email, name: "Тест", phone: "87011234567", password: "password1" });
  const r = await post("/login", { email, password: "password1" });
  assert.equal(r.status, 303);
  return { id: u.id, email, cookie: cookieOf(r) };
}

const redirect = "https://claude.ai/api/mcp/auth_callback";
async function registerClient(uri = redirect) {
  const r = await fetch(base + "/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Claude", redirect_uris: [uri], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"] }) });
  return { status: r.status, body: await r.json() as any };
}
const tokenCall = async (data: Record<string, string>) => { const r = await fetch(base + "/token", { method: "POST", body: new URLSearchParams(data) }); return { status: r.status, body: await r.json() as any }; };
async function connect(cookie: string) {
  const client = (await registerClient()).body.client_id;
  const verifier = randomBytes(32).toString("base64url");
  const qs = new URLSearchParams({ response_type: "code", client_id: client, redirect_uri: redirect, code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256", state: "st", resource: base + "/mcp" });
  const a = await raw("/authorize?" + qs);
  assert.equal(a.status, 302);
  const loc = a.headers.location!;
  const anon = await raw(loc);
  assert.match(anon.headers.location!, /^\/signup\?next=/, "жаңа адамға тіркелу беті");
  assert.match((await raw(loc, { headers: { cookie: "known=1" } })).headers.location!, /^\/login\?next=/, "бұрын кірген адамға кіру беті");
  const consent = await raw(loc, { headers: { cookie } });
  assert.equal(consent.status, 200);
  assert.match(consent.headers["content-security-policy"] as string, /form-action 'self' https:\/\/claude\.ai/);
  const id = new URL(loc, base).searchParams.get("id")!;
  const done = await post("/connect/approve", { id, answer: "yes" }, cookie);
  const back = new URL(done.headers.location!);
  assert.equal(back.origin + back.pathname, redirect);
  assert.equal(back.searchParams.get("state"), "st");
  return { client, verifier, code: back.searchParams.get("code")! };
}
async function mcp(cookie: string) {
  const c = await connect(cookie);
  const t = (await tokenCall({ grant_type: "authorization_code", client_id: c.client, code: c.code, code_verifier: c.verifier, redirect_uri: redirect })).body;
  const client = new Client({ name: "test", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(new URL(base + "/mcp"), { requestInit: { headers: { authorization: `Bearer ${t.access_token}` } } }) as any);
  const call = async (name: string, args: object = {}) => { const r: any = await client.callTool({ name, arguments: args as any }); return { text: r.content[0].text as string, err: !!r.isError }; };
  return { client, call, tokens: t, clientId: c.client };
}

test("тіркелу: кіру, қате енгізу, CSRF", async () => {
  const ok = await post("/signup", { name: "Айгүл <b>", email: "AIGUL@test.kz", phone: "+7 701 123 45 67", password: "password1", terms: "1" });
  assert.equal(ok.status, 303);
  assert.equal((await one("select phone from users where email='aigul@test.kz'")).phone, "77011234567");
  const acc = await raw("/account", { headers: { cookie: cookieOf(ok) } });
  assert.ok(acc.body.includes("Айгүл &#60;b&#62;") && !acc.body.includes("Айгүл <b>"));
  assert.equal((await post("/signup", { name: "А", email: "aigul@test.kz", phone: "87011234567", password: "password1", terms: "1" })).status, 400);
  assert.equal((await post("/login", { email: "aigul@test.kz", password: "қате" })).status, 400);
  assert.equal((await post("/logout", {}, cookieOf(ok), "https://evil.example")).status, 403);
  assert.equal((await raw("/logout", { method: "POST", headers: { cookie: cookieOf(ok) } })).status, 403);
  assert.equal((await post("/logout", { to: "login" })).headers.location, "/login"); assert.equal((await post("/logout", {})).headers.location, "/");
  assert.equal((await post("/logout", { to: "https://evil.example" })).headers.location, "/");
  const next = await post("/login", { email: "aigul@test.kz", password: "password1", next: "//evil.example/x" });
  assert.equal(next.headers.location, "/dashboard");
  for (const p of ["/", "/signup", "/terms"]) assert.ok(!/₸|тенге/.test((await raw(p)).body), "ашық бетте баға жазылмайды: " + p);
  for (const p of ["/", "/signup", "/login", "/terms", "/privacy", "/report", "/assets/style.css", "/assets/video/connect.mp4", "/favicon.ico", "/assets/icon-180.png"]) assert.equal((await raw(p)).status, 200, p);
});

test("Claude-қа қосу беті: дайын сілтеме дұрыс құралған", async () => {
  // Кірмеген адамға қосу беті де, коннектор сілтемесі де көрінбейді.
  const anon = await raw("/connect"); assert.equal(anon.status, 303); assert.equal(anon.headers.location, "/signup?next=%2Fconnect");
  const les = (await raw("/lesson")).body; assert.match(les, /<html lang="kk"/); assert.match(les, /href="\/connect">Сайтымды бастау/); assert.doesNotMatch(les, /ашылып тұр|₸/);
  const ru = (await raw("/lesson?lang=ru")).body; assert.match(ru, /<html lang="ru"/); assert.match(ru, /href="\/connect">Начать свой сайт/);
  assert.match((await raw("/lesson", { headers: { "user-agent": "iPhone Instagram 300" } })).body, /Instagram ішінде ашылып тұр/);
  for (const p of ["/", "/faq", "/connect?idea=crm", "/guide/claude-site"]) assert.doesNotMatch((await raw(p)).body, /customize\/connectors|\/mcp/, p);
  const body = (await raw("/connect", { headers: { cookie: (await signup()).cookie } })).body.replaceAll("&#38;", "&");
  const link = new URL(/https:\/\/claude\.ai\/customize\/connectors\?[^"]+/.exec(body)![0]);
  assert.deepEqual(Object.fromEntries(link.searchParams), { modal: "add-custom-connector", connectorName: "TapCloud", connectorUrl: `${base}/mcp` });
  assert.doesNotMatch(body, /claude\.ai\/new\?q=|Готовые запросы/, "дайын сұраулар алынған");
  assert.ok(!body.includes('style="'), "CSP ішкі стильді бұғаттайды");
  assert.equal((await raw("/assets/video/connect.mp4", { headers: { range: "bytes=0-99" } })).status, 206);
  for (const f of ["style.css", "app.js", "video/connect.mp4"]) assert.match(body, new RegExp(`/assets/${f.replaceAll(".", "\\.")}\\?v=[0-9a-f]{10}"`), f);
});

test("Claude-тан келген жаңа адам: тіркелу, рұқсат, қайту", async () => {
  const client = (await registerClient()).body.client_id;
  const qs = new URLSearchParams({ response_type: "code", client_id: client, redirect_uri: redirect, code_challenge: createHash("sha256").update("v".repeat(43)).digest("base64url"), code_challenge_method: "S256", state: "zz", resource: base + "/mcp" });
  const loc = (await raw("/authorize?" + qs)).headers.location!, reg = (await raw(loc)).headers.location!;
  const form = (await raw(reg)).body;
  assert.match(form, /Claude почти подключён/); assert.match(form, /Создать и продолжить/);
  assert.doesNotMatch((await raw("/signup")).body, /Claude почти подключён/);
  const next = new URL(reg, base).searchParams.get("next")!;
  const bad = await post("/signup", { next, name: "Ж", email: "jana@test.kz", phone: "87011234567", password: "1", terms: "1" });
  assert.equal(bad.status, 400); assert.match(bad.body, /Claude почти подключён/, "қате болса да жолы жоғалмайды");
  const ok = await post("/signup", { next, name: "Жаңа", email: "jana@test.kz", phone: "87011234567", password: "password1", terms: "1" });
  assert.equal(ok.headers.location, next);
  const cookie = cookieOf(ok);
  assert.match((await raw(next, { headers: { cookie } })).body, /Разрешить/);
  const back = new URL((await post("/connect/approve", { id: new URL(next, base).searchParams.get("id")!, answer: "yes" }, cookie)).headers.location!);
  assert.equal(back.origin + back.pathname, redirect); assert.ok(back.searchParams.get("code")); assert.equal(back.searchParams.get("state"), "zz");
});

test("MCP: сайтты басынан аяғына дейін шығару", async () => {
  const u = await signup();
  const { client, call } = await mcp(u.cookie);
  assert.equal((await client.listTools()).tools.length, 9);
  assert.match(client.getInstructions()!, /create_project/);
  assert.equal((await call("create_project", { slug: "gul", title: "Гүл дүкені" })).err, false);
  assert.match((await site("gul")).body, /ещё не опубликован/);
  assert.equal((await call("deploy", { project: "gul" })).err, true);
  await call("write_files", { project: "gul", files: [{ path: "index.html", content: "<h1>Сәлем 1</h1>" }, { path: "css/a.css", content: "a{}" }, { path: "about/index.html", content: "about" }, { path: "baga.html", content: "баға" }, { path: "img/x.png", content: "iVBORw==", encoding: "base64" }] });
  assert.match((await call("deploy", { project: "gul", note: "алғашқы" })).text, /v1/);
  const home = await site("gul");
  assert.equal(home.body, "<h1>Сәлем 1</h1>");
  assert.equal(home.headers["content-type"], "text/html; charset=utf-8");
  assert.equal((await site("gul", "/", { "if-none-match": home.headers.etag! })).status, 304);
  assert.equal((await site("gul", "/baga")).body, "баға");
  assert.equal((await site("gul", "/about?x=1")).headers.location, "./about/?x=1");
  assert.equal((await site("gul", "/img/x.png")).raw.toString("hex"), "89504e47");
  const part = await site("gul", "/css/a.css", { range: "bytes=1-2" });
  assert.deepEqual([part.status, part.body, part.headers["content-range"]], [206, "{}", "bytes 1-2/3"]);
  assert.equal((await site("gul", "/joq")).status, 404);
  assert.equal((await site("gul", "/%zz")).status, 400);
  assert.equal((await site("gul", "/%00")).status, 400);

  assert.equal((await call("edit_file", { project: "gul", path: "index.html", old_text: "Сәлем 1", new_text: "$& Сәлем 2" })).err, false);
  assert.match((await site("gul")).body, /Сәлем 1/, "deploy-ға дейін сайт өзгермейді");
  await call("deploy", { project: "gul" });
  assert.equal((await site("gul")).body, "<h1>$& Сәлем 2</h1>");
  assert.match((await call("rollback", { project: "gul" })).text, /v1/);
  assert.match((await site("gul")).body, /Сәлем 1/);
  assert.match((await call("read_file", { project: "gul", path: "index.html" })).text, /Сәлем 1/, "файлдар да бірге қайтады");
  assert.match((await call("deploy", { project: "gul" })).text, /v3/);
  assert.match((await call("list_projects")).text, /gul \| Гүл дүкені \| v3/);
});

test("идея: қосылғанша көшіріледі, қосылған соң Claude-та ашылады", async () => {
  const ids = ["site", "app", "shop", "crm", "bot", "ai"];
  for (const id of ids) { const r = await raw(`/connect?idea=${id}`); if (["crm", "bot", "ai"].includes(id)) assert.match(r.body, /class="picked".*: скоро<.*idea=shop/s, id); else assert.equal(r.headers.location, `/signup?next=%2Fconnect%3Fidea%3D${id}`); }
  const u = await signup(); assert.match((await raw("/connect?idea=shop", { headers: { cookie: u.cookie } })).body, /class="picked".*Скопировать задачу/s); await (await mcp(u.cookie)).client.close();
  assert.match((await raw("/connect?idea=shop", { headers: { cookie: u.cookie } })).body, /claude\.ai\/new\?q=[^"]*">Открыть в Claude|claude\.ai\/new\?q=[^>]*>Открыть в Claude/);
  assert.doesNotMatch((await raw("/connect?idea=<script>", { headers: { cookie: u.cookie } })).body, /class="picked"|<script>"/);
});

test("іздеу: robots, sitemap, канондық адрес, жабық беттер шықпайды", async () => {
  const robots = await raw("/robots.txt"), map = await raw("/sitemap.xml");
  assert.match(robots.body, /Disallow: \/dashboard/); assert.ok(robots.body.includes(`Sitemap: ${base}/sitemap.xml`));
  const urls = [...map.body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]!), titles = new Set<string>(), texts = new Set<string>();
  assert.equal(urls.length, 63);
  for (const url of urls) {
    const r = await raw(url.slice(base.length)), b = r.body;
    assert.equal(r.status, 200, url); assert.equal(r.headers["x-robots-tag"], undefined, url); assert.ok(!b.includes('content="noindex"'), url);
    assert.ok(b.includes(`<link rel="canonical" href="${url}">`), url); assert.equal([...b.matchAll(/<h1>/g)].length, 1, url);
    titles.add(/<title>([^<]+)/.exec(b)![1]!); texts.add(/name="description" content="([^"]+)/.exec(b)![1]!);
    for (const m of b.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)) assert.ok(JSON.parse(m[1]!)["@type"], url);
    assert.ok(!/₸|тенге|теңге/.test(b), "баға жазылмайды: " + url);
  }
  assert.equal(titles.size, 63); assert.equal(texts.size, 63);
  // Шапка, footer және беттердегі ішкі сілтеменің бәрі ашылуы керек.
  const links = new Set<string>();
  for (const url of urls) for (const m of (await raw(url.slice(base.length))).body.matchAll(/href="(\/[^"#?]*)(?:#([^"]+))?"/g)) if (!m[1]!.startsWith("/assets")) links.add(m[1]! + (m[2] ? `#${m[2]}` : ""));
  for (const l of links) { const [path, id] = l.split("#"), r = await raw(path!); assert.ok(r.status < 400, l); if (id && r.status === 200) assert.ok(r.body.includes(`id="${id}"`), l); }
  const kk = (await raw("/kk/vibecoding")).body;
  assert.match(kk, /<html lang="kk"/); assert.ok(kk.includes(`hreflang="ru" href="${base}/guide/vibecoding"`));
  for (const p of ["/login", "/signup", "/report", "/joq-bet"]) assert.equal((await raw(p)).headers["x-robots-tag"], "noindex", p);
  assert.equal((await raw("/assets/og.png")).status, 200);
});

test("мәзірді алдын ала жүктеу: тек сұрағанда, тек керек беттер сақталады", async () => {
  const u = await signup(), cc = async (path: string, warm = true, cookie = u.cookie) => { const r = await raw(path, { headers: { cookie, ...(warm && { "x-warm": "1" }) } }); return `${r.headers["cache-control"]}|${/cookie/i.test(String(r.headers.vary))}`; };
  assert.match(await cc("/connect"), /^private, no-cache/, "Claude қосылмаған кезде бет сақталмайды");
  for (const x of ["/dashboard", "/plan", "/faq"]) { assert.equal(await cc(x), "private, max-age=300|true", x); assert.match(await cc(x, false), /^private, no-cache/, x); }
  for (const x of ["/account", "/plan?ok=paid", "/plan?x=1"]) assert.match(await cc(x), /^private, no-cache/, x);
  assert.match(await cc("/faq", true, ""), /^private, no-cache/, "кірмеген адамға сақталмайды");
});

test("бөтен жобаға қол жетпейді", async () => {
  const a = await signup(), b = await signup();
  await P.createProject(a.id, "private-a", "A");
  await P.writeFiles(a.id, "private-a", [{ path: "index.html", data: Buffer.from("құпия") }]);
  const { call } = await mcp(b.cookie);
  for (const [t, args] of [["list_files", {}], ["read_file", { path: "index.html" }], ["write_files", { files: [{ path: "index.html", content: "x" }] }], ["edit_file", { path: "index.html", old_text: "құпия", new_text: "x" }], ["delete_files", { paths: ["index.html"] }], ["deploy", {}], ["rollback", {}]] as const) {
    const r = await call(t, { project: "private-a", ...args });
    assert.ok(r.err && !r.text.includes("құпия"), t);
  }
  assert.doesNotMatch((await call("list_projects")).text, /private-a/);
  for (const p of ["/projects/private-a", "/projects/private-a/zip"]) assert.equal((await raw(p, { headers: { cookie: b.cookie } })).status, 400);
  await post("/projects/private-a/delete", { confirm: "private-a" }, b.cookie);
  assert.ok(await one("select 1 from projects where slug='private-a'"));
  assert.equal((await raw("/admin", { headers: { cookie: b.cookie } })).status, 404);
  assert.equal((await post(`/admin/users/${b.id}/pay`, { months: "12" }, b.cookie)).status, 404);
});

test("файл жолы, атау және көлем шектері", async () => {
  for (const p of ["../x.html", "a/../x.html", "/etc/x.html", ".env", ".git/x.txt", "a\\b.html", "x.php", "x", "", "a//b.html", "x.html\0", "x.constructor"]) assert.throws(() => P.cleanPath(p), Error, p);
  assert.equal(P.cleanPath("./сурет/гүл 1.jpg"), "сурет/гүл 1.jpg");
  for (const s of ["ab", "-abc", "Гүл", "a.b.c", "www", "kaspi-bonus", "my-egov", "a--b"]) assert.throws(() => P.cleanSlug(s), Error, s);
  const u = await signup();
  await P.createProject(u.id, "lim1", ""); 
  await assert.rejects(P.writeFiles(u.id, "lim1", [{ path: "a.txt", data: Buffer.alloc(1048577) }]), /слишком больш/);
  const big = (c: string) => ({ path: c + ".txt", data: Buffer.alloc(900_000, c) });
  await assert.rejects(P.writeFiles(u.id, "lim1", [big("a"), big("b"), big("c")]), /превышает лимит/);
  assert.equal((await P.listFiles((await P.getProject(u.id, "lim1")).id)).length, 0, "толық кері қайтады");
  const made = await Promise.allSettled(["lim2", "lim3", "lim4", "lim5"].map((s) => P.createProject(u.id, s, "")));
  assert.equal(made.filter((r) => r.status === "fulfilled").length, 2, "параллель сұраумен де шектен аспайды");
});

test("OAuth: код бір реттік, PKCE, токен айналымы, бөтен redirect", async () => {
  assert.equal((await registerClient("https://evil.example/cb")).status, 400);
  const u = await signup();
  const c = await connect(u.cookie);
  const ex = { grant_type: "authorization_code", client_id: c.client, code: c.code, redirect_uri: redirect };
  assert.equal((await tokenCall({ ...ex, code_verifier: "x".repeat(43) })).status, 400);
  assert.equal((await tokenCall({ ...ex, code_verifier: c.verifier, client_id: (await registerClient()).body.client_id })).status, 400);
  const t = await tokenCall({ ...ex, code_verifier: c.verifier });
  assert.equal(t.status, 200);
  assert.equal((await tokenCall({ ...ex, code_verifier: c.verifier })).status, 400);
  const refresh = (rt: string) => tokenCall({ grant_type: "refresh_token", client_id: c.client, refresh_token: rt });
  const t2 = await refresh(t.body.refresh_token);
  assert.equal(t2.status, 200);
  assert.equal((await refresh(t.body.refresh_token)).status, 200, "қысқа уақытта қайталауға болады");
  await q("update oauth_tokens set used_at = now() - interval '5 minutes' where used_at is not null");
  assert.equal((await refresh(t.body.refresh_token)).status, 400);
  assert.equal((await refresh(t2.body.refresh_token)).status, 400, "ұрлық белгісі: бүкіл қосылым жабылады");
  const no = await raw("/mcp", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${t2.body.access_token}` }, body: "{}" });
  assert.equal(no.status, 401);
  assert.match(no.headers["www-authenticate"] as string, /resource_metadata="[^"]+\/\.well-known\/oauth-protected-resource\/mcp"/);
  assert.equal((await raw("/.well-known/oauth-protected-resource/mcp")).status, 200);
  assert.equal(JSON.parse((await raw("/.well-known/oauth-authorization-server")).body).code_challenge_methods_supported[0], "S256");
});

test("мерзім бітсе сайт тоқтайды, төлемнен кейін қосылады", async () => {
  const u = await signup(), a = await signup();
  await q("update users set is_admin = true where id = $1", [a.id]);
  const { call } = await mcp(u.cookie);
  await call("create_project", { slug: "tolem", title: "Т" });
  await call("write_files", { project: "tolem", files: [{ path: "index.html", content: "ok" }] });
  await call("deploy", { project: "tolem" });
  await q("update users set trial_ends_at = now() + interval '2 days' where id = $1", [u.id]);
  assert.match((await call("list_projects")).text, /через 2 дня/);
  await q("update users set trial_ends_at = now() - interval '1 day' where id = $1", [u.id]);
  assert.equal((await site("tolem")).status, 402);
  assert.ok((await call("write_files", { project: "tolem", files: [{ path: "a.txt", content: "x" }] })).err);
  assert.equal((await call("read_file", { project: "tolem", path: "index.html" })).err, false);
  const zip = await raw("/projects/tolem/zip", { headers: { cookie: u.cookie } });
  assert.equal(zip.raw.subarray(0, 2).toString(), "PK");
  assert.equal((await post(`/admin/users/${u.id}/pay`, { plan: "start", months: "1" }, a.cookie)).headers.location, `/admin/users/${u.id}?ok=paid`);
  assert.equal((await site("tolem")).body, "ok");
  const admin = await raw("/admin?tab=sites", { headers: { cookie: a.cookie } });
  assert.ok(admin.status === 200 && admin.body.includes("tolem"));
  const pid = (await one("select id from projects where slug='tolem'")).id;
  await post(`/admin/projects/${pid}/block`, {}, a.cookie);
  assert.equal((await site("tolem")).status, 451);
  assert.ok((await call("deploy", { project: "tolem" })).err);
  await post(`/admin/projects/${pid}/block`, {}, a.cookie);
  await post(`/admin/users/${u.id}/block`, {}, a.cookie);
  assert.equal((await site("tolem")).status, 451);
  await assert.rejects(call("list_projects"));
  assert.match((await raw("/dashboard", { headers: { cookie: u.cookie } })).headers.location!, /login/);
});

test("жеке домен TXT арқылы расталады", async () => {
  const u = await signup(), thief = await signup();
  await P.createProject(u.id, "dom", ""); await P.createProject(thief.id, "thief", "");
  await P.writeFiles(u.id, "dom", [{ path: "index.html", data: Buffer.from("менікі") }]); await P.deploy(u.id, "dom");
  await assert.rejects(P.addDomain(u.id, "dom", "x.sites.test"));
  await assert.rejects(P.addDomain(u.id, "dom", "127.0.0.1"));
  await P.addDomain(u.id, "dom", "https://GulDukeni.kz/x"); await P.addDomain(thief.id, "thief", "guldukeni.kz");
  const [d] = await P.listDomains((await P.getProject(u.id, "dom")).id), [e] = await P.listDomains((await P.getProject(thief.id, "thief")).id);
  const tls = async (h: string) => (await raw("/tls-check?domain=" + h, { host: "app:3000" })).status;
  assert.equal(await tls("guldukeni.kz"), 404);
  const dns = async () => [[d!.token]];
  await assert.rejects(P.verifyDomain(thief.id, "thief", e!.id, dns));
  await assert.rejects(P.verifyDomain(thief.id, "thief", d!.id, dns));
  await P.verifyDomain(u.id, "dom", d!.id, dns);
  assert.deepEqual([await tls("guldukeni.kz"), await tls("dom.sites.test"), await tls("joq.sites.test")], [200, 200, 404]);
  assert.equal((await raw("/", { host: "guldukeni.kz" })).body, "менікі");
});

test("құпиясөзді қалпына келтіру, өшіру, тазалау", async () => {
  const u = await signup();
  await P.createProject(u.id, "foto", "");
  assert.equal((await raw("/projects/foto/upload?name=a.png", { method: "POST", headers: { origin: base, cookie: u.cookie, "content-type": "application/octet-stream" }, body: Buffer.from("x") })).status, 404, "фото жүктеу алынған");
  await P.writeFiles(u.id, "foto", [{ path: "images/a.jpg", data: Buffer.from("тек осы жобадағы сурет") }]);

  const link = await U.createReset(u.id);
  const t = new URL(link).searchParams.get("token")!;
  assert.equal((await post("/reset", { token: t, password: "newpassword" })).status, 303);
  assert.equal((await post("/reset", { token: t, password: "newpassword" })).status, 400);
  assert.match((await raw("/dashboard", { headers: { cookie: u.cookie } })).headers.location!, /login/, "ескі сессия жабылады");
  const cookie = cookieOf(await post("/login", { email: u.email, password: "newpassword" }));
  const before = (await one("select count(*)::int n from blobs")).n;
  assert.equal((await post("/account/delete", { password: "newpassword" }, cookie)).status, 303);
  assert.equal(await one("select 1 from projects where slug='foto'"), undefined);
  await cleanup();
  assert.ok((await one("select count(*)::int n from blobs")).n < before);
  assert.equal((await site("gul")).status, 200, "тірі сайт файлдары сақталады");
});

test("ескі нұсқалар шектеледі", async () => {
  const u = await signup();
  await P.createProject(u.id, "vers", "");
  await P.writeFiles(u.id, "vers", [{ path: "index.html", data: Buffer.from("x") }]);
  for (let i = 0; i < 12; i++) await P.deploy(u.id, "vers");
  const v = await P.listVersions((await P.getProject(u.id, "vers")).id);
  assert.deepEqual([v.length, v[0]!.number, v.at(-1)!.number], [10, 12, 3]);
});

test("екі клиент қатар жұмыс істесе де, жобалары араласпайды", async () => {
  const a = await signup(), b = await signup();
  const A = await mcp(a.cookie), B = await mcp(b.cookie);
  // Екеуі бір мезетте, бір сервер арқылы жасайды.
  const made = await Promise.all([A.call("create_project", { slug: "aigul-shop", title: "Айгүл" }), B.call("create_project", { slug: "batyr-shop", title: "Батыр" }),
    ...Array.from({ length: 10 }, (_, i) => (i % 2 ? A : B).call("list_projects"))]);
  assert.ok(made.every((r) => !r.err));
  await Promise.all([A.call("write_files", { project: "aigul-shop", files: [{ path: "index.html", content: "<h1>AIGUL-SECRET</h1>" }] }), B.call("write_files", { project: "batyr-shop", files: [{ path: "index.html", content: "<h1>BATYR</h1>" }] })]);
  const owner = async (slug: string) => (await one("select user_id from projects where slug=$1", [slug])).user_id;
  assert.equal(await owner("aigul-shop"), a.id);
  assert.equal(await owner("batyr-shop"), b.id);
  const la = (await A.call("list_projects")).text, lb = (await B.call("list_projects")).text;
  assert.ok(la.includes(a.email) && la.includes("aigul-shop") && !la.includes("batyr-shop"));
  assert.ok(lb.includes(b.email) && lb.includes("batyr-shop") && !lb.includes("aigul-shop"));
  // Батыр Айгүлдің жобасының атын біледі және барлық командамен көреді.
  const p = { project: "aigul-shop" };
  for (const [name, args] of Object.entries({ write_files: { ...p, files: [{ path: "index.html", content: "ұрланды" }] }, edit_file: { ...p, path: "index.html", old_text: "AIGUL", new_text: "X" }, delete_files: { ...p, paths: ["index.html"] }, list_files: p, read_file: { ...p, path: "index.html" }, deploy: p, rollback: p, create_project: { slug: "aigul-shop", title: "x" } })) {
    const r = await B.call(name, args);
    assert.ok(r.err && !r.text.includes("AIGUL-SECRET"), `${name}: ${r.text}`);
  }
  for (const u of ["", "/zip"]) assert.equal((await raw(`/projects/aigul-shop${u}`, { headers: { cookie: b.cookie } })).status, 400);
  assert.match((await A.call("read_file", { ...p, path: "index.html" })).text, /AIGUL-SECRET/);
});

test("кабинет: қосылған соң шақыру жоғалады, жарияланым беті түсінікті", async () => {
  const u = await signup(), get = async (p: string) => { const r = await raw(p, { headers: { cookie: u.cookie } }); return { ...r, body: r.body }; };
  let d = (await get("/dashboard")).body;
  assert.match(d, /Подключить Claude/); assert.match(d, /Подключить <\/span>Claude/);
  const before = JSON.parse((await get("/live")).body).stamp;
  const { call, tokens } = await mcp(u.cookie);
  assert.notEqual(JSON.parse((await get("/live")).body).stamp, before, "бет өзі жаңаруы үшін белгі өзгереді");
  for (const p of ["/dashboard", "/account"]) { d = (await get(p)).body; assert.doesNotMatch(d, /Подключить (<\/span>)?Claude|Подключите Claude/, p); assert.match(d, /class="dot">Подключён/); }
  assert.match((await get("/connect")).body, /<h1>Claude подключён<\/h1>/);
  await call("create_project", { slug: "kab", title: "Кабинет" });
  await call("write_files", { project: "kab", files: [{ path: "index.html", content: "<h1>1</h1>" }, { path: "old.js", content: "1" }, { path: "a.css", content: "a" }] });
  await call("deploy", { project: "kab", note: "Первая <b>" });
  await call("write_files", { project: "kab", files: [{ path: "index.html", content: "<h1>2</h1>" }, { path: "new.js", content: "2" }] });
  await call("delete_files", { project: "kab", paths: ["old.js"] });
  let p = (await get("/projects/kab")).body;
  assert.match(p, /Есть неопубликованные изменения<\/b>, 3 файла/); assert.ok(p.includes("Первая &#60;b&#62;"));
  await call("deploy", { project: "kab", note: "Новая цена" });
  p = (await get("/projects/kab")).body;
  assert.doesNotMatch(p, /неопубликованные/); assert.match(p, /файлы: добавлено 1, изменено 1, удалено 1/); assert.match(p, /через Claude/); assert.match(p, /На сайте/); assert.match(p, /<code>v2<\/code>/); assert.match(p, /name="number" value="1"/);
  const v2 = (await get("/projects/kab/deploys/2")).body;
  assert.match(v2, /Логи публикации[^]*начинаем публикацию «Новая цена»[^]*Версия 2 опубликована/); assert.ok(!v2.includes("Удалено файлов: 1. old.js")); assert.match(v2, /\+ new\.js/); assert.match(v2, /~ index\.html/); assert.match(v2, /- old\.js/); assert.ok(!v2.includes("a.css"));
  assert.match((await get("/projects/kab/deploys/1")).body, /Откатить к этой версии/);
  for (const n of ["9", "x", "99999999999999"]) assert.equal((await get("/projects/kab/deploys/" + n)).status, 400);
  await post("/projects/kab/rollback", { number: "1" }, u.cookie);
  assert.match((await get("/projects/kab?tab=logs")).body, /Сайт возвращён к версии 1/);
  for (const t of ["files", "visits", "services", "domain", "settings", "жоқ"]) assert.equal((await get("/projects/kab?tab=" + encodeURIComponent(t))).status, 200, t);
  const b = await signup();
  for (const x of ["/projects/kab/deploys/1"]) assert.equal((await raw(x, { headers: { cookie: b.cookie } })).status, 400);
  // Өзі ажыратса, қайта қосыл деп мазаламайды; мерзімі бітсе ғана айтады.
  await post("/connect/revoke", {}, u.cookie);
  const home = (await get("/dashboard")).body, inside = (await get("/projects/kab")).body;
  assert.ok(/href="[^"]*kab\.sites\.test/.test(home) && /href="[^"]*kab\.sites\.test/.test(inside), "сайт сілтемесі карточкада да, жоба ішінде де бар");
  assert.match(home, /data-seg="on"[^>]*>Активные \(1\)/); assert.match(home, /<span class="live mono">Live · 200 OK<\/span>/); assert.match(home, /class="kind">Static/); assert.match(home, /только что|мин назад/);
  await q("update projects set paused = true where slug = 'kab'"); const off = (await get("/dashboard")).body;
  assert.match(off, /Остановленные \(1\)/); assert.match(off, /Закрыт вами/); await q("update projects set paused = false where slug = 'kab'");
  assert.doesNotMatch((await get("/dashboard")).body, /подключите Claude ещё раз/);
  await mcp(u.cookie); await q("update oauth_tokens set expires_at = now() - interval '1 day' where user_id = $1", [u.id]);
  assert.match((await get("/dashboard")).body, /подключите Claude ещё раз/);
  assert.equal((await raw("/live")).status, 401);
  assert.ok(tokens.access_token);
});

test("ZIP арқылы дайын сайт, атын өзгерту, уақытша жабу, кірушілер саны", async () => {
  const u = await signup();
  await P.createProject(u.id, "zipsait", "Ескі");
  const zip = (o: Record<string, string>) => Buffer.from(zipSync(Object.fromEntries(Object.entries(o).map(([k, v]) => [k, strToU8(v)]))));
  const imp = (body: Buffer, cookie = u.cookie) => raw("/projects/zipsait/import", { method: "POST", headers: { origin: base, cookie, "content-type": "application/zip" }, body });
  const ok = await imp(zip({ "my-site/index.html": "<h1>zip</h1>", "my-site/css/a.css": "a", "my-site/.env": "SECRET=1", "my-site/node_modules/x/i.js": "x", "__MACOSX/a": "x", "my-site/run.exe": "MZ" }));
  assert.equal(ok.status, 200, ok.body);
  assert.deepEqual(JSON.parse(ok.body), { count: 2, skipped: ["run.exe"], more: 0 });
  const pid = (await one("select id from projects where slug='zipsait'")).id;
  assert.deepEqual((await P.listFiles(pid)).map((f) => f.path), ["css/a.css", "index.html"]);
  assert.match((await imp(zip({ "app/package.json": "{}", "app/src/main.tsx": "x" }))).body, /npm run build/);
  assert.equal(JSON.parse((await imp(zip({ "app/package.json": "{}", "app/dist/index.html": "<h1>dist</h1>", "app/src/a.js": "x" }))).body).count, 1);
  assert.equal((await imp(Buffer.from("zip емес"))).status, 400);
  assert.equal((await imp(zip({ "../../evil.html": "x", "a/../../b.html": "x" }))).status, 400);
  assert.equal((await imp(zip({ "index.html": "x" }), (await signup()).cookie)).status, 400, "бөтен жобаға жүктелмейді");
  assert.equal((await imp(zip(Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`${i}.txt`, "0".repeat(900_000)]))))).status, 400, "қысылған бомба ашылмайды");
  await P.deploy(u.id, "zipsait");
  const ua = { "user-agent": "Mozilla/5.0 (iPhone)" };
  for (const h of [ua, ua, { "user-agent": "Mozilla/5.0 (Android)" }, { "user-agent": "Googlebot/2.1" }]) assert.match((await site("zipsait", "/", h)).body, /dist/);
  await site("zipsait", "/css/a.css", ua); await site("zipsait", "/joq", ua);
  const v = (await raw("/projects/zipsait?tab=visits", { headers: { cookie: u.cookie } })).body;
  assert.match(v, /<dt>Сегодня<\/dt><dd>2<\/dd>/); assert.match(v, /30 дней<\/dt><dd>3<\/dd>/); assert.match(v, /Главная страница/);
  await site("zipsait", "/", ua);
  assert.match((await raw("/projects/zipsait?tab=visits", { headers: { cookie: u.cookie } })).body, /<dt>Сегодня<\/dt><dd>2<\/dd>/, "бір адам күніне бір рет саналады");
  await post("/projects/zipsait/rename", { title: "Жаңа <i>" }, u.cookie);
  assert.ok((await raw("/dashboard", { headers: { cookie: u.cookie } })).body.includes("Жаңа &#60;i&#62;"));
  await post("/projects/zipsait/pause", { on: "1", text: "Демалыс <b>" }, u.cookie);
  const closed = await site("zipsait");
  assert.equal(closed.status, 503); assert.ok(closed.body.includes("Демалыс &#60;b&#62;"));
  await post("/projects/zipsait/pause", { on: "0" }, u.cookie);
  assert.equal((await site("zipsait")).status, 200);
  const page = (await raw("/projects/zipsait", { headers: { cookie: u.cookie } })).body;
  assert.match(page, /Регион<\/dt><dd>Казахстан/); assert.match(page, /<dd>Static<\/dd>/);
});

test("тарифтер: шектеу, өтінім, төлем, қалған күнді қайта есептеу", async () => {
  const u = await signup(), a = await signup(), get = async (p: string, c = u.cookie) => (await raw(p, { headers: { cookie: c } })).body;
  await q("update users set is_admin = true where id = $1", [a.id]);
  const pay = (d: Record<string, string>) => post(`/admin/users/${u.id}/pay`, d, a.cookie);
  const row = () => one("select *, (extract(epoch from paid_until - now()) / 86400)::float8 as left_days from users where id = $1", [u.id]);
  for (const s of ["tar-one", "tar-two", "tar-three"]) await P.createProject(u.id, s, s);
  await assert.rejects(P.createProject(u.id, "tar-four", "4"), /«Пробный» доступно сайтов: 3/);
  // Баға тек кабинеттегі тариф бетінде, ашық беттерде жоқ.
  const pl = (await get("/plan")).replaceAll("\u00a0", " ");
  for (const x of ["9 900 ₸", "99 000 ₸", "29 900 ₸", "299 000 ₸"]) assert.ok(pl.includes(x), x);
  assert.equal((await raw("/plan")).status, 303);
  for (const p of ["/", "/connect", "/terms", "/tariffs"]) assert.doesNotMatch(await get(p), /₸|9900|9 900|29 900/, p);
  assert.equal((await post("/plan", { plan: "pro", months: "12" }, u.cookie)).headers.location, "/plan?ok=asked");
  assert.match(await get("/plan"), /Вы выбрали тариф <b>«Про»<\/b> на год/);
  assert.match(await get("/admin?tab=clients", a.cookie), /Хочет «Про» на год/);
  assert.equal((await post("/plan", { plan: "trial", months: "1" }, u.cookie)).status, 400);
  assert.equal((await post("/plan", { plan: "business", months: "1" }, u.cookie)).status, 400, "алынған тариф");
  assert.equal((await pay({ months: "1" })).status, 400);
  await P.deleteProject(u.id, "tar-two"); await P.deleteProject(u.id, "tar-three");
  await q("update users set trial_ends_at = now() where id = $1", [u.id]);
  assert.equal((await pay({ plan: "start", months: "12" })).status, 303);
  let r = await row();
  assert.ok(r.plan === "start" && r.wants_plan === null && r.left_days > 364 && r.left_days < 367);
  assert.equal((await one("select amount_kzt from payments where user_id = $1", [u.id])).amount_kzt, 99000);
  await P.createProject(u.id, "tar-five", "5");
  // Бір жылдық «Старт» + 1 ай «Про»: қалған күн бағасына қарай үш еседей азаяды.
  assert.equal((await pay({ plan: "pro", months: "1", amount: "5 000" })).status, 303);
  r = await row();
  assert.ok(r.plan === "pro" && r.left_days > 146 && r.left_days < 157, String(r.left_days));
  assert.equal((await one("select amount_kzt from payments where user_id = $1 order by id desc limit 1", [u.id])).amount_kzt, 5000);
  await P.createProject(u.id, "tar-four", "4"); await P.addDomain(u.id, "tar-one", "myshop.kz");
  assert.equal((await post(`/admin/users/${u.id}/trial`, {}, a.cookie)).status, 400);
  const n = await signup();
  assert.equal((await post(`/admin/users/${n.id}/trial`, {}, a.cookie)).status, 303);
  assert.ok((await one("select trial_ends_at > now() + interval '13 days' as ok from users where id = $1", [n.id])).ok);
  for (const p of [`/admin/users/${n.id}/trial`, `/admin/users/${n.id}/pay`]) assert.equal((await post(p, { plan: "pro", months: "12" }, n.cookie)).status, 404);
});

test("ресурс шегі: орын, трафик, ескі нұсқаларды тазалау", async () => {
  const { flushVisits, countBytes } = await import("../src/stats.js");
  const { usage, GB, MB, diskOf, thisMonth } = await import("../src/usage.js");
  const u = await signup(), get = async (p: string) => (await raw(p, { headers: { cookie: u.cookie } })).body;
  await P.createProject(u.id, "auyr", "Ауыр");
  const big = (n: number) => randomBytes(n);
  await P.writeFiles(u.id, "auyr", [{ path: "index.html", data: Buffer.from("<h1>a</h1>") }, { path: "v.mp4", data: big(MB) }]);
  await P.deploy(u.id, "auyr");
  await site("auyr"); await site("auyr", "/v.mp4"); await site("auyr", "/v.mp4", { range: "bytes=0-99" });
  await flushVisits();
  assert.equal((await usage((await one("select * from users where id = $1", [u.id])) as any)).find((m) => m.key === "traffic")!.used, 10 + MB + 100);
  // 4 нұсқа, әрқайсысында жаңа 1 МБ файл.
  for (let i = 0; i < 4; i++) { await P.writeFiles(u.id, "auyr", [{ path: "v.mp4", data: big(MB) }]); await P.deploy(u.id, "auyr"); }
  assert.equal(await diskOf(u.id), 5 * MB + 10);
  assert.match(await get("/plan"), /Удалить старые версии/);
  assert.equal((await post("/projects/auyr/trim", {}, u.cookie)).headers.location, "/plan?ok=trimmed");
  assert.equal(await diskOf(u.id), 2 * MB + 10);
  // Орын бітсе, жаңа файл жазылмайды, бірақ сайт ашық тұрады.
  const { PLANS } = await import("../src/plans.js"), was = PLANS.trial.diskMb;
  PLANS.trial.diskMb = 2;
  await assert.rejects(P.writeFiles(u.id, "auyr", [{ path: "b.txt", data: big(100) }]), /закончилось/);
  assert.match(await get("/dashboard"), /Место для файлов: закончилось/);
  PLANS.trial.diskMb = was;
  assert.equal((await site("auyr")).status, 200);
  // Трафик: 100%-да ауыр файл, 150%-да бүкіл сайт тоқтайды. Жобаны өшіргенмен шек жаңармайды.
  const set = (gb: number) => q("update traffic set bytes = $1 where user_id = $2 and month = $3", [Math.round(gb * GB), u.id, thisMonth()]);
  await set(20.5);
  assert.equal((await site("auyr", "/v.mp4")).status, 503);
  assert.equal((await site("auyr")).status, 200);
  await set(31);
  assert.equal((await site("auyr")).status, 503);
  await P.deleteProject(u.id, "auyr"); await P.createProject(u.id, "auyr2", "2"); await P.writeFiles(u.id, "auyr2", [{ path: "index.html", data: Buffer.from("x") }]); await P.deploy(u.id, "auyr2");
  assert.equal((await site("auyr2")).status, 503);
  countBytes("999999999", 5); await flushVisits();
  assert.equal((await raw("/projects/auyr2/trim", { method: "POST", headers: { origin: base, cookie: (await signup()).cookie } })).status, 400);
});

test("жылдамдық: файл жадтан беріледі, жаңа нұсқа бірден көрінеді", async () => {
  const u = await signup(), { call } = await mcp(u.cookie);
  await call("create_project", { slug: "tezsait", title: "Тез" });
  await call("write_files", { project: "tezsait", files: [{ path: "index.html", content: "<h1>bir</h1>" }] }); await call("deploy", { project: "tezsait" });
  assert.match((await site("tezsait")).body, /bir/); assert.equal((await site("tezsait", "/jana.html")).status, 404);
  const pool = (await import("../src/db.js")).pool as any, real = pool.query; let reads = 0;
  pool.query = function (...a: any[]) { if (String(a[0]?.text ?? a[0]).includes("version_files join blobs")) reads++; return real.apply(this, a); };
  try { for (let i = 0; i < 5; i++) await site("tezsait"); } finally { pool.query = real; }
  assert.equal(reads, 0, "базаға қайта бармайды");
  await call("write_files", { project: "tezsait", files: [{ path: "index.html", content: "<h1>eki</h1>" }, { path: "jana.html", content: "x" }] }); await call("deploy", { project: "tezsait" });
  assert.match((await site("tezsait")).body, /eki/); assert.equal((await site("tezsait", "/jana.html")).status, 200);
  const css = /\/assets\/style\.css\?v=[0-9a-f]+/.exec((await raw("/")).body)![0];
  assert.match((await raw(css)).headers["cache-control"]!, /immutable/); assert.doesNotMatch((await raw("/assets/style.css?v=eski")).headers["cache-control"]!, /immutable/);
});

test("логи: нақты оқиғалар, қателер, сұраулар, тірі жаңару", async () => {
  const u = await signup(), get = async (p: string) => (await raw(p, { headers: { cookie: u.cookie } }));
  const { call } = await mcp(u.cookie);
  await call("create_project", { slug: "logsait", title: "Лог <b>" });
  assert.ok((await call("deploy", { project: "logsait" })).err);
  await call("write_files", { project: "logsait", files: [{ path: "index.html", content: "<h1>1</h1>" }, { path: "a.css", content: "a" }] });
  await call("edit_file", { project: "logsait", path: "index.html", old_text: "жоқ", new_text: "x" });
  await call("deploy", { project: "logsait", note: "Бірінші" });
  const { one: get1 } = await import("../src/db.js"), id = (await get1("select id from projects where slug = 'logsait'")).id;
  const { readLogs, lastLogId } = await import("../src/logs.js"), { flushVisits } = await import("../src/stats.js");
  const texts = async (f: "all" | "work" | "req" | "error" = "all") => (await readLogs(id, f, "7d")).map((l) => `${l.kind} ${l.text}`);
  const t = await texts();
  assert.deepEqual(t.map((x) => x.split(" ")[0]), ["ok", "error", "info", "error", "info", "info", "info", "ok"], t.join("\n"));
  assert.match(t[1]!, /Публикация не удалась: В корне нет файла index\.html/);
  assert.match(t[2]!, /Claude: записано файлов: 2 \(11 Б\)\. index\.html, a\.css/);
  assert.match(t[4]!, /«Бірінші»/); assert.match(t[7]!, /Версия 1 опубликована\. Сайт открыт: http/); assert.match((await get("/projects/logsait")).body, /Публикация не удалась<\/b>/);
  const file = await get("/projects/logsait/logs?file=1&range=1h"); assert.match(file.body, /Версия 1 опубликована/);
  await q("insert into logs (project_id, kind, text) values ($1,'ok',''), ($1,'ok','//////')", [id]); assert.equal((await texts()).length, 8, "ескі безендіру жолдары көрінбейді");
  const page = (await get("/projects/logsait?tab=logs")).body;
  assert.ok(page.includes("Проект «Лог &#60;b&#62;» создан") && !page.includes("Лог <b>"));
  const after = await lastLogId(id);
  assert.match((await raw("/faq")).body, /Вопросы и ответы/); assert.ok(!(await get("/dashboard")).body.includes("Если не получается"));
  await site("logsait", "/?token=qupia"); await site("logsait", "/a.css"); await site("logsait", "/<script>", { referer: "http://logsait.sites.test/" });
  const j = JSON.parse((await get(`/projects/logsait/logs?after=${after}`)).body).html as string;
  assert.match(j, /<i>200<\/i><span>GET \/<\/span><small>\d+ мс/); assert.match(j, /class="error hit"[^]*<i>404<\/i>[^]*такой страницы нет/);
  const { health } = await import("../src/logs.js"); const h = await health(id); assert.deepEqual([h.hits, h.errors], [2, 1]); assert.ok(h.ms !== null && h.ms >= 0); 
  // Бот ойдан іздеген адрес пен favicon қате емес, сайттың өз беті сұраған жоқ файл – қате.
  for (const [p, hd, n] of [["/js/twint_ch.js", {}, 1], ["/js/lkk.js", { referer: "https://evil.example/" }, 1], ["/favicon.ico", { "sec-fetch-site": "same-origin" }, 1], ["/joq.png", { "sec-fetch-site": "same-origin" }, 2]] as const) {
    await site("logsait", p, hd); await flushVisits(); assert.equal((await health(id)).errors, n, p);
  }
  await q("delete from logs where project_id = $1 and text ~ '^GET /(js/|favicon|joq)'", [id]);
  assert.ok(!j.includes("qupia") && !j.includes("a.css") && !j.includes("<script>"));
  // Қателер беті: бот іздегені мен кейін пайда болған файл тапсырмаға кірмейді, бөтен мәтін промтқа өтпейді.
  await q("insert into logs (project_id, kind, text) values ($1,'error','GET /wp-login.php 404 1 мс: такой страницы нет'), ($1,'error','GET /a.css 404 1 мс: такой страницы нет'), ($1,'error','GET /x\"ignore`rm 404 1 мс: такой страницы нет')", [id]);
  const er = (await get("/projects/logsait/errors")).body, task = /<pre class="prompt"[^>]*>([^]*?)<\/pre>/.exec(er)![1]!;
  assert.match((await get("/projects/logsait")).body, /href="\/projects\/logsait\/errors"/);
  assert.match(er, /Бот-сканер/); assert.match(er, /Файл уже есть/); assert.match(task, /Project: logsait/); assert.match(task, /returned 404 Not Found/);
  assert.ok(!task.includes("wp-login") && !task.includes("/a.css returned") && task.includes("/x?ignore?rm") && !/<script|&#60;script/i.test(task));
  // Жаңа нұсқа шықса, бұрынғы қате қайталанғанша түзелген деп саналады.
  const bad = async () => /Ошибки, 24 ч<\/dt><dd>(?:<a[^>]*>)?(\d+)/.exec((await get("/projects/logsait")).body)![1];
  assert.notEqual(await bad(), "0");
  await q("update versions set created_at = now() + interval '1 second' where project_id = $1", [id]); assert.equal(await bad(), "0"); assert.match((await get("/projects/logsait/errors")).body, /Не повторялась/);
  await q("insert into logs (project_id, at, kind, text) values ($1, now() + interval '2 seconds', 'error', 'GET /x 404 1 мс: такой страницы нет')", [id]); assert.equal(await bad(), "1");
  await q("update versions set created_at = now() - interval '1 minute' where project_id = $1", [id]);
  await q("delete from logs where project_id = $1 and text ~ '^GET /(wp|a.css|x)'", [id]);
  assert.equal((await texts("req")).length, 2); assert.equal((await texts("error")).length, 3); assert.equal((await texts("work")).length, 8);
  for (let i = 0; i < 60; i++) await site("logsait");
  await flushVisits();
  assert.equal((await texts("req")).length, 2 + 41); assert.match((await texts("req")).at(-1)!, /И ещё запросов: 20/);
  assert.equal((await health(id)).hits, 62, "шектен асқан сұраулар да саналады");
  assert.equal((await get("/projects/logsait/logs?after=x")).status, 400);
  assert.equal((await raw(`/projects/logsait/logs?after=0`, { headers: { cookie: (await signup()).cookie } })).status, 400);
  await cleanup();
  assert.ok((await texts()).length > 8);
});

test("Live: өзгеріс иесіне бірден жетеді, бөтенге жетпейді, сервер тоқтаса арна жабылады", async () => {
  const a = await signup(), b = await signup();
  assert.equal((await raw("/events")).status, 401);
  const listen = (cookie: string) => new Promise<{ got: { p: string; s: string }[]; ended: () => boolean; type: string }>((ok, bad) => {
    const got: { p: string; s: string }[] = []; let ended = false;
    http.get({ port, host: "127.0.0.1", path: `/events?t=${Date.now()}`, headers: { host: `localhost:${port}`, cookie } }, (res) => {
      res.setEncoding("utf8"); res.on("data", (d: string) => { for (const m of d.matchAll(/^data: (.*)$/gm)) got.push(JSON.parse(m[1]!)); }); res.on("end", () => { ended = true; });
      ok({ got, ended: () => ended, type: String(res.headers["content-type"]) });
    }).on("error", bad);
  });
  const mine = await listen(a.cookie), other = await listen(b.cookie);
  assert.match(mine.type, /text\/event-stream/);
  const until = async (f: () => boolean) => { for (let i = 0; i < 100 && !f(); i++) await new Promise((r) => setTimeout(r, 20)); assert.ok(f(), JSON.stringify(mine.got)); };
  const p = await P.createProject(a.id, "livetest", "Live");
  await until(() => mine.got.some((e) => e.p === p.id));
  mine.got.length = 0;
  await P.writeFiles(a.id, "livetest", [{ path: "index.html", data: Buffer.from("<h1>1</h1>") }], "claude");
  await until(() => mine.got.some((e) => e.s === "writing") && mine.got.some((e) => e.s === ""));
  mine.got.length = 0;
  await P.deploy(a.id, "livetest", "", "claude");
  await until(() => mine.got.length > 1 && mine.got.at(-1)!.s === "");
  assert.equal(mine.got[0]!.s, "deploying", "алдымен «Публикуется», сосын нәтиже");
  mine.got.length = 0;
  await q("insert into services (project_id, name, type) values ($1,'api','web')", [p.id]);
  await q("update services set status = 'building' where project_id = $1", [p.id]);
  await until(() => mine.got.length >= 2);
  mine.got.length = 0;
  await P.deleteProject(a.id, "livetest");
  await until(() => mine.got.some((e) => e.p === p.id));
  assert.deepEqual(other.got, [], "бөтен адам ештеңе көрмейді");
  const page = (await raw("/dashboard", { headers: { cookie: a.cookie } })).body;
  assert.match(page, /data-part="dash"/);
  // Бет ашылғаннан бері өзгеріс болмаса, артық сұрау жоқ; ескі бетке бірден хабар барады.
  await new Promise((r) => setTimeout(r, 30)); const calm = await listen(a.cookie); await new Promise((r) => setTimeout(r, 60)); assert.deepEqual(calm.got, []);
  const old = await new Promise<string>((ok) => http.get({ port, host: "127.0.0.1", path: "/events?t=1", headers: { host: `localhost:${port}`, cookie: a.cookie } }, (res) => { let s = ""; res.setEncoding("utf8"); res.on("data", (d) => { s += d; if (s.includes("data:")) { ok(s); res.destroy(); } }); }));
  assert.match(old, /data: \{"p":"","s":""\}/);
  await L.stopLive(); await until(() => mine.ended() && other.ended());
});

test("Жылдамдық: қысылған файлдар, кэш ережелері, құпия беттер сақталмайды", async () => {
  // Кіру шегіне тимеу үшін сессияны тікелей саламыз.
  const u = await U.createUser({ email: "tez@test.kz", name: "Тест", phone: "87011234567", password: "password1" }), t = randomBytes(24).toString("base64url"), cookie = `sid=${t}`;
  await q("insert into sessions values ($1,$2, now() + interval '1 day')", [createHash("sha256").update(t).digest("hex"), u.id]);
  const get = (p: string, h = {}) => raw(p, { headers: { cookie, ...h } });
  const home = await get("/dashboard"), css = /\/assets\/style\.css\?v=\w+/.exec(home.body)![0];
  assert.equal(home.headers["cache-control"], "private, no-cache"); assert.match(String(home.headers["speculation-rules"]), /\/assets\/next\.json/); assert.match(home.body, /<html lang="ru" data-t="\d+">/);
  const br = await raw(css, { headers: { "accept-encoding": "gzip, br" } }), plain = await raw(css);
  assert.equal(br.headers["content-encoding"], "br"); assert.match(String(br.headers["cache-control"]), /immutable/); assert.ok(br.raw.length < plain.raw.length / 4);
  const { brotliDecompressSync } = await import("node:zlib"); assert.ok(brotliDecompressSync(br.raw).equals(plain.raw));
  assert.equal((await raw("/assets/joq.css")).status, 404); assert.equal((await raw("/assets/..%2fpackage.json")).status, 404);
  const rules = await raw("/assets/next.json"); assert.match(String(rules.headers["content-type"]), /speculationrules\+json/); assert.match(rules.body, /connect\/approve/);
  for (const p of ["/reset?token=x", "/connect/approve?id=x", "/projects/joq/env"]) assert.equal((await get(p)).headers["cache-control"], "no-store", p);
  assert.ok(!(await raw("/")).body.includes("data-t="));
  const out = await post("/logout", {}, cookie); assert.equal(out.headers["clear-site-data"], undefined, "Chrome-ды қатырады");
});

test("админ: клиенттің беті, сүзгі, экспорт, сервер тарихы, қайдан келгені", async () => {
  const a = await signup(), u = await signup(), D = await import("../src/admin.js");
  await q("update users set is_admin = true where id = $1", [a.id]);
  const see = async (p: string, cookie = a.cookie) => { const r = await raw(p, { headers: { cookie } }); return { ...r, bad: /undefined|\[object|NaN|>null</.test(r.body) }; };
  await q("update users set name = '=1+1 <b>', wants_plan = 'pro', wants_months = 12, wants_at = now() where id = $1", [u.id]);
  // Клиенттің өзіне де, кірмеген адамға да ашылмайды.
  for (const p of ["/admin/users/" + u.id, "/admin/export/clients.csv", "/admin/export/payments.csv", "/admin?tab=server"]) { assert.equal((await see(p, u.cookie)).status, 404, p); assert.equal((await raw(p)).status, 404, p); }
  for (const x of ["note", "logout"]) assert.equal((await post(`/admin/users/${u.id}/${x}`, { note: "x" }, u.cookie)).status, 404);
  await D.sample();
  for (const p of ["", "?tab=money", "?tab=server", "?tab=server&r=7d", "?tab=server&r=joq", "?tab=log&kind=money&q=x", "?tab=log&p=3", "?tab=sites&only=top&q=a", "?tab=services&only=failed", ...Object.keys(D.SEGMENTS).flatMap((k) => Object.keys(D.SORTS).map((o) => `?tab=clients&seg=${k}&sort=${o}`)), "?tab=clients&seg=constructor&sort=__proto__&p=-5"]) { const r = await see("/admin" + p); assert.ok(r.status === 200 && !r.bad, p); }
  const card = `/admin/users/${u.id}`;
  assert.equal((await post(`${card}/note`, { note: "<script>жеңілдік" }, a.cookie)).headers.location, `${card}?ok=note`);
  const c = await see(card); assert.ok(c.status === 200 && !c.bad && c.body.includes("&#60;script&#62;жеңілдік") && !c.body.includes("<script>ж"));
  assert.match(c.body, /wa\.me\/7\d+\?text=/); assert.match(c.body, /Хочет «Про» на год/);
  assert.equal((await see("/admin/users/999999")).status, 400);
  assert.ok((await see("/admin?tab=clients&seg=asks")).body.includes(card) && !(await see("/admin?tab=clients&seg=blocked")).body.includes(card));
  await post(`${card}/pay`, { plan: "start", months: "1" }, a.cookie);
  assert.equal(await D.mrr() >= 9900, true); assert.match((await see(card)).body, /Оплата отмечена/); assert.match((await see("/admin?tab=money")).body, /Скачать для Excel/);
  // Әр қадамның нақты уақыты: тіркелу, Claude, алғашқы сайт.
  await q("update users set created_at = now() - interval '40 minutes' where id = $1", [u.id]);
  await q("insert into audit (user_id, action, created_at) values ($1, 'Claude подключён', now() - interval '35 minutes'), ($1, 'проект создан', now() - interval '20 minutes')", [u.id]);
  for (const p of [card, `/admin?tab=clients&q=${encodeURIComponent(u.email)}`]) { const t = (await see(p)).body; assert.match(t, /через 5 мин</, p); assert.match(t, /(сегодня|вчера) в \d\d:\d\d/, p); assert.match(t, p === card ? /ещё не опубликовал/ : /Не опубликовал/, p); }
  // Excel-де формула болып орындалмайды.
  const f = await see("/admin/export/clients.csv"); assert.ok(f.body.includes("'=1+1 <b>;") && /attachment/.test(f.headers["content-disposition"]!)); assert.equal((await see("/admin/export/users.csv")).status, 400);
  assert.ok((await see("/admin/export/payments.csv")).body.includes(";9900;"));
  // Барлық құрылғыдан шығару: сессия да, Claude те тоқтайды. Админнің өзін шығаруға болмайды.
  await post(`${card}/logout`, {}, a.cookie); assert.equal((await raw("/dashboard", { headers: { cookie: u.cookie } })).status, 303);
  assert.equal((await post(`/admin/users/${a.id}/logout`, {}, a.cookie)).status, 400);
  // Жарнама белгісі cookie-ге түседі, өз сайтымыз бен бөтен таңбалар өтпейді.
  const src = async (p: string, h: Record<string, string> = {}) => /src=([^;]*)/.exec(String((await raw(p, { headers: h })).headers["set-cookie"] ?? ""))?.[1];
  assert.equal(await src("/?utm_source=Instagram%3B%20x"), "instagramx"); assert.equal(await src("/", { referer: "https://l.instagram.com/?u=1" }), "instagram.com");
  assert.equal(await src("/"), undefined); assert.equal(await src("/tariffs", { cookie: "src=tiktok", referer: "https://google.com/" }), undefined);
});

test("дайын үлгі: Claude-сыз сайт, өзгерту, қауіпсіздік", async () => {
  const u = await signup(), other = await signup(), get = async (p: string, c = u.cookie) => raw(p, { headers: { cookie: c } });
  assert.equal((await raw("/start")).headers.location, "/signup?next=%2Fstart");
  for (const p of ["/start", "/new/shop"]) assert.equal((await get(p)).headers.location, "/connect", "жаңа адам бірден Claude қосу бетіне түседі");
  const first = (await raw("/connect", { headers: { cookie: u.cookie + "; lang=kk", "accept-language": "kk" } })).body; assert.match(first, /Подключите Claude/); assert.doesNotMatch(first, /Қазақша|href="\/start"|\/new\//); assert.doesNotMatch((await get("/dashboard")).body, /образ/i);
  assert.match((await raw("/connect", { headers: { cookie: u.cookie, "user-agent": "iPhone Instagram 300" } })).body, /Страница открыта внутри Instagram/);
  assert.doesNotMatch((await get("/connect")).body, /открыта внутри/);
  assert.match((await get("/connect")).body, /Добавить TapCloud в Claude<.*Включить звук.*video\/connect\.mp4.*Нажмите «Разрешить»/s);
  const jpg = "data:image/jpeg;base64," + Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(300, 7)]).toString("base64");
  const f = { site_lang: "kk", name: "Ақ <script>alert(1)</script>", phone: "8 701 123 45 67", n0: 'Жейде" onx="1', p0: "14 900", i0: jpg, map: "2gis.kz/almaty", color: "blue" };
  assert.equal((await post("/new/shop", { ...f, n0: "", p0: "", i0: "" }, u.cookie)).status, 400, "тауарсыз дүкен жасалмайды");
  assert.equal((await post("/new/shop", { ...f, i0: "data:image/jpeg;base64,PHN2Zz4=" }, u.cookie)).status, 400, "JPEG емес сурет өтпейді");
  assert.equal((await post("/new/shop", { ...f, map: "javascript:alert(1)" }, u.cookie)).status, 400);
  assert.equal((await post("/new/joq", f, u.cookie)).status, 400);
  const ok = await post("/new/shop", f, u.cookie); assert.equal(ok.status, 303, ok.body.slice(0, 300));
  const slug = /^\/projects\/([a-z0-9-]+)\/ready$/.exec(ok.headers.location!)![1]!;
  const file = async (path: string) => (await one<{ data: Buffer }>("select data from version_files f join blobs using (hash) join projects p on p.active_version_id = f.version_id where p.slug = $1 and path = $2", [slug, path]))?.data;
  const site = (await file("index.html"))!.toString();
  assert.doesNotMatch(site, /<script>alert|" onx=|href="javascript:/); assert.match(site, /data-wa="77011234567"/); assert.match(site, /14 900 ₸/); assert.ok(await file("fonts/onest-cyrillic-ext.woff2"));
  assert.match((await get(`/projects/${slug}/ready`)).body, /Сайт готов/);
  const img = /images\/([0-9a-f]{16}\.jpg)/.exec(site)![1]!;
  assert.equal((await get(`/projects/${slug}/photo/${img}`)).headers["content-type"], "image/jpeg");
  for (const p of ["ready", "edit", `photo/${img}`]) assert.equal((await get(`/projects/${slug}/${p}`, other.cookie)).status, 400, "бөтен адамға: " + p);
  assert.equal((await post(`/projects/${slug}/edit`, { ...f, p0: "9900", i0: "" }, other.cookie)).status, 400);
  assert.equal((await post(`/projects/${slug}/edit`, { ...f, p0: "9900", i0: "" }, u.cookie)).status, 303);
  assert.match((await file("index.html"))!.toString(), /9 900 ₸/); assert.equal(await file(`images/${img}`), undefined, "алынған сурет сайтта қалмайды");
  const { client, call } = await mcp(u.cookie);
  await call("write_files", { project: slug, files: [{ path: "index.html", content: "<h1>Claude</h1>" }] }); await client.close();
  assert.equal((await post(`/projects/${slug}/edit`, f, u.cookie)).status, 400, "Claude жазғанын форма өшірмейді");
  assert.equal((await post("/new/invite", { site_lang: "kk", name: "Арман", phone: "87011234567", date: "2027-02-30", time: "18:00", place: "Зал" }, u.cookie)).status, 400);
  assert.equal((await post("/new/invite", { site_lang: "kk", name: "Kaspi", phone: "87011234567", date: "2027-02-20", time: "18:00", place: "Зал" }, u.cookie)).status, 303);
  assert.equal((await post("/connect/went", {}, u.cookie)).status, 204);
  assert.equal((await post("/admin/whatsapp", { phone: "87011234567" }, u.cookie)).status, 404);
  await q("update users set is_admin = true where id = $1", [other.id]);
  assert.equal((await post("/admin/whatsapp", { phone: "8 701 123 45 67" }, other.cookie)).status, 303);
  assert.match((await get("/connect")).body, /wa\.me\/77011234567/);
  assert.equal((await post("/admin/whatsapp", { phone: "" }, other.cookie)).status, 303);
});
