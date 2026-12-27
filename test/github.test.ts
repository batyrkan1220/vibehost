import assert from "node:assert/strict";
import http from "node:http";
import { after, before, test } from "node:test";
import { FakeGitHub } from "./fake-github.js";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://postgres@127.0.0.1:5432/vibehost_test";
Object.assign(process.env, { BASE_URL: "http://localhost:3997", SITES_DOMAIN: "sites.test", SITES_PATH_MODE: "true", SECRETS_KEY: "k".repeat(40), GITHUB_API: "http://127.0.0.1:3996", GITHUB_WEB: "http://127.0.0.1:3996" });
const { pool, migrate, one } = await import("../src/db.js");
const { createApp } = await import("../src/app.js");
const G = await import("../src/github.js"), P = await import("../src/projects.js"), U = await import("../src/users.js");
const gh = new FakeGitHub();
let server: http.Server, user: Awaited<ReturnType<typeof U.createUser>>;
before(async () => {
  await pool.query("drop schema public cascade; create schema public"); await migrate();
  server = createApp().listen(3997); gh.server.listen(3996);
  user = await U.createUser({ email: "gh@test.kz", name: "Т", phone: "87011234567", password: "password1" });
});
after(async () => { for (const s of [server, gh.server]) { s.close(); s.closeAllConnections(); } await pool.end(); });
const files = async (id: string) => Object.fromEntries(await Promise.all((await P.listFiles(id)).map(async (f) => [f.path, (await P.readDraft(id, f.path)).toString()])));
const write = (slug: string, o: Record<string, string>) => P.writeFiles(user.id, slug, Object.entries(o).map(([path, t]) => ({ path, data: Buffer.from(t) })));
const send = (r: { body: string; sig: string }) => fetch("http://localhost:3997/github/webhook", { method: "POST", headers: { "x-github-event": "push", "x-hub-signature-256": r.sig }, body: r.body });
const until = async (fn: () => Promise<boolean>) => { for (let i = 0; i < 60; i++) { if (await fn()) return; await new Promise((ok) => setTimeout(ok, 50)); } assert.fail("күтілген өзгеріс болмады"); };
const version = async (id: string) => (await P.listVersions(id))[0]?.number ?? 0;

test("қосымша жасалады, кілттері шифрланып сақталады", async () => {
  await assert.rejects(G.connect(user.id, "ok"), /не настроен/);
  await G.createApp("good", user.id);
  assert.equal((await G.getApp())!.slug, "tap-deploy");
  assert.ok(!(await one<{ value: string }>("select value from settings"))!.value.includes("PRIVATE KEY"));
});

test("state бөтен адамға жарамайды", async () => {
  const s = G.makeState(user.id, "duken");
  assert.equal(G.readState(user.id, s), "duken");
  assert.throws(() => G.readState("999", s), /устарела/);
  assert.throws(() => G.readState(user.id, s.slice(0, -2) + "xx"), /устарела/);
});

test("аккаунт қосылғанда тек жаза алатын репозиторийлер шығады", async () => {
  gh.add("batyr/duken", { "README.md": "# Дүкен", "LICENSE": "MIT", "index.html": "v1", "css/a.css": "a", ".env": "S=1", "node_modules/x.js": "x" });
  gh.add("bireu/jabyq", { "index.html": "x" }, false);
  await assert.rejects(G.connect(user.id, "bad"), /не подтвердил/);
  gh.installed = false; assert.equal(await G.connect(user.id, "ok"), false);
  gh.installed = true; assert.equal(await G.connect(user.id, "ok"), true);
  assert.deepEqual((await G.getAccount(user.id))!.repos.map((r) => r.full_name), ["batyr/duken"]);
  await P.createProject(user.id, "duken", "Дүкен");
  await assert.rejects(G.linkRepo(user, "duken", { repoId: "101", branch: "", dir: "" }), /из списка/);
});

test("pull, push, қайшылық: ешкімнің өзгерісі байқаусыз жоғалмайды", async () => {
  const r = gh.repos.get("batyr/duken")!, p = await P.getProject(user.id, "duken");
  await G.linkRepo(user, "duken", { repoId: "100", branch: "", dir: "" });
  assert.equal((await G.pull(user.id, "duken")).count, 3);
  assert.deepEqual(await files(p.id), { "README.md": "# Дүкен", "css/a.css": "a", "index.html": "v1" });
  // Екі жақ әртүрлі файлды өзгертті: екеуі де сақталады.
  gh.commit(r, { "css/a.css": "a2" }, "түс");
  await write("duken", { "index.html": "v2", "jana.html": "j" });
  let st = await G.status((await G.getLink(p.id))!);
  assert.deepEqual([st.behind, st.ahead, st.conflicts], [["css/a.css"], ["index.html", "jana.html"], []]);
  assert.equal((await G.push(user.id, "duken", "мәтін")).count, 2);
  assert.deepEqual(gh.files(r), { "README.md": "# Дүкен", LICENSE: "MIT", "index.html": "v2", "css/a.css": "a2", ".env": "S=1", "node_modules/x.js": "x", "jana.html": "j" });
  st = await G.status((await G.getLink(p.id))!);
  assert.deepEqual([st.behind, st.ahead], [["css/a.css"], []]);
  await G.pull(user.id, "duken");
  assert.equal((await files(p.id))["css/a.css"], "a2");
  assert.equal((await G.push(user.id, "duken")).count, 0);
  // Өшіру екі бағытта да жүреді.
  await P.deleteFiles(user.id, "duken", ["jana.html"]); await G.push(user.id, "duken");
  assert.ok(!("jana.html" in gh.files(r)) && gh.files(r).LICENSE === "MIT");
  gh.commit(r, { "css/a.css": null }, "өшті"); await G.pull(user.id, "duken");
  assert.ok(!("css/a.css" in (await files(p.id))));
  // Бір файл екі жақта да өзгерді: адам таңдайды.
  gh.commit(r, { "index.html": "олар" }, "олар"); await write("duken", { "index.html": "біз" });
  await assert.rejects(G.pull(user.id, "duken"), /и в GitHub, и здесь: index.html/); await assert.rejects(G.push(user.id, "duken"), /и в GitHub, и здесь/);
  assert.equal((await files(p.id))["index.html"], "біз"); assert.equal(gh.files(r)["index.html"], "олар");
  await G.push(user.id, "duken", "біздікі", true);
  assert.equal(gh.files(r)["index.html"], "біз");
  gh.commit(r, { "index.html": "олар2" }, "x"); await write("duken", { "index.html": "біз2" }); await G.pull(user.id, "duken", true);
  assert.equal((await files(p.id))["index.html"], "олар2");
});

