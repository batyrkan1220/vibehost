/** Дайын үлгілер: Claude-сыз, бір формадан толық сайт. Мәтіннің бәрі esc арқылы өтеді, скриптке клиент дерегі түспейді. */
import { randomInt } from "node:crypto";
import { readFileSync } from "node:fs";
import { audit, one, q } from "./db.js";
import * as P from "./projects.js";
import { sha256, UserError } from "./util.js";

export type TplId = "shop" | "menu" | "invite" | "service";
export type Lang = "kk" | "ru";
export interface Item { n: string; p: string; img: string }
/** Форманың мәні. img – "" не "images/….jpg" не жаңа сурет "data:image/jpeg;base64,…". */
export interface Values { lang: Lang; name: string; about: string; phone: string; address: string; map: string; insta: string; hours: string; list: string; color: string; cover: string; event: string; date: string; time: string; place: string; hosts: string; items: Item[] }
export const COLORS: Record<string, string> = { black: "#111111", green: "#1f6b4a", blue: "#1d4ed8", wine: "#8a1f3d", orange: "#c2410c" };
export const EVENTS: Record<Lang, string[]> = { kk: ["Үйлену тойы", "Қыз ұзату", "Беташар", "Тұсаукесер", "Сүндет той", "Мерейтой", "Туған күн"], ru: ["Свадьба", "Кыз узату", "Беташар", "Тусаукесер", "Сундет той", "Юбилей", "День рождения"] };
export const MAX_ITEMS = 12;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const lines = (s: string) => s.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
const br = (s: string) => esc(s.trim()).replace(/\r?\n/g, "<br>");

const RANGES = {
  onest: ["100 900", {"cyrillic-ext": "U+D,U+20,U+A0,U+492-49D,U+4A0-4A5,U+4AA-4AB,U+4AE-4AF,U+4B2-4B3,U+4B6-4BB,U+4C0-4C2,U+4CF-4D9,U+4DC-4DF,U+4E2-4EB,U+4EE-4F5,U+20B4", "cyrillic": "U+D,U+20,U+A0,U+301,U+401-40C,U+40E-44F,U+451-45C,U+45E-45F,U+490-491,U+4B0-4B1,U+2116", "latin": "U+D,U+20-7E,U+A0-A3,U+A5,U+A7-AB,U+AE-B4,U+B6-FF,U+131,U+152-153,U+1D5-1D8,U+1DB-1DC,U+2BB-2BC,U+2C6,U+2DA,U+2DC,U+300-304,U+308-309,U+323,U+329,U+1EA0-1EA1,U+1EA4-1EAD,U+1EB8-1EB9,U+1EBE-1EC7,U+1ECC-1ECD,U+1ED0-1ED9,U+2009,U+2013-2014,U+2018-201A,U+201C-201E,U+2022,U+2026,U+2039-203A,U+2044,U+20AC,U+2122,U+2191,U+2193,U+2212"}], lora: ["400 700", {"cyrillic-ext": "U+D,U+20,U+A0,U+462-463,U+46A-46D,U+472-475,U+48A-48F,U+492-4AF,U+4B2-4FF,U+510-513,U+51A-51D,U+524-529,U+52E-52F,U+1C81,U+1C85,U+20B4", "cyrillic": "U+D,U+20,U+A0,U+301,U+400-45F,U+490-491,U+4B0-4B1,U+2116", "latin": "U+D,U+20-7E,U+A0-AC,U+AE-FF,U+131,U+152-153,U+2BB-2BC,U+2C6,U+2DA,U+2DC,U+300-304,U+308-309,U+323,U+1EA0-1EA1,U+1EA4-1EAD,U+1EB8-1EB9,U+1EBE-1EC7,U+1ECC-1ECD,U+1ED0-1ED9,U+2013-2014,U+2018-201A,U+201C-201E,U+2022,U+2026,U+2032-2033,U+2039-203A,U+2044,U+20AC,U+2122,U+2212,U+2215"}], cormorant: ["300 700", {"cyrillic-ext": "U+20,U+A0,U+462-463,U+46A-46B,U+472-475,U+48A-48F,U+492-4A5,U+4A8-4AF,U+4B2-4FF,U+510-513,U+51A-51D,U+524-529,U+52E-52F,U+20B4", "cyrillic": "U+20,U+A0,U+301,U+400-45F,U+490-491,U+4B0-4B1,U+2116", "latin": "U+20-7E,U+A0-B4,U+B6-FF,U+131,U+152-153,U+1D5-1D8,U+1DB-1DC,U+1FA-1FB,U+2BB-2BC,U+2C6,U+2DA,U+2DC,U+300-304,U+308-30A,U+323,U+1EA0-1EA1,U+1EA4-1EAD,U+1EB8-1EB9,U+1EBE-1EC7,U+1ECC-1ECD,U+1ED0-1ED9,U+2002,U+2009,U+200B,U+2013-2014,U+2018-201A,U+201C-201E,U+2022,U+2026,U+2032-2033,U+2039-203A,U+2044,U+20AC,U+2122,U+2191,U+2193,U+2212,U+FEFF"}],
} as Record<Font, [string, Record<string, string>]>;
type Font = "onest" | "lora" | "cormorant";
const SETS = ["cyrillic-ext", "cyrillic", "latin"] as const;
const face = (f: Font) => SETS.map((s) => `@font-face{font-family:F;src:url(fonts/${f}-${s}.woff2) format("woff2");font-weight:${RANGES[f][0]};font-display:swap;unicode-range:${RANGES[f][1][s]}}`).join("");
const fontFiles = (f: Font): P.FileInput[] => SETS.map((s) => ({ path: `fonts/${f}-${s}.woff2`, data: readFileSync(new URL(`../public/tpl/${f}-${s}.woff2`, import.meta.url)) }));
const FONT: Record<TplId, Font> = { shop: "onest", service: "onest", menu: "lora", invite: "cormorant" };

