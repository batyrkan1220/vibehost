for (const a of document.querySelectorAll(".side nav:not(.sub) a")) if (!a.hash && (location.pathname === a.pathname || (a.pathname === "/dashboard" && location.pathname.startsWith("/projects")))) a.setAttribute("aria-current", "page");
for (const cur of document.querySelectorAll(".side [aria-current]")) { const n = cur.closest("nav"); n.scrollLeft = cur.offsetLeft - n.offsetLeft - 60; }
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-copy]");
  if (!b) return;
  if ("quiet" in b.dataset) { try { await navigator.clipboard.writeText(b.dataset.copy); b.classList.add("done"); b.title = "Скопировано"; setTimeout(() => b.classList.remove("done"), 1500); } catch { getSelection().selectAllChildren(b.previousElementSibling); } return; }
  const label = b.dataset.label ??= b.textContent;
  try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = "Скопировано"; }
  catch { if (b.previousElementSibling?.matches("code")) { getSelection().selectAllChildren(b.previousElementSibling); b.textContent = "Нажмите Ctrl+C"; } else getSelection().selectAllChildren(b); }
  setTimeout(() => (b.textContent = label), 2000);
});
document.addEventListener("submit", (e) => {
  const q = e.target.dataset.confirm;
  if (q && !confirm(q)) e.preventDefault();
});

// Телефон фотосын жүктемей тұрып кішірейтеміз: сайт тез ашылады, геолокация (EXIF) да өшеді.
async function shrink(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || (file.type !== "image/jpeg" && file.size < 1e6)) return file;
  try {
    const img = await createImageBitmap(file);
    const k = Math.min(1, 2000 / Math.max(img.width, img.height));
    const c = Object.assign(document.createElement("canvas"), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return (await new Promise((r) => c.toBlob(r, file.type, 0.85))) || file;
  } catch { return file; }
}
for (const form of document.querySelectorAll("[data-upload]")) {
  const input = form.querySelector("input"), status = form.querySelector("p");
  input.addEventListener("change", async () => {
    const files = [...input.files], errors = [];
    let done = 0;
    for (const f of files) {
      status.textContent = `Загружаем: ${done + errors.length + 1} / ${files.length}`;
      try {
        const body = await shrink(f);
        if (body.size > Number(form.dataset.max)) throw new Error("слишком большой файл");
        const r = await fetch(`${form.dataset.upload}?name=${encodeURIComponent(f.name)}`, { method: "POST", body, headers: { "Content-Type": "application/octet-stream" } });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || "не загрузилось");
        done++;
      } catch (e) { errors.push(`${f.name}: ${e.message}`); }
    }
    input.value = "";
    status.textContent = `Загружено: ${done}. ${done ? "Теперь напишите Claude: «Добавь новые фото на сайт». " : ""}${errors.join("; ")}`;
  });
}

for (const f of document.querySelectorAll("[data-service]")) {
  const sync = () => { for (const d of f.querySelectorAll("[data-for]")) { d.hidden = !d.dataset.for.split(" ").includes(f.elements.type.value); for (const i of d.querySelectorAll("input")) i.required = !d.hidden; } };
  f.elements.type.addEventListener("change", sync);
  sync();
}

// Видео мен қадамдар бірге жүреді: қадам басылса, видео сол жерге өтеді.
const tour = document.getElementById("tour");
if (tour) {
  const steps = [...document.querySelectorAll(".tour li")];
  const at = (li) => Number(li.dataset.at);
  tour.addEventListener("timeupdate", () => { const now = steps.findLast((s) => tour.currentTime >= at(s) - 0.05); for (const s of steps) s.classList.toggle("now", s === now); });
  for (const s of steps) s.addEventListener("click", (e) => { if (e.target.closest("a, button")) return; tour.currentTime = at(s) + 0.05; tour.play(); });
  // GIF сияқты өзі айналады. Браузер бөгесе (мысалы, iPhone үнемдеу режимі), бет көрінгенде не алғаш түрткенде қайта қосамыз.
  // Қозғалысты азайтуды сұраған адамға тек сурет тұрады, қадамды басса ғана жүреді.
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) { tour.removeAttribute("autoplay"); tour.pause(); }
  else {
    const go = () => { if (tour.paused && !document.hidden) tour.play().catch(() => {}); };
    for (const e of ["visibilitychange", "pointerdown", "touchstart", "scroll"]) document.addEventListener(e, go, { passive: true });
    tour.addEventListener("canplay", go);
    go();
  }
}

