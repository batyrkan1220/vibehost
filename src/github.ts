import { createHash, createHmac, createSign, randomBytes, timingSafeEqual } from "node:crypto";
import { config } from "./config.js";
import { audit, one, q } from "./db.js";
import { log } from "./logs.js";
import * as P from "./projects.js";
import { open, seal } from "./secrets.js";
import { plan, type User } from "./users.js";
import { UserError } from "./util.js";

/* GitHub App. Клиенттің токені сақталмайды: әр жұмысқа бір репозиторийге ғана жарайтын, бір сағаттық кілт алынады. */

export interface App { id: number; slug: string; name: string; client_id: string; client_secret: string; webhook_secret: string; pem: string; html_url: string }
export interface Repo { id: number; full_name: string; default_branch: string; private: boolean; installation_id: number }
export interface Account { login: string; repos: Repo[]; updated_at: Date }
export interface Link {
  project_id: string; repo_id: string; repo: string; installation_id: string; branch: string; dir: string;
  auto_pull: boolean; auto_push: boolean; last_sha: string; synced: Record<string, string>; synced_at: Date | null; error: string;
}
interface Commit { sha: string; message: string; author: string; at: Date; url: string }
export interface Status { behind: string[]; ahead: string[]; conflicts: string[]; commits: Commit[]; empty: boolean }

/* ---------- Қосымшаның өзі ---------- */
let cached: { at: number; app: App | null } | undefined;
export async function getApp(): Promise<App | null> {
  if (!config.envEnabled) return null;
  if (cached && Date.now() - cached.at < 30_000) return cached.app;
  const r = await one<{ value: string }>("select value from settings where key = 'github_app'");
  let app: App | null = null;
  try { if (r) app = JSON.parse(open(r.value)); } catch { console.error("GitHub кілті ашылмады: SECRETS_KEY өзгерген болуы мүмкін"); }
  cached = { at: Date.now(), app };
  return app;
}
const needApp = async (): Promise<App> => { const a = await getApp(); if (!a) throw new UserError("GitHub на платформе пока не настроен. Напишите в поддержку"); return a; };
/** Админ GitHub-та бір батырма басады, қалғанын осы сипаттама толтырады. */
export const manifest = () => JSON.stringify({
  name: `${config.brand} Deploy`, url: config.origin, description: "Публикация сайтов из репозитория и отправка изменений обратно",
  hook_attributes: { url: `${config.origin}/github/webhook`, active: true }, redirect_url: `${config.origin}/admin/github/created`, callback_urls: [`${config.origin}/github/callback`],
  public: true, request_oauth_on_install: true, default_permissions: { contents: "write", metadata: "read" }, default_events: ["push"],
});
export async function createApp(code: string, userId: string): Promise<void> {
  if (!config.envEnabled) throw new UserError("Сначала задайте SECRETS_KEY: без него ключи хранить нельзя");
  const a = await api<App>("POST", `/app-manifests/${encodeURIComponent(code)}/conversions`);
  const { id, slug, name, client_id, client_secret, webhook_secret, pem, html_url } = a;
  await q("insert into settings (key, value) values ('github_app', $1) on conflict (key) do update set value = excluded.value", [seal(JSON.stringify({ id, slug, name, client_id, client_secret, webhook_secret, pem, html_url }))]);
  cached = undefined; tokens.clear();
  await audit(userId, "GitHub настроен", slug);
}

/* ---------- Сұраулар ---------- */
class GitHubError extends UserError { constructor(message: string, readonly status: number) { super(message); } }
const why = (status: number, text: string): string =>
  status === 401 ? "GitHub не принял доступ. Подключите GitHub ещё раз"
  : status === 403 && /rate limit/i.test(text) ? "GitHub просит подождать: слишком много запросов. Попробуйте через несколько минут"
  : status === 403 ? "GitHub не разрешил это действие. Проверьте доступ к репозиторию и защиту ветки"
  : status === 404 ? "Репозиторий или ветка не найдены. Возможно, доступ отозван: обновите список репозиториев"
  : status === 422 && /protected|rule/i.test(text) ? "Ветка защищена правилами GitHub. Выберите другую ветку"
  : `GitHub ответил ошибкой ${status}. Попробуйте ещё раз`;