/* ---------- Мәтіндер ---------- */
const T = {
  kk: { add: "Себетке", cart: "Себет", order: "WhatsApp-пен тапсырыс беру", total: "Барлығы", hello: "Сәлеметсіз бе! Тапсырыс бергім келеді:", empty: "Себет бос", close: "Жабу", less: "Азайту", more: "Қосу", write: "WhatsApp-қа жазу", address: "Мекенжай", hours: "Жұмыс уақыты", map: "Картадан ашу", goods: "Тауарлар", menu: "Мәзір", services: "Қызметтер", book: "Жазылу", pick: "Қызметті таңдаңыз", day: "Күні", time: "Уақыты", you: "Атыңыз", bookHello: "Сәлеметсіз бе! Жазылғым келеді:", when: "Қашан", where: "Қайда", hosts: "Той иелері", rsvp: "Келетініңізді растаңыз", yes: "Келемін", two: "Жұбыммен келемін", no: "Келе алмаймын", send: "WhatsApp-пен жіберу", days: "күн", hoursLeft: "сағат", mins: "минут", left: "Тойға дейін", invite: "Сізді тойымызға шақырамыз", ask: "Бағасын сұраңыз" },
  ru: { add: "В корзину", cart: "Корзина", order: "Заказать в WhatsApp", total: "Итого", hello: "Здравствуйте! Хочу заказать:", empty: "Корзина пуста", close: "Закрыть", less: "Меньше", more: "Больше", write: "Написать в WhatsApp", address: "Адрес", hours: "Время работы", map: "Открыть на карте", goods: "Товары", menu: "Меню", services: "Услуги", book: "Записаться", pick: "Выберите услугу", day: "Дата", time: "Время", you: "Ваше имя", bookHello: "Здравствуйте! Хочу записаться:", when: "Когда", where: "Где", hosts: "Хозяева торжества", rsvp: "Подтвердите, что придёте", yes: "Приду", two: "Приду с парой", no: "Не смогу прийти", send: "Отправить в WhatsApp", days: "дней", hoursLeft: "часов", mins: "минут", left: "До торжества", invite: "Приглашаем вас на наш праздник", ask: "Цену уточняйте" },
};
const MONTHS: Record<Lang, string[]> = { kk: ["қаңтар", "ақпан", "наурыз", "сәуір", "мамыр", "маусым", "шілде", "тамыз", "қыркүйек", "қазан", "қараша", "желтоқсан"], ru: ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"] };
const WEEK: Record<Lang, string[]> = { kk: ["жексенбі", "дүйсенбі", "сейсенбі", "сәрсенбі", "бейсенбі", "жұма", "сенбі"], ru: ["воскресенье", "понедельник", "вторник", "среда", "четверг", "пятница", "суббота"] };

const money = (p: string) => { const n = Number(p); return n ? `${String(n).replace(/\B(?=(\d{3})+$)/g, " ")} ₸` : ""; };
/** «Латте – 1 200»: соңғы сызықшадан кейінгі сан – баға. Сансыз жол – бөлім аты («Кофе:») не бағасыз қызмет. */
export function parseList(s: string): { head?: string; n?: string; p?: string }[] {
  return lines(s).slice(0, 200).map((l) => {
    const m = /^(.*\S)\s*[-–—:]\s*([\d\s\u00a0.,]*\d)\s*(?:₸|тг\.?|тенге|теңге|kzt)?$/iu.exec(l);
    if (m) { const p = m[2]!.replace(/\D/g, ""); if (p.length < 9) return { n: m[1]!.slice(0, 120), p }; }
    return l.endsWith(":") ? { head: l.slice(0, -1).trim().slice(0, 80) } : { n: l.slice(0, 160), p: "" };
  });
}

/* ---------- Ортақ бөлік ---------- */
const BASE = `*{box-sizing:border-box}html{-webkit-text-size-adjust:100%;scroll-behavior:smooth}body{margin:0;font:17px/1.5 F,system-ui,sans-serif;color:var(--ink);background:var(--bg)}h1,h2,h3,p,ul,dl,dd{margin:0;padding:0}ul{list-style:none}img{display:block;max-width:100%}button,input,select{font:inherit;color:inherit}button{cursor:pointer}a{color:inherit}h1,h2{text-wrap:balance;overflow-wrap:break-word}:focus-visible{outline:2px solid var(--c);outline-offset:3px}@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important;scroll-behavior:auto!important}}`;
const page = (v: Values, id: TplId, css: string, body: string, js: string, title = v.name) => `<!doctype html>
<html lang="${v.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc((v.about || title).replace(/\s+/g, " ").slice(0, 160))}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc((v.about || title).replace(/\s+/g, " ").slice(0, 160))}">${v.cover ? `\n<meta property="og:image" content="${esc(v.cover)}">` : ""}
<style>${face(FONT[id])}:root{--c:${COLORS[v.color] ?? COLORS.black}}${BASE}${css}</style>
</head>
<body data-wa="${esc(v.phone)}">
${body}
<script>${js}</script>
</body>
</html>
`;
const insta = (v: Values) => (v.insta ? `<a href="https://instagram.com/${esc(v.insta)}" target="_blank" rel="noopener">@${esc(v.insta)}</a>` : "");
const wa = (v: Values) => `https://wa.me/${esc(v.phone)}`;
const contacts = (v: Values) => { const t = T[v.lang], row = (k: string, x: string) => (x ? `<div><dt>${k}</dt><dd>${x}</dd></div>` : ""); return `<dl>${row(t.address, br(v.address) + (v.address && v.map ? `<br><a href="${esc(v.map)}" target="_blank" rel="noopener">${t.map}</a>` : ""))}${row(t.hours, br(v.hours))}${row("WhatsApp", `<a href="${wa(v)}" target="_blank" rel="noopener">+${esc(v.phone)}</a>`)}${row("Instagram", insta(v))}</dl>`; };

/* Себет: тауар деректері data-атрибуттардан оқылады. */
const cartHtml = (v: Values) => { const t = T[v.lang]; return `<button class="bar" id="bar" type="button" hidden><span>${t.cart} <b id="cnt"></b></span><span id="sum"></span></button>
<dialog id="cart" aria-label="${t.cart}" data-hello="${t.hello}" data-total="${t.total}" data-less="${t.less}" data-more="${t.more}"><div class="d-top"><h2>${t.cart}</h2><button type="button" id="x" aria-label="${t.close}">×</button></div><ul id="rows"></ul><p class="d-sum"><span>${t.total}</span><b id="sum2"></b></p><a class="send" id="send" target="_blank" rel="noopener">${t.order}</a></dialog>`; };
const CART_CSS = `.bar{position:fixed;left:50%;bottom:calc(16px + env(safe-area-inset-bottom));transform:translateX(-50%);width:min(520px,calc(100% - 32px));display:flex;justify-content:space-between;gap:16px;padding:16px 22px;border:0;border-radius:16px;background:var(--c);color:#fff;font-weight:600;box-shadow:0 10px 30px #0003;z-index:5}.bar[hidden]{display:none}dialog{border:0;padding:22px;width:min(520px,100%);max-width:none;max-height:86dvh;margin:auto auto 0;border-radius:22px 22px 0 0;background:var(--bg);color:var(--ink);overflow:auto}dialog::backdrop{background:#0007}@media(min-width:700px){dialog{margin:auto;border-radius:22px}}.d-top,.d-sum{display:flex;justify-content:space-between;align-items:center}.d-top h2{font-size:24px}#x{border:0;background:none;font-size:30px;line-height:1;width:44px;height:44px;margin-right:-10px}#rows li{display:grid;grid-template-columns:1fr auto;gap:2px 14px;align-items:center;padding:14px 0;border-bottom:1px solid var(--line)}#rows small{color:var(--mid);font-size:15px}.qty{display:flex;align-items:center;gap:4px;grid-row:1/3;grid-column:2}.qty button{width:42px;height:42px;border-radius:12px;border:1px solid var(--line);background:none;font-size:20px;line-height:1}.qty b{min-width:26px;text-align:center}.d-sum{padding:18px 0;font-size:20px}.send{display:block;text-align:center;text-decoration:none;font-weight:600;color:#fff;background:var(--c);padding:16px;border-radius:14px}`;
const CART_JS = `(function(){var c=new Map(),$=function(i){return document.getElementById(i)},d=$("cart"),f=function(n){return String(n).replace(/\\B(?=(\\d{3})+$)/g,"\\u00a0")+"\\u00a0₸"};
function draw(){var n=0,s=0,t=[d.dataset.hello];$("rows").textContent="";c.forEach(function(x,k){n+=x.q;s+=x.q*x.p;t.push("• "+k+" × "+x.q+(x.p?" = "+f(x.p*x.q):""));var li=document.createElement("li"),a=document.createElement("span"),m=document.createElement("small"),w=document.createElement("div"),b=document.createElement("b");a.textContent=k;m.textContent=x.p?f(x.p):"";w.className="qty";b.textContent=x.q;[["−",-1,d.dataset.less],["+",1,d.dataset.more]].forEach(function(o,i){var e=document.createElement("button");e.type="button";e.textContent=o[0];e.setAttribute("aria-label",o[2]+": "+k);e.onclick=function(){x.q+=o[1];if(x.q<1)c.delete(k);draw();if(!c.size)d.close()};if(i)w.append(b);w.append(e)});li.append(a,m,w);$("rows").append(li)});
$("bar").hidden=!n;$("cnt").textContent=n;$("sum").textContent=s?f(s):"";$("sum2").textContent=s?f(s):"";if(s)t.push(d.dataset.total+": "+f(s));$("send").href="https://wa.me/"+document.body.dataset.wa+"?text="+encodeURIComponent(t.join("\\n"))}
document.addEventListener("click",function(e){var b=e.target.closest("[data-add]");if(!b)return;var k=b.dataset.add,x=c.get(k)||{q:0,p:+b.dataset.p||0};x.q++;c.set(k,x);draw();b.classList.add("ok");setTimeout(function(){b.classList.remove("ok")},500)});
$("bar").onclick=function(){d.showModal()};$("x").onclick=function(){d.close()};d.onclick=function(e){if(e.target===d)d.close()};draw()})();`;

/* ---------- Дүкен ---------- */
const shop = (v: Values) => {
  const t = T[v.lang];
  return page(v, "shop", `:root{--ink:#161616;--mid:#6a6a6a;--line:#e6e6e6;--bg:#fff}header,main,footer{max-width:1240px;margin:auto;padding-inline:20px}header{display:flex;justify-content:space-between;align-items:center;gap:16px;padding-block:18px;font-weight:600}header a{font-weight:500;text-underline-offset:4px}.hero{border-radius:24px;overflow:hidden;background:var(--c);color:#fff;display:grid}.hero div{padding:clamp(28px,6vw,72px)}.hero h1{font-size:clamp(40px,9vw,104px);line-height:1;letter-spacing:-.04em;font-weight:650}.hero p{margin-top:18px;font-size:clamp(17px,2vw,21px);max-width:34ch}.hero img{width:100%;height:100%;object-fit:cover;aspect-ratio:4/3}@media(min-width:800px){.hero.pic{grid-template-columns:1fr 1fr}.hero img{aspect-ratio:auto;min-height:460px}}h2{font-size:clamp(24px,3.4vw,36px);letter-spacing:-.025em;font-weight:650;margin:clamp(36px,6vw,64px) 0 20px}.goods{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(158px,100%),1fr));gap:26px 14px}@media(min-width:800px){.goods{grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:36px 20px}}.goods li{display:flex;flex-direction:column}.ph{aspect-ratio:4/5;border-radius:16px;overflow:hidden;background:color-mix(in srgb,var(--c) 9%,#fff);display:grid;place-items:center;color:var(--c);font-size:64px;font-weight:600}.ph img{width:100%;height:100%;object-fit:cover}.goods h3{font-size:16px;font-weight:500;line-height:1.35;margin-top:12px;overflow-wrap:anywhere}.goods p{font-weight:650;margin:4px 0 12px}.goods button{margin-top:auto;border:1.5px solid var(--c);background:none;color:var(--c);border-radius:12px;padding:11px;font-weight:600;transition:background .15s,color .15s}.goods button:hover,.goods button.ok{background:var(--c);color:#fff}footer{padding-block:clamp(48px,8vw,90px) 120px}dl{display:grid;gap:22px;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));border-top:1px solid var(--line);padding-top:28px}dt{color:var(--mid);font-size:15px}${CART_CSS}`,
    `<header><span>${esc(v.name)}</span><a href="${wa(v)}" target="_blank" rel="noopener">WhatsApp</a></header>
<main><section class="hero${v.cover ? " pic" : ""}"><div><h1>${esc(v.name)}</h1>${v.about ? `<p>${br(v.about)}</p>` : ""}</div>${v.cover ? `<img src="${esc(v.cover)}" alt="">` : ""}</section>
<h2>${t.goods}</h2><ul class="goods">${v.items.map((i) => `<li><div class="ph">${i.img ? `<img src="${esc(i.img)}" alt="${esc(i.n)}" loading="lazy">` : esc([...i.n][0]!.toUpperCase())}</div><h3>${esc(i.n)}</h3><p>${money(i.p) || t.ask}</p><button type="button" data-add="${esc(i.n)}" data-p="${esc(i.p)}">${t.add}</button></li>`).join("\n")}</ul></main>
<footer>${contacts(v)}</footer>
${cartHtml(v)}`, CART_JS);
};

/* ---------- Мәзір ---------- */
const menu = (v: Values) => {
  const t = T[v.lang]; let open = false;
  const groups = parseList(v.list), heads = groups.filter((g) => g.head).map((g) => g.head!);
  const body = groups.map((g) => { if (g.head) { const x = `${open ? "</ul></section>" : ""}<section><h2 id="g${heads.indexOf(g.head)}">${esc(g.head)}</h2><ul>`; open = true; return x; } const pre = open ? "" : "<section><ul>"; open = true; return `${pre}<li><span>${esc(g.n!)}</span><i></i><b>${money(g.p!)}</b><button type="button" data-add="${esc(g.n!)}" data-p="${esc(g.p!)}" aria-label="${t.more}: ${esc(g.n!)}">+</button></li>`; }).join("\n");
  return page(v, "menu", `:root{--ink:#201d1a;--mid:#6d665e;--line:#ddd8d0;--bg:#fff}.top{position:relative;color:#fff;background:var(--c);text-align:center;padding:clamp(56px,12vw,120px) 20px;overflow:hidden}.top img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;filter:brightness(.5)}.top div{position:relative}h1{font-size:clamp(42px,10vw,88px);line-height:1.05;font-weight:500;letter-spacing:-.02em}.top p{margin:14px auto 0;max-width:36ch;font-size:19px}nav{position:sticky;top:0;z-index:4;background:var(--bg);border-bottom:1px solid var(--line);display:flex;gap:24px;overflow:auto;padding:0 20px;scrollbar-width:none}nav a{white-space:nowrap;text-decoration:none;padding:15px 0}@media(min-width:760px){nav{justify-content:center}}main{max-width:720px;margin:auto;padding:0 20px}section{scroll-margin-top:60px}h2{font-size:30px;font-weight:500;padding:44px 0 8px;scroll-margin-top:40px}section>ul:first-child{padding-top:34px}main li{display:flex;align-items:center;gap:10px;padding:9px 0;font-size:18px}main li i{flex:1;align-self:flex-end;margin-bottom:15px;border-bottom:1px dotted #b5aea4;min-width:16px}main li b{font-weight:600;white-space:nowrap}main li span{overflow-wrap:anywhere}main li button{align-self:center;flex:none;width:40px;height:40px;border-radius:50%;border:1.5px solid var(--c);color:var(--c);background:none;font:400 22px/1 system-ui,sans-serif}main li button.ok,main li button:hover{background:var(--c);color:#fff}footer{max-width:720px;margin:56px auto 0;padding:32px 20px 130px;border-top:1px solid var(--line)}dl{display:grid;gap:20px;grid-template-columns:repeat(auto-fit,minmax(180px,1fr))}dt{color:var(--mid);font-size:15px}${CART_CSS}`,
    `<header class="top">${v.cover ? `<img src="${esc(v.cover)}" alt="">` : ""}<div><h1>${esc(v.name)}</h1>${v.about ? `<p>${br(v.about)}</p>` : ""}</div></header>
${heads.length > 1 ? `<nav aria-label="${t.menu}">${heads.map((h, i) => `<a href="#g${i}">${esc(h)}</a>`).join("")}</nav>` : ""}
<main>${body}</ul></section></main>
<footer>${contacts(v)}</footer>
${cartHtml(v)}`, CART_JS);
};

/* ---------- Қызмет, жазылу ---------- */
const service = (v: Values) => {
  const t = T[v.lang], list = parseList(v.list).filter((x) => x.n);
  return page(v, "service", `:root{--ink:#15181c;--mid:#5f6670;--line:#dfe3e8;--bg:#fff}.wrap{max-width:1120px;margin:auto;padding-inline:20px}.hero{padding-block:clamp(48px,9vw,112px) clamp(36px,6vw,72px);display:grid;gap:36px;align-items:end}h1{font-size:clamp(38px,7vw,78px);line-height:1.04;letter-spacing:-.035em;font-weight:620}.hero p{margin:18px 0 28px;font-size:20px;color:var(--mid);max-width:42ch}.go{display:inline-block;border:0;background:var(--c);color:#fff;text-decoration:none;font-weight:600;padding:16px 28px;border-radius:14px}.hero img{width:100%;border-radius:20px;aspect-ratio:5/4;object-fit:cover}@media(min-width:820px){.hero.pic{grid-template-columns:1.1fr 1fr}.two{grid-template-columns:1.2fr 1fr}}h2{font-size:clamp(26px,3.6vw,38px);letter-spacing:-.025em;font-weight:620;margin-bottom:18px}.two{display:grid;gap:44px clamp(32px,6vw,80px);align-items:start}.list li{border-top:1px solid var(--line)}.list label{display:flex;gap:14px;align-items:center;padding:17px 0;cursor:pointer}.list span{flex:1;overflow-wrap:anywhere}.list b{font-weight:600;white-space:nowrap}input[type=radio]{accent-color:var(--c);width:22px;height:22px;margin:0;flex:none}form .card{background:color-mix(in srgb,var(--c) 6%,#fff);border-radius:22px;padding:clamp(22px,3vw,34px);scroll-margin-top:20px}.card label{display:block;margin-bottom:16px;font-size:15px;color:var(--mid)}.card input{display:block;width:100%;margin-top:6px;padding:13px 14px;border:1px solid #c9ced6;border-radius:12px;background:#fff;color:var(--ink);font-size:17px;min-height:52px}.card .go{width:100%;margin-top:6px}footer{margin-top:clamp(56px,8vw,96px);padding-block:32px 64px;border-top:1px solid var(--line)}dl{display:grid;gap:22px;grid-template-columns:repeat(auto-fit,minmax(200px,1fr))}dt{color:var(--mid);font-size:15px}footer.wrap{margin-top:clamp(56px,8vw,96px)}`,
    `<header class="wrap hero${v.cover ? " pic" : ""}"><div><h1>${esc(v.name)}</h1>${v.about ? `<p>${br(v.about)}</p>` : "<p></p>"}<a class="go" href="#book">${t.book}</a></div>${v.cover ? `<img src="${esc(v.cover)}" alt="">` : ""}</header>
<form class="wrap two" id="f" data-hello="${t.bookHello}" data-day="${t.day}" data-time="${t.time}" data-you="${t.you}"><div><h2>${t.services}</h2><ul class="list">${list.map((x, i) => `<li><label><input type="radio" name="s" required value="${esc(x.n! + (x.p ? `, ${money(x.p)}` : ""))}"${i ? "" : " checked"}><span>${esc(x.n!)}</span><b>${money(x.p!)}</b></label></li>`).join("\n")}</ul></div>
<div class="card" id="book"><h2>${t.book}</h2><label>${t.you}<input name="n" required maxlength="60" autocomplete="name"></label><label>${t.day}<input name="d" type="date" required></label><label>${t.time}<input name="t" type="time" required></label><button class="go">${t.send}</button></div></form>
<footer class="wrap">${contacts(v)}</footer>`,
    `(function(){var f=document.getElementById("f"),n=new Date();n.setMinutes(n.getMinutes()-n.getTimezoneOffset());f.d.min=n.toISOString().slice(0,10);f.onsubmit=function(e){e.preventDefault();var d=f.dataset,t=[d.hello,f.s.value,d.day+": "+f.d.value.split("-").reverse().join("."),d.time+": "+f.t.value,d.you+": "+f.n.value];location.href="https://wa.me/"+document.body.dataset.wa+"?text="+encodeURIComponent(t.join("\\n"))}})();`);
};

/* ---------- Шақыру ---------- */
const ORN = `<svg class="orn" viewBox="0 0 240 40" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M120 6l10 14-10 14-10-14zM120 14l4.500 6-4.500 6-4.500-6z"/><path d="M136 20h10c12 0 20-14 32-12 8 1.500 9 12 1 13-6 .600-7-7-2-7M178 32c-14 2-20-12-32-12M190 20h46"/><path d="M104 20H94C82 20 74 6 62 8c-8 1.500-9 12-1 13 6 .600 7-7 2-7M62 32c14 2 20-12 32-12M50 20H4"/></g></svg>`;
const invite = (v: Values) => {
  const t = T[v.lang], [y, m, d] = v.date.split("-").map(Number) as [number, number, number], w = WEEK[v.lang][new Date(Date.UTC(y, m - 1, d)).getUTCDay()]!;
  return page(v, "invite", `:root{--ink:#2a2622;--mid:#7a7168;--line:#ded7cc;--bg:#fff}body{text-align:center;font-size:21px;line-height:1.45}.hero{min-height:100svh;display:grid;align-content:center;justify-items:center;gap:20px;padding:48px 22px;color:#fff;background:var(--c);position:relative;overflow:hidden}.hero.pic{align-content:end;padding-bottom:72px}.hero img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;filter:brightness(.62)}.hero>:not(img){position:relative}.ev{font-size:24px}h1{font-size:clamp(54px,15vw,132px);line-height:.98;font-weight:500;letter-spacing:-.02em;max-width:100%}.dt{font-size:26px}.orn{width:210px;height:35px}main{max-width:640px;margin:auto;padding:72px 24px 90px}main .orn{color:var(--c)}.text{font-size:25px;line-height:1.45;margin:22px 0 60px}h2{font-size:38px;font-weight:500;line-height:1.1;color:var(--c);margin-bottom:12px}.b{padding:44px 0;border-top:1px solid var(--line)}.b p{font-size:23px}.big{font-size:31px!important;font-weight:500}.btn{display:inline-block;margin-top:18px;border:1.5px solid var(--c);color:var(--c);background:none;text-decoration:none;border-radius:99px;padding:12px 28px;font-weight:600}.btn.f{background:var(--c);color:#fff;width:100%}.cd{display:flex;justify-content:center;gap:34px}.cd b{display:block;font-size:56px;line-height:1;font-weight:500;color:var(--c);font-variant-numeric:lining-nums tabular-nums}.cd span{color:var(--mid);font-size:18px}form{text-align:left;margin-top:22px}form>label{display:block;color:var(--mid);font-size:19px}form input[name=n]{display:block;width:100%;margin:6px 0 14px;padding:13px 14px;border:1px solid #cfc7bb;border-radius:12px;font-size:21px;color:var(--ink);background:#fff}.r{display:flex;align-items:center;gap:12px;padding:12px 0;color:var(--ink);cursor:pointer;font-size:22px}.r input{accent-color:var(--c);width:22px;height:22px;margin:0}h1,.dt,.b p{font-variant-numeric:lining-nums}`,
    `<header class="hero${v.cover ? " pic" : ""}">${v.cover ? `<img src="${esc(v.cover)}" alt="">` : ""}<p class="ev">${esc(v.event)}</p><h1>${esc(v.name)}</h1>${ORN}<p class="dt">${v.lang === "kk" ? `${y} жылғы ${d} ${MONTHS.kk[m - 1]}` : `${d} ${MONTHS.ru[m - 1]} ${y}`}</p></header>
<main>${ORN}<p class="text">${br(v.about) || t.invite}</p>
<section class="b"><h2>${t.when}</h2><p class="big">${d} ${MONTHS[v.lang][m - 1]}, ${w}</p><p>${esc(v.time)}</p></section>
<section class="b" id="cdw"><h2>${t.left}</h2><div class="cd" data-at="${esc(v.date)}T${esc(v.time)}:00+05:00"><div><b></b><span>${t.days}</span></div><div><b></b><span>${t.hoursLeft}</span></div><div><b></b><span>${t.mins}</span></div></div></section>
<section class="b"><h2>${t.where}</h2><p class="big">${esc(v.place)}</p><p>${br(v.address)}</p>${v.map ? `<a class="btn" href="${esc(v.map)}" target="_blank" rel="noopener">${t.map}</a>` : ""}</section>
${v.hosts ? `<section class="b"><h2>${t.hosts}</h2><p class="big">${br(v.hosts)}</p></section>` : ""}
<section class="b"><h2>${t.rsvp}</h2><form id="f" data-t="${esc(`${v.event}, ${v.name}`)}"><label>${t.you}<input name="n" required maxlength="80" autocomplete="name"></label>${[t.yes, t.two, t.no].map((x, i) => `<label class="r"><input type="radio" name="a" value="${x}"${i ? "" : " checked"}>${x}</label>`).join("")}<button class="btn f">${t.send}</button></form></section></main>`,
    `(function(){var f=document.getElementById("f"),c=document.querySelector(".cd"),b=c.querySelectorAll("b"),at=new Date(c.dataset.at).getTime();f.onsubmit=function(e){e.preventDefault();location.href="https://wa.me/"+document.body.dataset.wa+"?text="+encodeURIComponent(f.dataset.t+"\\n"+f.n.value+": "+f.a.value)};function k(){var s=Math.floor((at-Date.now())/6e4);if(s<0){document.getElementById("cdw").hidden=true;return}b[0].textContent=Math.floor(s/1440);b[1].textContent=Math.floor(s/60)%24;b[2].textContent=s%60}k();setInterval(k,2e4)})();`, `${v.name}. ${v.event}`);
};
export const build = (id: TplId, v: Values) => ({ shop, menu, invite, service })[id](v);

/* ---------- Тексеру, жасау ---------- */
export const TPL_IDS: TplId[] = ["shop", "menu", "invite", "service"];
export const isTpl = (x: string): x is TplId => (TPL_IDS as string[]).includes(x);
const str = (b: any, k: string, n: number) => (typeof b?.[k] === "string" ? b[k].normalize("NFC").replace(/[\u0000-\u0009\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, n) : "");
export function read(b: any): Values {
  const lang: Lang = b?.site_lang === "ru" ? "ru" : "kk";
  return {
    lang, name: str(b, "name", 80), about: str(b, "about", 600), phone: str(b, "phone", 30), address: str(b, "address", 200), map: str(b, "map", 500), insta: str(b, "insta", 100), hours: str(b, "hours", 120), list: str(b, "list", 8000),
    color: Object.hasOwn(COLORS, str(b, "color", 10)) ? str(b, "color", 10) : "black", cover: str(b, "cover", 1_500_000), event: str(b, "event", 60), date: str(b, "date", 10), time: str(b, "time", 5), place: str(b, "place", 120), hosts: str(b, "hosts", 300),
    items: Array.from({ length: MAX_ITEMS }, (_, i) => ({ n: str(b, `n${i}`, 120), p: str(b, `p${i}`, 20).replace(/\D/g, "").slice(0, 9), img: str(b, `i${i}`, 1_500_000) })).filter((x) => x.n || x.p || x.img),
  };
}
type Say = (kk: string, ru: string) => string;
/** Тексеріп, сақтауға дайын мән мен файлдарды қайтарады. have – жобада бұрыннан тұрған суреттер. */
export function prepare(id: TplId, raw: Values, say: Say, have: string[] = []): { v: Values; files: P.FileInput[] } {
  const fail = (kk: string, ru: string): never => { throw new UserError(say(kk, ru)); };
  const v = structuredClone(raw), files: P.FileInput[] = [];
  if (!v.name) fail("Атауын жазыңыз", "Укажите название");
  v.phone = v.phone.replace(/\D/g, ""); if (/^8\d{10}$/.test(v.phone)) v.phone = "7" + v.phone.slice(1); else if (/^7\d{9}$/.test(v.phone)) v.phone = "7" + v.phone;
  if (!/^\d{11,15}$/.test(v.phone)) fail("WhatsApp нөмірін толық жазыңыз, мысалы +7 701 123 45 67", "Укажите номер WhatsApp полностью, например +7 701 123 45 67");
  v.insta = /^@?([\w.]{1,30})$/.exec(v.insta.replace(/^(https?:\/\/)?(www\.)?instagram\.com\//i, "").replace(/[/?].*$/, ""))?.[1] ?? "";
  if (v.map && !/^https?:\/\//i.test(v.map)) v.map = "https://" + v.map;
  if (v.map && !URL.canParse(v.map)) fail("Картаның сілтемесі дұрыс емес", "Ссылка на карту неверная");
  const photo = (x: string) => {
    if (!x || have.includes(x)) return x;
    const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(x), data = m && Buffer.from(m[1]!, "base64");
    if (!data || data.length < 100 || data[0] !== 0xff || data[1] !== 0xd8) return fail("Сурет ашылмады. Басқа суретті таңдаңыз", "Фото не открылось. Выберите другое");
    const path = `images/${sha256(data).slice(0, 16)}.jpg`;
    if (!files.some((f) => f.path === path)) files.push({ path, data });
    return path;
  };
  v.cover = photo(v.cover);
  if (id === "shop") {
    if (!v.items.length) fail("Кемінде бір тауар қосыңыз", "Добавьте хотя бы один товар");
    v.items = v.items.map((i) => { if (!i.n) fail("Әр тауардың атын жазыңыз", "Укажите название каждого товара"); return { ...i, img: photo(i.img) }; });
  } else v.items = [];
  if ((id === "menu" || id === "service") && !parseList(v.list).some((x) => x.n)) fail("Тізімге кемінде бір жол жазыңыз", "Добавьте в список хотя бы одну строку");
  if (id === "invite") {
    const at = new Date(`${v.date}T${v.time}:00Z`);
    if (!/^\d{4}-\d\d-\d\d$/.test(v.date) || !/^\d\d:\d\d$/.test(v.time) || Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== v.date) fail("Тойдың күні мен уақытын таңдаңыз", "Выберите дату и время");
    if (!v.place) fail("Қай жерде өтетінін жазыңыз", "Укажите место");
    if (!EVENTS[v.lang].includes(v.event)) v.event = EVENTS[v.lang][0]!;
  }
  files.push({ path: "index.html", data: Buffer.from(build(id, v)) }, ...fontFiles(FONT[id]));
  return { v, files };
}

const LAT: Record<string, string> = { а: "a", ә: "a", б: "b", в: "v", г: "g", ғ: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "i", к: "k", қ: "q", л: "l", м: "m", н: "n", ң: "n", о: "o", ө: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ұ: "u", ү: "u", ф: "f", х: "h", һ: "h", ц: "ts", ч: "ch", ш: "sh", щ: "sh", ъ: "", ы: "y", і: "i", ь: "", э: "e", ю: "yu", я: "ya" };
export const slugFrom = (name: string) => [...name.toLowerCase()].map((c) => LAT[c] ?? (/[a-z0-9]/.test(c) ? c : "-")).join("").replace(/-+/g, "-").slice(0, 30).replace(/^-|-$/g, "");

export interface TplState { id: TplId; v: Values; hash: string }
/** Бос адрес табылғанша санмен қайталайды: адам адрес ойлап отырмасын. */
async function open(userId: string, id: TplId, name: string): Promise<P.Project> {
  let base = slugFrom(name);
  try { P.cleanSlug(base); } catch { base = `${id === "invite" ? "toi" : id === "shop" ? "duken" : id === "menu" ? "mazir" : "qyzmet"}${base && base.length < 3 ? `-${base}` : ""}`; }
  for (let i = 0; ; i++) {
    const slug = i ? `${base}-${randomInt(10, i > 3 ? 99999 : 99)}` : base;
    let ok = true; try { P.cleanSlug(slug); } catch { ok = false; }
    if (ok && !(await one("select 1 from projects where slug = $1", [slug]))) return P.createProject(userId, slug, name);
    if (i > 12) throw new UserError("Не получилось подобрать адрес. Попробуйте ещё раз");
  }
}
export async function create(userId: string, id: TplId, raw: Values, say: Say): Promise<string> {
  const { v, files } = prepare(id, raw, say);
  const p = await open(userId, id, v.name);
  try { await save(userId, p, id, v, files); }
  catch (e) { await q("delete from projects where id = $1 and active_version_id is null", [p.id]).catch(() => {}); throw e; }
  await audit(userId, "сайт из шаблона", p.slug);
  return p.slug;
}
async function save(userId: string, p: P.Project, id: TplId, v: Values, files: P.FileInput[], gone: string[] = []) {
  await P.writeFiles(userId, p.slug, files, "panel");
  if (gone.length) await P.deleteFiles(userId, p.slug, gone, "panel");
  await q("update projects set tpl = $2 where id = $1", [p.id, JSON.stringify({ id, v, hash: sha256(files.find((f) => f.path === "index.html")!.data) } satisfies TplState)]);
  await P.deploy(userId, p.slug, "", "panel");
}
/** Claude не адам index.html-ді өзгертсе, форма оны өшіріп жібермеуі керек: онда null. */
export async function stateOf(projectId: string): Promise<TplState | null> {
  const r = await one<{ tpl: TplState | null; hash: string | null }>("select tpl, (select hash from draft_files where project_id = p.id and path = 'index.html') as hash from projects p where id = $1", [projectId]);
  return r?.tpl && r.tpl.hash === r.hash ? r.tpl : null;
}
export async function change(userId: string, slug: string, raw: Values, say: Say): Promise<void> {
  const p = await P.getProject(userId, slug), old = await stateOf(p.id);
  if (!old) throw new UserError(say("Бұл сайт Claude арқылы өзгертілген. Енді оны Claude чатында өзгертіңіз", "Этот сайт уже менялся через Claude. Дальше меняйте его в чате Claude"));
  const had = [old.v.cover, ...old.v.items.map((i) => i.img)].filter(Boolean), { v, files } = prepare(old.id, raw, say, had);
  const now = new Set([v.cover, ...v.items.map((i) => i.img)]);
  await save(userId, p, old.id, v, files, had.filter((x) => !now.has(x)));
}
