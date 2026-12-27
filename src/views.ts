import { config } from "./config.js";
import type { Project } from "./projects.js";
import { plan, type User } from "./users.js";
import { fmtDate, fmtDateTime, fmtKzt, fmtSize } from "./util.js";

/** Экрандалған HTML. html`` ішіне қойылған кез келген мәтін автоматты түрде экрандалады. */
class Html { constructor(readonly s: string) {} toString() { return this.s; } }
type V = Html | string | number | false | null | undefined | V[];
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const render = (v: V): string => (Array.isArray(v) ? v.map(render).join("") : v instanceof Html ? v.s : v === false || v == null ? "" : esc(String(v)));
export const html = (t: TemplateStringsArray, ...vals: V[]) => new Html(t.reduce((a, s, i) => a + s + (i < vals.length ? render(vals[i]) : ""), ""));

const B = config.brand;
const wa = (text: string) => `https://wa.me/${config.whatsapp}?text=${encodeURIComponent(text)}`;
const price = fmtKzt(config.priceKzt);

export function layout(o: { title: string; user?: User | undefined; body: Html; flash?: Flash | undefined; bare?: boolean; description?: string }): string {
  return "<!doctype html>" + html`<html lang="kk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${o.title}</title>${o.description && html`<meta name="description" content="${o.description}">`}
<link rel="icon" href="/assets/icon.svg" type="image/svg+xml"><link rel="stylesheet" href="/assets/style.css"><script src="/assets/app.js" defer></script></head><body>
<a class="skip" href="#main">Мазмұнға өту</a>
<header class="top"><a class="logo" href="/">${B}</a><nav>${o.user
    ? html`<a href="/dashboard">Жобалар</a><a href="/connect">Claude-қа қосу</a>${o.user.is_admin && html`<a href="/admin">Админ</a>`}<a href="/account">Аккаунт</a>`
    : html`<a href="/#price">Бағасы</a><a href="/login">Кіру</a><a class="btn small" href="/signup">Тіркелу</a>`}</nav></header>
<main id="main"${o.bare ? "" : html` class="wrap"`}>${o.flash && html`<p class="flash ${o.flash.kind}" role="status">${o.flash.text}</p>`}${o.body}</main>
<footer class="foot"><p>${config.legalName || B}</p><nav><a href="/terms">Қолдану шарты</a><a href="/privacy">Құпиялық</a><a href="/report">Сайтқа шағымдану</a>${config.whatsapp && html`<a href="${wa("Сәлеметсіз бе! ")}">WhatsApp</a>`}</nav></footer>
</body></html>`.s;
}
export interface Flash { kind: "ok" | "err"; text: string }

/** Клиент домендерінде көрсетілетін дербес бет. */
export const notice = (title: string, body: string) => "<!doctype html>" + html`<html lang="kk"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-content:center;padding:24px;box-sizing:border-box;font:18px/1.5 system-ui,sans-serif;color:#10263a;background:#e2f3f7}h1{font-size:28px;line-height:1.2;margin:0 0 8px}p{margin:0;max-width:46ch}a{color:#075e78}footer{margin-top:32px;font-size:15px}</style>
<h1>${title}</h1><p>${body}</p><footer><a href="${config.origin}">${B}</a></footer></html>`.s;

/* ---------- Ашық беттер ---------- */