async function api<T>(method: string, path: string, o: { token?: string; body?: unknown; raw?: boolean } = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(config.githubApi + path, {
      method, signal: AbortSignal.timeout(20_000), redirect: method === "GET" ? "follow" : "error",
      headers: { accept: o.raw ? "application/vnd.github.raw+json" : "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": config.brand, ...(o.token && { authorization: `Bearer ${o.token}` }), ...(o.body !== undefined && { "content-type": "application/json" }) },
      ...(o.body !== undefined && { body: JSON.stringify(o.body) }),
    });
  } catch { throw new GitHubError("GitHub сейчас не отвечает. Попробуйте через минуту", 0); }
  if (!r.ok) throw new GitHubError(why(r.status, (await r.text()).slice(0, 2000)), r.status);
  return (o.raw ? Buffer.from(await r.arrayBuffer()) : r.status === 204 ? undefined : await r.json()) as T;
}
const b64 = (v: unknown) => Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString("base64url");
function appJwt(a: App): string {
  const now = Math.floor(Date.now() / 1000), head = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({ iat: now - 60, exp: now + 540, iss: String(a.client_id) })}`;
  return `${head}.${createSign("RSA-SHA256").update(head).sign(a.pem, "base64url")}`;
}
const tokens = new Map<string, { token: string; until: number }>();
/** Кілт тек осы бір репозиторийге және тек файлдарға жарайды. */
async function repoToken(l: Pick<Link, "installation_id" | "repo_id">): Promise<string> {
  const k = `${l.installation_id}:${l.repo_id}`, had = tokens.get(k);
  if (had && had.until > Date.now() + 120_000) return had.token;
  const t = await api<{ token: string; expires_at: string }>("POST", `/app/installations/${l.installation_id}/access_tokens`, { token: appJwt(await needApp()), body: { repository_ids: [Number(l.repo_id)], permissions: { contents: "write", metadata: "read" } } });
  if (tokens.size > 500) tokens.clear();
  tokens.set(k, { token: t.token, until: Date.parse(t.expires_at) });
  return t.token;
}
async function pool<T, R>(list: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = []; let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) { const k = i++; out[k] = await fn(list[k]!); } }));
  return out;
}

/* ---------- Клиенттің аккаунты ---------- */
const sign = (text: string) => createHmac("sha256", config.secretsKey).update("github-state:" + text).digest("base64url");
/** state бір адамға және 15 минутқа ғана жарайды: бөтен GitHub-ты біреудің кабинетіне тіркеп жіберу мүмкін болмайды. */
export const makeState = (userId: string, slug: string) => { const body = b64([slug, Date.now() + 900_000, randomBytes(9).toString("base64url")]); return `${body}.${sign(userId + ":" + body)}`; };
export function readState(userId: string, state: string): string {
  const [body = "", mac = ""] = state.split("."), want = Buffer.from(sign(userId + ":" + body)), got = Buffer.from(mac);
  if (want.length === got.length && timingSafeEqual(want, got)) { const [slug, until] = JSON.parse(Buffer.from(body, "base64url").toString()); if (until > Date.now()) return slug; }
  throw new UserError("Ссылка устарела. Нажмите «Подключить GitHub» ещё раз");
}
export const authorizeUrl = async (state: string) => `${config.githubWeb}/login/oauth/authorize?${new URLSearchParams({ client_id: (await needApp()).client_id, redirect_uri: `${config.origin}/github/callback`, state })}`;
export const installUrl = async (state: string) => `${config.githubWeb}/apps/${(await needApp()).slug}/installations/new?${new URLSearchParams({ state })}`;

/** Кодты пайдаланып, адам өзі жаза алатын репозиторийлерді ғана тіркейді. false: қосымша әлі орнатылмаған. */
export async function connect(userId: string, code: string): Promise<boolean> {
  const a = await needApp();
  let token = "";
  try {
    const r = await fetch(`${config.githubWeb}/login/oauth/access_token`, { method: "POST", signal: AbortSignal.timeout(20_000), headers: { accept: "application/json", "content-type": "application/json" }, body: JSON.stringify({ client_id: a.client_id, client_secret: a.client_secret, code, redirect_uri: `${config.origin}/github/callback` }) });
    token = ((await r.json()) as { access_token?: string }).access_token ?? "";
  } catch { /* төменде түсінікті қате шығады */ }
  if (!token) throw new UserError("GitHub не подтвердил вход. Попробуйте ещё раз");
  const { login } = await api<{ login: string }>("GET", "/user", { token });
  const repos: Repo[] = [];
  const all = async <T>(path: string, key: string) => { const out: T[] = []; for (let n = 1; n <= 10; n++) { const r = await api<Record<string, T[]>>("GET", `${path}?per_page=100&page=${n}`, { token }); out.push(...r[key]!); if (r[key]!.length < 100) break; } return out; };
  const inst = await all<{ id: number }>("/user/installations", "installations");
  for (const i of inst) {
    for (const r of await all<Repo & { permissions?: { push?: boolean }; archived?: boolean }>(`/user/installations/${i.id}/repositories`, "repositories")) {
      if (r.permissions?.push && !r.archived) repos.push({ id: r.id, full_name: r.full_name, default_branch: r.default_branch || "main", private: r.private, installation_id: i.id });
    }
  }
  repos.sort((x, y) => x.full_name.localeCompare(y.full_name));
  await q("insert into github_accounts (user_id, login, repos) values ($1,$2,$3) on conflict (user_id) do update set login = excluded.login, repos = excluded.repos, updated_at = now()", [userId, login, JSON.stringify(repos)]);
  await audit(userId, "GitHub подключён", login);
  return inst.length > 0;
}
export const getAccount = (userId: string) => one<Account>("select login, repos, updated_at from github_accounts where user_id = $1", [userId]);
/** Аккаунт ажыратылса, жобалардың байланысы да үзіледі. GitHub-тағы файлдар қалады. */
export async function disconnect(userId: string): Promise<void> {
  await q("delete from github_links where project_id in (select id from projects where user_id = $1)", [userId]);
  await q("delete from github_accounts where user_id = $1", [userId]);
  await audit(userId, "GitHub отключён");
}

/* ---------- Байланыс ---------- */
export const getLink = (projectId: string) => one<Link>("select * from github_links where project_id = $1", [projectId]);
const needLink = async (projectId: string) => { const l = await getLink(projectId); if (!l) throw new UserError("Проект не связан с репозиторием"); return l; };
const cleanBranch = (b: string, def: string) => {
  const n = b.trim() || def;
  if (n.length > 200 || !/^[\p{L}\p{N}._\-/#+]+$/u.test(n) || /\.\.|\/\/|^\/|\/$|\.lock$|^-/.test(n)) throw new UserError("Такое имя ветки не подходит. Обычно это main или master");
  return n;
};
const cleanDir = (d: string) => {
  const n = d.trim().replace(/^\.?\/+|\/+$/g, "");
  if (n.length > 200 || n.split("/").some((x) => x === "." || x === ".." || (!x && n))) throw new UserError("Папка указана неверно. Пример: dist или site/public");
  return n;
};
export async function linkRepo(u: Pick<User, "id">, slug: string, i: { repoId: string; branch: string; dir: string }): Promise<void> {
  const p = await P.getProject(u.id, slug), acc = await getAccount(u.id);
  const r = acc?.repos.find((x) => String(x.id) === i.repoId);
  if (!r) throw new UserError("Выберите репозиторий из списка");
  const l = { installation_id: String(r.installation_id), repo_id: String(r.id), repo: r.full_name, branch: cleanBranch(i.branch, r.default_branch), dir: cleanDir(i.dir) };
  if (!i.dir.trim()) l.dir = await guessDir(l);
  await q(`insert into github_links (project_id, repo_id, repo, installation_id, branch, dir) values ($1,$2,$3,$4,$5,$6)
    on conflict (project_id) do update set repo_id = excluded.repo_id, repo = excluded.repo, installation_id = excluded.installation_id, branch = excluded.branch, dir = excluded.dir, last_sha = '', synced = '{}', synced_at = null, error = '', auto_pull = false, auto_push = false`,
    [p.id, l.repo_id, l.repo, l.installation_id, l.branch, l.dir]);
  await audit(u.id, "GitHub связан", `${p.slug}: ${l.repo} (${l.branch})`);
  await log(p.id, "ok", `GitHub: проект связан с ${l.repo}, ветка ${l.branch}${l.dir && `, папка ${l.dir}`}`);
}
export async function unlinkRepo(userId: string, slug: string): Promise<void> {
  const p = await P.getProject(userId, slug);
  const r = await one<{ repo: string }>("delete from github_links where project_id = $1 returning repo", [p.id]);
  if (r) { await audit(userId, "GitHub отвязан", `${p.slug}: ${r.repo}`); await log(p.id, "info", `GitHub: связь с ${r.repo} снята. Файлы остались и здесь, и там`); }
}
export async function setAuto(userId: string, slug: string, i: { pull: boolean; push: boolean }): Promise<void> {
  const p = await P.getProject(userId, slug);
  await needLink(p.id);
  await q("update github_links set auto_pull = $2, auto_push = $3, error = '' where project_id = $1", [p.id, i.pull, i.push]);
}

/* ---------- Салыстыру ---------- */
type Where = Pick<Link, "installation_id" | "repo_id" | "repo" | "branch" | "dir">;
interface TreeItem { path: string; mode: string; type: string; sha: string; size?: number }
interface Remote { head: string; tree: string; files: Map<string, TreeItem>; empty: boolean }
const ref = (l: Where) => `/repos/${l.repo}/git/ref/heads/${l.branch.split("/").map(encodeURIComponent).join("/")}`;
async function head(l: Where, token: string): Promise<{ sha: string; empty: boolean }> {
  try { return { sha: (await api<{ object: { sha: string } }>("GET", ref(l), { token })).object.sha, empty: false }; } catch (e) {
    if (!(e instanceof GitHubError)) throw e;
    if (e.status === 409) return { sha: "", empty: true };
    if (e.status !== 404) throw e;
  }
  // 404: тармақ жоқ па, әлде репозиторий жоқ па, соны ажыратамыз.
  await api("GET", `/repos/${l.repo}`, { token });
  return { sha: "", empty: false };
}
async function tree(l: Where, token: string, sha: string): Promise<{ tree: string; items: TreeItem[] }> {
  const c = await api<{ tree: { sha: string } }>("GET", `/repos/${l.repo}/git/commits/${sha}`, { token });
  const t = await api<{ tree: TreeItem[]; truncated: boolean }>("GET", `/repos/${l.repo}/git/trees/${c.tree.sha}?recursive=1`, { token });
  if (t.truncated) throw new UserError("Репозиторий слишком большой. Укажите папку, где лежит сам сайт");
  return { tree: c.tree.sha, items: t.tree };
}
/** Жиналған жоба болса, dist не build ішін аламыз. */
async function guessDir(l: Where): Promise<string> {
  const token = await repoToken(l), h = await head(l, token);
  if (!h.sha) return "";
  const has = new Set((await tree(l, token, h.sha)).items.map((x) => x.path));
  if (has.has("index.html") && !has.has("package.json")) return "";
  const built = ["dist", "build", "out", "public", "docs"].find((d) => has.has(d + "/index.html"));
  if (built) return built;
  if (has.has("package.json") && ![...has].some((x) => x.startsWith("services/"))) throw new UserError("В репозитории исходный код, его нужно собрать. Выполните npm run build, добавьте в репозиторий папку dist и укажите её в поле «Папка»");
  return "";
}
async function remote(l: Where, token: string): Promise<Remote> {
  const h = await head(l, token), files = new Map<string, TreeItem>();
  if (!h.sha) return { head: "", tree: "", files, empty: h.empty };
  const t = await tree(l, token, h.sha), pre = l.dir && l.dir + "/";
  for (const x of t.items) {
    if (x.type !== "blob" || x.mode === "120000" || !x.path.startsWith(pre)) continue;
    const path = x.path.slice(pre.length);
    if (P.JUNK.test(path) || (x.size ?? 0) > config.maxFileBytes) continue;
    try { if (P.cleanPath(path) === path) files.set(path, x); } catch { /* сайтқа керек емес түр: README, лицензия, баптау файлы */ }
  }
  if (files.size > config.maxFiles) throw new UserError(`В репозитории ${files.size} файлов, в проекте может быть до ${config.maxFiles}. Укажите папку, где лежит сам сайт`);
  return { head: h.sha, tree: t.tree, files, empty: false };
}
export const gitSha = (d: Buffer) => createHash("sha1").update(`blob ${d.length}\0`).update(d).digest("hex");
/** Жұмыс файлдарының git таңбасы. Бір рет есептеліп, базада қалады. */
async function local(projectId: string): Promise<Map<string, string>> {
  for (const x of await q<{ hash: string }>("select distinct b.hash from draft_files join blobs b using (hash) where project_id = $1 and b.git is null", [projectId])) {
    const b = await one<{ data: Buffer }>("select data from blobs where hash = $1", [x.hash]);
    if (b) await q("update blobs set git = $2 where hash = $1", [x.hash, gitSha(b.data)]);
  }
  return new Map((await q<{ path: string; git: string }>("select path, git from draft_files join blobs using (hash) where project_id = $1", [projectId])).map((r) => [r.path, r.git]));
}
/** Соңғы келісілген күймен салыстырып, әр файл қай жақта өзгергенін табады. */
function compare(r: Remote, l: Map<string, string>, base: Record<string, string>): Pick<Status, "behind" | "ahead" | "conflicts"> {
  const out = { behind: [] as string[], ahead: [] as string[], conflicts: [] as string[] };
  for (const path of [...new Set([...r.files.keys(), ...l.keys()])].sort()) {
    const a = r.files.get(path)?.sha, b = l.get(path), was = Object.hasOwn(base, path) ? base[path] : undefined;
    if (a === b) continue;
    (a !== was && b !== was ? out.conflicts : a !== was ? out.behind : out.ahead).push(path);
  }
  return out;
}
export async function status(l: Link): Promise<Status> {
  const token = await repoToken(l), [r, mine] = [await remote(l, token), await local(l.project_id)];
  const commits = r.head ? (await api<any[]>("GET", `/repos/${l.repo}/commits?sha=${r.head}&per_page=5`, { token })).map((c): Commit => ({ sha: c.sha, message: String(c.commit.message).split("\n")[0]!.slice(0, 120), author: c.author?.login ?? c.commit.author?.name ?? "", at: new Date(c.commit.committer?.date ?? c.commit.author?.date), url: `${config.githubWeb}/${l.repo}/commit/${c.sha}` })) : [];
  return { ...compare(r, mine, l.synced), commits, empty: !r.head };
}
const some = (p: string[]) => p.slice(0, 5).join(", ") + (p.length > 5 ? ` и ещё ${p.length - 5}` : "");

/* ---------- Алу және жіберу ---------- */
const busy = new Map<string, Promise<unknown>>();
/** Бір жобаның жұмыстары кезекпен жүреді: екі коммит бір-бірін баспайды. */
function inTurn<T>(id: string, fn: () => Promise<T>): Promise<T> {
  const run = (busy.get(id) ?? Promise.resolve()).then(fn, fn), done = run.catch(() => {}).then(() => { if (busy.get(id) === done) busy.delete(id); });
  busy.set(id, done);
  return run;
}
const save = (l: Link, sha: string, base: Record<string, string>) => q("update github_links set last_sha = $2, synced = $3, synced_at = now(), error = '' where project_id = $1", [l.project_id, sha, JSON.stringify(base)]);
/** Екі жақта бірдей болып тұрған файлдар да келісілген деп есептеледі. */
function agreed(base: Record<string, string>, r: Remote, l: Map<string, string>): Record<string, string> {
  const next: Record<string, string> = {};
  for (const [k, v] of Object.entries(base)) if (r.files.has(k) || l.has(k)) next[k] = v;
  for (const [k, v] of r.files) if (l.get(k) === v.sha) next[k] = v.sha;
  return next;
}

/** GitHub → жоба. force: екі жақта да өзгерген файлдарда GitHub нұсқасы алынады. */
export const pull = (userId: string, slug: string, force = false) => P.getProject(userId, slug).then((p) => inTurn(p.id, async () => {
  const l = await needLink(p.id), token = await repoToken(l), r = await remote(l, token), mine = await local(p.id), d = compare(r, mine, l.synced);
  if (!r.head) throw new UserError(`Ветка ${l.branch} пока пустая. Сначала отправьте файлы в GitHub`);
  if (d.conflicts.length && !force) throw new UserError(`Эти файлы изменены и в GitHub, и здесь: ${some(d.conflicts)}. Выберите, какую версию оставить`);
  const take = [...d.behind, ...d.conflicts], put = take.filter((x) => r.files.has(x)), gone = take.filter((x) => !r.files.has(x));
  const size = put.reduce((a, x) => a + (r.files.get(x)!.size ?? 0), 0);
  if (size > config.maxProjectBytes) throw new UserError("В репозитории слишком много данных для одного проекта. Укажите папку, где лежит сам сайт");
  const files = await pool(put, 8, async (path) => ({ path, data: await api<Buffer>("GET", `/repos/${l.repo}/git/blobs/${r.files.get(path)!.sha}`, { token, raw: true }) }));
  if (files.length) await P.writeFiles(userId, slug, files, "github");
  if (gone.length) await P.deleteFiles(userId, slug, gone, "github");
  const now = await local(p.id);
  await save(l, r.head, agreed(l.synced, r, now));
  const c = await api<{ message: string }>("GET", `/repos/${l.repo}/git/commits/${r.head}`, { token });
  return { count: take.length, note: c.message.split("\n")[0]!.slice(0, 150) };
}));

/** Жоба → GitHub. Репозиторийдегі басқа файлдар мен тарих сақталады, ешқашан force push жасалмайды. */
export const push = (userId: string, slug: string, message = "", force = false) => P.getProject(userId, slug).then((p) => inTurn(p.id, async () => {
  if (p.blocked) throw new UserError("Проект заблокирован. Напишите в поддержку");
  const l = await needLink(p.id), token = await repoToken(l), base = `/repos/${l.repo}`, pre = l.dir && l.dir + "/", mine = await local(p.id);
  let r = await remote(l, token);
  const d = compare(r, mine, l.synced);
  if (d.conflicts.length && !force) throw new UserError(`Эти файлы изменены и в GitHub, и здесь: ${some(d.conflicts)}. Выберите, какую версию оставить`);
  const send = [...d.ahead, ...d.conflicts];
  if (!send.length) { if (r.head) await save(l, r.head, agreed(l.synced, r, mine)); return { count: 0, sha: r.head, url: "" }; }
  if (r.empty) {
    // Бос репозиторийде git деректері әлі жоқ: алғашқы файл contents арқылы жазылады.
    await api("PUT", `${base}/contents/README.md`, { token, body: { message: "Первый файл", branch: l.branch, content: Buffer.from(`# ${p.title}\n`).toString("base64") } });
    r = await remote(l, token);
  }
  const items = await pool(send, 6, async (path) => {
    const at = { path: pre + path, mode: r.files.get(path)?.mode ?? "100644", type: "blob" };
    if (!mine.has(path)) return { ...at, sha: null };
    const data = await P.readDraft(p.id, path);
    return { ...at, sha: (await api<{ sha: string }>("POST", `${base}/git/blobs`, { token, body: { content: data.toString("base64"), encoding: "base64" } })).sha };
  });
  let parent = r.head, onto = r.tree;
  if (!parent) { // Тармақ жоқ: негізгі тармақтан бастаймыз, сонда тарих үзілмейді.
    const def = (await api<{ default_branch: string }>("GET", base, { token })).default_branch;
    const h = await head({ ...l, branch: def }, token);
    if (h.sha) { parent = h.sha; onto = (await tree(l, token, h.sha)).tree; }
  }
  const t = await api<{ sha: string }>("POST", `${base}/git/trees`, { token, body: { ...(onto && { base_tree: onto }), tree: items.filter((x) => x.sha || r.files.has(x.path.slice(pre.length))) } });
  const c = await api<{ sha: string }>("POST", `${base}/git/commits`, { token, body: { message: message.trim().slice(0, 200) || `Обновление сайта из ${config.brand}`, tree: t.sha, parents: parent ? [parent] : [] } });
  // Webhook жауабы бізден бұрын келуі мүмкін: өз коммитімізді танып, қайта жарияламаймыз.
  await q("update github_links set last_sha = $2 where project_id = $1", [p.id, c.sha]);
  try {
    if (r.head) await api("PATCH", `${base}/git/refs/heads/${l.branch.split("/").map(encodeURIComponent).join("/")}`, { token, body: { sha: c.sha, force: false } });
    else await api("POST", `${base}/git/refs`, { token, body: { ref: `refs/heads/${l.branch}`, sha: c.sha } });
  } catch (e) {
    await q("update github_links set last_sha = $2 where project_id = $1", [p.id, l.last_sha]);
    throw e instanceof GitHubError && e.status === 422 ? new UserError("GitHub не принял изменения: ветка защищена или в неё только что записали что-то новое. Обновите страницу и попробуйте ещё раз") : e;
  }
  const next = agreed(l.synced, r, mine);
  for (const path of send) { if (mine.has(path)) next[path] = mine.get(path)!; else delete next[path]; }
  await save(l, c.sha, next);
  await log(p.id, "ok", `GitHub: отправлено файлов: ${send.length} в ${l.repo}, коммит ${c.sha.slice(0, 7)}. ${some(send)}`);
  return { count: send.length, sha: c.sha, url: `${config.githubWeb}/${l.repo}/commit/${c.sha}` };
}));

