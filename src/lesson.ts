/** Тегін вайбкод сабағы (/lesson): Instagram ботынан келген адам көреді де, батырмамен бірден бастайды. Қазақша, ?lang=ru болса орысша. */
import { asset } from "./assets.js";
import { config } from "./config.js";
import { sayIn } from "./say.js";
import type { User } from "./users.js";
import { html } from "./views.js";

const B = config.brand, INSTA = "batyrkhan.tl";

export const lessonPage = (u: User | undefined, app: string, l: "kk" | "ru") => {
  const t = sayIn(l), path = l === "ru" ? "/lesson?lang=ru" : "/lesson", again = t(`${B}-қа қайта шығар`, `Опубликуй заново на ${B}`);
  const copy = (x: string) => html`<div class="copy"><code>${x}</code><button type="button" class="btn line" data-copy="${x}" data-done="${t("Көшірілді", "Скопировано")}">${t("Көшіру", "Копировать")}</button></div>`;
  const first = t(`Алматыдағы кофехана үшін сайт жаса. Мәзір, бағалар, мекенжай және WhatsApp батырмасы болсын. Телефонда әдемі көрінсін. ${B}-қа шығар`, `Сделай сайт для кофейни в Алматы. Нужны меню, цены, адрес и кнопка WhatsApp. На телефоне должно быть красиво. Опубликуй на ${B}`);
  const next = [
    t("Фоны ақшыл болсын, батырмалары қою жасыл. Екі түстен артық қолданба", "Сделай светлый фон и тёмно-зелёные кнопки. Не используй больше двух цветов"),
    t("Бірінші экранға үлкен тақырып, бір сөйлем түсініктеме және бір батырма қой", "На первый экран поставь крупный заголовок, одно предложение с пояснением и одну кнопку"),
    t("Мәтінді ірілеу қыл, бөлімдердің арасын кеңейт, артық сөзді алып таста", "Сделай текст крупнее, увеличь отступы между разделами, убери лишние слова"),
    t("WhatsApp батырмасына менің нөмірімді қой: +7 ... Экранның төменінде үнемі көрініп тұрсын", "Поставь в кнопку WhatsApp мой номер: +7 ... Пусть она всегда будет видна внизу экрана"),
  ].map((x) => `${x}. ${again}`);
  const go = u?.claude?.state === "on" ? html`<a class="btn big" href="https://claude.ai/new" target="_blank" rel="noopener">${t("Claude-ты ашып, бастау", "Открыть Claude и начать")}</a>` : html`<a class="btn big" href="/connect">${t("Сайтымды бастау", "Начать свой сайт")}</a>`;
  // Орысша сабақтың үшінші бөлігі келгенше орысша бетте Claude қосу видеосы тұрады.
  const film = l === "kk"
    ? html`<figure class="film"><video id="lesson" src="${asset("video/lesson-kk.mp4")}" poster="${asset("video/lesson-kk.webp")}" width="1080" height="1640" controls playsinline preload="metadata" aria-label="Видео сабақ: код жазбай сайт жасау"></video></figure>`
    : html`<figure class="film"><button type="button" class="snd" id="tour-snd" aria-pressed="false" data-on="${t("Дыбысын қосу", "Включить звук")}" data-off="${t("Дыбысын өшіру", "Выключить звук")}">${t("Дыбысын қосу", "Включить звук")}</button><video id="tour" src="${asset("video/connect.mp4")}" poster="${asset("video/connect.webp")}" width="1080" height="1640" autoplay muted loop playsinline disablepictureinpicture preload="metadata" aria-label="${t(`Видео: ${B}-ты Claude-қа қосу`, `Видео: как подключить ${B} к Claude`)}"></video></figure>`;
  return html`<div class="les" lang="${l}"><header><nav class="lang" aria-label="${t("Тіл", "Язык")}"><a href="/lesson" lang="kk"${l === "kk" ? html` aria-current="page"` : ""}>Қазақша</a><a href="/lesson?lang=ru" lang="ru"${l === "ru" ? html` aria-current="page"` : ""}>Русский</a></nav><h1>${t("Тегін сабақ: код жазбай сайт жасаймыз", "Бесплатный урок: делаем сайт без кода")}</h1><p>${t(`Не керегін жазасыз, Claude сайтты жасайды, ${B} оны интернетке шығарады.`, `Вы пишете, что нужно, Claude делает сайт, ${B} публикует его в интернете.`)}</p>
${app && html`<div class="note warn"><b>${t(`Бұл бет ${app} ішінде ашылып тұр.`, `Страница открыта внутри ${app}.`)}</b> ${t("Мұнда Claude-қа кіру істемеуі мүмкін. Сілтемені көшіріп, Safari не Chrome-да ашыңыз.", "Вход в Claude здесь может не сработать. Скопируйте ссылку и откройте её в Safari или Chrome.")} <button type="button" class="btn line" data-copy="${config.origin}${path}${l === "ru" ? "&" : "?"}utm_source=lesson" data-done="${t("Көшірілді", "Скопировано")}">${t("Сілтемені көшіру", "Скопировать ссылку")}</button></div>`}</header>
<div class="les-film">${film}
<p class="les-go">${go}</p>${!u && html`<p class="les-sub">${t("Тіркелу тегін, карта керек емес.", "Регистрация бесплатная, карта не нужна.")}</p>`}</div>
<ol class="tour les-steps"><li><b>${t("Тіркеліп, Claude-ты қосыңыз", "Зарегистрируйтесь и подключите Claude")}</b><span>${t("«Подключить», сосын «Разрешить» басуды ұмытпаңыз. Соңында «Подключено» деп шығуы керек. Бір рет қана істейсіз.", "Не забудьте нажать «Подключить», потом «Разрешить». В конце должно появиться «Подключено». Это делается один раз.")}</span></li>
<li><b>${t("Бірінші хабарды жіберіңіз", "Отправьте первое сообщение")}</b><span>${t("Көшіріп, Claude чатына қойыңыз. Кофехананың орнына өз ісіңізді жазыңыз.", "Скопируйте и вставьте в чат Claude. Вместо кофейни напишите своё дело.")}</span>${copy(first)}</li>
<li><b>${t("Дизайнын жақсартыңыз", "Улучшите дизайн")}</b><span>${t("Бір хабарда бір ғана өзгеріс сұраңыз.", "Одно сообщение – одно изменение.")}</span>${next.map(copy)}</li>
<li><b>${t("Сілтемесін бөлісіңіз", "Поделитесь ссылкой")}</b><span>${t("Claude дайын сайттың сілтемесін береді. Телефоннан ашып көріңіз.", "Claude пришлёт ссылку на готовый сайт. Откройте её с телефона.")}</span></li>
<li><b>${t("Үй тапсырмасы", "Домашнее задание")}</b><span>${t("Сайтыңыздың сілтемесін", "Пришлите ссылку на свой сайт в директ")} <a href="https://instagram.com/${INSTA}" target="_blank" rel="noopener">@${INSTA}</a>${t(" директіне жіберіңіз.", ".")}</span></li></ol></div>`;
};