// «Создать» басылса, жасыру тұрған форма ашылады.
const openNew = () => { const d = document.getElementById("new"); if (d && location.hash === "#new") { d.open = true; d.querySelector("input")?.focus(); } };
addEventListener("hashchange", openNew);
document.addEventListener("click", (e) => { if (e.target.closest('a[href$="#new"]')) setTimeout(openNew); });
openNew();

// Claude сайт шығарса не қосылса, ашық тұрған бет өзі жаңарады. Адам бірдеңе жазып отырса, күтеміз.
const mark = document.querySelector("[data-live]");
if (mark) {
  const typing = () => /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? "") || [...document.querySelectorAll("input:not([type=hidden]), textarea")].some((i) => i.value && i.value !== i.defaultValue);
  const timer = setInterval(async () => {
    if (document.hidden) return;
    const r = await fetch("/live").catch(() => null);
    if (r?.status === 401) return clearInterval(timer);
    const j = r?.ok ? await r.json().catch(() => null) : null;
    if (j && j.stamp !== mark.dataset.live && !typing()) location.replace(location.pathname + location.search.replace(/([?&])ok=[^&]*/, "$1"));
  }, 5000);
}

// Дайын сайтты ZIP архивімен жүктеу.
for (const f of document.querySelectorAll("[data-import]")) {
  const input = f.querySelector("input"), status = f.querySelector("p");
  input.addEventListener("change", async () => {
    const zip = input.files[0];
    if (!zip) return;
    if (zip.size > Number(f.dataset.max)) { status.textContent = "Архив слишком большой."; input.value = ""; return; }
    status.textContent = "Загружаем архив. Не закрывайте страницу.";
    input.disabled = true;
    try {
      const r = await fetch(f.dataset.import, { method: "POST", body: zip, headers: { "Content-Type": "application/zip" } });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Не удалось загрузить архив. Попробуйте ещё раз.");
      status.textContent = `Загружено файлов: ${j.count}. ${j.skipped.length ? `Пропущены: ${j.skipped.join(", ")}${j.more ? ` и ещё ${j.more}` : ""}. ` : ""}`;
      const a = Object.assign(document.createElement("a"), { href: location.pathname, textContent: "Перейти к публикации" });
      status.append(a);
    } catch (e) { status.textContent = e.message; }
    input.value = ""; input.disabled = false;
  });
}

// Админ: тариф пен айға қарай соманы өзі есептейді. Жылға 10 айдың ақшасы. Жеңілдік болса, қолмен жазады.
for (const f of document.querySelectorAll("[data-pay]")) {
  const e = f.elements;
  const sum = () => { const m = Number(e.months.value) || 0; e.amount.placeholder = String(Number(e.plan.selectedOptions[0].dataset.price) * (m - Math.floor(m / 12) * 2)); };
  e.plan.addEventListener("change", sum); e.months.addEventListener("input", sum); sum();
}

// Пакет мерзім ортасында қосылса, қалған күнге ғана есептейді.
for (const f of document.querySelectorAll("[data-extras]")) {
  const e = f.elements, d = f.dataset;
  const sum = () => { e.amount.placeholder = String(Math.max(0, Math.round((((e.memory.value - d.mem) * d.pmem + (e.database.value - d.db) * d.pdb) * d.extras) / 30))); };
  e.memory.addEventListener("input", sum); e.database.addEventListener("input", sum); sum();
}