/* ---------- Автоматты жұмыс ---------- */
type AutoRow = Link & { slug: string; user_id: string };
async function autoPull(l: AutoRow): Promise<void> {
  try {
    const u = await one<User>("select * from users where id = $1", [l.user_id]);
    if (!u || u.blocked || !plan(u).active) return;
    const r = await pull(l.user_id, l.slug);
    if (r.count) await P.deploy(l.user_id, l.slug, r.note, "github");
  } catch (e) { await failed(l.project_id, "изменения не опубликованы", e); }
}
async function failed(projectId: string, what: string, e: unknown): Promise<void> {
  if (!(e instanceof UserError)) console.error("GitHub қатесі", e);
  const text = e instanceof UserError ? e.message : "внутренняя ошибка, мы уже смотрим";
  await q("update github_links set error = $2 where project_id = $1", [projectId, text.slice(0, 500)]).catch(() => {});
  await log(projectId, "error", `GitHub: ${what}. ${text}`).catch(() => {});
}
/** Жария болған сәтте файлдарды GitHub-қа жібереді. Жариялауды күттірмейді. */
export async function afterDeploy(projectId: string, message: string): Promise<void> {
  const l = await one<AutoRow>("select l.*, p.slug, p.user_id from github_links l join projects p on p.id = l.project_id where l.project_id = $1 and l.auto_push", [projectId]);
  if (l) await push(l.user_id, l.slug, message).catch((e) => failed(projectId, "изменения не отправлены", e));
}
P.onDeploy((id, message) => void afterDeploy(id, message).catch((e) => console.error("GitHub қатесі", e)));

