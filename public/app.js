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
const markMenu = () => { for (const a of document.querySelectorAll(".side nav:not(.sub) a")) if (!a.hash && (location.pathname === a.pathname || (a.pathname === "/dashboard" && location.pathname.startsWith("/projects")) || (a.pathname === "/admin" && location.pathname.startsWith("/admin/")))) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); };
markMenu();
// Қысқа хабарлама: көшірілді, сақталды, қайтарылды.
const toast = (text) => {
  const box = document.querySelector(".toasts") ?? document.body.appendChild(Object.assign(document.createElement("div"), { className: "toasts", role: "status" }));
  const p = Object.assign(document.createElement("p"), { textContent: text });
  box.replaceChildren(p);
  setTimeout(() => { p.classList.add("gone"); setTimeout(() => p.remove(), 300); }, 2600 + text.length * 35);
};
{
  // Сервердің «сәтті» хабары да осылай шығады. Қате хабары бетте қала береді.
  const ok = document.querySelector("main > .flash.ok");
  if (ok && !ok.querySelector("a")) { toast(ok.textContent); ok.remove(); }
  if (/[?&]ok=/.test(location.search)) { const q = new URLSearchParams(location.search); q.delete("ok"); history.replaceState(history.state, "", location.pathname + (q.size ? `?${q}` : "") + location.hash); }
}
for (const cur of document.querySelectorAll(".sub [aria-current],.chips [aria-current],.flt [aria-current]")) { const n = cur.closest(".sub,.chips,.flt"); n.scrollLeft = cur.offsetLeft - n.offsetLeft - 60; }
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-copy]");
  if (!b) return;
  if ("quiet" in b.dataset) { try { await navigator.clipboard.writeText(b.dataset.copy); b.classList.add("done"); toast("Ссылка скопирована"); setTimeout(() => b.classList.remove("done"), 1500); } catch { getSelection().selectAllChildren(b.previousElementSibling); } return; }
  const label = b.dataset.label ??= b.textContent;
  try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = "Скопировано"; toast("Скопировано"); }
  catch { if (b.previousElementSibling?.matches("code")) { getSelection().selectAllChildren(b.previousElementSibling); b.textContent = "Нажмите Ctrl+C"; } else getSelection().selectAllChildren(b); }
  setTimeout(() => (b.textContent = label), 2000);
});
document.addEventListener("submit", (e) => {
  const q = e.target.dataset.confirm;
  if (q && !confirm(q)) e.preventDefault();
});

// Сервис қосу формасы: түріне қатысы жоқ өрістер жасырылады. Бет өзі жаңарғанда форма ауысады, сондықтан қайта қарап шығамыз.
const syncService = () => { for (const f of document.querySelectorAll("[data-service]")) for (const d of f.querySelectorAll("[data-for]")) { d.hidden = !d.dataset.for.split(" ").includes(f.elements.type.value); for (const i of d.querySelectorAll("input")) i.required = !d.hidden && i.dataset.free !== f.elements.type.value; } };
document.addEventListener("change", (e) => { if (e.target.closest?.("[data-service]")) syncService(); });
document.addEventListener("live:swap", syncService);
syncService();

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

