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


// Басты беттегі тірі код: жазылады, әріптері серверге ұшады, сервер жанады, сұраулар келеді. Көрінбегенде не «Пауза» кезінде тұрады.
const stage = document.getElementById("stage");
if (stage && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
  const $ = (s) => stage.querySelector(s), scenes = JSON.parse(stage.dataset.scenes);
  const pre = $("pre"), term = $(".lc-term ol"), steps = [...stage.querySelectorAll(".lc-steps li")], pause = $("#st-pause"), canvas = $("canvas"), ctx = canvas.getContext("2d");
  let seen = false, held = false;
  const idle = () => held || !seen || document.hidden;
  new IntersectionObserver(([e]) => (seen = e.isIntersecting), { threshold: 0.15 }).observe(stage);
  pause.hidden = false;
  pause.addEventListener("click", () => { held = !held; pause.textContent = held ? "Продолжить" : "Пауза"; stage.classList.toggle("held", held); });
  const frame = () => new Promise(requestAnimationFrame);
  // Уақыт тек көрініс жүріп тұрғанда өтеді. fn берілсе, 0-ден 1-ге дейінгі үлесін алады.
  const play = async (ms, fn) => { let t = 0, last = performance.now(); while (t < ms) { await frame(); const now = performance.now(); if (!idle()) { t += Math.min(50, now - last); fn?.(Math.min(1, t / ms)); } last = now; } };
  const step = (n, ms) => steps.forEach((li, i) => { li.className = i < n ? "done" : ""; if (i === n) { li.style.setProperty("--t", `${ms}ms`); void li.offsetWidth; li.className = "now"; } });
  const TOKEN = /(#(?!list)[^\n]*|\/\/[^\n]*)|("""[\s\S]*?"""|"[^"\n]*")|\b(import|from|const|new|async|await|for|of|with|as|print|def|return)\b|(<\/?[a-z][a-z0-9]*|>)|([{}()[\];,.=]+)/g;
  const paint = (code) => {
    const out = []; let at = 0;
    for (const m of code.matchAll(TOKEN)) {
      if (m.index > at) out.push(code.slice(at, m.index));
      out.push(Object.assign(document.createElement("span"), { className: m[1] ? "c" : m[2] ? "s" : m[3] || m[4] ? "k" : "p", textContent: m[0] }));
      at = m.index + m[0].length;
    }
    out.push(code.slice(at));
    return out;
  };
  const caret = Object.assign(document.createElement("i"), { className: "caret" });
  const line = (cls, text, right) => {
    const li = document.createElement("li"); li.className = cls;
    li.append(Object.assign(document.createElement("span"), { textContent: text })); if (right) li.append(Object.assign(document.createElement("small"), { textContent: right }));
    term.append(li); while (term.children.length > 6) term.firstElementChild.remove(); return li;
  };
  const unit = (id) => $(`[data-unit="${id}"]`);
  const lamp = (u, k) => [...u.querySelectorAll(".lamps i")].forEach((x, n, all) => x.classList.toggle("on", n < k * all.length));
  // Код әріптерін экрандағы орнынан алып, сервер жолына ұшырамыз.
  const fly = async (u, ms) => {
    const box = stage.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = box.width * dpr; canvas.height = box.height * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.font = `${getComputedStyle(pre).fontSize} "Plex Mono", monospace`; ctx.textBaseline = "middle";
    const goal = u.querySelector(".lamps").getBoundingClientRect(), gx = goal.left - box.left + goal.width / 2, gy = goal.top - box.top + goal.height / 2, view = pre.getBoundingClientRect();
    const spots = [], walk = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT), range = document.createRange();
    for (let t; (t = walk.nextNode()); ) for (let i = 0; i < t.length; i++) if (t.data[i].trim()) spots.push([t, i]);
    const every = Math.max(1, Math.floor(spots.length / 170)), bits = [];
    for (let i = 0; i < spots.length; i += every) {
      const [t, n] = spots[i]; range.setStart(t, n); range.setEnd(t, n + 1); const r = range.getBoundingClientRect();
      if (r.right > view.right || r.bottom > view.bottom) continue;
      bits.push({ ch: t.data[n], x: r.left - box.left, y: r.top - box.top + r.height / 2, wait: (i / spots.length) * 0.55, bend: (Math.random() - 0.5) * 120 });
    }
    await play(ms, (p) => {
      ctx.clearRect(0, 0, box.width, box.height); let home = 0;
      for (const b of bits) {
        const k = Math.max(0, Math.min(1, (p - b.wait) / 0.45)); if (k === 0) continue; if (k === 1) { home++; continue; }
        const e = k * k * (3 - 2 * k), mx = (b.x + gx) / 2, my = (b.y + gy) / 2 + b.bend, q = 1 - e;
        const x = q * q * b.x + 2 * q * e * mx + e * e * gx, y = q * q * b.y + 2 * q * e * my + e * e * gy;
        ctx.globalAlpha = k < 0.1 ? k * 10 : 1; ctx.fillStyle = e > 0.45 ? "#7ee2ac" : "#ffffff";
        if (e > 0.72) ctx.fillRect(x - 2.5, y - 2.5, 5, 5); else ctx.fillText(b.ch, x, y);
      }
      ctx.globalAlpha = 1; lamp(u, home / bits.length);
    });
    ctx.clearRect(0, 0, box.width, box.height); lamp(u, 1);
  };
  (async () => {
    for (let n = 0; ; n = (n + 1) % scenes.length) {
      const s = scenes[n], u = unit(s.unit), word = u.querySelector("em"), ed = $(".lc-ed");
      ed.classList.remove("sent"); $(".lc-ask span").textContent = s.ask; $(".lc-file span").textContent = s.file; pre.replaceChildren(caret); term.replaceChildren();
      u.className = "wait"; word.textContent = "ждёт код"; lamp(u, 0);
      step(0, 5200); await play(700);
      await play(4500, (p) => { pre.replaceChildren(...paint(s.code.slice(0, Math.ceil(p * s.code.length))), caret); });
      pre.replaceChildren(...paint(s.code));
      step(1, 3300); line("cmd", s.run[0]); u.className = "wait hot"; word.textContent = "приём"; ed.classList.add("sent");
      await fly(u, 3300);
      step(2, 3000); word.textContent = "запуск";
      for (const t of s.run.slice(1, -1)) { line("", t); await play(800); }
      line("ok", s.run.at(-1)); u.className = "lit hot"; word.textContent = "работает"; lamp(u, 0); await play(600);
      step(3, 5000);
      for (let k = 0; k < 5; k++) { const t = s.hits[k % s.hits.length], web = /^(GET|POST)/.test(t); if (!web && k >= s.hits.length) { await play(1000); continue; } line("", t, web ? `${t.startsWith("POST") ? 201 : 200}, ${4 + ((k * 7 + n * 3) % 9)} мс` : ""); await play(1000); }
      u.className = "lit";
    }
  })();
}