const AUTO = "select l.*, p.slug, p.user_id from github_links l join projects p on p.id = l.project_id where l.auto_pull and not p.blocked";
export async function webhook(event: string, signature: string, body: Buffer): Promise<{ status: number; done: Promise<void> }> {
  const a = await getApp(), none = Promise.resolve();
  if (!a) return { status: 404, done: none };
  const want = Buffer.from("sha256=" + createHmac("sha256", a.webhook_secret).update(body).digest("hex")), got = Buffer.from(signature);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return { status: 401, done: none };
  if (event !== "push") return { status: 204, done: none };
  let m: { ref?: string; after?: string; deleted?: boolean; repository?: { id?: number } };
  try { m = JSON.parse(body.toString("utf8")); } catch { return { status: 400, done: none }; }
  if (m.deleted || !m.ref?.startsWith("refs/heads/") || !m.repository?.id) return { status: 204, done: none };
  const rows = await q<AutoRow>(`${AUTO} and l.repo_id = $1 and l.branch = $2 and l.last_sha <> $3`, [m.repository.id, m.ref.slice(11), m.after ?? ""]);
  return { status: 202, done: Promise.all(rows.map(autoPull)).then(() => {}) };
}
/** Сервер ұйықтап тұрғанда келген хабар жоғалады: кейін өзіміз салыстырып аламыз. */
export async function catchUp(): Promise<void> {
  if (!(await getApp())) return;
  const ids = await q<{ project_id: string }>("update github_links set checked_at = now() where project_id in (select project_id from github_links where auto_pull and checked_at < now() - interval '10 minutes' order by checked_at limit 50 for update skip locked) returning project_id");
  if (!ids.length) return;
  for (const l of await q<AutoRow>(`${AUTO} and l.project_id = any($1)`, [ids.map((x) => x.project_id)])) {
    try { const h = await head(l, await repoToken(l)); if (h.sha && h.sha !== l.last_sha) await autoPull(l); } catch (e) { if (!(e instanceof GitHubError && e.status === 0)) await failed(l.project_id, "проверка не удалась", e); }
  }
}
