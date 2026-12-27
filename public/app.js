// Мәзір беттерін алдын ала жүктеу. Сервер тек X-Warm сұрауына сақтауға рұқсат береді, сондықтан басқанда бет желісіз ашылады.
const warm = (() => {
  const going = new Map(), key = (u) => { const x = new URL(u, location.href); return x.pathname + x.search; };
  const read = () => { try { return JSON.parse(sessionStorage.warm || "{}"); } catch { return {}; } }, write = (o) => { try { sessionStorage.warm = JSON.stringify(o); } catch { /* жеке терезе */ } };
  const first = read()[key(location.href)];
  return {
    going, key,
    /** Осы бет сақталған көшірмеден ашылды ма, оның жасы неше мс? */
    age: first && performance.getEntriesByType("navigation")[0]?.type === "navigate" ? Date.now() - first : 0,
    fresh: (u) => Date.now() - (read()[key(u)] ?? 0) < 240_000,
    forget: () => write({}),
    /** Бірдеңе өзгерді: cookie ауысса, браузер бұрынғы көшірмелердің бәрін жарамсыз деп біледі (Vary: Cookie). */
    drop: () => { write({}); document.cookie = `w=${Date.now().toString(36)};path=/;samesite=lax${location.protocol === "https:" ? ";secure" : ""}`; },
    get(u, low) {
      const k = key(u);
      let p = going.get(k);
      if (!p) going.set(k, p = fetch(k, { cache: "no-cache", headers: { "X-Warm": "1" }, ...(low && { priority: "low" }) }).then(async (r) => {
        const text = await r.text(), o = read();
        if (r.ok && !r.redirected && /max-age=[1-9]/.test(r.headers.get("cache-control") ?? "")) o[k] = Date.now(); else delete o[k];
        write(o); return { r, text };
      }).finally(() => going.delete(k)));
      return p;
    },
  };
})();
const markMenu = () => { for (const a of document.querySelectorAll(".side nav:not(.sub) a")) if (!a.hash && (location.pathname === a.pathname || (a.pathname === "/dashboard" && location.pathname.startsWith("/projects")))) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); };
markMenu();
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