// Карта: қаладан сұраныс серверге барып қайтады да, сол қалада бет ашылады. Сервер елде болмаса, сызық жоқ, бет бірден ашылады.
const kzLive = document.getElementById("kz-live");
if (kzLive && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
  const map = kzLive.ownerSVGElement, NS = "http://www.w3.org/2000/svg", cities = [...map.querySelectorAll(".city")], race = document.getElementById("race");
  const svg = (tag, at, into) => { const e = document.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, at[k]); into?.append(e); return e; };
  let seen = false, last = 0, clock = 0; const jobs = new Set(), open = new Map();
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) requestAnimationFrame((t) => { last = t; loop(t); }); }, { threshold: 0.05 }).observe(map.closest(".kz"));
  const loop = (t) => { if (!seen) return; const dt = Math.min(50, t - last); last = t; clock += dt; for (const f of [...jobs]) f(dt); requestAnimationFrame(loop); };
  const play = (ms, fn) => new Promise((ok) => { let t = 0; const f = (dt) => { t += dt; fn?.(Math.min(1, t / ms)); if (t >= ms) { jobs.delete(f); ok(); } }; jobs.add(f); });
  const ease = (p) => p * p * (3 - 2 * p), pop = (p) => 1 - (1 - p) ** 3;
  const hit = (g) => { g.classList.remove("hit"); g.getBoundingClientRect(); g.classList.add("hit"); };
  // Үш түрлі бет: мәтін, дүкен, өтінім.
  const PAGES = [
    [["ink", 12, 26, 82, 12], ["soft", 12, 46, 126, 5], ["soft", 12, 56, 108, 5], ["soft", 12, 66, 118, 5], ["okk", 12, 80, 44, 13]],
    [["ink", 12, 24, 58, 8], ["soft", 12, 40, 38, 34], ["soft", 56, 40, 38, 34], ["soft", 100, 40, 38, 34], ["ink", 12, 80, 26, 5], ["ink", 56, 80, 26, 5], ["ink", 100, 80, 26, 5]],
    [["ink", 12, 26, 54, 12], ["soft", 12, 46, 50, 5], ["soft", 12, 56, 42, 5], ["bar", 84, 26, 54, 14], ["bar", 84, 45, 54, 14], ["bar", 84, 64, 54, 14], ["okk", 84, 83, 54, 11]],
  ];
  const at = (g) => { const c = g.querySelector("circle:last-of-type"); return [+c.getAttribute("cx"), +c.getAttribute("cy")]; };
  const zoom = () => (map.clientWidth < 600 ? 2.1 : 1);
  const spot = ([x, y]) => { const z = zoom(), w = 150 * z, h = 104 * z; const up = y - h - 16 > 0 && !(z === 1 && x < 400 && y < 250); return [Math.max(4, Math.min(996 - w, x - w / 2)), up ? y - h - 16 : y + 18, z, up]; };
  const page = async (g, kind) => {
    const c = at(g), [x, y, z, up] = spot(c), box = svg("g", { class: "pg" }, kzLive), px = (c[0] - x) / z;
    svg("rect", { class: "sheet", width: 150, height: 104, rx: 4 }, box); svg("rect", { class: "bar", width: 150, height: 15, rx: 4 }, box);
    svg("path", { class: "sheet", d: up ? `M${px - 7} 103l7 9 7-9z` : `M${px - 7} 1l7-9 7 9z` }, box);
    for (const n of [0, 1, 2]) svg("circle", { class: "sheet", cx: 9 + n * 8, cy: 7.5, r: 2.4 }, box);
    const parts = PAGES[kind].map(([cls, a, b, w, h]) => [svg("rect", { class: cls, x: a, y: b, width: 0, height: h }, box), w]);
    const oy = up ? 104 : 0, set = (s) => box.setAttribute("transform", `translate(${x + px * z * (1 - s)} ${y + oy * z * (1 - s)}) scale(${z * s})`);
    set(0.01); await play(260, (p) => set(Math.max(0.01, pop(p))));
    await play(420, (p) => parts.forEach(([r, w], n) => r.setAttribute("width", w * pop(Math.max(0, Math.min(1, p * 1.8 - (n / parts.length) * 0.8))))));
    await play(2300); box.style.opacity = 0; await play(420); box.remove();
  };
  // Сұраныс сызықпен жүреді, артында ізі қалады.
  const run = async (path, back, ms) => {
    const len = path.getTotalLength(), g = svg("g", { class: "go" }, kzLive), z = Math.sqrt(zoom());
    const tail = Array.from({ length: 9 }, (_, n) => svg("circle", { cx: -99, cy: -99, r: (6 - n * 0.5) * z, opacity: 1 - n * 0.11 }, g));
    await play(ms, (p) => tail.forEach((c, n) => { const q = Math.max(0, ease(p) - n * 0.013), pt = path.getPointAtLength((back ? 1 - q : q) * len); c.setAttribute("cx", pt.x); c.setAttribute("cy", pt.y); }));
    g.remove();
  };
  let kind = 0;
  const visit = async (g) => {
    open.set(g, spot(at(g))); hit(g);
    const path = map.querySelector(`.arc[data-n="${g.dataset.n}"]`);
    if (path) { const ms = 380 + path.getTotalLength() * 0.75; await run(path, false, ms); hit(cities[0]); await run(path, true, ms); hit(g); } else await play(350);
    await page(g, kind++ % 3); open.delete(g);
  };
  (async () => {
    let queue = [];
    for (;;) {
      if (!queue.length) queue = cities.filter((g) => !g.classList.contains("hub")).sort(() => Math.random() - 0.5);
      const z = zoom(), free = (g) => !open.has(g) && [...open.values()].every(([x, y]) => { const [a, b] = spot(at(g)); return Math.abs(a - x) > 160 * z || Math.abs(b - y) > 125 * z; });
      const i = open.size < (z > 1 ? 2 : 4) ? queue.findIndex(free) : -1;
      if (i >= 0) visit(queue.splice(i, 1)[0]);
      await play(i >= 0 ? 750 : 200);
    }
  })();
  // Екі жол: дестелердің жылдамдығы бірдей, айырмасы тек қашықтықта.
  if (race) (async () => {
    const lanes = [...race.querySelectorAll("li")].map((li, n) => ({ lane: li.querySelector(".lane"), tab: li.querySelector(".tab"), word: li.querySelector("em"), way: n ? 760 : 760 * 0.226 })), trips = 4;
    for (;;) {
      await play(8600, (p) => { const t = p * 8600; for (const l of lanes) {
        const k = Math.min(trips, t / (l.way * 2)), f = k % 1, done = k >= trips;
        l.lane.style.setProperty("--x", f < 0.5 ? f * 2 : 2 - f * 2); l.lane.style.setProperty("--o", done ? 0 : 1);
        l.tab.style.setProperty("--f", 1); l.tab.firstElementChild.style.setProperty("--f", done ? 1 : Math.floor(k) / trips);
        l.word.textContent = done ? "Открыто" : "Загружается"; l.tab.classList.toggle("open", done);
      } });
    }
  })();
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
