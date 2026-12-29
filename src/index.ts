import { createApp } from "./app.js";
import { config } from "./config.js";
import { migrate, pool, q } from "./db.js";
import { startJobs } from "./jobs.js";
import { startLive, stopLive } from "./live.js";
import { scheduleTests } from "./selftest.js";
import { loadSettings } from "./settings.js";
import { loadWaba } from "./waba.js";
import { flushVisits } from "./stats.js";

await migrate();
await loadSettings();
await loadWaba();
// Админ осылай да тағайындалады. Алдымен тіркеліп, содан кейін ғана ADMIN_EMAIL қойыңыз.
if (config.adminEmail) await q("update users set is_admin = true where email = $1", [config.adminEmail]);
const jobs = startJobs();
void startLive();
if (process.env.NODE_ENV === "production" && process.env.SELFTEST !== "off") scheduleTests();
const server = createApp().listen(config.port, () => console.log(`${config.brand} іске қосылды: ${config.origin}`));
for (const sig of ["SIGTERM", "SIGINT"] as const) {
  process.once(sig, () => { clearInterval(jobs); void stopLive(); server.close(() => void flushVisits().catch(() => {}).then(() => pool.end())); });
}