// Логи: жаңа жолдар өзі қосылады. Адам жоғары айналдырып оқып отырса, орнынан қозғамаймыз.
const list = document.getElementById("logs");
if (list) {
  const search = document.getElementById("log-q"), down = document.getElementById("log-down"), empty = document.getElementById("log-empty"), state = document.querySelector(".log-foot .dot");
  const bottom = () => { list.scrollTop = list.scrollHeight; down.hidden = true; };
  const atEnd = () => list.scrollHeight - list.scrollTop - list.clientHeight < 40;
  const view = () => {
    const w = search.value.trim().toLowerCase();
    let day = "", shown = 0;
    for (const d of list.querySelectorAll(".day")) d.remove();
    for (const li of [...list.children]) {
      li.hidden = !!w && !li.textContent.toLowerCase().includes(w);
      li.style.display = li.hidden ? "none" : "";
      if (li.hidden) continue;
      shown++;
      if (li.dataset.day !== day) { day = li.dataset.day; list.insertBefore(Object.assign(document.createElement("li"), { className: "day", textContent: day }), li); }
    }
    empty.hidden = shown > 0;
    if (w && !shown) empty.textContent = "Ничего не найдено.";
  };
  let last = [...list.children].reduce((m, li) => Math.max(m, Number(li.dataset.id)), 0);
  const load = async () => {
    if (document.hidden) return;
    const r = await fetch(`${list.dataset.src}&after=${last}`).catch(() => null);
    state.classList.toggle("off", !r?.ok);
    state.textContent = r?.ok ? "Обновляется" : "Нет связи, пробуем снова";
    if (!r?.ok) return;
    const { html } = await r.json();
    if (!html) return;
    const stay = !atEnd();
    list.insertAdjacentHTML("beforeend", html);
    last = [...list.querySelectorAll("[data-id]")].reduce((m, li) => Math.max(m, Number(li.dataset.id)), last);
    for (const old of [...list.querySelectorAll("[data-id]")].slice(0, -1500)) old.remove();
    view();
    if (stay) down.hidden = false; else bottom();
  };
  search.addEventListener("input", () => { view(); bottom(); });
  const bar = search.form;
  bar.addEventListener("change", (e) => { if (e.target.matches("select")) bar.submit(); });
  bar.addEventListener("submit", (e) => e.preventDefault());
  down.addEventListener("click", bottom);
  list.addEventListener("scroll", () => { if (atEnd()) down.hidden = true; });
  view(); bottom();
  document.fonts?.ready.then(bottom);
  setInterval(load, 3000);
}

// Айнымалылар: мән тек басқанда серверден алынады, жасырғанда беттен өшеді.
const envBox = document.querySelector("[data-env]");
if (envBox) {
  const status = document.getElementById("env-status");
  const value = async (key) => {
    const r = await fetch(envBox.dataset.env, { method: "POST", body: new URLSearchParams({ key }) });
    if (!r.ok) throw new Error();
    return (await r.json()).value;
  };
  const show = async (b, on) => {
    const cell = b.closest(".env-row").querySelector(".val");
    cell.textContent = on ? await value(b.dataset.envShow) : "••••••••••••";
    cell.toggleAttribute("data-hidden", !on); b.setAttribute("aria-pressed", on); b.title = on ? "Скрыть" : "Показать";
  };
  envBox.addEventListener("click", async (e) => {
    const eye = e.target.closest("[data-env-show]"), copy = e.target.closest("[data-env-copy]");
    try {
      if (eye) await show(eye, eye.getAttribute("aria-pressed") !== "true");
      if (copy) {
        // Safari буферге жазуды тек басқан сәтте рұқсат етеді, сондықтан мән уәде түрінде беріледі.
        const text = value(copy.dataset.envCopy).then((v) => new Blob([v], { type: "text/plain" }));
        text.catch(() => {});
        try { await navigator.clipboard.write([new ClipboardItem({ "text/plain": text })]); status.textContent = "Скопировано"; copy.classList.add("done"); setTimeout(() => copy.classList.remove("done"), 1500); }
        catch { await show(copy.parentElement.querySelector("[data-env-show]"), true); }
      }
    } catch { status.classList.remove("sr"); status.textContent = "Не получилось. Обновите страницу и попробуйте ещё раз."; }
  });
}
const envAdd = document.getElementById("env-add");
if (envAdd) {
  const box = document.getElementById("env-new");
  envAdd.hidden = false;
  envAdd.addEventListener("click", () => {
    const row = box.lastElementChild.cloneNode(true);
    for (const f of row.querySelectorAll("input, textarea")) f.value = "";
    box.append(row); row.querySelector("input").focus();
  });
  document.getElementById("env-form").addEventListener("input", (e) => { if (e.target.name === "key") e.target.value = e.target.value.toUpperCase().replace(/[\s-]/g, "_"); });
}


