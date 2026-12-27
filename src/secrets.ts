import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";
import { config } from "./config.js";

const key = () => createHash("sha256").update("env:" + config.secretsKey).digest();

/** Клиенттің құпия айнымалылары базада шифрланып жатады. */
export function seal(text: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64");
}
export function open(sealed: string): string {
  const b = Buffer.from(sealed, "base64");
  const d = createDecipheriv("aes-256-gcm", key(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
}
/** Негізгі кілттен шығатын тұрақты пароль: бөлек сақтаудың қажеті жоқ. */
export const derive = (purpose: string) => createHmac("sha256", config.secretsKey).update(purpose).digest("hex").slice(0, 40);