// Беттің ішіндегі сілтеме (#access) адреске белгі қалдырмайды: әйтпесе телефонда бетті жаңартқанда браузер сол белгіге
// қайта секіреді. Басты бет жаңартылса, әрқашан төбесінен ашылады: браузер ескі орнын не белгіні өзі қайтарса да, жоғары
// шығарамыз (адам саусағын тигізгенше). Белгі тек сайт ішіндегі сілтемені басып келгенде ғана істейді.
{
  const root = document.documentElement, home = location.pathname === "/", nav = performance.getEntriesByType("navigation")[0]?.type;
  const marked = () => location.hash.length > 1 && location.hash !== "#new";
  const clean = () => { if (marked()) history.replaceState(history.state, "", location.pathname + location.search); };
  const box = (f) => { try { return f(sessionStorage); } catch { return null; } };
  let timer;
  const later = () => { clearTimeout(timer); timer = setTimeout(() => { clean(); root.classList.remove("soft"); }, 1200); };
  const jump = box((s) => { const j = s.getItem("jump"); s.removeItem("jump"); return j; }) === location.hash;
  if (home ? nav !== "back_forward" && !(marked() && jump) : marked() && nav === "reload") {
    history.scrollRestoration = "manual"; clean();
    let free = false;
    const up = () => { if (!free && scrollY > 0) scrollTo({ top: 0, behavior: "instant" }); };
    const end = () => { free = true; removeEventListener("scroll", up); };
    for (const t of ["touchstart", "pointerdown", "wheel", "keydown"]) addEventListener(t, end, { once: true, passive: true, capture: true });
    addEventListener("scroll", up, { passive: true }); up();
    addEventListener("load", () => { up(); setTimeout(up, 60); setTimeout(up, 400); setTimeout(end, 1200); }, { once: true });
  } else if (marked()) addEventListener("load", later, { once: true });
  if (home) history.scrollRestoration = "manual";
  addEventListener("click", (e) => {
    const a = e.target.closest?.("a[href]");
    if (!a || e.button || e.ctrlKey || e.metaKey || e.shiftKey || a.origin !== location.origin) return;
    const here = a.pathname + a.search === location.pathname + location.search;
    // Басқа бетке кетерде орнын сақтаймыз: «Артқа» басса, сол жеріне қайтады.
    if (!here || !a.hash) { history.scrollRestoration = "auto"; if (a.hash) box((s) => s.setItem("jump", a.hash)); return; }
    if (a.hash === "#new") return;
    root.classList.add("soft"); later();
    const to = document.getElementById(a.hash.slice(1));
    if (to && !a.classList.contains("skip")) { e.preventDefault(); to.scrollIntoView(); }
  }, true);
  addEventListener("hashchange", later);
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
  const again = () => { warm.drop(); if (here() === location.pathname + location.search) location.reload(); else location.replace(here()); };
  let at = document.documentElement.dataset.t ?? 0;
  let es, timer, busy = false, dirty = false, last = 0, hold = 0, closing = false;
  const tag = (id, text) => {
    for (const el of document.querySelectorAll(`[data-st="${CSS.escape(id)}"]`)) el.replaceChildren(Object.assign(document.createElement("span"), { className: "tag go run", textContent: text }));
    // Мәтін ауысты, енді келесі жаңартуда сервердің күйі міндетті түрде қайта қойылуы керек.
    for (const el of parts()) if (el.querySelector(`[data-st="${CSS.escape(id)}"]`)) seen.delete(el.dataset.part);
  };
  const swap = (el, html) => {
    const open = new Set([...el.querySelectorAll("details[open][data-key]")].map((d) => d.dataset.key)), old = new Set([...el.querySelectorAll("tr[data-key],.cards>[data-key]")].map((t) => t.dataset.key));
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
        const on = document.activeElement;
        if (el.querySelector(":popover-open") || (el.contains(on) && typing() && !(on.name === "code" && !on.value))) { dirty = true; continue; }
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
  document.addEventListener("visibilitychange", () => { if (document.hidden) stop(); else { connect(); if (waits()) plan(0); } });
  // Claude қосу беті: адам Claude-тан қайтқанда күйі бірден көрінуі керек, сондықтан хабар күтпей, өзі де сұрайды.
  const waits = () => mark?.dataset.live.startsWith("on") === false && location.pathname === "/connect";
  if (waits()) setInterval(() => { if (!document.hidden) plan(0); }, 3000);
  addEventListener("pagehide", () => { closing = true; stop(); });
  addEventListener("pageshow", (e) => { if (e.persisted) { closing = false; connect(); } });
  api.now = () => plan(0);
  if (!document.hidden) connect();
  setInterval(() => { if (document.hidden) return; if (!es) connect(); if (document.querySelector("[data-poll]") && Date.now() - last > 20_000) { warm.forget(); plan(); } if (!api.on || document.querySelector('[data-part="out"]')) plan(); }, 7000);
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
  const take = document.getElementById("log-copy");
  take.hidden = false;
  take.addEventListener("click", async () => {
    const rows = [...list.querySelectorAll("[data-id]")].filter((li) => !li.hidden);
    try { await navigator.clipboard.writeText(rows.map((li) => `${li.dataset.day} ${[...li.children].map((x) => x.textContent).join(" ")}`).join("\n")); toast(rows.length ? `Скопировано записей: ${rows.length}` : "Записей нет"); } catch { toast("Браузер не дал скопировать"); }
  });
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


// Бірінші экрандағы батырмадан серверге баратын сым. Екі ұшы да нақты орнынан өлшенеді, сондықтан кез келген экранда дәл тиеді.
const wire = document.getElementById("wire");
if (wire) {
  const box = wire.parentElement, from = box.querySelector(".cta .with-c"), pic = box.querySelector(".server svg"), dots = [...wire.querySelectorAll("g")];
  const draw = () => {
    const o = box.getBoundingClientRect(), b = from.getBoundingClientRect(), s = pic.getBoundingClientRect(), k = s.width / 1470;
    // Төртінші блоктың сол жақ қыры, суреттің өз өлшемімен.
    const x = b.right - o.left, y = b.top + b.height / 2 - o.top, X = s.left - o.left + (452 - 236) * k, Y = s.top - o.top + (1052 - 236) * k, w = X - x;
    // Телефонда сервер батырманың астында: сым төмен түсіп, жоғарғы блоктың оң қырына кіреді.
    const down = s.width > 0 && s.top > b.bottom, on = down || (s.width > 0 && w > 50);
    wire.classList.toggle("on", on); wire.classList.toggle("down", down);
    if (!on) return;
    let d = `M${x} ${y}C${x + w * 0.66} ${y} ${x + w * 0.7} ${Y} ${X} ${Y}`, a = x, z = X;
    if (down) {
      const e = s.left - o.left + (1480 - 236) * k, h = s.top - o.top + (612 - 236) * k, t = b.bottom - o.top;
      a = Math.min(x - 16, e + 37); z = e;
      d = `M${a} ${t}V${h - 34}C${a} ${h - 8} ${a - 10} ${h} ${e} ${h}`;
    }
    for (const p of wire.querySelectorAll("path")) p.setAttribute("d", d);
    const g = wire.querySelector("linearGradient"); const [y1, y2] = down ? [b.bottom - o.top, s.top - o.top + (612 - 236) * k] : [0, 0]; g.setAttribute("x1", down ? 0 : a); g.setAttribute("x2", down ? 0 : z); g.setAttribute("y1", y1); g.setAttribute("y2", y2);
    const line = wire.querySelector(".w-line"), len = line.getTotalLength();
    dots.forEach((c, n) => { const at = line.getPointAtLength(len * (down ? [0.14, 0.14, 0.42, 0.72, 0.72] : [0.1, 0.25, 0.42, 0.63, 0.84])[n]); c.setAttribute("transform", `translate(${at.x} ${at.y})`); });
  };
  draw();
  const eye = new ResizeObserver(draw); eye.observe(box); eye.observe(from); eye.observe(pic);
  document.fonts?.ready.then(draw); addEventListener("load", draw, { once: true });
}

// Басты беттегі үш қадам: алғаш көрінгенде бірінен соң бірі шығады (бір секундтай), содан кейін қозғалмайды.
const stage = document.getElementById("stage");
if (stage && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
  const eye = new IntersectionObserver((all) => { for (const e of all) if (e.isIntersecting) { eye.unobserve(e.target); e.target.classList.add("in-view"); } }, { threshold: 0 });
  stage.classList.add("arrive"); for (const li of stage.querySelectorAll("ol>li")) eye.observe(li);
}

// Идея таңдап, Claude-та тіркеліп қайтқан адам: бұл бет енді кірген күйде ашылуы керек.
if (document.querySelector(".picked") && !document.querySelector("[data-live]")) document.addEventListener("visibilitychange", () => { if (!document.hidden) fetch("/live").then((r) => { if (r.ok) location.reload(); }).catch(() => {}); });

// Жобалар тізімі: қойынды, іздеу, реті, «⋯» мәзірі.
const plist = document.getElementById("projects");
if (plist) {
  const body = plist.querySelector(".cards"), bar = plist.querySelector(".seg"), find = document.getElementById("p-find"), sort = document.getElementById("p-sort");
  let seg = "all";
  const view = () => {
    const w = find.value.trim().toLowerCase(); let n = 0;
    for (const r of body.children) { r.hidden = (seg !== "all" && r.dataset.on !== seg) || (w !== "" && !r.dataset.text.toLowerCase().includes(w)); if (!r.hidden) n++; }
    document.getElementById("p-none").hidden = n > 0;
  };
  const pick = (k) => { seg = k; for (const b of bar.children) b.setAttribute("aria-pressed", b.dataset.seg === k); view(); };
  const order = () => { const up = sort.classList.contains("up"), at = (r) => r.querySelector("time").dateTime; body.append(...[...body.children].sort((a, b) => (at(a) < at(b) ? 1 : -1) * (up ? -1 : 1))); };
  bar.addEventListener("click", (e) => { const b = e.target.closest("[data-seg]"); if (b) pick(b.dataset.seg); });
  bar.hidden = false; plist.querySelector(".find").hidden = false; sort.hidden = body.children.length < 2;
  find.addEventListener("input", view);
  sort.addEventListener("click", () => { sort.firstChild.textContent = sort.classList.toggle("up") ? "Сначала старые " : "Сначала новые "; order(); });
  document.addEventListener("live:swap", () => { if (sort.classList.contains("up")) order(); pick(seg); });
  plist.addEventListener("beforetoggle", (e) => {
    const m = e.target;
    if (e.newState !== "open" || !m.matches(".menu")) return;
    const b = m.previousElementSibling.getBoundingClientRect();
    m.style.top = `${Math.min(b.bottom + 4, innerHeight - 250)}px`; m.style.left = `${Math.max(8, b.right - 190)}px`;
  }, true);
  addEventListener("scroll", () => plist.querySelector(".menu:popover-open")?.hidePopover(), { passive: true });
  pick([...body.children].some((r) => r.dataset.on === "on") ? "on" : "all");
}

// Телефонда құжаттаманың мазмұны жиналып тұрады, мәтін бірден көрінеді.
if (innerWidth < 961) for (const d of document.querySelectorAll(".docs-nav details")) d.open = false;
// Ашылмалы мәзірлер (телефондағы және аккаунт): сілтеме басылса не сыртынан түртілсе жабылады.
for (const box of document.querySelectorAll(".burger,.acct,.drop")) {
  addEventListener("click", (e) => { if (box.open && (e.target.closest(".burger nav a,.acct-menu a,.drop-in a") || !box.contains(e.target))) box.open = false; });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && box.open) { box.open = false; box.firstElementChild.focus(); } });
}

