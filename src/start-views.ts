/** Тіркелгеннен кейінгі жол: таңдау беті, дайын үлгінің формасы, «сайт дайын», Claude қосу. Қазақша және орысша. */
import { asset } from "./assets.js";
import { config } from "./config.js";
import { COLORS, EVENTS, MAX_ITEMS, TPL_IDS, type Item, type Lang, type TplId, type Values } from "./templates.js";
import { sayIn } from "./say.js";
import type { User } from "./users.js";
import type { Ask, Sent } from "./verify.js";
import { pretty } from "./phones.js";
import { claudeMark, html, telAttrs, wa } from "./views.js";

type H = ReturnType<typeof html>;
const B = config.brand;
export { sayIn };
const NAMES: Record<TplId, Record<Lang, [string, string]>> = {
  shop: { kk: ["Дүкен", "Тауарлар мен себет, тапсырыс WhatsApp-қа келеді"], ru: ["Магазин", "Товары и корзина, заказы приходят в WhatsApp"] },
  menu: { kk: ["Кафе мәзірі", "Бөлімдер, бағалар, тапсырыс WhatsApp-қа келеді"], ru: ["Меню кафе", "Разделы, цены, заказы приходят в WhatsApp"] },
  invite: { kk: ["Тойға шақыру", "Күні, картасы, кім келетіні WhatsApp-қа жазылады"], ru: ["Приглашение", "Дата, карта, ответы гостей приходят в WhatsApp"] },
  service: { kk: ["Қызмет және жазылу", "Салон, шебер, репетитор: клиент өзі жазылады"], ru: ["Услуги и запись", "Салон, мастер, репетитор: клиент записывается сам"] },
};
export const tplName = (id: TplId, l: Lang) => NAMES[id][l][0];
const langs = (l: Lang, next: string) => html`<nav class="lang" aria-label="Тіл / Язык">${(["kk", "ru"] as const).map((x) => html`<a href="/lang?to=${x}&amp;next=${encodeURIComponent(next)}" lang="${x}"${x === l ? html` aria-current="true"` : ""}>${x === "kk" ? "Қазақша" : "Русский"}</a>`)}</nav>`;
/** Нөмір админде жазылмаса, батырма шықпайды. */
export const helpLine = (u: User, l: Lang, at: string) => { const t = sayIn(l); return config.whatsapp ? html`<p class="helpme"><span>${t("Түсінбей қалдыңыз ба? Көмектесеміз.", "Что-то непонятно? Поможем.")}</span><a class="btn line" href="${wa(`${t("Сәлеметсіз бе! Көмек керек", "Здравствуйте! Нужна помощь")}: ${at}. ${u.email}`)}" target="_blank" rel="noopener">${t("WhatsApp-қа жазу", "Написать в WhatsApp")}</a></p>` : html`<p class="helpme"><span>${t("Түсінбей қалдыңыз ба?", "Что-то непонятно?")} <a href="/faq#claude">${t("Сұрақтар мен жауаптар", "Вопросы и ответы")}</a></span></p>`; };

/* ---------- Неден бастаймыз ---------- */
export const startPage = (u: User, l: Lang) => {
  const t = sayIn(l), on = u.claude?.state === "on";
  return html`<div class="go" lang="${l}"><div class="go-h"><h1>${t("Сайтты қалай жасаймыз?", "Как сделаем сайт?")}</h1>${langs(l, "/start")}</div>
<a class="go-c" href="/connect">${claudeMark(34)}<span><b>${on ? t("Claude қосулы: чатта жазыңыз", "Claude подключён: напишите в чат") : t("Claude арқылы жасаймын", "Сделаю через Claude")}</b><small>${t("Кез келген сайт, бот, CRM. Claude аккаунты керек.", "Любой сайт, бот, CRM. Нужен аккаунт Claude.")}</small></span></a>
<h2>${t("Claude-сыз, 2 минутта", "Без Claude, за 2 минуты")}</h2><p>${t("Үлгіні таңдап, өз мәліметіңізді жазасыз. Сайт бірден интернетте ашылады.", "Выберите образец и впишите свои данные. Сайт сразу откроется в интернете.")}</p>
<ul class="tpls">${TPL_IDS.map((id) => html`<li><a href="/new/${id}"><img src="${asset(`tpl/${id}.webp`)}" width="360" height="450" alt=""><b>${NAMES[id][l][0]}</b><small>${NAMES[id][l][1]}</small></a></li>`)}</ul>
${helpLine(u, l, t("сайт жасау", "создание сайта"))}</div>`;
};

