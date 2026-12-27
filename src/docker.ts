import { spawn } from "node:child_process";
import type { Readable, Writable } from "node:stream";

/** out: екі ағын бірге; stdout мен stderr: бөлек. */
export interface Result { code: number; out: string; stdout: string; stderr: string; timedOut: boolean }
const MAX = 100_000;

/** docker командасын shell-сіз шақырады. env арқылы берілген мәндер процесс тізімінде көрінбейді. */
export function docker(args: string[], o: { env?: Record<string, string>; timeoutMs?: number; input?: Readable; output?: Writable } = {}): Promise<Result> {
  return new Promise((resolve) => {
    const p = spawn("docker", args, { env: { ...o.env, PATH: process.env.PATH ?? "", DOCKER_HOST: process.env.DOCKER_HOST ?? "unix:///var/run/docker.sock", HOME: "/tmp" }, stdio: [o.input ? "pipe" : "ignore", "pipe", "pipe"] });
    let out = "", stdout = "", stderr = "", timedOut = false;
    const add = (d: string) => { out = (out + d).slice(-MAX); };
    // UTF-8 таңбасы екі бөлікке түсіп бұзылмауы үшін мәтінді ағынның өзі құрайды.
    if (o.output) p.stdout!.pipe(o.output); else p.stdout!.setEncoding("utf8").on("data", (d: string) => { add(d); stdout = (stdout + d).slice(-MAX); });
    p.stderr!.setEncoding("utf8").on("data", (d: string) => { add(d); stderr = (stderr + d).slice(-MAX); });
    if (o.input) { o.input.on("error", () => p.kill()); p.stdin!.on("error", () => {}); o.input.pipe(p.stdin!); }
    const t = setTimeout(() => { timedOut = true; p.kill("SIGKILL"); }, o.timeoutMs ?? 60_000);
    p.on("error", (e) => { clearTimeout(t); resolve({ code: 127, out: e.message, stdout, stderr: e.message, timedOut }); });
    p.on("close", (code) => { clearTimeout(t); resolve({ code: code ?? 137, out, stdout, stderr, timedOut }); });
  });
}
export async function must(args: string[], o?: Parameters<typeof docker>[1]): Promise<string> {
  const r = await docker(args, o);
  if (r.code !== 0) throw new Error(`docker ${args.slice(0, 2).join(" ")}: ${r.out.slice(-500)}`);
  return r.out.trim();
}
