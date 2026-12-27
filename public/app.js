for (const a of document.querySelectorAll(".rail nav a, .rail .me")) if (!a.hash && (location.pathname === a.pathname || (a.pathname === "/dashboard" && location.pathname.startsWith("/projects")))) a.setAttribute("aria-current", "page");
for (const cur of document.querySelectorAll(".rail nav [aria-current], .tabs [aria-current]")) { const n = cur.closest("nav"); n.scrollLeft = cur.offsetLeft - n.offsetLeft - 60; }
// Сайттың кіші терезесі: 1280 px бет ұяшыққа дәл сыйғанша кішірейеді.
const fit = new ResizeObserver((all) => { for (const { target, contentRect } of all) target.firstElementChild.style.transform = `scale(${contentRect.width / 1280})`; });
for (const f of document.querySelectorAll(".peek iframe")) fit.observe(f.parentElement);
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

// Басты беттегі мысалдар: адам таңдағанша өзі ауысады, таңдаған соң тоқтайды.
const demo = document.getElementById("demo");
if (demo) {
  const tabs = [...demo.querySelectorAll(".chips button")], scenes = [...demo.querySelectorAll(".scene")];
  let now = 0;
  const show = (n) => { now = n; tabs.forEach((b, i) => b.setAttribute("aria-pressed", i === n)); scenes.forEach((s, i) => (s.hidden = i !== n)); };
  demo.querySelector(".chips").hidden = false;
  const auto = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : setInterval(() => { if (!document.hidden && !demo.matches(":hover")) show((now + 1) % scenes.length); }, 5000);
  for (const e of ["pointerdown", "focusin", "keydown"]) demo.addEventListener(e, () => clearInterval(auto), { once: true });
  tabs.forEach((b, i) => b.addEventListener("click", () => show(i)));
  const plural = (n) => `${n.toLocaleString("ru-RU")} ${{ one: "штука", few: "штуки" }[new Intl.PluralRules("ru").select(n)] ?? "штук"}`;
  const area = document.getElementById("d-area");
  area.addEventListener("input", () => {
    document.getElementById("d-m").textContent = `${area.value} м²`;
    document.getElementById("d-sum").textContent = plural(Math.ceil((area.value / 0.09) * 1.1));
  });
  const cells = [...demo.querySelectorAll("[data-cell]")], msg = document.getElementById("d-msg");
  const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
  const won = (m) => LINES.some((l) => l.every((i) => cells[i].textContent === m)), free = () => cells.filter((c) => !c.textContent);
  // Екі белгі тұрған қатардың бос ұяшығы: алдымен ұту, сосын қорғану.
  const gap = (m) => LINES.map((l) => l.map((i) => cells[i])).filter((l) => l.filter((c) => c.textContent === m).length === 2).map((l) => l.find((c) => !c.textContent)).find(Boolean);
  let over = false;
  const end = () => {
    const text = won("×") ? "Вы выиграли!" : won("○") ? "Выиграл компьютер" : !free().length ? "Ничья" : "";
    if (text) { over = true; msg.textContent = text; setTimeout(() => { for (const c of cells) { c.textContent = ""; c.className = ""; } over = false; msg.textContent = "Ваш ход"; }, 2200); }
    return over;
  };
  for (const c of cells) c.addEventListener("click", () => {
    if (over || c.textContent) return;
    c.textContent = "×";
    if (end()) return;
    const left = free(), pick = gap("○") ?? gap("×") ?? left[Math.floor(Math.random() * left.length)];
    pick.textContent = "○"; pick.className = "o"; end();
  });
}
