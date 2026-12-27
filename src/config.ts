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

if (sitesDomain === baseUrl.hostname || sitesDomain.endsWith("." + baseUrl.hostname)) {
  // Клиент сайттарындағы скрипт платформа cookie-іне жете алмауы үшін домендер бөлек болуы шарт.
  throw new Error("SITES_DOMAIN платформа доменінен бөлек домен болуы керек");
}

export const config = {
  brand: process.env.BRAND_NAME || "VibeHost",
  port: int("PORT", 3000),
  databaseUrl: req("DATABASE_URL"),
  baseUrl,
  origin: baseUrl.origin,
  secure: baseUrl.protocol === "https:",
  mcpUrl: new URL("/mcp", baseUrl),
  sitesDomain,
  /** Тек жергілікті әзірлеу үшін: http://slug.localhost:3000 */
  sitesUrl: (slug: string) =>
    baseUrl.protocol === "https:" ? `https://${slug}.${sitesDomain}` : `http://${slug}.${sitesDomain}:${baseUrl.port || 80}`,
  serverIp: process.env.SERVER_IP || "",
  whatsapp: (process.env.WHATSAPP_NUMBER || "").replace(/\D/g, ""),
  legalName: process.env.LEGAL_NAME || "",
  trialDays: int("TRIAL_DAYS", 14),
  /** Тек админ беттегі түсім есебі үшін. Сайтта көрсетілмейді. */
  priceKzt: process.env.PRICE_KZT ? int("PRICE_KZT", 1) : 0,
  maxProjects: int("MAX_PROJECTS", 3),
  maxFileBytes: int("MAX_FILE_MB", 5) * 1024 * 1024,
  maxProjectBytes: int("MAX_PROJECT_MB", 50) * 1024 * 1024,
  maxFiles: int("MAX_FILES", 500),
  keepVersions: int("KEEP_VERSIONS", 10),
  /** OAuth код тек осы хосттарға ғана қайтарылады. */
  redirectHosts: (process.env.OAUTH_REDIRECT_HOSTS || "claude.ai,claude.com,localhost,127.0.0.1").split(",").map((s) => s.trim()),
};