/* ---------- Нөмірді растау ---------- */
export const verifyPage = (u: User, l: Lang, o: { ask: Ask | null; code: boolean; sent: Sent | null; next: string; error: string; country: string }) => {
  const t = sayIn(l), { ask, next } = o, [box, path] = ask?.qr.split("|") ?? [], hidden = html`<input type="hidden" name="next" value="${next}">`, err = o.error && html`<p class="flash err" role="alert">${o.error}</p>`;
  const phone = html`<details class="vf-p"${/^(Укажите|Этот) номер/.test(o.error) ? html` open` : ""}><summary>${t("Нөмірді өзгерту", "Изменить номер")}</summary><form method="post" action="/verify/phone" class="inline">${hidden}<label>${t("WhatsApp бар телефон", "Телефон с WhatsApp")}<input name="phone" required ${telAttrs(o.country)} value="${pretty(u.phone)}"></label><button class="btn line">${t("Сақтау", "Сохранить")}</button></form></details>`;
  const later = html`<form method="post" action="/verify/later">${hidden}<button class="link">${t("Кейін растаймын", "Подтвержу позже")}</button></form>`;
  const chat = ask && html`<div class="vf-b"><div class="vf-q"><svg viewBox="${box}" role="img" aria-label="${t("WhatsApp-ты ашатын QR код", "QR-код, который открывает WhatsApp")}"><path d="${path}"/></svg><p>${t("Телефон камерасын туралаңыз", "Наведите камеру телефона")}</p></div>
<ol><li>${t("WhatsApp ашылады, хабар жазылып тұрады.", "Откроется WhatsApp, сообщение уже написано.")}</li><li>${t("«Жіберу» белгісін басыңыз.", "Нажмите «Отправить».")}</li><li>${t("Осы бетке қайтыңыз, ол өзі жаңарады.", "Вернитесь сюда, страница обновится сама.")}</li></ol></div>
<p class="vf-a"><a class="btn big" href="${ask.link}" target="_blank" rel="noopener">${t("WhatsApp ашу", "Открыть WhatsApp")}</a></p>`;
  const head = (title: string) => html`<div class="go-h"><h1>${title}</h1>${langs(l, `/verify?next=${encodeURIComponent(next)}`)}</div>`;
  if (!ask) return html`<div class="go vf" lang="${l}" data-part="vf">${head(t("Нөмір расталды", "Номер подтверждён"))}<p>${pretty(u.phone)}</p><p class="vf-a"><a class="btn big" href="${next}">${t("Жалғастыру", "Продолжить")}</a></p></div>`;
  if (!o.code) return html`<div class="go vf" lang="${l}" data-part="vf">${head(t("Нөміріңізді растаңыз", "Подтвердите номер"))}${err}<p>${t("Бізге WhatsApp-тан дайын хабарды жіберіңіз. Код терудің қажеті жоқ, жауап ретінде видео нұсқаулық келеді.", "Отправьте нам готовое сообщение в WhatsApp. Вводить код не нужно, в ответ придёт видеоинструкция.")}</p>${chat}
<p class="vf-n"><small>${t(`Аккаунтта ${pretty(u.phone)} көрсетілген. Басқа нөмірден жіберсеңіз, аккаунтқа сол жазылады.`, `В аккаунте указан ${pretty(u.phone)}. Если отправите с другого номера, в аккаунт запишется он.`)}</small></p>${later}</div>`;
  const s = o.sent;
  return html`<div class="go vf" lang="${l}" data-part="vf">${head(s && !s.failed ? t("Кодты енгізіңіз", "Введите код") : t("Нөміріңізді растаңыз", "Подтвердите номер"))}${err}
${s?.ours ? (o.error ? "" : html`<p class="flash err" role="alert">${t("Код қазір жіберілмей тұр. Нөмірді төмендегі хабармен растаңыз, бұл бірден істейді.", "Код сейчас не отправляется. Подтвердите номер сообщением ниже, это сработает сразу.")}</p>`) : s?.failed ? html`<p class="flash err" role="alert">${t(`Код ${pretty(u.phone)} нөміріне жетпеді. WhatsApp осы нөмірде бар ма, тексеріңіз.`, `Код не дошёл на ${pretty(u.phone)}. Проверьте, есть ли на этом номере WhatsApp.`)}</p>` : html`<p>${s ? t(`WhatsApp-қа 6 цифр жібердік: ${pretty(u.phone)}. Код 10 минут жарайды.`, `Отправили 6 цифр в WhatsApp на ${pretty(u.phone)}. Код действует 10 минут.`) : t(`${pretty(u.phone)} нөміріне WhatsApp-пен 6 цифр жібереміз.`, `Отправим 6 цифр в WhatsApp на ${pretty(u.phone)}.`)}</p>`}
${s && !s.failed && html`<form method="post" action="/verify/code" class="vf-c" data-code>${hidden}<label>${t("WhatsApp-тан келген код", "Код из WhatsApp")}<input name="code" required inputmode="numeric" autocomplete="one-time-code" maxlength="7" pattern="[0-9 ]*" placeholder="000000"${o.error ? html` aria-invalid="true"` : ""}></label><button class="btn big">${t("Растау", "Подтвердить")}</button></form>`}
<form method="post" action="/verify/send" class="vf-s">${hidden}<button class="${s && !s.failed ? "link" : "btn big"}"${s?.wait && !s.failed ? html` data-wait="${s.wait}" data-text="${t("Жаңа код:", "Новый код через")}"` : ""}>${s ? t("Кодты қайта жіберу", "Отправить код ещё раз") : t("Код алу", "Получить код")}</button></form>${phone}
<details class="vf-m"${s?.ours ? html` open` : ""}><summary>${t("Код келмеді ме? Хабар жіберіп растаңыз", "Код не пришёл? Подтвердите сообщением")}</summary>${chat}</details>${later}</div>`;
};