// Бет ауысқанда жоғарыда жүктелу сызығы: экран «қатып қалғандай» көрінбейді.
const bar = Object.assign(document.createElement("div"), { className: "loading" });
document.body.append(bar);
let stop; const work = document.querySelector("main.work"), rest = () => { bar.classList.remove("on"); clearTimeout(slow); work?.classList.remove("wait"); };
let slow; const go = () => { bar.classList.add("on"); clearTimeout(stop); stop = setTimeout(rest, 12000); };
// Кабинет бөлімі 200 мс ішінде ашылмаса, ескі бет орнына келесі беттің қаңқасы көрінеді.
const bones = () => {
  if (!work) return;
  clearTimeout(slow);
  slow = setTimeout(() => {
    if (!work.querySelector(":scope > .bones")) { const b = document.createElement("div"); b.className = "bones"; b.setAttribute("aria-hidden", "true"); b.append(...Array.from({ length: 4 }, () => document.createElement("i"))); work.append(b); }
    work.classList.add("wait");
  }, 200);
};
addEventListener("click", (e) => {
  const a = e.target.closest?.("a[href]");
  if (!a || e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || a.target || a.hasAttribute("download") || a.origin !== location.origin || /\/zip$|file=1|backup|\.dump/.test(a.href)) return;
  if (a.pathname + a.search !== location.pathname + location.search || !a.hash) { go(); if (a.closest(".side nav, .sub, .cards")) bones(); }
});
addEventListener("submit", (e) => { if (!e.defaultPrevented) { if (e.target.method === "post") warm.drop(); go(); } });
// Шығу: батырма бірден жауап береді. Кейін «Артқа» басылса, браузер жадындағы ескі кабинет көрсетілмейді.
if (work) {
  const mark = (x) => { try { return x === undefined ? localStorage.out : x ? (localStorage.out = x) : localStorage.removeItem("out"); } catch { return undefined; } };
  addEventListener("submit", (e) => {
    if (e.defaultPrevented || !e.target.matches('form[action="/logout"]')) return;
    mark(String(Date.now()));
    const b = e.target.querySelector("button"); b.lastChild.textContent = "Выходим…"; setTimeout(() => (b.disabled = true));
  });
  // Шыққан белгісі бар болса, серверден жауап келгенше бет жасырын тұрады.
  const check = async () => {
    if (!mark()) return;
    document.body.hidden = true;
    const r = await fetch("/live", { cache: "no-store" }).catch(() => null);
    if (r?.status === 401) return location.replace("/login");
    if (r?.ok) mark("");
    document.body.hidden = false;
  };
  addEventListener("pageshow", (e) => { if (e.persisted) check(); });
  if (performance.getEntriesByType("navigation")[0]?.type === "back_forward") check(); else mark("");
  // Басқа қойындыда шықса, бұл қойынды да жабылады (сервер сессияны өшіріп үлгерсін).
  addEventListener("storage", (e) => { if (e.key === "out" && e.newValue) setTimeout(check, 1500); });
}
addEventListener("pageshow", (e) => { rest(); if (e.persisted) markMenu(); });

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
  const wrap = document.createElement("span"), eye = document.createElement("button"), hint = input.parentElement.querySelector("small:not(.fe)"), base = hint?.textContent, fresh = input.autocomplete === "new-password";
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
// Қате әр өрістің астында шығады. JS жоқ болса, браузердің өз тексеруі мен сервердікі істейді.
for (const f of document.querySelectorAll(".auth form")) {
  f.noValidate = true;
  const say = (i, text) => {
    const at = i.closest("label"); let e = at.querySelector(".fe");
    if (!text) { e?.remove(); i.removeAttribute("aria-invalid"); return; }
    if (!e) { e = Object.assign(document.createElement("small"), { className: "fe", id: `e-${i.name}` }); at.append(e); }
    e.textContent = text; i.setAttribute("aria-invalid", "true"); i.setAttribute("aria-describedby", e.id);
  };
  const why = (i) => {
    const s = i.validity;
    if (i.type === "checkbox") return s.valid ? "" : "Без согласия аккаунт создать нельзя";
    if (s.valueMissing || !i.value.trim()) return { name: "Укажите имя", phone: "Укажите телефон", email: "Укажите email", password: "Введите пароль" }[i.name] ?? "Заполните поле";
    if (i.name === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(i.value.trim())) return "Проверьте email: в адресе ошибка";
    if (i.dataset.masks) { const t = telError(i); if (t) return t; }
    if (i.autocomplete === "new-password" && i.value.length < 8) return "Пароль должен быть не короче 8 символов";
    return s.valid ? "" : i.validationMessage;
  };
  const all = [...f.elements].filter((i) => i.matches("input:not([type=hidden])"));
  f.addEventListener("submit", (e) => { const bad = all.filter((i) => { const t = why(i); say(i, t); return t; }); if (bad.length) { e.preventDefault(); bad[0].focus(); } });
  for (const i of all) i.addEventListener("input", () => { if (i.getAttribute("aria-invalid")) say(i, i.type === "checkbox" ? why(i) : ""); });
}
// Нөмір өрісі: ел коды IP бойынша қойылады, теріп жатқанда пішімделеді. Меңзер орнынан секірмейді, қойылған (paste) нөмір де түзеледі.
for (const tel of document.querySelectorAll("input[data-tel]")) {
  const masks = JSON.parse(tel.dataset.masks), dial = tel.dataset.tel, digits = (v) => v.replace(/\D/g, "");
  const norm = (v, whole) => {
    const plus = v.trim()[0] === "+"; let d = digits(v);
    if (!plus && d.startsWith("00")) return d.slice(2);
    if (plus || !d) {
      // +7-ден кейін адам ескі әдетпен 8 не қайтадан 7 тереді.
      if (/^78[79]/.test(d)) d = "7" + d.slice(2);
      if (/^77(70|74|72|73|79)/.test(d)) d = "7" + d.slice(2);
      return /^8[79]\d{9}$/.test(d) ? "7" + d.slice(1) : d;
    }
    if (/^8[79]\d{9}$/.test(d)) return "7" + d.slice(1);
    if (dial === "7") return d[0] === "8" || (whole && d.length === 11 && d[0] === "7") ? "7" + d.slice(1) : d.length > 10 && masks.some(([c]) => d.startsWith(c)) ? d : "7" + d;
    return d.startsWith(dial) || d.length > 10 ? d : dial + d;
  };
  const show = (d) => {
    const m = masks.find(([c]) => d.startsWith(c));
    // Артық цифр үнсіз жоғалмайды: жіберер алдында нөмірін қайта қарауды сұраймыз.
    tel.dataset.over = m && d.length > m[0].length + m[1].replace(/ /g, "").length ? "1" : "";
    if (!m) return d ? `+${d.slice(0, 15)}` : "";
    let i = m[0].length, out = `+${m[0]}`, gap = " ";
    for (const c of m[1]) { if (i >= d.length) break; if (c === " ") gap = " "; else { out += gap + d[i++]; gap = ""; } }
    return out;
  };
  const put = (whole) => {
    const v = tel.value, end = tel.selectionStart ?? v.length, after = digits(v.slice(end)).length, next = show(norm(v, whole));
    if (next === v) return;
    tel.value = next;
    // Меңзердің оң жағындағы цифр саны өзгермейді.
    let p = next.length; for (let n = after; n > 0 && p > 0; p--) if (/\d/.test(next[p - 1])) n--;
    if (document.activeElement === tel) tel.setSelectionRange(p, p);
  };
  tel.addEventListener("input", (e) => {
    // «+» енді ғана терілді не бәрі өшірілді: адам басқа елдің кодын жазбақ.
    if (/^\s*\+?\s*$/.test(tel.value)) return;
    put(!/^(insertText|delete)/.test(e.inputType ?? ""));
  });
  tel.addEventListener("focus", () => { if (!tel.value) { tel.value = `+${dial} `; setTimeout(() => { if (document.activeElement === tel) tel.setSelectionRange(tel.value.length, tel.value.length); }); } });
  tel.addEventListener("blur", () => { if (digits(tel.value) === dial || !digits(tel.value)) tel.value = ""; else { const over = tel.dataset.over; put(true); tel.dataset.over = over || tel.dataset.over; } });
  if (tel.value) put(true);
}
/** Нөмірде не кем екенін айтады; дұрыс болса, бос жол. */
const telError = (i) => {
  if (i.dataset.over) { i.dataset.over = ""; return "Проверьте номер: набрана лишняя цифра"; }
  const d = i.value.replace(/\D/g, ""), m = JSON.parse(i.dataset.masks).find(([c]) => d.startsWith(c)); if (!m) return d.length >= 10 && d.length <= 15 ? "" : "Укажите номер вместе с кодом страны";
  const n = m[0].length + m[1].replace(/ /g, "").length - d.length;
  return n > 0 ? `В номере не хватает ${n === 1 ? "одной цифры" : `цифр: ${n}`}` : n < 0 ? "В номере лишние цифры" : m[0] === "7" && !/^7[3-79]/.test(d) ? "Проверьте номер: такого кода нет" : "";
};
// Растау коды: 6 цифр терілсе не қойылса, өзі жіберіледі. Қайта жіберуге дейінгі уақыт саналады.
const codeForm = () => {
  const f = document.querySelector("[data-code]");
  if (f && !f.dataset.on) { f.dataset.on = "1"; const i = f.elements.code; i.addEventListener("input", () => { const d = i.value.replace(/\D/g, "").slice(0, 6); if (i.value !== d) i.value = d; if (d.length === 6 && !f.dataset.sent) { f.dataset.sent = "1"; f.requestSubmit(); } }); if (matchMedia("(hover:hover)").matches || !i.value) i.focus({ preventScroll: true }); }
  for (const b of document.querySelectorAll("[data-wait]:not([data-on])")) {
    b.dataset.on = "1"; const text = b.textContent, until = Date.now() + Number(b.dataset.wait) * 1000;
    const tick = () => { const n = Math.ceil((until - Date.now()) / 1000); b.disabled = n > 0; b.textContent = n > 0 ? `${b.dataset.text} ${n} с` : text; if (n > 0 && b.isConnected) setTimeout(tick, 500); };
    tick();
  }
};
codeForm(); document.addEventListener("live:swap", codeForm);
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

