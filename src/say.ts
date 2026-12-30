/** Екі тілді беттерге: t("қазақша", "по-русски"). */
import type { Lang } from "./templates.js";
export type { Lang };
export const sayIn = (l: Lang) => (kk: string, ru: string) => (l === "kk" ? kk : ru);
