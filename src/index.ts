import { createApp } from "./app.js";
import { config } from "./config.js";
import { migrate, pool, q } from "./db.js";
import { startJobs } from "./jobs.js";
import { startLive, stopLive } from "./live.js";
import { flushVisits } from "./stats.js";

await migrate();
// Shell жоқ ортада (Render) админ осылай тағайындалады. Алдымен тіркеліп, содан кейін ғана ADMIN_EMAIL қойыңыз.
if (config.adminEmail) await q("update users set is_admin = true where email = $1", [config.adminEmail]);
const jobs = startJobs();
void startLive();
const server = createApp().listen(config.port, () => console.log(`${config.brand} іске қосылды: ${config.origin}`));
for (const sig of ["SIGTERM", "SIGINT"] as const) {
  process.once(sig, () => { clearInterval(jobs); void stopLive(); server.close(() => void flushVisits().catch(() => {}).then(() => pool.end())); });
}