export const landing = () => html`
<section class="hero"><div class="wrap hero-grid">
  <div><h1>Claude-қа айтыңыз, сайтыңыз интернетке шығады</h1>
  <p class="lead">Код білу де, сервер баптау да керек емес. Өз Claude аккаунтыңызда қазақша жазасыз, дайын сілтемені аласыз.</p>
  <p><a class="btn" href="/signup">${config.trialDays} күн тегін бастау</a></p><p class="fine">Карта сұралмайды. Кейін айына ${price}.</p></div>
  <figure class="demo" aria-label="Мысал: чаттағы сөз дайын сайтқа айналады">
    <p class="say">Маған гүл дүкенінің сайтын жаса да, ${B}-қа шығар</p>
    <div class="win"><div class="bar"><i></i><i></i><i></i><span>guldukeni.${config.sitesDomain}</span></div>
      <div class="shop"><p class="shop-name">Гүл дүкені</p><p class="shop-line">Таңертең кесілген қызғалдақ</p>
      <svg viewBox="0 0 320 130" aria-hidden="true"><g fill="none" stroke="#2f7d4f" stroke-width="5" stroke-linecap="round"><path d="M50 130V70M105 130V52M160 130V74M215 130V46M270 130V68"/><path d="M50 118q-18-6-22-26M105 112q18-8 22-28M160 120q-18-6-22-26M215 110q18-8 22-28M270 118q-18-6-22-26"/></g>
      <g><path fill="#e8436a" d="M28 34l11 12 11-16 11 16 11-12v20a22 22 0 0 1-44 0z"/><path fill="#ffc53d" d="M83 16l11 12 11-16 11 16 11-12v20a22 22 0 0 1-44 0z"/><path fill="#f47b3e" d="M138 38l11 12 11-16 11 16 11-12v20a22 22 0 0 1-44 0z"/><path fill="#e8436a" d="M193 10l11 12 11-16 11 16 11-12v20a22 22 0 0 1-44 0z"/><path fill="#ffc53d" d="M248 32l11 12 11-16 11 16 11-12v20a22 22 0 0 1-44 0z"/></g></svg>
      <span class="shop-btn">WhatsApp-пен тапсырыс беру</span></div></div>
  </figure></div></section>
<section class="wrap band"><h2>Үш қадам</h2><ol class="steps">
  <li><h3>Тіркелесіз</h3><p>Email мен телефон жеткілікті.</p></li>
  <li><h3>Claude-қа қосасыз</h3><p>Бір сілтемені Claude баптауына көшіресіз. Тегін Claude аккаунты да жарайды.</p></li>
  <li><h3>Не керегін айтасыз</h3><p>Claude сайтты жазады, біздің серверге шығарады. Түзету де сол чатта: «телефонды ауыстыр», «баға қос».</p></li></ol></section>
<section class="wrap band two"><div><h2>Не жасауға болады</h2><ul class="yes"><li>Компания немесе маман сайты</li><li>Бір тауарға не курсқа арналған бет</li><li>Бағасы бар каталог, мәзір</li><li>Тапсырысы WhatsApp-қа түсетін дүкен</li><li>Шақыру, портфолио</li></ul></div>
<div><h2>Әзірге болмайтыны</h2><ul class="no"><li>Клиенттері тіркеліп кіретін сайт</li><li>Сайттың өз ішінде карта төлемі</li><li>Деректер базасы мен серверлік код</li></ul></div></section>
<section id="price" class="wrap band"><div class="price"><div><h2>Бір ғана тариф</h2><p class="sum">${price}<span>айына</span></p><a class="btn" href="/signup">${config.trialDays} күн тегін бастау</a></div>
<ul><li>${config.maxProjects} сайтқа дейін</li><li>Әр сайтқа ${config.maxProjectBytes / 1048576} МБ орын</li><li>Өз доменіңізді қосу, мысалы guldukeni.kz</li><li>Қауіпсіз https сертификаты</li><li>Соңғы ${config.keepVersions} нұсқаның кез келгеніне қайту</li><li>Сайт кодын ZIP етіп алып кету</li></ul></div></section>
<section class="wrap band faq"><h2>Жиі сұралады</h2>
<details><summary>Claude-қа бөлек төлеймін бе?</summary><p>Бастау үшін тегін Claude аккаунты жетеді, бірақ оның лимиті аз. Көп жұмыс істесеңіз, Claude-тың өз ақылы тарифі керек болуы мүмкін. Ол ақы тікелей Anthropic-ке төленеді, бізге емес.</p></details>
<details><summary>${config.trialDays} күннен кейін төлемесем не болады?</summary><p>Сайт уақытша тоқтайды. Код өшпейді: кабинеттен ZIP етіп ала аласыз, төлесеңіз сайт бірден қайта қосылады.</p></details>
<details><summary>Сайтты басқа жерге көшіре аламын ба?</summary><p>Иә. ZIP ішінде кәдімгі HTML, CSS, JavaScript файлдары болады, олар кез келген хостингте ашылады.</p></details>
<details><summary>${B} пен Anthropic арасында байланыс бар ма?</summary><p>Жоқ. Біз тәуелсіз хостингпіз. Claude – Anthropic компаниясының өнімі.</p></details></section>`;