// Live: сервер өзгерісті сол сәтте айтады (EventSource), бет тек өзгерген бөлігін [data-part] ауыстырады.
// Байланыс жоқ болса, бет өзі сұрап тұрады, сондықтан ескі күй экранда қалып қоймайды.
const live = (() => {
  const mark = document.querySelector("[data-live]"), parts = () => [...document.querySelectorAll("[data-part]")], logs = document.getElementById("logs");
  const subs = new Set(), api = { on: false, sub: (fn) => subs.add(fn) };
  if (!mark && !parts().length && !logs) return api;
  const seen = new Map(parts().map((el) => [el.dataset.part, el.innerHTML]));
  const typing = () => /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? "") || [...document.querySelectorAll("main input:not([type=hidden],[type=search]), main textarea")].some((i) => i.value && i.value !== i.defaultValue);
  const here = () => location.pathname + location.search.replace(/([?&])ok=[^&]*/, "$1");
  // Толық қайта ашу: сол адрестің өзі болса, міндетті түрде серверден (сақталған көшірмеден емес).
  const again = () => { if (here() === location.pathname + location.search) location.reload(); else location.replace(here()); };
  let at = document.documentElement.dataset.t ?? 0;
  let es, timer, busy = false, dirty = false, last = 0, hold = 0, closing = false;
  const tag = (id, text) => {
    for (const el of document.querySelectorAll(`[data-st="${CSS.escape(id)}"]`)) el.replaceChildren(Object.assign(document.createElement("span"), { className: "tag go run", textContent: text }));
    // Мәтін ауысты, енді келесі жаңартуда сервердің күйі міндетті түрде қайта қойылуы керек.
    for (const el of parts()) if (el.querySelector(`[data-st="${CSS.escape(id)}"]`)) seen.delete(el.dataset.part);
  };
  const swap = (el, html) => {
    const open = new Set([...el.querySelectorAll("details[open][data-key]")].map((d) => d.dataset.key)), old = new Set([...el.querySelectorAll("tr[data-key]")].map((t) => t.dataset.key));
    el.innerHTML = html;
    for (const d of el.querySelectorAll("details[data-key]")) if (open.has(d.dataset.key)) d.open = true;
    if (old.size) for (const t of el.querySelectorAll("tr[data-key]")) if (!old.has(t.dataset.key)) t.classList.add("fresh");
  };
  const refresh = async () => {
    if (busy) { dirty = true; return; }
    busy = true; dirty = false; last = Date.now();
    try {
      if (!parts().length) {
        if (!mark) return;
        const r = await fetch("/live"); if (r.status === 401) return location.reload();
        const j = await r.json(); if (j.stamp !== mark.dataset.live && !typing()) again();
        return;
      }
      const { r, text } = await warm.get(here());
      if (r.redirected || r.status === 404) return location.replace(r.status === 404 ? "/dashboard" : r.url);
      if (!r.ok) return;
      const doc = new DOMParser().parseFromString(text, "text/html"), next = new Map([...doc.querySelectorAll("[data-part]")].map((el) => [el.dataset.part, el.innerHTML]));
      at = doc.documentElement.dataset.t ?? 0;
      const now = parts();
      // Беттің құрылымы өзгерді (мысалы, алғашқы жоба пайда болды): бөліктеп емес, толық ашамыз.
      if (next.size !== now.length || now.some((el) => !next.has(el.dataset.part))) { if (!typing()) again(); return; }
      for (const el of now) {
        const k = el.dataset.part, html = next.get(k);
        if (seen.get(k) === html) continue;
        if (el.querySelector(":popover-open") || el.contains(document.activeElement) && typing()) { dirty = true; continue; }
        swap(el, html); seen.set(k, html);
      }
      document.dispatchEvent(new Event("live:swap"));
    } catch { /* байланыс жоқ: келесі айналымда қайталаймыз */ }
    finally { busy = false; if (dirty) plan(1500); }
  };
  // Бір сәтте көп хабар келсе, бір-ақ рет жаңартамыз. «Публикуется» жазуы көзге көрініп үлгеруі керек.
  const plan = (ms = 150) => { if (document.hidden) { dirty = true; return; } clearTimeout(timer); timer = setTimeout(refresh, Math.max(ms, last + 900 - Date.now(), hold - Date.now())); };
  const say = (on) => { api.on = on; };
  const connect = () => {
    if (es || closing) return;
    es = new EventSource(`/events?t=${at}`);
    es.onopen = () => { say(true); if (dirty) plan(); for (const f of subs) f(); };
    es.onerror = () => { say(false); if (es?.readyState === 2) { es = undefined; } };
    es.onmessage = (e) => {
      const { p, s } = JSON.parse(e.data);
      if (s) { tag(p, s === "deploying" ? "Публикуется" : "Файлы обновляются"); hold = Date.now() + (s === "deploying" ? 1100 : 700); }
      warm.forget(); plan(); for (const f of subs) f();
    };
  };
  const stop = () => { es?.close(); es = undefined; say(false); };
  document.addEventListener("visibilitychange", () => { if (document.hidden) stop(); else connect(); });
  addEventListener("pagehide", () => { closing = true; stop(); });
  addEventListener("pageshow", (e) => { if (e.persisted) { closing = false; connect(); } });
  api.now = () => plan(0);
  if (!document.hidden) connect();
  setInterval(() => { if (document.hidden) return; if (!es) connect(); if (!api.on || document.querySelector('[data-part="out"]')) plan(); }, 7000);
  return api;
})();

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
      warm.drop();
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
  let busy = false, more = false, next;
  const soon = () => { clearTimeout(next); next = setTimeout(load, 700); };
  const load = async () => {
    if (document.hidden) return;
    if (busy) { more = true; return; }
    busy = true;
    try { await pull(); } finally { busy = false; if (more) { more = false; soon(); } }
  };
  const pull = async () => {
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
  live.sub(soon);
  let tick = 0;
  setInterval(() => { if (!live.on || ++tick % 5 === 0) load(); }, 4000);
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
  const $ = (s) => stage.querySelector(s), $$ = (s) => [...stage.querySelectorAll(s)], ask = stage.dataset.ask, link = stage.dataset.url;
  const small = matchMedia("(max-width:760px)"), segs = $$(".h-bar i"), chat = $(".h-chat"), draft = $(".h-in span"), steps = $$("ol>li:not(.h-way)"), ways = $$(".h-way"), rows = $$(".h-srv li"), files = $$(".h-files li"), made = $(".made"), tap = $("[data-tap]"), url = $(".h-url span"), box = $(".h-site"), me = $(".h-me"), ai = $(".h-ai"), pause = $("#st-pause");
  let seen = false, held = false;
  new IntersectionObserver(([e]) => (seen = e.isIntersecting), { threshold: 0.1 }).observe(stage);
  pause.hidden = false;
  pause.addEventListener("click", () => { held = !held; pause.textContent = held ? "Продолжить" : "Пауза"; });
  // Уақыт тек көрініс жүріп тұрғанда өтеді. fn 0-ден 1-ге дейінгі үлесін алады.
  const play = async (ms, fn) => { let t = 0, last = performance.now(); while (t < ms) { await new Promise(requestAnimationFrame); const now = performance.now(); if (!held && seen && !document.hidden) { t += Math.min(50, now - last); fn?.(Math.min(1, t / ms)); } last = now; } };
  const step = (n) => [steps, segs].forEach((all) => all.forEach((x, i) => (x.className = i < n ? "done" : i === n ? "now" : "")));
  const send = async (w) => { if (small.matches) return play(250); w.classList.add("run"); await play(800, (p) => w.style.setProperty("--x", p * p * (3 - 2 * p))); w.classList.remove("run"); };
  (async () => {
    for (;;) {
      stage.classList.add("playing"); [me, ai, ...files, ...rows].forEach((x) => x.classList.remove("on", "go")); box.className = "h-box h-site"; made.classList.remove("said"); tap.classList.remove("hit"); chat.className = "h-box h-chat"; draft.textContent = ""; me.textContent = ask;
      step(0); await play(500);
      await play(1500, (p) => (draft.textContent = ask.slice(0, Math.ceil(p * ask.length))));
      await play(350); draft.textContent = ""; chat.classList.add("sent"); me.classList.add("on"); await play(550); ai.classList.add("on"); await play(350);
      chat.classList.add("packed"); for (const f of files) { f.classList.add("on"); await play(200); }
      await play(400); await send(ways[0]); step(1);
      for (const r of rows) { r.classList.add("go"); await play(620); r.classList.remove("go"); r.classList.add("on"); }
      await play(300); await send(ways[1]); step(2); url.textContent = ""; box.classList.add("typed");
      await play(500, (p) => (url.textContent = link.slice(0, Math.ceil(p * link.length)))); box.classList.add("on");
      await play(1300); tap.classList.add("hit"); await play(500); made.classList.add("said"); await play(3500);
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
  fx.classList.add("play"); put(true); again.addEventListener("click", run); once(fx, run, 0.12);
  cmds.classList.add("wait"); once(cmds, () => cmds.classList.remove("wait"), 0.35);
}

// Жобалар тізімі: қойынды, іздеу, реті, «⋯» мәзірі.
const plist = document.getElementById("projects");
if (plist) {
  const body = plist.querySelector("tbody"), bar = plist.querySelector(".seg"), find = document.getElementById("p-find"), sort = document.getElementById("p-sort");
  let seg = "all";
  const view = () => {
    const w = find.value.trim().toLowerCase(); let n = 0;
    for (const r of body.rows) { r.hidden = (seg !== "all" && r.dataset.on !== seg) || (w !== "" && !r.dataset.text.toLowerCase().includes(w)); if (!r.hidden) n++; }
    document.getElementById("p-none").hidden = n > 0; plist.querySelector(".num").textContent = n;
  };
  const pick = (k) => { seg = k; for (const b of bar.children) b.setAttribute("aria-pressed", b.dataset.seg === k); view(); };
  const order = () => { const up = sort.classList.contains("up"), at = (r) => r.querySelector("time").dateTime; body.append(...[...body.rows].sort((a, b) => (at(a) < at(b) ? 1 : -1) * (up ? -1 : 1))); };
  bar.addEventListener("click", (e) => { const b = e.target.closest("[data-seg]"); if (b) pick(b.dataset.seg); });
  bar.hidden = false; plist.querySelector(".find").hidden = false;
  find.addEventListener("input", view);
  sort.addEventListener("click", () => { sort.classList.toggle("up"); order(); });
  document.addEventListener("live:swap", () => { if (sort.classList.contains("up")) order(); pick(seg); });
  plist.addEventListener("beforetoggle", (e) => {
    const m = e.target;
    if (e.newState !== "open" || !m.matches(".menu")) return;
    const b = m.previousElementSibling.getBoundingClientRect();
    m.style.top = `${Math.min(b.bottom + 4, innerHeight - 200)}px`; m.style.left = `${Math.max(8, b.right - 190)}px`;
  }, true);
  addEventListener("scroll", () => plist.querySelector(".menu:popover-open")?.hidePopover(), { passive: true });
  pick([...body.rows].some((r) => r.dataset.on === "on") ? "on" : "all");
}

// Ашылмалы мәзірлер (телефондағы және аккаунт): сілтеме басылса не сыртынан түртілсе жабылады.
for (const box of document.querySelectorAll(".burger,.acct")) {
  addEventListener("click", (e) => { if (box.open && (e.target.closest("nav a,.acct-menu a") || !box.contains(e.target))) box.open = false; });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && box.open) { box.open = false; box.firstElementChild.focus(); } });
}

