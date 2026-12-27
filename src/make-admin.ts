import { config } from "./config.js";
import { one, pool } from "./db.js";

const email = (process.argv[2] ?? "").trim().toLowerCase();
// Админ сервистерді бірден сынап көре алуы үшін оған сервер жадының бір бөлігі беріледі. Оны админ беттен азайтуға болады.
const mb = config.appsEnabled ? Math.min(1536, config.serverComputeMb) : 0;
const u = await one("update users set is_admin = true, compute_mb = greatest(compute_mb, $2) where email = $1 and not system returning email", [email, mb]);
console.log(u ? `${u.email} енді админ` : `"${email}" табылмады. Алдымен сайтта тіркеліңіз`);
await pool.end();
process.exitCode = u ? 0 : 1;