const field = (label: string, name: string, attrs: Html, hint?: string) => html`<label>${label}<input name="${name}" ${attrs}>${hint && html`<small>${hint}</small>`}</label>`;

export const registerPage = (v: Record<string, string>, next: string) => html`<div class="form-page"><h1>Тіркелу</h1><p>${config.trialDays} күн тегін, кейін айына ${price}. Төлемесеңіз, ақша алынбайды, сайт тоқтап тұрады.</p>
<form method="post" action="/signup"><input type="hidden" name="next" value="${next}">
${field("Атыңыз", "name", html`required maxlength="80" autocomplete="name" value="${v.name}"`)}
${field("Email", "email", html`required type="email" autocomplete="email" value="${v.email}"`)}
${field("Телефон", "phone", html`required type="tel" autocomplete="tel" placeholder="+7 701 123 45 67" value="${v.phone}"`, "Төлем мен көмек үшін WhatsApp-қа жазамыз")}
${field("Құпиясөз", "password", html`required type="password" minlength="8" autocomplete="new-password"`, "Кемінде 8 таңба")}
<label class="check"><input type="checkbox" name="terms" value="1" required><span><a href="/terms" target="_blank">Қолдану шартымен</a> және <a href="/privacy" target="_blank">дербес деректерді өңдеумен</a> келісемін</span></label>
<button class="btn">Тіркелу</button></form><p>Аккаунтыңыз бар ма? <a href="/login?next=${encodeURIComponent(next)}">Кіру</a></p></div>`;

export const loginPage = (email: string, next: string) => html`<div class="form-page"><h1>Кіру</h1><form method="post" action="/login"><input type="hidden" name="next" value="${next}">
${field("Email", "email", html`required type="email" autocomplete="email" value="${email}"`)}${field("Құпиясөз", "password", html`required type="password" autocomplete="current-password"`)}
<button class="btn">Кіру</button></form><p>Аккаунтыңыз жоқ па? <a href="/signup?next=${encodeURIComponent(next)}">Тіркелу</a></p>
<p>Құпиясөзді ұмыттыңыз ба? ${config.whatsapp ? html`<a href="${wa("Сәлеметсіз бе! Құпиясөзімді ұмыттым. Email: ")}">WhatsApp-қа жазыңыз</a>, жаңарту сілтемесін жібереміз.` : "Қолдау қызметіне жазыңыз."}</p></div>`;

export const resetPage = (t: string) => html`<div class="form-page"><h1>Жаңа құпиясөз</h1><form method="post" action="/reset"><input type="hidden" name="token" value="${t}">${field("Жаңа құпиясөз", "password", html`required type="password" minlength="8" autocomplete="new-password"`, "Кемінде 8 таңба")}<button class="btn">Сақтау</button></form></div>`;

export const reportPage = (site: string) => html`<div class="form-page"><h1>Сайтқа шағымдану</h1><p>Алаяқтық, бөтен бренд, заңсыз мазмұн көрсеңіз, хабарлаңыз. Тексеріп, ереже бұзылса, сайтты жабамыз.</p><form method="post" action="/report">
${field("Сайт адресі", "site", html`required maxlength="300" value="${site}"`)}<label>Не болды?<textarea name="reason" required maxlength="2000" rows="5"></textarea></label>${field("Сізбен байланыс (міндетті емес)", "contact", html`maxlength="200"`)}<button class="btn">Шағым жіберу</button></form></div>`;

export const errorPage = (title: string, text: string) => html`<div class="form-page"><h1>${title}</h1><p>${text}</p><p><a href="/">Басты бетке</a></p></div>`;

/* ---------- Кабинет ---------- */

const planBar = (u: User) => {
  const p = plan(u);
  return html`<div class="plan ${!p.active ? "off" : p.notice ? "warn" : ""}"><p><strong>${!p.active ? "Мерзім бітті" : p.paid ? "Төленген" : "Тегін сынақ"}</strong> ${p.active ? html`${fmtDate(p.until)} дейін, ${p.daysLeft} күн қалды` : p.notice}</p>
${config.whatsapp && html`<a class="btn small" href="${wa(`Сәлеметсіз бе! ${B} хостингіне төлем жасағым келеді. Email: ${u.email}`)}">Төлеу, айына ${price}</a>`}</div>`;
};