// «Промпты» беті: іздеу және сала бойынша сүзу. Шапкадан белгілі бір салаға келсе, сол сала ғана көрінеді.
{
  const bar = document.getElementById("prompts");
  if (bar) {
    const find = document.getElementById("pr-find"), chips = [...bar.querySelectorAll("[data-sphere]")], groups = [...document.querySelectorAll(".pr-group")], none = document.getElementById("pr-none");
    let sphere = "";
    const draw = () => {
      const words = find.value.trim().toLowerCase().split(/\s+/).filter(Boolean); let any = false;
      for (const g of groups) {
        let on = false;
        for (const li of g.querySelectorAll("li")) { li.hidden = !((!sphere || g.id === sphere) && words.every((w) => li.dataset.text.includes(w))); on ||= !li.hidden; }
        g.hidden = !on; any ||= on;
      }
      none.hidden = any;
      for (const c of chips) c.setAttribute("aria-pressed", String(c.dataset.sphere === sphere));
    };
    const fromHash = () => { const id = location.hash.slice(1); sphere = groups.some((g) => g.id === id) ? id : ""; if (sphere) { find.value = ""; } draw(); };
    for (const c of chips) c.addEventListener("click", () => { sphere = c.dataset.sphere; history.replaceState(null, "", sphere ? "#" + sphere : location.pathname); draw(); });
    find.addEventListener("input", () => { if (find.value.trim()) sphere = ""; draw(); });
    addEventListener("hashchange", () => { fromHash(); scrollTo(0, 0); });
    // Осы бетте тұрып мәзірден сала таңдаса, бет қайта ашылмайды: тек сүзгі ауысады.
    addEventListener("click", (e) => { const a = e.target.closest?.("a[href]"); if (!a || a.pathname !== location.pathname || e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); e.stopPropagation(); for (const d of document.querySelectorAll(".drop,.burger")) d.open = false; history.replaceState(null, "", a.pathname + a.hash); fromHash(); scrollTo(0, 0); }, true);
    bar.hidden = false; fromHash();
    // Браузер алдымен белгіге секіріп кетеді, ал сүзілген бетте тақырып жоғарыдан көрінуі керек.
    if (sphere) requestAnimationFrame(() => scrollTo(0, 0));
  }
}

