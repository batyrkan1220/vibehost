import { createHash, createHmac, createVerify, generateKeyPairSync } from "node:crypto";
import http from "node:http";

/** GitHub-тың бізге керек бөлігі, жадта. Қосымшаның қолтаңбасын шынымен тексереді. */
const sha = (type: string, d: Buffer) => createHash("sha1").update(`${type} ${d.length}\0`).update(d).digest("hex");
const keys = generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs1", format: "pem" } });
export const WEBHOOK_SECRET = "whsec";
interface Repo { id: number; full_name: string; default_branch: string; push: boolean; blobs: Map<string, Buffer>; trees: Map<string, Map<string, { sha: string; mode: string }>>; commits: Map<string, { tree: string; parents: string[]; message: string }>; refs: Map<string, string>; protect?: boolean }
export class FakeGitHub {
  repos = new Map<string, Repo>();
  calls: string[] = [];
  installed = true;
  n = 0;
  server = http.createServer((req, res) => { const parts: Buffer[] = []; req.on("data", (d) => parts.push(d)); req.on("end", () => { let r: [number, unknown]; try { r = this.handle(req, Buffer.concat(parts)); } catch (e) { r = [500, { message: String(e) }]; } const [st, b] = r; res.statusCode = st; res.end(Buffer.isBuffer(b) ? b : JSON.stringify(b)); }); });
  add(full_name: string, files: Record<string, string> | null, push = true): Repo {
    const r: Repo = { id: 100 + this.repos.size, full_name, default_branch: "main", push, blobs: new Map(), trees: new Map(), commits: new Map(), refs: new Map() };
    this.repos.set(full_name, r);
    if (files) this.commit(r, files, "бірінші коммит");
    return r;
  }
  put(r: Repo, d: Buffer) { const h = sha("blob", d); r.blobs.set(h, d); return h; }
  files(r: Repo, branch = "main"): Record<string, string> { const c = r.commits.get(r.refs.get(branch)!)!; return Object.fromEntries([...r.trees.get(c.tree)!].map(([k, v]) => [k, r.blobs.get(v.sha)!.toString()])); }
  save(r: Repo, t: Map<string, { sha: string; mode: string }>) { const h = sha("tree", Buffer.from(JSON.stringify([...t].sort()))); r.trees.set(h, t); return h; }
  /** Адам GitHub-та өзі коммит жасағандай. null: файлды өшіреді. */
  commit(r: Repo, files: Record<string, string | null>, message: string, branch = "main") {
    const parent = r.refs.get(branch), t = new Map(parent ? r.trees.get(r.commits.get(parent)!.tree)! : []);
    for (const [k, v] of Object.entries(files)) v === null ? t.delete(k) : t.set(k, { sha: this.put(r, Buffer.from(v)), mode: "100644" });
    return this.point(r, branch, this.save(r, t), parent ? [parent] : [], message);
  }
  point(r: Repo, branch: string, tree: string, parents: string[], message: string) { const h = sha("commit", Buffer.from(tree + parents + message + this.n++)); r.commits.set(h, { tree, parents, message }); r.refs.set(branch, h); return h; }
  hook(r: Repo, branch = "main") { const body = JSON.stringify({ ref: `refs/heads/${branch}`, after: r.refs.get(branch), repository: { id: r.id } }); return { body, sig: "sha256=" + createHmac("sha256", WEBHOOK_SECRET).update(body).digest("hex") }; }
  handle(req: http.IncomingMessage, raw: Buffer): [number, unknown] {
    const u = new URL(req.url!, "http://x"), b = raw.length ? JSON.parse(raw.toString()) : {}, m = req.method!, p = decodeURIComponent(u.pathname), auth = (req.headers.authorization ?? "").replace("Bearer ", "");
    this.calls.push(`${m} ${p}`);
    if (m === "POST" && p === "/app-manifests/good/conversions") return [201, { id: 7, slug: "tap-deploy", name: "Tap Deploy", client_id: "Iv1", client_secret: "cs", webhook_secret: WEBHOOK_SECRET, pem: keys.privateKey, html_url: "https://github.com/apps/tap-deploy" }];
    if (p === "/login/oauth/access_token") return b.client_secret === "cs" && b.code === "ok" ? [200, { access_token: "user-token" }] : [200, { error: "bad_verification_code" }];
    if (["/user", "/user/installations"].includes(p) || p.startsWith("/user/installations/")) {
      if (auth !== "user-token") return [401, {}];
      if (p === "/user") return [200, { login: "batyr" }];
      if (p === "/user/installations") return [200, { installations: this.installed ? [{ id: 55 }] : [] }];
      return [200, { repositories: [...this.repos.values()].map((r) => ({ id: r.id, full_name: r.full_name, default_branch: r.default_branch, private: true, permissions: { push: r.push } })) }];
    }
    if (p === "/app/installations/55/access_tokens") {
      const [h, c, s] = auth.split(".");
      if (!createVerify("RSA-SHA256").update(`${h}.${c}`).verify(keys.publicKey, s!, "base64url")) return [401, {}];
      return [201, { token: "repo-" + b.repository_ids[0], expires_at: new Date(Date.now() + 3600_000).toISOString() }];
    }
    const g = /^\/repos\/([^/]+\/[^/]+)(\/.*)?$/.exec(p), r = g && this.repos.get(g[1]!);
    if (!r || auth !== "repo-" + r.id) return [404, {}];
    const rest = g![2] ?? "", empty = !r.commits.size;
    if (!rest) return [200, { default_branch: r.default_branch }];
    if (rest === "/contents/README.md" && m === "PUT") { this.commit(r, { "README.md": Buffer.from(b.content, "base64").toString() }, b.message, b.branch); return [201, {}]; }
    if (empty) return [409, { message: "Git Repository is empty." }];
    let x: RegExpExecArray | null;
    if ((x = /^\/git\/refs?\/heads\/(.+)$/.exec(rest))) {
      if (m === "GET") return r.refs.has(x[1]!) ? [200, { object: { sha: r.refs.get(x[1]!) } }] : [404, {}];
      if (r.protect || b.force !== false || !r.commits.get(b.sha)!.parents.includes(r.refs.get(x[1]!)!)) return [422, { message: "Update is not a fast forward" }];
      r.refs.set(x[1]!, b.sha); return [200, {}];
    }
    if (rest === "/git/refs") { r.refs.set(b.ref.replace("refs/heads/", ""), b.sha); return [201, {}]; }
    if ((x = /^\/git\/commits\/(.+)$/.exec(rest))) { const c = r.commits.get(x[1]!)!; return [200, { tree: { sha: c.tree }, message: c.message }]; }
    if ((x = /^\/git\/trees\/(.+)$/.exec(rest))) return [200, { truncated: false, tree: [...r.trees.get(x[1]!)!].map(([path, v]) => ({ path, mode: v.mode, type: "blob", sha: v.sha, size: r.blobs.get(v.sha)!.length })) }];
    if ((x = /^\/git\/blobs\/(.+)$/.exec(rest))) return [200, r.blobs.get(x[1]!)!];
    if (rest === "/git/blobs") return [201, { sha: this.put(r, Buffer.from(b.content, "base64")) }];
    if (rest === "/git/trees") { const t = new Map(b.base_tree ? r.trees.get(b.base_tree)! : []); for (const i of b.tree) i.sha ? t.set(i.path, { sha: i.sha, mode: i.mode }) : t.delete(i.path); return [201, { sha: this.save(r, t) }]; }
    if (rest === "/git/commits") { const h = sha("commit", Buffer.from(JSON.stringify(b) + this.n++)); r.commits.set(h, b); return [201, { sha: h }]; }
    if (rest === "/commits") return [200, [...r.commits].reverse().slice(0, 5).map(([s, c]) => ({ sha: s, commit: { message: c.message, author: { name: "Б", date: new Date().toISOString() } } }))];
    return [404, {}];
  }
}