export const dashboard = (u: User, projects: (Project & { number: number | null; deployed_at: Date | null; domain: string | null })[], connected: boolean) => html`${planBar(u)}
<h1>Жобалар</h1>${!connected && html`<div class="callout"><p>Claude әлі қосылмаған. Қоссаңыз, сайтты чаттан шығара аласыз.</p><a class="btn small" href="/connect">Claude-қа қосу</a></div>`}
${projects.length ? html`<ul class="projects">${projects.map((p) => html`<li><div><a class="pname" href="/projects/${p.slug}">${p.title}</a><p>${p.blocked ? "Бұғатталған" : p.number ? html`<a href="${p.domain ? `https://${p.domain}` : config.sitesUrl(p.slug)}" target="_blank" rel="noopener">${p.domain ?? `${p.slug}.${config.sitesDomain}`}</a>` : "Әлі шығарылмаған"}</p></div><p class="when">${p.number && `${p.number}-нұсқа, ${fmtDateTime(p.deployed_at!)}`}</p></li>`)}</ul>`
    : html`<div class="empty"><p>Әзірге жоба жоқ. Claude чатына мынаны жазыңыз:</p>${copyBox(`Маған гүл дүкенінің сайтын жаса да, ${B}-қа шығар. Тапсырыс WhatsApp-қа түссін.`)}</div>`}
${projects.length < config.maxProjects && html`<details class="new"><summary>Жобаны қолмен ашу</summary><p>Суреттерді алдын ала жүктегіңіз келсе керек. Әйтпесе Claude өзі ашады.</p><form method="post" action="/projects" class="inline">${field("Атауы", "title", html`required maxlength="100"`)}${field("Адресі", "slug", html`required pattern="[a-z0-9\\-]{3,40}" placeholder="gul-dukeni" autocapitalize="none"`, `${config.sitesDomain} алдында тұрады`)}<button class="btn small">Жоба ашу</button></form></details>`}`;

const copyBox = (text: string) => html`<div class="copy"><code>${text}</code><button type="button" class="btn small quiet" data-copy="${text}">Көшіру</button></div>`;

export const connectPage = (connected: boolean) => html`<h1>Claude-қа қосу</h1>${connected && html`<p class="flash ok">Claude қосылып тұр.</p>`}
<ol class="howto"><li><p>Мына сілтемені көшіріңіз:</p>${copyBox(config.mcpUrl.href)}</li>
<li><p><a href="https://claude.ai" target="_blank" rel="noopener">Claude</a> баптауынан <b>Connectors</b> бөлімін ашыңыз. <b>Add</b>, <b>Custom</b>, <b>Web</b> деп таңдаңыз.</p></li>
<li><p>Атына <b>${B}</b> деп жазып, сілтемені қойыңыз да, <b>Continue</b>, <b>Add</b> басыңыз. Тегін Claude тарифінде бір ғана жеке коннектор қосуға болады.</p></li>
<li><p><b>Connect</b> басқанда осы сайт ашылады. <b>Рұқсат беру</b> батырмасын басыңыз.</p></li>
<li><p>Жаңа чат ашып, мынаны жазып көріңіз:</p>${copyBox(`${B} арқылы маған визитка сайт жаса. Алдымен атым, мамандығым, телефонымды сұра.`)}</li></ol>
${connected && html`<form method="post" action="/connect/revoke"><button class="btn small quiet">Claude-ты ажырату</button></form>`}`;

export const approvePage = (u: User, id: string, client: string, host: string) => html`<div class="form-page"><h1>${client} қосылсын ба?</h1><p>${u.email} аккаунтындағы жобаларға рұқсат сұралып тұр. Рұқсат берсеңіз, ол:</p>
<ul><li>жобаларыңыз бен файлдарыңызды көреді;</li><li>жаңа жоба ашып, файлдарды өзгертеді;</li><li>сайтты интернетке шығарады.</li></ul><p>Төлемге, доменге және құпиясөзге қол жеткізе алмайды. Рұқсаттан кейін <b>${host}</b> ашылады.</p>
<form method="post" action="/connect/approve" class="row"><input type="hidden" name="id" value="${id}"><button class="btn" name="answer" value="yes">Рұқсат беру</button><button class="btn quiet" name="answer" value="no">Бас тарту</button></form></div>`;