// Басты беттегі үш қадам: чат, іске қосу, дайын жоба. Көрінбегенде не «Пауза» кезінде тұрады.
const stage = document.getElementById("stage");
if (stage && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
  const $ = (s) => stage.querySelector(s), $$ = (s) => [...stage.querySelectorAll(s)], scenes = JSON.parse(stage.dataset.scenes);
  const steps = $$("ol>li:not(.h-way)"), ways = $$(".h-way"), rows = $$(".h-srv li"), files = $$(".h-files li"), made = $$(".made"), box = $(".h-site"), me = $(".h-me"), ai = $(".h-ai"), pause = $("#st-pause");
  let seen = false, held = false;
  new IntersectionObserver(([e]) => (seen = e.isIntersecting), { threshold: 0.1 }).observe(stage);
  pause.hidden = false;
  pause.addEventListener("click", () => { held = !held; pause.textContent = held ? "Продолжить" : "Пауза"; });
  // Уақыт тек көрініс жүріп тұрғанда өтеді. fn 0-ден 1-ге дейінгі үлесін алады.
  const play = async (ms, fn) => { let t = 0, last = performance.now(); while (t < ms) { await new Promise(requestAnimationFrame); const now = performance.now(); if (!held && seen && !document.hidden) { t += Math.min(50, now - last); fn?.(Math.min(1, t / ms)); } last = now; } };
  const step = (n) => steps.forEach((li, i) => (li.className = i < n ? "done" : i === n ? "now" : ""));
  const send = async (w) => { w.classList.add("run"); await play(800, (p) => w.style.setProperty("--x", p * p * (3 - 2 * p))); w.classList.remove("run"); };
  (async () => {
    for (let n = 0; ; n = (n + 1) % scenes.length) {
      const s = scenes[n], tap = made[n].querySelector("[data-tap]"), url = $("[data-url]");
      stage.classList.add("playing"); [me, ai, ...files, ...rows].forEach((x) => x.classList.remove("on", "go")); box.className = "h-box h-site";
      made.forEach((m, i) => { m.hidden = i !== n; m.classList.remove("said"); }); tap.classList.remove("hit"); if (n === 2) tap.textContent = "Новая"; files.forEach((f, i) => (f.textContent = s.files[i])); me.textContent = "";
      step(0); await play(350); me.classList.add("on");
      await play(1500, (p) => (me.textContent = s.ask.slice(0, Math.ceil(p * s.ask.length))));
      await play(450); ai.classList.add("on"); await play(350);
      for (const f of files) { f.classList.add("on"); await play(200); }
      await play(400); await send(ways[0]); step(1);
      for (const r of rows) { r.classList.add("go"); await play(620); r.classList.remove("go"); r.classList.add("on"); }
      await play(300); await send(ways[1]); step(2); url.textContent = ""; box.classList.add("typed");
      await play(500, (p) => (url.textContent = s.url.slice(0, Math.ceil(p * s.url.length)))); box.classList.add("on");
      await play(1300); tap.classList.add("hit"); if (n === 2) tap.textContent = "В работе"; await play(500); made[n].classList.add("said"); await play(3000);
    }
  })();
}