// Бет ауысқанда жоғарыда жүктелу сызығы: экран «қатып қалғандай» көрінбейді.
const bar = Object.assign(document.createElement("div"), { className: "loading" });
document.body.append(bar);
let stop; const go = () => { bar.classList.add("on"); clearTimeout(stop); stop = setTimeout(() => bar.classList.remove("on"), 12000); };
addEventListener("click", (e) => {
  const a = e.target.closest?.("a[href]");
  if (!a || e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || a.target || a.hasAttribute("download") || a.origin !== location.origin || /\/zip$|file=1|backup|\.dump/.test(a.href)) return;
  if (a.pathname + a.search !== location.pathname + location.search || !a.hash) go();
});
addEventListener("submit", (e) => { if (!e.defaultPrevented) { if (e.target.method === "post") warm.drop(); go(); } });
addEventListener("pageshow", (e) => { bar.classList.remove("on"); if (e.persisted) markMenu(); });

// Мәзір: басқан сәтте бөлім белгіленеді, көрші беттер бос уақытта алдын ала жүктеледі.
if (document.querySelector(".side")) {
  const links = [...document.querySelectorAll(".side nav:not(.sub) a:not([href='/admin']), .sub a")].filter((a) => { const t = new URLSearchParams(a.search).get("tab"); return !t || t === "visits" || t === "services"; }), here = warm.key(location.href);
  addEventListener("click", (e) => {
    const a = e.target.closest?.(".side nav a, .sub a");
    if (!a || e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || a.origin !== location.origin) return;
    for (const x of a.closest("nav").querySelectorAll("a")) x === a ? x.setAttribute("aria-current", "page") : x.removeAttribute("aria-current");
    // Бұл бет дәл қазір жүктеліп жатса, қайта сұрамай, соның келуін күтеміз.
    const p = warm.going.get(warm.key(a.href));
    if (p) { e.preventDefault(); Promise.race([p, new Promise((ok) => setTimeout(ok, 8000))]).catch(() => {}).then(() => { location.href = a.href; }); }
  });
  let running = false;
  const fill = async () => {
    if (running || document.hidden || navigator.connection?.saveData) return;
    running = true;
    const todo = links.map((a) => a.href).filter((h) => warm.key(h) !== here && !warm.fresh(h));
    const next = async () => { for (let h; (h = todo.shift()); ) await warm.get(h, true).catch(() => { todo.length = 0; }); };
    await Promise.all([next(), next()]);
    running = false;
  };
  const begin = async () => {
    // Көшірмеден ашылса, экрандағы дерек ескірмеуі үшін артынан үнсіз тексереміз.
    if (warm.age > 3000) {
      if (live.now) live.now();
      else try {
        const { r, text } = await warm.get(here), main = document.getElementById("main"), next = r.ok && new DOMParser().parseFromString(text, "text/html").getElementById("main");
        if (r.redirected) return void location.reload();
        if (next && next.innerHTML !== main.innerHTML && !main.contains(document.activeElement)) main.innerHTML = next.innerHTML;
      } catch { /* байланыс жоқ */ }
    }
    fill();
  };
  if (document.readyState === "complete") setTimeout(begin); else addEventListener("load", () => setTimeout(begin));
  for (const ev of ["visibilitychange", "touchstart"]) document.addEventListener(ev, () => setTimeout(fill, 300), { passive: true });
  live.sub(() => setTimeout(fill, 2500));
}

