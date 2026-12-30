import { needsPhone } from "./verify.js";
import { unzipSync } from "fflate";
import { randomInt } from "node:crypto";
import { Resolver } from "node:dns/promises";
import { domainToASCII } from "node:url";
import type { PoolClient } from "pg";
import { config } from "./config.js";
import { signal } from "./live.js";
import { log } from "./logs.js";
import { limits, type PlanId } from "./plans.js";
import { diskOf, MB } from "./usage.js";
import { audit, one, pool, q, tx, type Db } from "./db.js";
import { fmtSize, sha256, token, UserError } from "./util.js";

export interface Project {
  id: string;
  user_id: string;
  slug: string;
  title: string;
  blocked: boolean;
  active_version_id: string | null;
  created_at: Date;
  paused: boolean;
  paused_text: string;
}
export interface FileInput {
  path: string;
  data: Buffer;
}

export const MIME: Record<string, string> = {
  html: "text/html; charset=utf-8", css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8",
  json: "application/json; charset=utf-8", webmanifest: "application/manifest+json", txt: "text/plain; charset=utf-8", md: "text/plain; charset=utf-8",
  xml: "application/xml; charset=utf-8", csv: "text/csv; charset=utf-8", map: "application/json", svg: "image/svg+xml",
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", avif: "image/avif", gif: "image/gif", ico: "image/x-icon",
  woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf", otf: "font/otf", pdf: "application/pdf", mp4: "video/mp4", webm: "video/webm", mp3: "audio/mpeg",
};
/** Бұл бумадағы код серверде іске қосылады және сайтта ешқашан көрсетілмейді. */
export const SERVICE_DIR = "services/";
export const SOURCE_EXT = new Set("ts mts cts tsx jsx cjs py sql toml yml yaml lock ini cfg prisma graphql ejs hbs pug njk jinja j2".split(" "));
export const ext = (p: string) => p.slice(p.lastIndexOf(".") + 1).toLowerCase();