// Басты беттегі мысал жобалар: бәрі шынымен басылады.
const pj = document.getElementById("pj");
if (pj) {
  const tabs = [...pj.querySelectorAll("[role=tab]")], bodies = [...pj.querySelectorAll("[role=tabpanel]")];
  const show = (n, focus) => tabs.forEach((t, i) => { const on = i === n; t.setAttribute("aria-selected", on); t.tabIndex = on ? 0 : -1; bodies[i].hidden = !on; bodies[i].classList.toggle("show", on); if (on && focus !== undefined) { if (focus) t.focus(); const bar = t.parentElement; bar.scrollTo({ left: t.offsetLeft - bar.offsetLeft - 40, behavior: "smooth" }); } });
  tabs.forEach((t, n) => {
    t.addEventListener("click", () => show(n, false));
    t.addEventListener("keydown", (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); show((n + d + tabs.length) % tabs.length, true); } });
  });
  const STATE = ["Новая", "В работе", "Готово"];
  pj.addEventListener("click", (e) => {
    const b = e.target.closest(".ap button"); if (!b) return;
    if (b.dataset.st) { b.dataset.st = (+b.dataset.st + 1) % 3; b.textContent = STATE[b.dataset.st]; pj.querySelector("[data-new]").textContent = pj.querySelectorAll('[data-st="0"]').length; }
    if (b.dataset.slot) { pj.querySelector(".pick")?.classList.remove("pick"); b.classList.add("pick"); pj.querySelector("[data-picked]").textContent = `Вы записаны: ${b.dataset.slot}`; }
    if (b.dataset.cat) { pj.querySelectorAll("[data-cat]").forEach((x) => x.setAttribute("aria-pressed", x === b)); pj.querySelectorAll("[data-c]").forEach((x) => (x.hidden = b.dataset.cat !== "Всё" && x.dataset.c !== b.dataset.cat)); }
    if ("add" in b.dataset) { const on = b.classList.toggle("in"); b.textContent = on ? "✓" : "+"; pj.querySelector("[data-cart]").textContent = pj.querySelectorAll("[data-add].in").length; }
    if (b.dataset.q) { const o = b.parentElement.querySelector("output"); o.textContent = Math.max(0, Math.min(9, +o.textContent + +b.dataset.q)); const all = [...pj.querySelectorAll(".qty output")].reduce((n, x) => n + +x.textContent, 0), m = pj.querySelector("[data-order]"); m.textContent = all ? `Заказать: ${all}` : "Выберите напиток"; m.disabled = !all; }
    if ("order" in b.dataset) { b.textContent = "Заказ принят, готовим"; b.disabled = true; }
    if (b.dataset.say) { const chat = pj.querySelector("[data-chat]"), put = (t, c) => { chat.append(Object.assign(document.createElement("li"), { textContent: t, className: c })); while (chat.children.length > 5) chat.firstElementChild.remove(); }; put(b.textContent, "me"); setTimeout(() => put(b.dataset.act, "act"), 450); setTimeout(() => put(b.dataset.say, ""), 1300); }
    if (b.dataset.ok !== undefined) { pj.querySelectorAll(".quiz button").forEach((x) => (x.className = "")); b.className = b.dataset.ok ? "yes" : "no"; pj.querySelector("[data-said]").textContent = b.dataset.ok ? "Верно. ls выводит список файлов" : "Неверно, попробуйте другой ответ"; }
  });
  pj.addEventListener("input", () => {
    const v = Object.fromEntries([...pj.querySelectorAll("[data-k]")].map((i) => [i.dataset.k, +i.value]));
    for (const k in v) pj.querySelector(`[data-o="${k}"]`).textContent = `${String(v[k]).replace(".", ",")} м`;
    pj.querySelector("[data-rolls]").textContent = Math.ceil(Math.ceil(((v.l + v.w) * 2) / 0.53) / Math.floor(10.05 / v.h));
  });
}
// Қатені түзету: чат пен лог қатар жүреді. Командалар: көрінгенде сызылады.
const fx = document.getElementById("fx"), cmds = document.querySelector(".cmds");
if (fx && cmds && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
  const once = (el, fn, part) => new IntersectionObserver(([e], o) => { if (e.isIntersecting) { o.disconnect(); fn(); } }, { threshold: part }).observe(el);
  const again = document.getElementById("fx-again"), state = fx.querySelector("[data-state]"), AT = [300, 1300, 2300, 3000, 3900, 4900, 6300, 7500, 8900, 9800];
  const put = (down) => { state.textContent = down ? "Ошибка" : "Работает"; state.classList.toggle("down", down); };
  const run = () => {
    again.hidden = true; put(true); const all = [...fx.querySelectorAll("[data-s]")]; all.forEach((li) => li.classList.remove("on"));
    AT.forEach((ms, s) => setTimeout(() => { all.forEach((li) => li.dataset.s == s && li.classList.add("on")); if (s === 7) put(false); if (s === 9) again.hidden = false; }, ms));
  };
  fx.classList.add("play"); put(true); again.addEventListener("click", run); once(fx, run, 0.3);
  cmds.classList.add("wait"); once(cmds, () => cmds.classList.remove("wait"), 0.35);
}