/* ---------- Форма ---------- */
const COLOR_NAMES: Record<string, [string, string]> = { black: ["Қара", "Чёрный"], green: ["Жасыл", "Зелёный"], blue: ["Көк", "Синий"], wine: ["Шие түсті", "Вишнёвый"], orange: ["Қызғылт сары", "Оранжевый"] };
const LISTS: Record<"menu" | "service", Record<Lang, string>> = {
  menu: { kk: "Кофе:\nЛатте - 1200\nКапучино - 1100\nТәттілер:\nЧизкейк - 1800", ru: "Кофе:\nЛатте - 1200\nКапучино - 1100\nДесерты:\nЧизкейк - 1800" },
  service: { kk: "Шаш қию - 4000\nСақал түзету - 2500\nШаш бояу - 12000", ru: "Стрижка - 4000\nСтрижка бороды - 2500\nОкрашивание - 12000" },
};
export const blank = (id: TplId, l: Lang, u: User): Values => ({ lang: l, name: "", about: "", phone: `+${u.phone}`, address: "", map: "", insta: "", hours: "", list: "", color: id === "invite" ? "wine" : id === "menu" ? "green" : "black", cover: "", event: "", date: "", time: "18:00", place: "", hosts: "", items: [] });

/** slug берілсе – бар сайтты өзгерту. */
export const formPage = (id: TplId, l: Lang, v: Values, u: User, o: { error?: string; slug?: string } = {}) => {
  const t = sayIn(l), act = o.slug ? `/projects/${o.slug}/edit` : `/new/${id}`;
  const inp = (label: string, name: keyof Values, attrs: H | string = "", hint = "") => html`<label>${label}<input name="${name}" value="${name === "phone" && /^\d+$/.test(v.phone) ? `+${v.phone}` : (v[name] as string)}" ${attrs}>${hint && html`<small>${hint}</small>`}</label>`;
  const area = (label: string, name: keyof Values, rows: number, ph = "", hint = "", need = false) => html`<label>${label}<textarea name="${name}" rows="${rows}" placeholder="${ph}"${need ? html` required` : ""}>${v[name] as string}</textarea>${hint && html`<small>${hint}</small>`}</label>`;
  const src = (x: string) => (x.startsWith("images/") && o.slug ? `/projects/${o.slug}/photo/${x.slice(7)}` : x);
  const photo = (name: string, x: string, label: string, size: number) => html`<div class="foto" data-pic="${size}"><input type="hidden" name="${name}" value="${x}"><label><input type="file" accept="image/*" aria-label="${label}"><img alt="" ${x ? html`src="${src(x)}"` : html`hidden`}><span${x ? html` hidden` : ""}>${label}</span></label><button type="button" class="link"${x ? "" : html` hidden`}>${t("Суретті алып тастау", "Убрать фото")}</button></div>`;
  const row = (i: number, x?: Item) => html`<li${!x && i > 2 ? html` hidden` : ""}>${photo(`i${i}`, x?.img ?? "", t("Сурет", "Фото"), 900)}<label>${t("Тауар", "Товар")}<input name="n${i}" maxlength="120" value="${x?.n ?? ""}"></label><label>${t("Бағасы, ₸", "Цена, ₸")}<input name="p${i}" inputmode="numeric" maxlength="12" value="${x?.p ?? ""}"></label></li>`;
  const phone = inp("WhatsApp", "phone", html`required ${telAttrs("KZ")}`, id === "invite" ? t("Қонақтардың жауабы осы нөмірге келеді", "Сюда придут ответы гостей") : t("Тапсырыс пен жазылу осы нөмірге келеді", "Сюда придут заказы и записи"));
  const cover = photo("cover", v.cover, t("Басты сурет қосу (міндетті емес)", "Добавить главное фото (необязательно)"), 1500);
  const map = inp(t("2GIS не Google картасының сілтемесі", "Ссылка на 2GIS или Google Карты"), "map", html`maxlength="500" inputmode="url" autocapitalize="none"`);
  const more = html`<details class="more"${v.address || v.hours || v.insta || v.map ? html` open` : ""}><summary>${t("Мекенжай, уақыт, Instagram (міндетті емес)", "Адрес, часы работы, Instagram (необязательно)")}</summary>${inp(t("Мекенжай", "Адрес"), "address", html`maxlength="200"`)}${map}${inp(t("Жұмыс уақыты", "Время работы"), "hours", html`maxlength="120" placeholder="10:00 - 20:00"`)}${inp("Instagram", "insta", html`maxlength="100" placeholder="@" autocapitalize="none"`)}</details>`;
  const body: Record<TplId, () => H> = {
    shop: () => html`${inp(t("Дүкеннің аты", "Название магазина"), "name", html`required maxlength="80"`)}${phone}<fieldset><legend>${t("Тауарлар", "Товары")}</legend><ul class="items">${Array.from({ length: MAX_ITEMS }, (_, i) => row(i, v.items[i]))}</ul><button type="button" class="btn line" id="add-item" hidden>${t("Тағы тауар қосу", "Добавить ещё товар")}</button></fieldset>${area(t("Дүкен туралы қысқаша", "Коротко о магазине"), "about", 2)}${cover}${more}`,
    menu: () => html`${inp(t("Кафенің аты", "Название кафе"), "name", html`required maxlength="80"`)}${phone}${area(t("Мәзір", "Меню"), "list", 9, LISTS.menu[l], t("Әр тағам жаңа жолда: аты - бағасы. Бөлім атының соңына қос нүкте қойыңыз.", "Каждое блюдо с новой строки: название - цена. После названия раздела поставьте двоеточие."), true)}${area(t("Кафе туралы қысқаша", "Коротко о кафе"), "about", 2)}${cover}${more}`,
    service: () => html`${inp(t("Атауы не атыңыз", "Название или ваше имя"), "name", html`required maxlength="80"`)}${phone}${area(t("Қызметтер", "Услуги"), "list", 6, LISTS.service[l], t("Әр қызмет жаңа жолда: аты - бағасы.", "Каждая услуга с новой строки: название - цена."), true)}${area(t("Өзіңіз туралы қысқаша", "Коротко о себе"), "about", 2)}${cover}${more}`,
    invite: () => html`<label>${t("Қандай той", "Какой праздник")}<select name="event">${EVENTS[l].map((e, i) => html`<option${e === v.event || EVENTS[l === "kk" ? "ru" : "kk"][i] === v.event ? html` selected` : ""}>${e}</option>`)}</select></label>${inp(t("Той иесінің аты", "Чей праздник"), "name", html`required maxlength="80" placeholder="${t("Арман & Аружан", "Арман и Аружан")}"`)}<div class="pair">${inp(t("Күні", "Дата"), "date", html`type="date" required`)}${inp(t("Уақыты", "Время"), "time", html`type="time" required`)}</div>${inp(t("Тойхана не мекеме", "Ресторан или зал"), "place", html`required maxlength="120"`)}${inp(t("Мекенжай", "Адрес"), "address", html`maxlength="200"`)}${map}${phone}${area(t("Шақыру мәтіні", "Текст приглашения"), "about", 3, t("Құрметті ағайын-туыс, дос-жаран! Сіздерді тойымыздың қадірлі қонағы болуға шақырамыз.", "Дорогие родные и друзья! Приглашаем вас разделить с нами этот день."), t("Бос қалдырсаңыз, қысқа дайын мәтін тұрады", "Если оставить пустым, будет короткий готовый текст"))}${inp(t("Той иелері", "Хозяева торжества"), "hosts", html`maxlength="300"`)}${cover}`,
  };
  return html`<div class="go go-f" lang="${l}"><div class="go-h"><h1>${o.slug ? t("Сайтты өзгерту", "Изменить сайт") : NAMES[id][l][0]}</h1>${!o.slug && langs(l, act)}</div>${o.error && html`<p class="flash err" role="alert">${o.error}</p>`}
<form method="post" action="${act}" data-tpl data-busy="${t("Сайт жасалып жатыр…", "Создаём сайт…")}" data-bad="${t("Сурет ашылмады. JPG не PNG таңдаңыз.", "Фото не открылось. Выберите JPG или PNG.")}">
${o.slug ? html`<input type="hidden" name="site_lang" value="${v.lang}">` : html`<input type="hidden" name="site_lang" value="${l}">`}${body[id]()}
<fieldset class="colors"><legend>${t("Түсі", "Цвет")}</legend>${Object.keys(COLORS).map((c) => html`<label class="col ${c}"><input type="radio" name="color" value="${c}"${c === v.color ? html` checked` : ""}><i></i><span>${COLOR_NAMES[c]![l === "kk" ? 0 : 1]}</span></label>`)}</fieldset>
<button class="btn big">${o.slug ? t("Сақтап, жариялау", "Сохранить и опубликовать") : t("Сайтты шығару", "Опубликовать сайт")}</button></form>${helpLine(u, l, NAMES[id][l][0])}</div>`;
};

