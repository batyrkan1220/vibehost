import { config } from "./config.js";

export type PlanId = "trial" | "start" | "business" | "pro";
export interface Plan { name: string; for: string; projects: number; domain: boolean; computeMb: number; diskMb: number; trafficGb: number; price: number }

/** Тарифтің бәрі осы жерде. price кабинеттегі «Тариф» бетінде көрінеді, ашық беттерде жазылмайды. */
export const PLANS: Record<PlanId, Plan> = {
  trial: { name: "Пробный", for: "Чтобы всё попробовать", projects: 3, domain: true, computeMb: 0, diskMb: 500, trafficGb: 20, price: 0 },
  start: { name: "Старт", for: "Для специалиста или первого сайта", projects: 1, domain: false, computeMb: 0, diskMb: 500, trafficGb: 50, price: config.prices.start },
  business: { name: "Бизнес", for: "Для магазина, кафе, курса", projects: 3, domain: true, computeMb: 0, diskMb: 2048, trafficGb: 200, price: config.prices.business },
  pro: { name: "Про", for: "Для больших проектов с базой данных", projects: 10, domain: true, computeMb: 1024, diskMb: 10240, trafficGb: 500, price: config.prices.pro },
};
export const PAID: PlanId[] = ["start", "business", "pro"];
export const isPaidPlan = (v: string): v is PlanId => PAID.includes(v as PlanId);

/** Админнің өзіне шектеу қойылмайды. */
export const limits = (u: { plan: PlanId; is_admin: boolean }): Plan => (u.is_admin ? { ...PLANS.pro, name: "Администратор", projects: 100 } : PLANS[u.plan]);
/** Жылға төлесе, 10 айдың ақшасы. */
export const priceFor = (p: PlanId, months: number, u = { extra_mem: 0, extra_db: 0 }) => monthly(p, u) * (months - Math.floor(months / 12) * 2);
/** Айлық төлем: тариф және қосымша пакеттер. */
export const monthly = (p: PlanId, u: { extra_mem: number; extra_db: number }) => PLANS[p].price + (p === "pro" ? u.extra_mem * config.prices.memory + u.extra_db * config.prices.database : 0);
