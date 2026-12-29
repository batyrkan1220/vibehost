/** Админ панелінен өзгеретін баптаулар. .env-тегі мән – бастапқысы ғана. */
import { config } from "./config.js";
import { one, q } from "./db.js";
import { UserError } from "./util.js";

export async function loadSettings(): Promise<void> {
  const r = await one<{ value: string }>("select value from settings where key = 'whatsapp'");
  if (r) config.whatsapp = r.value;
}
export async function setWhatsapp(input: string): Promise<void> {
  let n = input.replace(/\D/g, "");
  if (/^8\d{10}$/.test(n)) n = "7" + n.slice(1);
  if (n && !/^\d{11,15}$/.test(n)) throw new UserError("Укажите номер полностью, например +7 701 123 45 67");
  await q("insert into settings (key, value) values ('whatsapp', $1) on conflict (key) do update set value = excluded.value", [n]);
  config.whatsapp = n;
}