export const projectPage = (p: Project, files: { path: string; size: number }[], versions: { id: string; number: number; note: string; created_at: Date }[], domains: { id: string; domain: string; token: string; verified_at: Date | null }[]) => {
  const base = `/projects/${p.slug}`;
  const total = files.reduce((a, f) => a + f.size, 0);
  return html`<p><a href="/dashboard">Барлық жоба</a></p><h1>${p.title}</h1>
${p.blocked && html`<p class="flash err">Бұл жоба ереже бұзылғандықтан бұғатталған. Қолдау қызметіне жазыңыз.</p>`}
<p>${p.active_version_id ? html`<a href="${config.sitesUrl(p.slug)}" target="_blank" rel="noopener">${p.slug}.${config.sitesDomain}</a>` : "Сайт әлі шығарылмаған."}</p>
<section class="block"><h2>Сурет жүктеу</h2><p>Фотоларды осында салыңыз, сосын Claude-қа «жаңа суреттерді сайтқа қос» деңіз.</p>
<form class="upload" data-upload="${base}/upload" data-max="${config.maxFileBytes}"><label class="btn small">Сурет таңдау<input type="file" multiple accept="image/jpeg,image/png,image/webp,image/gif,image/svg+xml"></label><p role="status"></p></form></section>
<section class="block"><h2>Нұсқалар</h2>${versions.length ? html`<ul class="rows">${versions.map((v) => html`<li><div><b>${v.number}-нұсқа</b> ${fmtDateTime(v.created_at)}${v.note && html`<br>${v.note}`}</div>${v.id === p.active_version_id ? html`<span class="tag">Сайтта тұр</span>` : html`<form method="post" action="${base}/rollback" data-confirm="Сайт ${v.number}-нұсқаға қайтады. Шығарылмаған өзгерістер жоғалады. Қайтарамыз ба?"><input type="hidden" name="number" value="${v.number}"><button class="btn small quiet">Осыған қайтару</button></form>`}</li>`)}</ul>` : html`<p>Сайт шыққан сайын осында жаңа нұсқа қосылады.</p>`}
${files.some((f) => f.path === "index.html") && html`<form method="post" action="${base}/deploy"><button class="btn small">Соңғы файлдарды сайтқа шығару</button></form>`}</section>
<section class="block"><h2>Жеке домен</h2><p>Алдымен доменді тіркеушіден (мысалы, PS.kz) сатып алыңыз, сосын осында қосыңыз.</p>
${domains.map((d) => html`<div class="domain"><p><b>${d.domain}</b> ${d.verified_at ? html`<span class="tag">Расталған</span>` : html`<span class="tag wait">Растау керек</span>`}</p>
<p>Домен баптауына (DNS) мына жазбаларды қосыңыз:</p><div class="scroll"><table><tr><th>Түрі</th><th>Аты</th><th>Мәні</th></tr><tr><td>A</td><td>${d.domain}</td><td>${config.serverIp || "сервердің IP адресі"}</td></tr>${!d.verified_at && html`<tr><td>TXT</td><td>_vibehost.${d.domain}</td><td><code>${d.token}</code></td></tr>`}</table></div>
<div class="row">${!d.verified_at && html`<form method="post" action="${base}/domains/${d.id}/verify"><button class="btn small">Тексеру</button></form>`}<form method="post" action="${base}/domains/${d.id}/delete" data-confirm="${d.domain} сайттан ажыратылады. Жалғастырамыз ба?"><button class="btn small quiet">Доменді алып тастау</button></form></div></div>`)}
<form method="post" action="${base}/domains" class="inline">${field("Домен", "domain", html`required placeholder="guldukeni.kz" autocapitalize="none"`)}<button class="btn small quiet">Домен қосу</button></form></section>
<section class="block"><h2>Файлдар</h2>${files.length ? html`<p>${files.length} файл, ${fmtSize(total)}. <a href="${base}/zip">ZIP жүктеп алу</a></p><details><summary>Тізімін көру</summary><ul class="files">${files.map((f) => html`<li><span>${f.path}</span><span>${fmtSize(f.size)}</span></li>`)}</ul></details>` : html`<p>Файл жоқ.</p>`}</section>
${!p.blocked && html`<section class="block"><details><summary>Жобаны өшіру</summary><p>Сайт та, барлық нұсқасы да біржола өшеді. Растау үшін <b>${p.slug}</b> деп жазыңыз.</p><form method="post" action="${base}/delete" class="inline">${field("Жоба адресі", "confirm", html`required autocomplete="off" autocapitalize="none"`)}<button class="btn small danger">Біржола өшіру</button></form></details></section>`}`;
};