/* ---------- Дайын ---------- */
export const readyPage = (u: User, l: Lang, p: { slug: string; title: string }, editable: boolean) => {
  const t = sayIn(l), url = config.sitesUrl(p.slug), on = u.claude?.state === "on";
  return html`<div class="go go-f" lang="${l}"><h1>${t("Сайт дайын, интернетте тұр", "Сайт готов и уже в интернете")}</h1><p class="r-url"><a href="${url}" target="_blank" rel="noopener">${config.siteLabel(p.slug)}</a></p>
<div class="r-act"><a class="btn big" href="${url}" target="_blank" rel="noopener">${t("Сайтты ашу", "Открыть сайт")}</a><a class="btn big line" href="https://wa.me/?text=${encodeURIComponent(`${p.title}\n${url}`)}" target="_blank" rel="noopener">${t("WhatsApp-пен жіберу", "Отправить в WhatsApp")}</a><button type="button" class="btn big line" data-copy="${url}">${t("Сілтемені көшіру", "Скопировать ссылку")}</button></div>
${editable && html`<p>${t("Бағаны, суретті не мәтінді ауыстыру керек пе?", "Нужно поменять цену, фото или текст?")} <a href="/projects/${p.slug}/edit">${t("Сайтты өзгерту", "Изменить сайт")}</a></p>`}
<a class="go-c" href="${on ? `/projects/${p.slug}` : "/connect"}">${claudeMark(34)}<span><b>${t("Одан да көп керек болса, Claude қосыңыз", "Хотите больше? Подключите Claude")}</b><small>${t("Жаңа бет, басқа дизайн, бот, CRM: чатта жазсаңыз болды.", "Новые страницы, другой дизайн, бот, CRM: достаточно написать в чат.")}</small></span></a>${helpLine(u, l, p.slug)}</div>`;
};

