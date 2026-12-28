import { config } from "./config.js";

export type PlanId = "trial" | "start" | "pro";
export interface Plan { name: string; for: string; projects: number; domain: boolean; computeMb: number; diskMb: number; trafficGb: number; price: number }

/** Тарифтің бәрі осы жерде. price кабинеттегі «Тариф» бетінде көрінеді, ашық беттерде жазылмайды. */
export const PLANS: Record<PlanId, Plan> = {
  trial: { name: "Пробный", for: "Чтобы всё попробовать", projects: 3, domain: true, computeMb: 0, diskMb: 500, trafficGb: 20, price: 0 },
  start: { name: "Старт", for: "Для своего дела: сайты, магазин, бот", projects: 20, domain: true, computeMb: 1024, diskMb: 5120, trafficGb: 200, price: config.prices.start },
  pro: { name: "Про", for: "Для студий и больших проектов", projects: 100, domain: true, computeMb: 4096, diskMb: 20480, trafficGb: 1024, price: config.prices.pro },
};
export const PAID: PlanId[] = ["start", "pro"];
export const trafficText = (gb: number) => (gb >= 1024 ? `${gb / 1024} ТБ` : `${gb} ГБ`);
/** Тарифке тиесілі серверлік жад, пакеттерімен бірге. */
export const memoryOf = (p: PlanId, extraMem = 0) => (PLANS[p].computeMb ? PLANS[p].computeMb + extraMem * 1024 : 0);
export const isPaidPlan = (v: string): v is PlanId => PAID.includes(v as PlanId);

/** Админнің өзіне шектеу қойылмайды. */
export const limits = (u: { plan: PlanId; is_admin: boolean }): Plan => (u.is_admin ? { ...PLANS.pro, name: "Администратор", projects: 100 } : PLANS[u.plan]);
/** Жылға төлесе, 10 айдың ақшасы. */
export const priceFor = (p: PlanId, months: number, u = { extra_mem: 0, extra_db: 0 }) => monthly(p, u) * (months - Math.floor(months / 12) * 2);
/** Айлық төлем: тариф және қосымша пакеттер. */
export const monthly = (p: PlanId, u: { extra_mem: number; extra_db: number }) => PLANS[p].price + (PLANS[p].computeMb ? u.extra_mem * config.prices.memory + u.extra_db * config.prices.database : 0);