export const accountPage = (u: User) => html`<h1>Аккаунт</h1>${planBar(u)}<p>${u.name}, ${u.email}, +${u.phone}</p>
<section class="block"><h2>Құпиясөзді ауыстыру</h2><form method="post" action="/account/password" class="stack">${field("Қазіргі құпиясөз", "current", html`required type="password" autocomplete="current-password"`)}${field("Жаңа құпиясөз", "password", html`required type="password" minlength="8" autocomplete="new-password"`, "Барлық құрылғыдан және Claude-тан шығасыз")}<button class="btn small">Ауыстыру</button></form></section>
<section class="block"><form method="post" action="/logout"><button class="btn small quiet">Шығу</button></form></section>
<section class="block"><details><summary>Аккаунтты өшіру</summary><p>Барлық жоба, сайт және жеке деректер біржола өшеді. Қайтару мүмкін емес.</p><form method="post" action="/account/delete" class="stack">${field("Құпиясөз", "password", html`required type="password" autocomplete="current-password"`)}<button class="btn small danger">Аккаунтты біржола өшіру</button></form></details></section>`;

/* ---------- Админ ---------- */

export const adminPage = (d: { stats: any; users: (User & { projects: number })[]; reports: any[]; recent: any[]; log: any[]; search: string }) => html`<h1>Админ</h1>
<dl class="stats"><div><dt>Клиент</dt><dd>${d.stats.users}</dd></div><div><dt>Төлеп тұрғаны</dt><dd>${d.stats.paying}</dd></div><div><dt>Осы айдағы түсім</dt><dd>${fmtKzt(d.stats.revenue)}</dd></div><div><dt>Шыққан сайт</dt><dd>${d.stats.sites}</dd></div></dl>
${d.reports.length > 0 && html`<section class="block"><h2>Жаңа шағымдар</h2><ul class="rows">${d.reports.map((r) => html`<li><div><b>${r.site}</b><br>${r.reason}<br><small>${fmtDateTime(r.created_at)} ${r.contact}</small></div><form method="post" action="/admin/reports/${r.id}/resolve"><button class="btn small quiet">Қаралды</button></form></li>`)}</ul></section>`}
<section class="block"><h2>Клиенттер</h2><form class="inline" action="/admin">${field("Email, аты немесе телефон", "q", html`type="search" value="${d.search}"`)}<button class="btn small quiet">Іздеу</button></form>
<ul class="rows">${d.users.map((u) => { const p = plan(u); return html`<li><div><b>${u.name}</b>${u.blocked && html` <span class="tag wait">Бұғатталған</span>`}<br>${u.email}, <a href="https://wa.me/${u.phone}">+${u.phone}</a><br><small>${p.paid ? "Төленген" : "Сынақ"}: ${fmtDate(p.until)} ${p.active ? "дейін" : "біткен"}, ${u.projects} жоба</small></div>
<div class="row"><form method="post" action="/admin/users/${u.id}/pay" class="row" data-confirm="${u.name}: төлем белгіленсін бе?"><label class="mini">Ай<input name="months" type="number" min="1" max="24" value="1" required></label><button class="btn small">Төлем түсті</button></form>
<form method="post" action="/admin/users/${u.id}/reset"><button class="btn small quiet">Құпиясөз сілтемесі</button></form>${!u.is_admin && html`<form method="post" action="/admin/users/${u.id}/block" data-confirm="${u.name}: ${u.blocked ? "бұғаттан шығару" : "бұғаттау, барлық сайты жабылады"}. Растайсыз ба?"><button class="btn small quiet">${u.blocked ? "Бұғаттан шығару" : "Бұғаттау"}</button></form>`}</div></li>`; })}</ul></section>
<section class="block"><h2>Соңғы шыққан сайттар</h2><p>Күн сайын қарап шығыңыз: алаяқ сайтты ерте жабу домен беделін сақтайды.</p><ul class="rows">${d.recent.map((s) => html`<li><div><a href="${config.sitesUrl(s.slug)}" target="_blank" rel="noopener noreferrer">${s.slug}</a> ${s.title}<br><small>${s.email}, ${fmtDateTime(s.created_at)}</small></div><form method="post" action="/admin/projects/${s.id}/block" data-confirm="${s.slug}: ${s.blocked ? "қайта ашу" : "жабу"}. Растайсыз ба?"><button class="btn small quiet">${s.blocked ? "Қайта ашу" : "Сайтты жабу"}</button></form></li>`)}</ul></section>
<section class="block"><details><summary>Әрекеттер журналы</summary><ul class="files">${d.log.map((l) => html`<li><span>${fmtDateTime(l.created_at)} ${l.email ?? "—"}: ${l.action} ${l.detail}</span></li>`)}</ul></details></section>`;

