document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-copy]");
  if (!b) return;
  try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = "Көшірілді"; }
  catch { getSelection().selectAllChildren(b.previousElementSibling); b.textContent = "Ctrl+C басыңыз"; }
  setTimeout(() => (b.textContent = "Көшіру"), 2000);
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
      status.textContent = `Жүктелуде: ${done + errors.length + 1} / ${files.length}`;
      try {
        const body = await shrink(f);
        if (body.size > Number(form.dataset.max)) throw new Error("сурет тым үлкен");
        const r = await fetch(`${form.dataset.upload}?name=${encodeURIComponent(f.name)}`, { method: "POST", body, headers: { "Content-Type": "application/octet-stream" } });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || "жүктелмеді");
        done++;
      } catch (e) { errors.push(`${f.name}: ${e.message}`); }
    }
    input.value = "";
    status.textContent = `${done} сурет жүктелді. ${done ? "Енді Claude-қа «жаңа суреттерді сайтқа қос» деңіз. " : ""}${errors.join("; ")}`;
  });
}
