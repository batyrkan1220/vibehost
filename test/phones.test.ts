import assert from "node:assert/strict";
import { test } from "node:test";
Object.assign(process.env, { DATABASE_URL: "postgres://x", BASE_URL: "http://localhost:1", SITES_DOMAIN: "sites.test" });
const P = await import("../src/phones.js");

test("Нөмір: қалай жазылса да бір түрге келеді", () => {
  for (const x of ["+7 701 123 45 67", "87011234567", "8 (701) 123-45-67", "7011234567", "77011234567", "+7 8 701 123 45 67", "+87011234567", "0077011234567"]) assert.equal(P.normPhone(x), "77011234567", x);
  assert.equal(P.normPhone("+7 777 777 77 77"), "77777777777"); assert.equal(P.normPhone("+998 90 123 45 67"), "998901234567"); assert.equal(P.normPhone("998901234567"), "998901234567"); assert.equal(P.normPhone("+996700123456"), "996700123456"); assert.equal(P.normPhone("+447911123456"), "447911123456");
  for (const x of ["", "+7", "+7 701 123 45 6", "+7 701 123 45 67 8", "+7 001 123 45 67", "12345", "+998 90 123 45", "абв"]) assert.throws(() => P.normPhone(x));
  assert.equal(P.pretty("77011234567"), "+7 701 123 45 67"); assert.equal(P.pretty("998901234567"), "+998 90 123 45 67"); assert.equal(P.pretty("447911123456"), "+447911123456");
});
test("Ел IP бойынша, белгісізі Қазақстан", () => {
  assert.equal(P.countryOf("95.56.234.1"), "KZ"); assert.equal(P.countryOf("::ffff:213.230.64.1"), "UZ"); for (const x of ["8.8.8.8", "2a03:32c0::1", "", "abc", "999.1.1.1", "127.0.0.1"]) assert.equal(P.countryOf(x), "KZ", x);
  assert.equal(P.dialOf("UZ"), "998"); assert.equal(P.exampleOf("KZ"), "+7 701 123 45 67");
  for (const [d, m] of JSON.parse(P.MASK_JSON) as [string, string][]) assert.ok(/^\d+$/.test(d) && /^[# ]+$/.test(m));
});