export const resetLinkPage = (link: string, u: User) => html`<h1>Құпиясөз сілтемесі</h1><p>${u.name} (${u.email}) үшін. 24 сағат жарамды, бір рет қолданылады. Сұраған адамның тіркелген <b>+${u.phone}</b> нөмірінен жазғанын тексеріп, тек сол нөмірге жіберіңіз.</p>${copyBox(link)}<p><a href="/admin">Админге қайту</a></p>`;

/* ---------- Құқықтық мәтіндер (заңгер қарауы керек жоба) ---------- */

export const termsPage = () => html`<article class="text"><h1>Қолдану шарты</h1>
<h2>Қызмет</h2><p>${config.legalName || B} (әрі қарай «Сервис») статикалық сайттарды интернетте орналастыру қызметін көрсетеді. Тегін сынақ ${config.trialDays} күн. Кейінгі ақы айына ${price}, алдын ала төленеді. Төлем автоматты түрде алынбайды.</p>
<h2>Мерзім біткенде</h2><p>Ақы төленбесе, сайт көрсетілмейді. Файлдарды кабинеттен ZIP етіп алуға болады.</p>
<h2>Тыйым салынады</h2><ul><li>алаяқтық, құпиясөз не карта дерегін алдап жинау;</li><li>банк, мемлекеттік орган немесе бөтен бренд атынан сайт жасау;</li><li>зиянды код, спам, майнинг;</li><li>Қазақстан Республикасының заңына қайшы мазмұн және бөтен авторлық құқықты бұзу.</li></ul><p>Мұндай сайт ескертусіз жабылады.</p>
<h2>Жауапкершілік</h2><p>Сайт мазмұнына оның иесі жауап береді. Claude жазған кодты жариялар алдында өзіңіз тексеріңіз. Маңызды деректің көшірмесін өзіңізде сақтаңыз.</p>
<h2>Claude туралы</h2><p>Claude – Anthropic компаниясының өнімі. Сервис Anthropic-пен байланысты емес, Claude-қа бөлек шарт қолданылады.</p></article>`;

export const privacyPage = () => html`<article class="text"><h1>Құпиялық</h1>
<h2>Не сақтаймыз</h2><ul><li>тіркелу дерегі: аты, email, телефон;</li><li>құпиясөздің қайта ашылмайтын хэші;</li><li>жобаларыңыздың файлдары мен нұсқалары;</li><li>төлем белгісі мен әрекеттер журналы.</li></ul>
<h2>Не үшін</h2><p>Қызмет көрсету, төлемді есептеу, қолдау және қауіпсіздік үшін. Деректі сатпаймыз, жарнамаға бермейміз.</p>
<h2>Claude</h2><p>Claude-ты қоссаңыз, жоба файлдарыңыз өз Claude аккаунтыңыздағы чатқа беріледі. Чаттың мазмұнын біз көрмейміз, Claude құпиясөзін сұрамаймыз.</p>
<h2>Өшіру</h2><p>Аккаунт бетінен барлық деректі өзіңіз өшіре аласыз. Резервтік көшірмелерден 14 күн ішінде жойылады.</p></article>`;