// Жобалар тізімі: қойынды, іздеу, реті, «⋯» мәзірі.
const plist = document.getElementById("projects");
if (plist) {
  const rows = [...plist.querySelectorAll("tbody tr")], segs = [...plist.querySelectorAll("[data-seg]")], find = document.getElementById("p-find"), sort = document.getElementById("p-sort");
  let seg = "all";
  const view = () => {
    const w = find.value.trim().toLowerCase(); let n = 0;
    for (const r of rows) { r.hidden = (seg !== "all" && r.dataset.on !== seg) || (w !== "" && !r.dataset.text.toLowerCase().includes(w)); if (!r.hidden) n++; }
    document.getElementById("p-none").hidden = n > 0; plist.querySelector(".num").textContent = n;
  };
  const pick = (k) => { seg = k; for (const b of segs) b.setAttribute("aria-pressed", b.dataset.seg === k); view(); };
  for (const b of segs) { b.addEventListener("click", () => pick(b.dataset.seg)); b.parentElement.hidden = false; }
  plist.querySelector(".find").hidden = false;
  find.addEventListener("input", view);
  sort.addEventListener("click", () => { const up = sort.classList.toggle("up"); const at = (r) => r.querySelector("time").dateTime; plist.querySelector("tbody").append(...rows.sort((a, b) => (at(a) < at(b) ? 1 : -1) * (up ? -1 : 1))); });
  for (const m of plist.querySelectorAll(".menu")) m.addEventListener("beforetoggle", (e) => {
    if (e.newState !== "open") return;
    const b = m.previousElementSibling.getBoundingClientRect();
    m.style.top = `${Math.min(b.bottom + 4, innerHeight - 200)}px`; m.style.left = `${Math.max(8, b.right - 190)}px`;
  });
  addEventListener("scroll", () => plist.querySelector(".menu:popover-open")?.hidePopover(), { passive: true });
  pick(rows.some((r) => r.dataset.on === "on") ? "on" : "all");
}

// Телефондағы мәзір: сілтеме басылса не сыртынан түртілсе жабылады.
const burger = document.querySelector(".burger");
if (burger) {
  addEventListener("click", (e) => { if (burger.open && (e.target.closest(".burger nav a") || !burger.contains(e.target))) burger.open = false; });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && burger.open) { burger.open = false; burger.firstElementChild.focus(); } });
}
