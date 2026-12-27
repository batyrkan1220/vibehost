import { one, pool } from "./db.js";

const email = (process.argv[2] ?? "").trim().toLowerCase();
const u = await one("update users set is_admin = true where email = $1 returning email", [email]);
console.log(u ? `${u.email} енді админ` : `"${email}" табылмады. Алдымен сайтта тіркеліңіз`);
await pool.end();
process.exitCode = u ? 0 : 1;