export function cleanPath(p: string): string {
  const s = p.normalize("NFC").replace(/^\.\//, "");
  if (!s || s.length > 200) throw new UserError(`Путь к файлу пустой или слишком длинный: ${p.slice(0, 80)}`);
  for (const seg of s.split("/")) {
    if (!/^[\p{L}\p{N}_@(+\-][\p{L}\p{N} _.@()+\-]*$/u.test(seg)) {
      throw new UserError(`Недопустимый путь: "${p}". Пример: index.html, css/style.css. Нельзя использовать "..", "/" в начале и имена, начинающиеся с точки`);
    }
  }
  if (!s.slice(s.lastIndexOf("/") + 1).includes(".") || !(Object.hasOwn(MIME, ext(s)) || (s.startsWith(SERVICE_DIR) && SOURCE_EXT.has(ext(s))))) {
    throw new UserError(`Тип файла "${p}" не поддерживается. Можно: ${Object.keys(MIME).join(", ")}`);
  }
  return s;
}

const RESERVED = new Set("www api app admin mail smtp imap ftp ns1 ns2 mcp cdn static assets status help support login auth account billing pay oplata blog docs dev test staging root host tapcloud tapbase dashboard cabinet kabinet lk panel account accounts secure security verify signin signup register webmail autodiscover autoconfig mta-sts postmaster abuse apps sites github site shop store odezhda myapp moy-magazin".split(" "));
// Банк, төлем және мемлекеттік қызметке ұқсатып алдайтын сайттардың алдын алу.
const BRANDS = /kaspi|halyk|homebank|egov|jusan|forte-?bank|bcc-?kz|eurasian-?bank|freedom-?bank|otbasy|kazpost|qazpost|enpf|claude|anthropic/;

export function cleanSlug(s: string): string {
  const slug = s.trim().toLowerCase();
  if (!/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/.test(slug) || slug.includes("--")) {
    throw new UserError("Адрес: от 3 до 40 символов, только латинские буквы, цифры и дефис. Пример: my-shop");
  }
  if (RESERVED.has(slug) || BRANDS.test(slug)) throw new UserError(`Адрес "${slug}" использовать нельзя, выберите другой`);
  return slug;
}

export async function getProject(userId: string, slug: string, db: Db = pool): Promise<Project> {
  const p = await one<Project>("select * from projects where slug = $1 and user_id = $2", [slug.trim().toLowerCase(), userId], db);
  if (!p) throw new UserError(`Проект "${slug}" не найден. Проверьте список проектов`);
  return p;
}

export async function lockProject(userId: string, slug: string, c: PoolClient): Promise<Project> {
  const p = await one<Project>("select * from projects where slug = $1 and user_id = $2 for update", [slug.trim().toLowerCase(), userId], c);
  if (!p) throw new UserError(`Проект "${slug}" не найден. Проверьте список проектов`);
  if (p.blocked) throw new UserError("Проект заблокирован. Напишите в поддержку");
  return p;
}

export async function listProjects(userId: string) {
  return q<Project & { people: number; number: number | null; deployed_at: Date | null; domain: string | null; updated_at: Date; kinds: string[]; states: string[] }>(
    `select p.*, v.number, v.created_at as deployed_at,
       coalesce(greatest(v.created_at, (select max(b.created_at) from builds b join services s on s.id = b.service_id where s.project_id = p.id)), p.created_at) as updated_at,
       array(select distinct coalesce(runtime, type) from services where project_id = p.id and type <> 'keyvalue' order by 1) as kinds,
       array(select status from services where project_id = p.id and not suspended) as states,
       coalesce((select people from visit_days where project_id = p.id and day = (now() at time zone 'Asia/Almaty')::date), 0) as people,
       (select domain from domains d where d.project_id = p.id and verified_at is not null order by id limit 1) as domain
     from projects p left join versions v on v.id = p.active_version_id where p.user_id = $1 order by p.created_at desc`,
    [userId],
  );
}

/** Қай жоба қанша орын алып тұр. Жобалар арасында ортақ файл екеуінде де көрінеді. */
export const projectDisk = (userId: string) =>
  q<{ slug: string; title: string; size: number; versions: number }>(
    `select p.slug, p.title, (select count(*)::int from versions where project_id = p.id) as versions, (select coalesce(sum(size),0)::float8 from blobs where hash in (
       select hash from draft_files where project_id = p.id union select f.hash from version_files f join versions v on v.id = f.version_id where v.project_id = p.id)) as size
     from projects p where user_id = $1 order by size desc`, [userId]);

export async function createProject(userId: string, slugIn: string, titleIn: string): Promise<Project> {
  const slug = cleanSlug(slugIn);
  const title = titleIn.trim().slice(0, 100) || slug;
  return tx(async (c) => {
    const u = await one<{ plan: PlanId; is_admin: boolean }>("select plan, is_admin from users where id = $1 for update", [userId], c);
    const n = await one<{ n: number }>("select count(*)::int n from projects where user_id = $1", [userId], c);
    const lim = limits(u!);
    if (n!.n >= lim.projects) throw new UserError(`На тарифе «${lim.name}» доступно сайтов: ${lim.projects}. Удалите ненужный или смените тариф: ${config.origin}/plan`);
    const p = await one<Project>("insert into projects (user_id, slug, title) values ($1,$2,$3) on conflict (slug) do nothing returning *", [userId, slug, title], c);
    if (!p) throw new UserError(`Адрес "${slug}" занят. Попробуйте, например, "${slug.slice(0, 35)}-${randomInt(10, 99)}"`);
    await audit(userId, "проект создан", slug, c);
    await log(p!.id, "ok", `Проект «${p!.title}» создан`, c);
    return p;
  });
}

export async function deleteProject(userId: string, slug: string): Promise<void> {
  await tx(async (c) => {
    // Бұғатталған жобаны иесі өшіре алмайды: дәлел сақталуы керек.
    const p = await lockProject(userId, slug, c);
    await q("delete from projects where id = $1", [p.id], c);
    await audit(userId, "проект удалён", p.slug, c);
  });
}

async function putFiles(p: Project, files: FileInput[], c: PoolClient): Promise<void> {
  for (const f of files) {
    if (f.data.length > config.maxFileBytes) throw new UserError(`Файл "${f.path}" слишком большой (${fmtSize(f.data.length)}). Максимум: ${fmtSize(config.maxFileBytes)}`);
  }
  const rows = files.map((f) => ({ path: cleanPath(f.path), data: f.data, hash: sha256(f.data) }));
  // Бірдей ретпен құлыптау deadlock болдырмайды.
  for (const r of [...rows].sort((a, b) => (a.hash < b.hash ? -1 : 1))) {
    // "do update" жолды құлыптайды, сондықтан тазалау жұмысы оны осы сәтте өшіре алмайды.
    await q("insert into blobs values ($1,$2,$3) on conflict (hash) do update set size = excluded.size", [r.hash, r.data, r.data.length], c);
  }
  for (const r of rows) {
    await q("insert into draft_files values ($1,$2,$3) on conflict (project_id, path) do update set hash = excluded.hash", [p.id, r.path, r.hash], c);
  }
  const t = await one("select count(*)::int n, coalesce(sum(b.size),0)::bigint::float8 size from draft_files d join blobs b using (hash) where project_id = $1", [p.id], c);
  if (t.n > config.maxFiles) throw new UserError(`В проекте может быть не больше ${config.maxFiles} файлов`);
  if (t.size > config.maxProjectBytes) throw new UserError(`Размер проекта превышает лимит ${fmtSize(config.maxProjectBytes)}`);
  const lim = limits((await one<{ plan: PlanId; is_admin: boolean }>("select plan, is_admin from users where id = $1", [p.user_id], c))!);
  if ((await diskOf(p.user_id, c)) > lim.diskMb * MB) throw new UserError(`Место на тарифе «${lim.name}» закончилось: ${fmtSize(lim.diskMb * MB)} вместе со старыми версиями. Очистите старые версии или смените тариф: ${config.origin}/plan`);
}

/** Клиентке көрінетін қатені журналға да жазады: tx кері қайтқандықтан, бөлек сұраумен. */
async function logged<T>(userId: string, slug: string, what: string, fn: () => Promise<T>): Promise<T> {
  try { return await fn(); } catch (e) {
    if (e instanceof UserError) {
      const p = await one<{ id: string }>("select id from projects where slug = $1 and user_id = $2", [slug.trim().toLowerCase(), userId]);
      if (p) await log(p.id, "error", `${what}: ${e.message}`);
    }
    throw e;
  }
}
const some = (paths: string[]) => paths.slice(0, 5).join(", ") + (paths.length > 5 ? ` и ещё ${paths.length - 5}` : "");
export type Via = "claude" | "panel" | "github" | "";
const who = (v: Via) => (v === "claude" ? "Claude: " : v === "panel" ? "Панель: " : v === "github" ? "GitHub: " : "");
/** Сайт жаңарған соң хабар алатындар. GitHub-тан келген жаңарту қайта жіберілмейді. */
const watchers: ((projectId: string, message: string) => void)[] = [];
export const onDeploy = (fn: (projectId: string, message: string) => void) => void watchers.push(fn);

export const writeFiles = (userId: string, slug: string, files: FileInput[], via: Via = "") => logged(userId, slug, `${who(via)}файлы не записаны`, () => tx(async (c) => {
  const p = await lockProject(userId, slug, c);
  await putFiles(p, files, c);
  if (via === "claude" || via === "github") signal(userId, p.id, "writing");
  await log(p.id, "info", `${who(via)}записано файлов: ${files.length} (${fmtSize(files.reduce((a, f) => a + f.data.length, 0))}). ${some(files.map((f) => f.path))}`, c);
}));

export const JUNK = /(^|\/)(node_modules|__MACOSX|\.[^/]+)(\/|$)|(^|\/)(Thumbs\.db|desktop\.ini)$/i;
/** ZIP ішінен сайтқа керегін алады. Артық бума мен құпия файлдар (.env, .git, node_modules) алынбайды. */
export function readZip(zip: Buffer): { files: FileInput[]; skipped: string[] } {
  let total = 0, count = 0;
  let raw: Record<string, Uint8Array>;
  try {
    raw = unzipSync(zip, { filter: (f) => {
      if (f.name.endsWith("/") || JUNK.test(f.name)) return false;
      total += f.originalSize; count++;
      if (total > config.maxProjectBytes * 2 || count > config.maxFiles * 4) throw new UserError(`В архиве слишком много данных. Лимит проекта: ${config.maxFiles} файлов, ${fmtSize(config.maxProjectBytes)}`);
      return true;
    } });
  } catch (e) {
    throw e instanceof UserError ? e : new UserError("Не удалось открыть архив. Нужен обычный файл .zip без пароля");
  }
  let names = Object.keys(raw);
  if (!names.length) throw new UserError("В архиве нет файлов");
  // Бәрі бір буманың ішінде болса, сол буманы ашамыз; жиналған жоба болса, dist не build ішін аламыз.
  let root = "";
  const inside = () => names.map((n) => n.slice(root.length));
  while (!inside().some((n) => !n.includes("/")) && new Set(inside().map((n) => n.split("/")[0])).size === 1 && inside()[0]!.split("/")[0] !== "services") root += inside()[0]!.split("/")[0] + "/";
  const list = inside();
  if (list.includes("package.json")) {
    const built = ["dist/", "build/", "out/"].find((d) => list.includes(d + "index.html"));
    if (built) root += built;
    else if (!list.some((n) => n.startsWith("services/"))) throw new UserError("Это исходный код, его нужно собрать. Выполните npm run build и загрузите архив папки dist. Или попросите Claude сделать это");
  }
  const files: FileInput[] = [], skipped: string[] = [];
  for (const n of names.filter((n) => n.startsWith(root))) {
    const path = n.slice(root.length);
    try { cleanPath(path); if (raw[n]!.length > config.maxFileBytes) throw new UserError("үлкен"); files.push({ path, data: Buffer.from(raw[n]!) }); } catch { skipped.push(path); }
  }
  if (!files.length) throw new UserError("В архиве нет файлов, которые можно открыть на сайте");
  return { files, skipped };
}

export async function updateProject(userId: string, slug: string, c: { title?: string; paused?: boolean; pausedText?: string }): Promise<void> {
  await tx(async (db) => {
    const p = await lockProject(userId, slug, db);
    if (c.title !== undefined) {
      const title = c.title.trim().slice(0, 100);
      if (!title) throw new UserError("Введите название");
      await q("update projects set title = $1 where id = $2", [title, p.id], db);
    }
    if (c.paused !== undefined) {
      await q("update projects set paused = $1, paused_text = $2 where id = $3", [c.paused, (c.pausedText ?? "").trim().slice(0, 300), p.id], db);
      if (c.paused !== p.paused) {
        await audit(userId, c.paused ? "сайт временно закрыт" : "сайт открыт", p.slug, db);
        await log(p.id, c.paused ? "info" : "ok", c.paused ? "Сайт временно закрыт владельцем" : "Сайт снова открыт", db);
      }
    }
  });
}

export async function editFile(userId: string, slug: string, path: string, oldText: string, newText: string, via: Via = ""): Promise<void> {
  await logged(userId, slug, `${who(via)}${path} не изменён`, () => tx(async (c) => {
    const p = await lockProject(userId, slug, c);
    const text = (await readDraft(p.id, path, c)).toString("utf8");
    const i = text.indexOf(oldText);
    if (i < 0) throw new UserError(`В файле "${path}" нет такого текста. Сначала прочитайте его через read_file`);
    if (text.indexOf(oldText, i + 1) >= 0) throw new UserError("Этот текст встречается в файле несколько раз. Передайте более длинный уникальный фрагмент");
    await putFiles(p, [{ path, data: Buffer.from(text.slice(0, i) + newText + text.slice(i + oldText.length)) }], c);
    if (via === "claude") signal(userId, p.id, "writing");
    await log(p.id, "info", `${who(via)}изменён файл ${path}`, c);
  }));
}

export async function deleteFiles(userId: string, slug: string, paths: string[], via: Via = ""): Promise<number> {
  return tx(async (c) => {
    const p = await lockProject(userId, slug, c);
    const r = await q<{ path: string }>("delete from draft_files where project_id = $1 and path = any($2) returning path", [p.id, paths], c);
    if (r.length) await log(p.id, "info", `${who(via)}удалено файлов: ${r.length}. ${some(r.map((x) => x.path))}`, c);
    return r.length;
  });
}

export const listFiles = (projectId: string) =>
  q<{ path: string; size: number }>("select path, size from draft_files join blobs using (hash) where project_id = $1 order by path", [projectId]);

export type FileState = "" | "new" | "changed" | "removed";
/** Жұмыс файлдары мен сайтта тұрған нұсқаның айырмасы. services/ сайтқа шықпайды, сондықтан белгісіз қалады. */
export const listFilesWithState = (p: Project) =>
  q<{ path: string; size: number; state: FileState }>(
    `select path, b.size, case when starts_with(path, 'services/') or d.hash = v.hash then '' when v.hash is null then 'new' when d.hash is null then 'removed' else 'changed' end as state
     from (select path, hash from draft_files where project_id = $1) d full join (select path, hash from version_files where version_id = $2) v using (path) join blobs b on b.hash = coalesce(d.hash, v.hash) order by path`, [p.id, p.active_version_id]);
export const TEXT_EXT = new Set([..."html css js mjs json webmanifest txt md xml csv svg".split(" "), ...SOURCE_EXT]);

export async function readDraft(projectId: string, path: string, db: Db = pool): Promise<Buffer> {
  const r = await one<{ data: Buffer }>("select data from draft_files join blobs using (hash) where project_id = $1 and path = $2", [projectId, path], db);
  if (!r) throw new UserError(`Файла "${path}" нет. Посмотрите список через list_files`);
  return r.data;
}

export async function deploy(userId: string, slug: string, note = "", source: Via = ""): Promise<{ project: Project; number: number }> {
  const target = await getProject(userId, slug);
  if (await needsPhone(userId)) throw new UserError(`Чтобы опубликовать первый сайт, подтвердите номер в WhatsApp: ${config.origin}/verify`);
  signal(userId, target.id, "deploying");
  const done = await logged(userId, slug, "Публикация не удалась", () => tx(async (c) => {
    const p = await lockProject(userId, slug, c);
    await log(p.id, "info", `${who(source)}начинаем публикацию${note.trim() ? ` «${note.trim().slice(0, 200)}»` : ""}`, c);
    if (!(await one("select 1 from draft_files where project_id = $1 and path = 'index.html'", [p.id], c))) {
      throw new UserError("В корне нет файла index.html. Сначала создайте его");
    }
    await log(p.id, "info", "Проверяем файлы: главная страница index.html на месте", c);
    const v = await one(
      "insert into versions (project_id, number, note, source) select $1, coalesce(max(number),0)+1, $2, $3 from versions where project_id = $1 returning id, number",
      [p.id, note.trim().slice(0, 200), source], c,
    );
    await q("insert into version_files select $1, path, hash from draft_files where project_id = $2 and not starts_with(path, 'services/')", [v.id, p.id], c);
    const d = (await one<Deploy>(`${DEPLOY} where v.id = $1`, [v.id], c))!;
    await log(p.id, "info", `Создана версия ${v.number}: файлов ${d.files}, размер ${fmtSize(d.size)}`, c);
    if (d.has_prev) await log(p.id, "info", `Изменения: добавлено ${d.added}, изменено ${d.changed}, удалено ${d.removed}`, c);
    await q("update projects set active_version_id = $1 where id = $2", [v.id, p.id], c);
    await q("delete from versions where project_id = $1 and id <> $2 and number <= $3", [p.id, v.id, v.number - config.keepVersions], c);
    await audit(userId, "сайт опубликован", `${p.slug} v${v.number}`, c);
    await log(p.id, "ok", `Версия ${v.number} опубликована. Сайт открыт: ${config.sitesUrl(p.slug)}`, c);
    return { project: p, number: v.number };
  }));
  if (source !== "github") for (const fn of watchers) fn(done.project.id, note.trim() || `Версия ${done.number}`);
  return done;
}

export interface Deploy {
  id: string; number: number; note: string; source: string; created_at: Date;
  files: number; size: number; added: number; changed: number; removed: number; has_prev: boolean; live: boolean;
}
// Әр нұсқаны өзінен бұрын сақталған нұсқамен салыстырады.
const DEPLOY = `select v.id, v.number, v.note, v.source, v.created_at, v.id = p.active_version_id as live, prev.id is not null as has_prev,
    s.files, s.size, d.added, d.changed, d.removed
  from versions v join projects p on p.id = v.project_id
  left join lateral (select id from versions x where x.project_id = v.project_id and x.number < v.number order by number desc limit 1) prev on true
  cross join lateral (select count(*)::int files, coalesce(sum(size),0)::int size from version_files join blobs using (hash) where version_id = v.id) s
  cross join lateral (select count(*) filter (where o.path is null)::int added, count(*) filter (where n.path is null)::int removed, count(*) filter (where n.hash <> o.hash)::int changed
    from (select path, hash from version_files where version_id = v.id) n full join (select path, hash from version_files where version_id = prev.id) o using (path)) d`;
export const listVersions = (projectId: string) => q<Deploy>(`${DEPLOY} where v.project_id = $1 order by v.number desc`, [projectId]);

export type Change = { path: string; kind: "added" | "changed" | "removed" };
export async function getDeploy(projectId: string, number: number): Promise<Deploy & { changes: Change[] }> {
  const v = await one<Deploy>(`${DEPLOY} where v.project_id = $1 and v.number = $2`, [projectId, number]);
  if (!v) throw new UserError("Эта публикация не найдена. Хранятся только последние версии");
  const changes = await q<Change>(
    `select path, case when o.path is null then 'added' when n.path is null then 'removed' else 'changed' end as kind
     from (select path, hash from version_files where version_id = $1) n
     full join (select path, hash from version_files where version_id = (select id from versions where project_id = $2 and number < $3 order by number desc limit 1)) o using (path)
     where n.hash is distinct from o.hash order by path limit 300`, [v.id, projectId, number]);
  return { ...v, changes };
}

/** Жазылған, бірақ әлі жарияланбаған файлдар саны. */
export const pendingFiles = async (p: Project): Promise<number> =>
  (await one<{ n: number }>(
    `select count(*)::int n from (select path, hash from draft_files where project_id = $1 and not starts_with(path, 'services/')) d
     full join (select path, hash from version_files where version_id = $2) v using (path) where d.hash is distinct from v.hash`, [p.id, p.active_version_id]))!.n;

/** Жоба тарихы. Аты бірдей ескі, өшірілген жобаның жазбалары араласпайды. */
export const projectEvents = (p: Project) =>
  q<{ action: string; detail: string; created_at: Date }>(
    `select action, detail, created_at from audit where user_id = $1 and created_at >= $2
     and (detail = $3 or starts_with(detail, $3 || ' ') or starts_with(detail, $3 || '/') or starts_with(detail, $3 || ':')) order by id desc limit 60`, [p.user_id, p.created_at, p.slug]);

/** Сайтты да, жұмыс файлдарын да сол нұсқаға қайтарады: келесі түзету ескі қатені қайта шығармауы үшін. */
export async function rollback(userId: string, slug: string, number?: number): Promise<{ project: Project; number: number }> {
  const done = await tx(async (c) => {
    const p = await lockProject(userId, slug, c);
    const v = number !== undefined
      ? await one("select id, number from versions where project_id = $1 and number = $2", [p.id, number], c)
      : await one("select id, number from versions where project_id = $1 and number < (select number from versions where id = $2) order by number desc limit 1", [p.id, p.active_version_id], c);
    if (!v) throw new UserError("Нет версии, к которой можно вернуться");
    await q("delete from draft_files where project_id = $1 and not starts_with(path, 'services/')", [p.id], c);
    await q("insert into draft_files select $1, path, hash from version_files where version_id = $2", [p.id, v.id], c);
    await q("update projects set active_version_id = $1 where id = $2", [v.id, p.id], c);
    await audit(userId, "возврат к версии", `${p.slug} v${v.number}`, c);
    await log(p.id, "ok", `Сайт возвращён к версии ${v.number}`, c);
    return { project: p, number: v.number };
  });
  for (const fn of watchers) fn(done.project.id, `Возврат к версии ${done.number}`);
  return done;
}

/** Ескі нұсқаларды өшіріп, орын босатады. Сайттағы нұсқа мен соңғы екеуі қалады. */
export async function trimVersions(userId: string, slug: string): Promise<void> {
  await tx(async (c) => {
    const p = await lockProject(userId, slug, c);
    const r = await q("delete from versions where project_id = $1 and id is distinct from $2 and number not in (select number from versions where project_id = $1 order by number desc limit 2) returning id", [p.id, p.active_version_id], c);
    if (r.length) await audit(userId, "старые версии удалены", `${p.slug}: ${r.length}`, c);
  });
}

export const exportFiles = (projectId: string) =>
  q<{ path: string; data: Buffer }>("select path, data from draft_files join blobs using (hash) where project_id = $1", [projectId]);

/* ---------- Жеке домен ---------- */

export const listDomains = (projectId: string) =>
  q<{ id: string; domain: string; token: string; verified_at: Date | null }>("select * from domains where project_id = $1 order by id", [projectId]);

export async function addDomain(userId: string, slug: string, input: string): Promise<void> {
  const domain = domainToASCII(input.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, ""));
  if (!/^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/.test(domain)) throw new UserError("Проверьте домен. Пример: myshop.kz");
  for (const own of [config.sitesDomain, config.baseUrl.hostname]) {
    if (domain === own || domain.endsWith("." + own)) throw new UserError("Это домен самой платформы");
  }
  await tx(async (c) => {
    const p = await lockProject(userId, slug, c);
    const lim = limits((await one<{ plan: PlanId; is_admin: boolean }>("select plan, is_admin from users where id = $1", [userId], c))!);
    if (!lim.domain) throw new UserError(`На тарифе «${lim.name}» нет своего домена. Выберите тариф, где он есть`);
    const n = await one("select count(*)::int n from domains where project_id = $1", [p.id], c);
    if (n.n >= 4) throw new UserError("К проекту можно подключить до 4 доменов");
    await q("insert into domains (project_id, domain, token) values ($1,$2,$3) on conflict do nothing", [p.id, domain, "tapcloud-" + token(16)], c);
  });
}

export type TxtLookup = (name: string) => Promise<string[][]>;
const resolver = new Resolver({ timeout: 4000, tries: 2 });

export async function verifyDomain(userId: string, slug: string, id: string, lookup: TxtLookup = (n) => resolver.resolveTxt(n)): Promise<void> {
  const p = await getProject(userId, slug);
  const d = await one("select * from domains where id = $1 and project_id = $2", [id, p.id]);
  if (!d) throw new UserError("Домен не найден");
  const records = await lookup(`_tapcloud.${d.domain}`).catch(() => [] as string[][]);
  if (!records.some((r) => r.join("") === d.token)) {
    throw new UserError("TXT-запись пока не видна. Обновление DNS иногда занимает несколько часов, проверьте позже");
  }
  await tx(async (c) => {
    // DNS-ті қазір кім басқарса, домен соныкі: бұрынғы иесінен алынады.
    await q("update domains set verified_at = null where domain = $1 and id <> $2", [d.domain, d.id], c);
    await q("update domains set verified_at = now() where id = $1", [d.id], c);
    await audit(userId, "домен подключён", `${p.slug}: ${d.domain}`, c);
    await log(p.id, "ok", `Домен ${d.domain} подтверждён`, c);
  });
}

export async function removeDomain(userId: string, slug: string, id: string): Promise<void> {
  const p = await getProject(userId, slug);
  await q("delete from domains where id = $1 and project_id = $2", [id, p.id]);
}
