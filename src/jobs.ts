import { q } from "./db.js";
import { catchUp } from "./github.js";
import { flushVisits } from "./stats.js";
import { grantWaiting } from "./users.js";
import { sample } from "./admin.js";
import { tickWaba } from "./waba.js";

export async function cleanup(): Promise<void> {
  await q("delete from sessions where expires_at < now()");
  await q("delete from password_resets where expires_at < now()");
  await q("delete from oauth_requests where expires_at < now()");
  await q("delete from oauth_codes where expires_at < now()");
  await q("delete from oauth_tokens where expires_at < now()");
  await q("delete from oauth_clients c where created_at < now() - interval '90 days' and not exists (select 1 from oauth_tokens t where t.client_id = c.client_id)");
  await q("delete from visit_marks where day < current_date - 2");
  await q("delete from visit_pages where day < current_date - 90");
  await q("delete from traffic where month < current_date - 400");
  await q("delete from logs where at < now() - interval '7 days'");
  await q("delete from logs l using (select id, row_number() over (partition by project_id order by id desc) as n from logs) x where x.id = l.id and x.n > 3000");
  await q("delete from server_metrics where at < now() - interval '30 days'");
  await q("delete from wa_log where at < now() - interval '180 days'");
  await q("delete from wa_chats c where last_at < now() - interval '180 days' and not exists (select 1 from wa_log where phone = c.phone)");
  await q("delete from wa_codes where at < now() - interval '2 days'");
  await q("delete from wa_files where at < now() - interval '90 days'");
  await q("delete from audit where created_at < now() - interval '365 days'");
  await q("delete from blobs b where not exists (select 1 from draft_files d where d.hash = b.hash) and not exists (select 1 from version_files v where v.hash = b.hash) and not exists (select 1 from build_files f where f.hash = b.hash)");
}
export function startJobs(): NodeJS.Timeout {
  const run = () => void cleanup().catch((e) => console.error("Тазалау қатесі", e.message));
  run();
  setInterval(() => void flushVisits().catch((e) => console.error("Санақ қатесі", e.message)), 5_000).unref();
  const grant = () => void grantWaiting().catch((e) => console.error("Жад беру қатесі", e.message));
  setTimeout(grant, 10_000).unref();
  setInterval(grant, 600_000).unref();
  const measure = () => void sample().catch((e) => console.error("Сервер өлшемі", e.message));
  setInterval(() => void tickWaba().catch((e) => console.error("WhatsApp:", e.message)), 60_000).unref();
  measure();
  setInterval(measure, 60_000).unref();
  const git = () => void catchUp().catch((e) => console.error("GitHub тексеру қатесі", e.message));
  setTimeout(git, 5_000).unref();
  setInterval(git, 600_000).unref();
  return setInterval(run, 3600_000);
}