/* Дайын үлгінің формасы: сурет браузерде кішірейіп, формамен бірге кетеді */
document.addEventListener("click", (e) => { if (e.target.closest("[data-went]")) fetch("/connect/went", { method: "POST", keepalive: true }).catch(() => {}); });
{
  const f = document.querySelector("form[data-tpl]");
  if (f) {
    const btn = f.querySelector("button.big"), add = document.getElementById("add-item"), hiddenRow = () => f.querySelector(".items > li[hidden]");
    let work = Promise.resolve();
    if (add) { add.hidden = !hiddenRow(); add.addEventListener("click", () => { const li = hiddenRow(); li.hidden = false; li.querySelector("input[name^=n]").focus(); add.hidden = !hiddenRow(); }); }
    const put = (box, v, src) => { const img = box.querySelector("img"); box.querySelector("input[type=hidden]").value = v; img.hidden = !v; if (v) img.src = src; box.querySelector("span").hidden = !!v; box.querySelector(".link").hidden = !v; };
    const shrink = async (file, max) => {
      const b = await createImageBitmap(file, { imageOrientation: "from-image" }), k = Math.min(1, max / Math.max(b.width, b.height)), c = document.createElement("canvas");
      c.width = Math.round(b.width * k); c.height = Math.round(b.height * k);
      const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(b, 0, 0, c.width, c.height);
      return c.toDataURL("image/jpeg", 0.8);
    };
    f.addEventListener("change", (e) => {
      const box = e.target.type === "file" && e.target.closest(".foto"), file = box && e.target.files[0]; if (!file) return;
      e.target.value = "";
      work = work.then(async () => { try { const d = await shrink(file, +box.dataset.pic); put(box, d, d); } catch { toast(f.dataset.bad); } });
    });
    f.addEventListener("click", (e) => { const b = e.target.closest(".foto .link"); if (b) put(b.closest(".foto"), "", ""); });
    f.addEventListener("submit", async (e) => { if (f.dataset.sent) return e.preventDefault(); e.preventDefault(); f.dataset.sent = "1"; btn.textContent = f.dataset.busy; await work; f.submit(); });
    addEventListener("pageshow", (e) => { if (e.persisted) location.reload(); });
  }
}