// Кіру формалары: құпиясөзді көрсету, ұзындығы, Caps Lock, телефон пішімі.
for (const input of document.querySelectorAll(".auth input[type=password],.stack input[type=password]")) {
  const wrap = document.createElement("span"), eye = document.createElement("button"), hint = input.parentElement.querySelector("small"), base = hint?.textContent, fresh = input.autocomplete === "new-password";
  wrap.className = "pw"; eye.type = "button"; eye.setAttribute("aria-label", "Показать пароль"); eye.setAttribute("aria-pressed", "false");
  eye.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s4-6.500 10-6.500S22 12 22 12s-4 6.500-10 6.500S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z"/><path class="off" d="M4 4l16 16"/></svg>';
  input.replaceWith(wrap); wrap.append(input, eye);
  eye.addEventListener("click", () => { const on = input.type === "password"; input.type = on ? "text" : "password"; eye.setAttribute("aria-pressed", on); input.focus(); });
  input.form.addEventListener("submit", () => { input.type = "password"; });
  const note = hint || wrap.insertAdjacentElement("afterend", document.createElement("small"));
  let caps = false;
  const say = () => { const n = 8 - input.value.length, left = n === 1 ? "символ" : n < 5 ? "символа" : "символов"; note.className = caps ? "caps" : fresh && input.value && n <= 0 ? "good" : ""; note.textContent = caps ? "Включён Caps Lock" : !fresh || !input.value ? base || "" : n > 0 ? `Ещё ${n} ${left}` : "Длина подходит"; };
  input.addEventListener("input", say);
  input.addEventListener("keyup", (e) => { const on = !!e.getModifierState?.("CapsLock"); if (on !== caps) { caps = on; say(); } });
  input.addEventListener("blur", () => { caps = false; say(); });
}
const tel = document.querySelector(".auth input[type=tel]");
// Теріп жатқанда тек +7 не 8-ден басталса пішімдейміз. Кодсыз 701… нөмірін адам өрістен шыққанда ғана толықтырамыз, әйтпесе қате нөмір шығады.
const phone = (done) => {
  let d = tel.value.replace(/\D/g, ""); const plus = tel.value.trim()[0] === "+";
  if (!plus && done && d.length === 10 && d[0] === "7") d = "7" + d;
  else if (!plus && d[0] === "8") d = "7" + d.slice(1);
  else if (!plus && !(done && d.length === 11 && d[0] === "7")) return;
  if (d[0] !== "7" || d.length > 11) return;
  tel.value = ["+7", d.slice(1, 4), d.slice(4, 7), d.slice(7, 9), d.slice(9, 11)].filter(Boolean).join(" ");
};
tel?.addEventListener("input", (e) => { if (tel.selectionStart === tel.value.length && e.inputType !== "deleteContentBackward") phone(false); });
tel?.addEventListener("change", () => phone(true));
if (matchMedia("(min-width:861px) and (hover:hover)").matches) [...document.querySelectorAll(".auth input:not([type=hidden],[type=checkbox])")].find((i) => !i.value)?.focus();

// GitHub күйі бөлек жүктеледі: GitHub баяу жауап берсе де, файлдар беті бірден ашылады.
for (const box of document.querySelectorAll("[data-gh]")) {
  const fail = (text) => { const p = Object.assign(document.createElement("p"), { className: "flash err", textContent: text }); box.replaceChildren(p); };
  fetch(box.dataset.gh).then(async (r) => { const j = await r.json(); if (j.error) fail(j.error); else box.innerHTML = j.html; }).catch(() => fail("Не удалось связаться с GitHub. Обновите страницу."));
}
{ const sel = document.querySelector(".gh-link select"); sel?.addEventListener("change", () => { sel.form.elements.branch.placeholder = sel.selectedOptions[0].dataset.branch; }); }
{
  const input = document.getElementById("f-find");
  if (input) { input.parentElement.hidden = false; document.addEventListener("live:swap", () => input.dispatchEvent(new Event("input"))); input.addEventListener("input", () => { const t = input.value.trim().toLowerCase(); for (const tr of document.querySelectorAll(".fs-list tbody tr")) tr.hidden = !tr.dataset.name.includes(t); }); }
}
