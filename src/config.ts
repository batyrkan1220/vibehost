function req(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`.env ішінде ${name} көрсетілмеген`);
  return v;
}
function int(name: string, def: number): number {
  const raw = process.env[name];
  if (!raw) return def;
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) throw new Error(`${name} оң бүтін сан болуы керек`);
  return n;
}

const baseUrl = new URL(process.env.BASE_URL || `https://${req("PLATFORM_DOMAIN")}`);
const sitesDomain = req("SITES_DOMAIN").toLowerCase();

/* Клиент сайттары платформаның өз доменінде тұруы мүмкін (аты.tapcloud.dev). Ол тек https-пен қауіпсіз:
   сессия cookie-і __Host- түрінде болады, оны көрші субдомен оқи да, ауыстыра да алмайды.
   Бөлек домен бәрібір сенімдірек: бір клиенттің алаяқ сайты платформаның өз доменін қара тізімге түсіре алмайды. */
if (sitesDomain.endsWith("." + baseUrl.hostname) || (sitesDomain === baseUrl.hostname && baseUrl.protocol !== "https:")) {
  throw new Error("SITES_DOMAIN бөлек домен не платформаның https доменінің өзі болуы керек");
}

const appsEnabled = (process.env.COMPOSE_PROFILES || "").split(",").includes("apps");
const secretsKey = process.env.SECRETS_KEY || "";
if (appsEnabled && secretsKey.length < 32) throw new Error("COMPOSE_PROFILES=apps үшін .env ішінде SECRETS_KEY керек (openssl rand -hex 32)");

export const config = {
  /** Серверлік код, база, кэш. Бір ғана қосқыш: COMPOSE_PROFILES=apps */
  appsEnabled,
  secretsKey,
  /** Айнымалылар барлық тарифке ашық, бірақ шифрлау кілтінсіз сақталмайды. */
  envEnabled: secretsKey.length >= 32,
  runnerUrl: process.env.RUNNER_URL || "http://runner:3001",
  /** Жаңа клиентке берілетін жад. 0 болса, админ қолмен қосады: майнерлерден қорғайды. */
  defaultComputeMb: Number(process.env.DEFAULT_COMPUTE_MB || 0),
  /** Барлық клиентке таратуға болатын жад. */
  serverComputeMb: int("SERVER_COMPUTE_MB", 2048),
  buildMemoryMb: int("BUILD_MEMORY_MB", 1024),
  dbMaxMb: int("DB_MAX_MB", 512),
  clientBackupsDir: process.env.CLIENT_BACKUPS_DIR || "/client-backups",
  brand: process.env.BRAND_NAME || "TapCloud",
  port: int("PORT", 3000),
  databaseUrl: req("DATABASE_URL"),
  baseUrl,
  origin: baseUrl.origin,
  secure: baseUrl.protocol === "https:",
  mcpUrl: new URL("/mcp", baseUrl),
  sitesDomain,
  /** Адрестің адамға көрсетілетін түрі */
  siteLabel: (slug: string) => `${slug}.${sitesDomain}`,
  serverInKz: process.env.SERVER_IN_KZ !== "false",
  /** Клиентке көрсетілетін орын: сервер қай жерде тұр */
  region: process.env.SERVER_REGION || (process.env.SERVER_IN_KZ !== "false" ? "Казахстан" : "Не указан"),
  adminEmail: (process.env.ADMIN_EMAIL || "").trim().toLowerCase(),
  /** Тек жергілікті әзірлеу үшін: http://slug.localhost:3000 */
  sitesUrl: (slug: string) =>
    baseUrl.protocol === "https:" ? `https://${slug}.${sitesDomain}` : `http://${slug}.${sitesDomain}:${baseUrl.port || 80}`,
  serverIp: process.env.SERVER_IP || "",
  whatsapp: (process.env.WHATSAPP_NUMBER || "").replace(/\D/g, ""),
  legalName: process.env.LEGAL_NAME || "",
  // Сынақ пен бағалар кодта тұрады: сервердегі .env ішінде ескі сандар қалып, сайтпен сәйкес келмей қалмауы үшін.
  trialDays: 7,
  /** Айлық баға, теңге. Кабинеттегі «Тариф» бетінде көрінеді, ашық беттерде жазылмайды. */
  prices: { start: 9900, pro: 29900, memory: 4990, database: 4990 },
  maxFileBytes: int("MAX_FILE_MB", 5) * 1024 * 1024,
  maxProjectBytes: int("MAX_PROJECT_MB", 50) * 1024 * 1024,
  maxFiles: int("MAX_FILES", 500),
  keepVersions: int("KEEP_VERSIONS", 10),
  /** Тестте жалған GitHub-қа бағытталады. */
  githubApi: process.env.GITHUB_API || "https://api.github.com",
  metaApi: process.env.META_API || "https://graph.facebook.com/v24.0",
  githubWeb: process.env.GITHUB_WEB || "https://github.com",
  /** OAuth код тек осы хосттарға ғана қайтарылады. */
  redirectHosts: (process.env.OAUTH_REDIRECT_HOSTS || "claude.ai,claude.com,localhost,127.0.0.1").split(",").map((s) => s.trim()),
};
