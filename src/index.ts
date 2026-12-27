import { createApp } from "./app.js";
import { config } from "./config.js";
import { migrate, pool } from "./db.js";
import { startJobs } from "./jobs.js";

await migrate();
const jobs = startJobs();
const server = createApp().listen(config.port, () => console.log(`${config.brand} іске қосылды: ${config.origin}`));
for (const sig of ["SIGTERM", "SIGINT"] as const) {
  process.once(sig, () => { clearInterval(jobs); server.close(() => void pool.end()); });
}
