import { q } from "./db.js";

export async function cleanup(): Promise<void> {
  await q("delete from sessions where expires_at < now()");
  await q("delete from password_resets where expires_at < now()");
  await q("delete from oauth_requests where expires_at < now()");
  await q("delete from oauth_codes where expires_at < now()");
  await q("delete from oauth_tokens where expires_at < now()");
  await q("delete from oauth_clients c where created_at < now() - interval '90 days' and not exists (select 1 from oauth_tokens t where t.client_id = c.client_id)");
  await q("delete from audit where created_at < now() - interval '365 days'");
  await q("delete from blobs b where not exists (select 1 from draft_files d where d.hash = b.hash) and not exists (select 1 from version_files v where v.hash = b.hash) and not exists (select 1 from build_files f where f.hash = b.hash)");
}
export function startJobs(): NodeJS.Timeout {
  const run = () => void cleanup().catch((e) => console.error("Тазалау қатесі", e.message));
  run();
  return setInterval(run, 3600_000);
}