test("push келсе сайт жаңарады, қолтаңбасыз хабар өтпейді", async () => {
  const r = gh.repos.get("batyr/duken")!, p = await P.getProject(user.id, "duken");
  await G.setAuto(user.id, "duken", { pull: true, push: true });
  gh.commit(r, { "index.html": "v9" }, "Жаңа баға\n\nтолығырақ");
  const h = gh.hook(r);
  assert.equal((await send({ ...h, sig: "sha256=00" })).status, 401);
  assert.equal((await send(h)).status, 202);
  await until(async () => (await version(p.id)) === 1);
  const d = (await P.listVersions(p.id))[0]!;
  assert.deepEqual([d.note, d.source], ["Жаңа баға", "github"]);
  assert.equal((await files(p.id))["index.html"], "v9");
  // Claude жариялады: коммит өзі кетеді, ал сол коммиттің хабары сайтты қайта жарияламайды.
  await write("duken", { "index.html": "v10" }); await P.deploy(user.id, "duken", "Телефон ауысты", "claude");
  await until(async () => gh.files(r)["index.html"] === "v10");
  await until(async () => (await G.getLink(p.id))!.last_sha === r.refs.get("main"));
  assert.equal(r.commits.get(r.refs.get("main")!)!.message, "Телефон ауысты");
  assert.equal((await send(gh.hook(r))).status, 202);
  await new Promise((ok) => setTimeout(ok, 200));
  assert.equal(await version(p.id), 2);
  // Сервер ұйықтап қалып, хабар жетпесе де, кейін өзі алады.
  gh.commit(r, { "index.html": "v11" }, "түнде"); await pool.query("update github_links set checked_at = now() - interval '1 hour'");
  await G.catchUp();
  assert.equal(await version(p.id), 3);
  // Қайшылық болса, сайт өзгермейді, себебі жазылады.
  gh.commit(r, { "index.html": "олар" }, "x"); await write("duken", { "index.html": "біз" }); await send(gh.hook(r));
  await until(async () => (await G.getLink(p.id))!.error !== "");
  assert.equal(await version(p.id), 3);
});

test("бос репозиторий, жаңа тармақ, dist бумасы, қорғалған тармақ", async () => {
  const bos = gh.add("batyr/bos", null), kod = gh.add("batyr/kod", { "package.json": "{}", "src/a.ts": "x", "dist/index.html": "jinalgan" }), src = gh.add("batyr/src", { "package.json": "{}", "index.html": "vite" });
  await G.connect(user.id, "ok");
  await pool.query("update users set is_admin = true");
  await P.createProject(user.id, "bos", "Бос"); await write("bos", { "index.html": "алғашқы" });
  await G.linkRepo(user, "bos", { repoId: String(bos.id), branch: "", dir: "" });
  await assert.rejects(G.pull(user.id, "bos"), /пока пустая/);
  await G.push(user.id, "bos", "бастау");
  assert.equal(gh.files(bos)["index.html"], "алғашқы");
  await P.createProject(user.id, "kod", "Код");
  await G.linkRepo(user, "kod", { repoId: String(kod.id), branch: "", dir: "" });
  const kp = await P.getProject(user.id, "kod");
  assert.equal((await G.getLink(kp.id))!.dir, "dist");
  await G.pull(user.id, "kod"); assert.deepEqual(await files(kp.id), { "index.html": "jinalgan" });
  await write("kod", { "index.html": "2" }); await G.push(user.id, "kod");
  assert.deepEqual(gh.files(kod), { "package.json": "{}", "src/a.ts": "x", "dist/index.html": "2" });
  await G.linkRepo(user, "kod", { repoId: String(kod.id), branch: "sait", dir: "dist" });
  await write("kod", { "index.html": "3" }); await G.push(user.id, "kod");
  assert.equal(gh.files(kod, "sait")["dist/index.html"], "3"); assert.equal(gh.files(kod, "sait")["src/a.ts"], "x"); assert.equal(gh.files(kod)["dist/index.html"], "2");
  await assert.rejects(G.linkRepo(user, "kod", { repoId: String(src.id), branch: "", dir: "" }), /нужно собрать/);
  kod.protect = true; await write("kod", { "index.html": "4" });
  await assert.rejects(G.push(user.id, "kod"), /защищена/);
  kod.protect = false; assert.equal((await G.push(user.id, "kod")).count, 1);
  await assert.rejects(G.linkRepo(user, "kod", { repoId: String(kod.id), branch: "a..b", dir: "" }), /ветки/);
  await assert.rejects(G.linkRepo(user, "kod", { repoId: String(kod.id), branch: "", dir: "../x" }), /Папка/);
});