/* ---------- Claude қосу ---------- */
/** Instagram, TikTok ішіндегі браузерде Claude-қа кірмеген болады, Google арқылы кіру де ашылмайды. */
export const inApp = (ua = "") => (/Instagram/i.test(ua) ? "Instagram" : /TikTok|musical_ly|Bytedance/i.test(ua) ? "TikTok" : /FBAN|FBAV|FB_IAB/.test(ua) ? "Facebook" : "");
export const guide = (u: User, l: Lang, add: string, app: string) => {
  const t = sayIn(l), steps: [string, string, string][] = [
    ["0", t(`«${B}-ты Claude-қа қосу» батырмасын басыңыз`, `Нажмите «Добавить ${B} в Claude»`), t("Claude ашылады, адрес толтырылып тұрады.", "Откроется Claude, адрес уже заполнен.")],
    ["2.7", t("Қосуды растаңыз", "Подтвердите добавление"), t(`«Продолжить», сосын «Подтвердить и добавить». Адресі ${config.mcpUrl.host} болуы керек.`, `«Продолжить», затем «Подтвердить и добавить». Адрес должен быть ${config.mcpUrl.host}.`)],
    ["9.3", t("«Подключить» басыңыз", "Нажмите «Подключить»"), t("Мұндай батырма екеу: жоғарыда және TapCloud қатарында. Кез келгенін басыңыз. Онсыз «Не подключено» болып қалады.", "Таких кнопок две: вверху и в строке TapCloud. Подойдёт любая. Без этого останется «Не подключено».")],
    ["13", t("«Разрешить» басыңыз", "Нажмите «Разрешить»"), t(`${B} беті ашылады. Бірнеше секундтан соң Claude-та «Подключено» деп шығады.`, `Откроется страница ${B}. Через несколько секунд в Claude появится «Подключено».`)],
    ["16.4", t("Чатта не керегін жазыңыз", "Напишите в чат, что нужно"), t(`«Попробовать в чате» басып, мысалы: «Кофехана сайтын жаса, ${B}-қа шығар».`, `Нажмите «Попробовать в чате», например: «Сделай сайт кофейни и опубликуй на ${B}».`)],
  ];
  return html`<section class="guide" lang="${l}"><div class="guide-text"><div class="go-h"><h1>${t("Claude қосу", "Подключите Claude")}</h1>${langs(l, "/connect")}</div>
${app && html`<div class="note warn"><b>${t(`Бұл бет ${app} ішінде ашылып тұр.`, `Страница открыта внутри ${app}.`)}</b> ${t("Мұнда Claude-қа кіру істемеуі мүмкін. Жоғарғы бұрыштағы ⋯ белгісін басып, «Браузерде ашу» дегенді таңдаңыз. Не сілтемені көшіріп, Safari не Chrome-да ашыңыз.", "Вход в Claude здесь может не сработать. Нажмите ⋯ в верхнем углу и выберите «Открыть в браузере». Или скопируйте ссылку и откройте её в Safari или Chrome.")} <button type="button" class="btn line" data-copy="${config.origin}/connect">${t("Сілтемені көшіру", "Скопировать ссылку")}</button></div>`}
<p class="quick"><a class="btn big" data-went href="${add}" target="_blank" rel="noopener">${t(`${B}-ты Claude-қа қосу`, `Добавить ${B} в Claude`)}</a></p>
<p class="acc">${t("Claude аккаунты жоқ па?", "Нет аккаунта Claude?")} <a href="https://claude.ai/login" target="_blank" rel="noopener">${t("Алдымен тегін тіркеліңіз", "Сначала зарегистрируйтесь бесплатно")}</a>${t(", сосын осы бетке қайтыңыз.", ", потом вернитесь сюда.")}</p>
<ol class="tour">${steps.map(([at, a, b]) => html`<li data-at="${at}"><b>${a}</b><span>${b}</span></li>`)}</ol></div>
<div class="guide-film"><figure class="film"><video id="tour" src="${asset(`video/connect${l === "kk" ? "-kk" : ""}.mp4`)}" poster="${asset(`video/connect${l === "kk" ? "-kk" : ""}.webp`)}" width="960" height="540" autoplay muted loop playsinline disablepictureinpicture preload="auto" aria-label="${t(`Дыбыссыз видео, 28 секунд: ${B}-ты Claude-қа қосу`, `Видео без звука, 28 секунд: как подключить ${B} к Claude`)}"></video></figure>
<details class="fine"><summary>${t("Қосылмай жатыр ма?", "Не подключается?")}</summary><ul>
<li>${t("Claude «бұл коннекторды Anthropic тексермеген» деп ескертеді. Каталогта жоқ коннекторлардың бәрінде солай.", "Claude предупредит, что коннектор не проверен Anthropic. Так бывает со всеми коннекторами не из каталога.")}</li>
<li>${t("Тегін Claude-та өз коннекторыңыз біреу ғана болады. Басқасы қосулы болса, алдымен соны өшіріңіз.", "На бесплатном Claude можно добавить только один свой коннектор. Если уже есть другой, сначала удалите его.")}</li>
<li>${t("Телефонда батырма істемесе, осы бетті компьютерде ашыңыз.", "Если на телефоне кнопка не сработала, откройте эту страницу на компьютере.")}</li>
<li>${t("Не қолмен қосыңыз: Claude-та", "Или добавьте вручную: в Claude откройте")} <a href="https://claude.ai/customize/connectors" target="_blank" rel="noopener">«Плагины»</a>, «Добавить», «Добавить пользовательский коннектор»${t(", сосын мына сілтемені қойыңыз:", " и вставьте ссылку:")} <button type="button" class="link" data-copy="${config.mcpUrl.href}">${config.mcpUrl.href.replace("https://", "")}</button></li></ul></details>
<a class="go-c" href="/start"><span><b>${t("Claude-сыз да болады", "Можно и без Claude")}</b><small>${t("Дайын үлгіні толтырып, сайтты 2 минутта шығарыңыз.", "Заполните готовый образец и опубликуйте сайт за 2 минуты.")}</small></span></a>${helpLine(u, l, t("Claude қосу", "подключение Claude"))}</div></section>`;
};