// WhatsApp чаты: жіберу, файл, жауап беру, оқылды белгісі. JavaScript істемесе, форма кәдімгідей жіберіледі.
(() => {
  const chat = document.querySelector("[data-chat]");
  if (!chat) return;
  const f = chat.querySelector("[data-chat-form]"), box = chat.querySelector(".wa-scroll"), area = f.elements.text, pick = f.querySelector("[type=file]"), btn = f.querySelector(".btn"), err = f.querySelector(".fe"), qt = f.querySelector(".qt"), at = f.querySelector(".at");
  const free = chat.querySelector(".wa-free"), tpl = chat.querySelector(".wa-tpl"), phone = chat.dataset.chat, touch = matchMedia("(pointer:coarse)").matches;
  let file = null, low = true, busy = false;
  const down = () => { box.scrollTop = box.scrollHeight; };
  const grow = () => { area.style.height = "auto"; area.style.height = `${Math.min(area.scrollHeight + 2, 168)}px`; };
  const say = (t) => { err.textContent = t; err.hidden = !t; };
  const post = async (url, body, type) => {
    const r = await fetch(url, { method: "POST", body, headers: { Accept: "application/json", ...(type && { "Content-Type": type }) } }).catch(() => null);
    if (r?.ok) return "";
    return (await r?.json().catch(() => null))?.error ?? (r?.status === 429 ? "Слишком много сообщений подряд. Подождите минуту." : r ? "Не отправилось. Обновите страницу и попробуйте ещё раз." : "Нет связи с сервером. Проверьте интернет.");
  };
  const quote = (id, text) => { f.elements.quote.value = id; qt.firstElementChild.textContent = text; qt.hidden = !id; };
  const attach = (x) => {
    if (x && x.size > Number(pick.dataset.max)) { say("Файл больше 16 МБ"); x = null; }
    else if (x) say("");
    file = x; pick.value = ""; at.hidden = !x; at.firstElementChild.textContent = x ? `${x.name}, ${(x.size / 1048576).toFixed(1).replace(".", ",")} МБ` : "";
  };
  // Хабарды адам шынымен көріп отырғанда ғана оқылды дейміз.
  const read = () => { if (!document.hidden && box.querySelector("[data-unread]")) void post("/admin/wa/read", new URLSearchParams({ phone })); };
  const sync = () => { const on = !!chat.querySelector("[data-free]")?.dataset.free; free.hidden = !on; tpl.hidden = on; };
  box.addEventListener("scroll", () => { low = box.scrollHeight - box.scrollTop - box.clientHeight < 80; });
  // Фото жүктеліп биіктігі өзгерсе де, соңғы хабар көрініп тұрады.
  box.addEventListener("load", () => { if (low) down(); }, true);
  document.addEventListener("live:swap", () => { sync(); if (low) down(); read(); });
  document.addEventListener("visibilitychange", read);
  area.addEventListener("input", grow);
  area.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing && !touch) { e.preventDefault(); f.requestSubmit(); } });
  area.addEventListener("paste", (e) => { const x = [...(e.clipboardData?.files ?? [])][0]; if (x) { e.preventDefault(); attach(x); } });
  pick.addEventListener("change", () => attach(pick.files[0] ?? null));
  chat.addEventListener("dragover", (e) => { if (!free.hidden) e.preventDefault(); });
  chat.addEventListener("drop", (e) => { if (free.hidden || !e.dataTransfer.files[0]) return; e.preventDefault(); attach(e.dataTransfer.files[0]); });
  chat.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.quick) { area.value = area.value.trim() ? `${area.value.trimEnd()}\n${b.dataset.quick}` : b.dataset.quick; grow(); area.focus(); }
    else if (b.dataset.reply) { quote(b.dataset.reply, b.dataset.text); area.focus(); }
    else if ("unquote" in b.dataset) quote("", ""); else if ("unfile" in b.dataset) attach(null);
  });
  f.addEventListener("submit", async (e) => {
    e.preventDefault(); e.stopPropagation();
    const text = area.value.trim();
    if (busy || (!text && !file)) return;
    busy = btn.disabled = true; say(""); btn.textContent = "Отправляем…";
    const bad = file ? await post(`/admin/wa/chat/file?${new URLSearchParams({ phone, name: file.name, caption: text })}`, file, "application/octet-stream") : await post("/admin/wa/chat", new URLSearchParams({ phone, text, quote: f.elements.quote.value }));
    busy = btn.disabled = false; btn.textContent = "Отправить"; low = true;
    if (bad) say(bad); else { area.value = ""; attach(null); quote("", ""); grow(); }
    warm.drop(); live.now(); if (!touch) area.focus();
  });
  sync(); down(); read(); if (!touch && !free.hidden) area.focus({ preventScroll: true });
})();
