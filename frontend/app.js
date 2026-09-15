/* City Watch AI — фронтенд (vanilla JS, без сборки). */
"use strict";

const PRIORITY_RU = {
  high: "ВЫСОКИЙ",
  medium: "СРЕДНИЙ",
  low: "НИЗКИЙ",
  none: "НЕ ТРЕБУЕТСЯ",
};
const TYPE_RU = {
  pothole: "Яма / выбоина",
  crack: "Трещина",
  erosion: "Эрозия / износ",
  other: "Другой дефект",
};
const SEV_RU = { low: "низкая", medium: "средняя", high: "высокая" };
const CLASS_RU = {
  likely_dump: { icon: "⚠️", t: "Вероятная свалка" },
  normal_object: { icon: "✅", t: "Нормальный объект" },
  uncertain: { icon: "❓", t: "Неопределённо" },
};
const SCALE_RU = {
  scattered: "разбросан",
  small_pile: "небольшая куча",
  medium_pile: "средняя куча",
  large_pile: "большая свалка",
  none: "—",
};
const WASTE_RU = {
  plastic: "пластик",
  mixed: "смешанные",
  construction: "строительные",
  organic: "органика",
  none: "—",
};

/* ---------- вкладки ---------- */
document.querySelectorAll(".tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById("tab-" + btn.dataset.tab).classList.add("active");
  });
});

/* ---------- фото (до 3) ---------- */
function makePhotoManager(inputId, thumbsId, zoneId, demoRow) {
  const input = document.getElementById(inputId);
  const thumbs = document.getElementById(thumbsId);
  const photos = []; // {file}

  function render() {
    thumbs.innerHTML = "";
    photos.forEach((p, i) => {
      const div = document.createElement("div");
      div.className = "thumb";
      const img = document.createElement("img");
      img.src = URL.createObjectURL(p.file);
      const rm = document.createElement("button");
      rm.textContent = "✕";
      rm.onclick = (e) => {
        e.preventDefault();
        photos.splice(i, 1);
        render();
      };
      div.append(img, rm);
      thumbs.append(div);
    });
  }

  function addFiles(fileList) {
    for (const f of fileList) {
      if (photos.length >= 3) break;
      if (!f.type.startsWith("image/")) continue;
      photos.push({ file: f });
    }
    render();
  }

  input.addEventListener("change", () => {
    addFiles(input.files);
    input.value = "";
  });

  // демо-фото: подгружаем с сервера как File
  if (demoRow) {
    demoRow.querySelectorAll(".chip").forEach((chip) => {
      chip.addEventListener("click", async () => {
        const res = await fetch(chip.dataset.demo);
        if (!res.ok) return;
        const blob = await res.blob();
        addFiles([new File([blob], chip.dataset.demo.split("/").pop(), { type: blob.type })]);
      });
    });
  }

  return {
    files: () => photos.map((p) => p.file),
    clear: () => {
      photos.length = 0;
      render();
    },
  };
}

const roadPhotos = makePhotoManager("road-files", "road-thumbs", "road-file-zone", document.querySelector("#tab-road .demo-row"));
const wastePhotos = makePhotoManager("waste-files", "waste-thumbs", "waste-file-zone", document.querySelector("#tab-waste .demo-row"));

/* ---------- рендер результатов ---------- */
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function confBlock(conf, quality) {
  const wrap = el("div", "block");
  wrap.append(el("h3", null, "Уверенность"));
  const row = el("div", "conf-row");
  const bar = el("div", "conf-bar");
  const fill = el("div", "conf-fill");
  fill.style.width = conf + "%";
  bar.append(fill);
  row.append(bar, el("span", "conf-num", conf + "%"));
  const q = el("div", "hint", "качество фото: " + { good: "хорошее", fair: "среднее", poor: "плохое" }[quality] || quality);
  wrap.append(row, q);
  return wrap;
}

function priorityBanner(priority, score) {
  const b = el("div", "priority-banner pb-" + priority);
  const left = el("div");
  left.append(el("div", "lbl", "Приоритет ремонта"));
  left.append(el("div", "val", PRIORITY_RU[priority] || priority));
  const right = el("div", "score-chip", "score: " + score);
  b.append(left, right);
  return b;
}

function factorsBlock(factors) {
  const wrap = el("div", "block");
  wrap.append(el("h3", null, "Факторы приоритета"));
  factors.forEach((f) => {
    const item = el("div", "factor-item");
    item.innerHTML = "• " + String(f).replace(/(\+\d+(\.\d+)?)/g, "<b>$1</b>");
    wrap.append(item);
  });
  return wrap;
}

function renderRoadResult(r) {
  const box = document.getElementById("road-result");
  box.innerHTML = "";

  const v = el("div", "verdict");
  const vtext = el("div");
  vtext.append(
    el("div", "t", r.has_defect ? "Дефекты обнаружены" : "Покрытие в норме"),
    el("div", "s", r.description || ""),
  );
  v.append(el("span", "icon", r.has_defect ? "🕳" : "✅"), vtext);
  box.append(v);

  if (r.priority === "none") {
    box.append(
      el("div", "desc", "По фото дефекты не обнаружены — ложного срабатывания нет. Покрытие в удовлетворительном состоянии."),
    );
  } else {
    const db = el("div", "block");
    db.append(el("h3", null, "Обнаруженные дефекты"));
    r.defects.forEach((d) => {
      const item = el("div", "defect-item");
      const left = el("div");
      left.append(el("span", null, TYPE_RU[d.type] || d.type));
      item.append(left, el("span", "badge " + d.type, (SEV_RU[d.severity] || d.severity) + " · " + (d.location || "")));
      db.append(item);
    });
    box.append(db);
  }

  if (r.note) box.append(el("div", "note", "⚠ " + r.note));
  box.append(confBlock(r.confidence, r.image_quality));
  box.append(priorityBanner(r.priority, r.priority_score));
  box.append(factorsBlock(r.factors));
  box.append(el("div", "meta-line", "модель: " + "gemma4:31b-cloud · " + r.latency_ms + " мс · фото: " + r.photos.length));
}

function renderWasteResult(r) {
  const box = document.getElementById("waste-result");
  box.innerHTML = "";
  const c = CLASS_RU[r.classification] || CLASS_RU.uncertain;

  const v = el("div", "verdict");
  const twrap = el("div");
  twrap.append(el("div", "t", c.t), el("div", "s", r.description || ""));
  v.append(el("span", "icon", c.icon), twrap);
  box.append(v);

  const db = el("div", "block");
  db.append(el("h3", null, "Характеристики"));
  const row1 = el("div", "defect-item");
  row1.append(el("span", null, "Масштаб:"), el("span", "badge other", SCALE_RU[r.scale] || r.scale));
  const row2 = el("div", "defect-item");
  row2.append(el("span", null, "Типы отходов:"), el("span", "badge other", (r.waste_types || []).map((w) => WASTE_RU[w] || w).join(", ") || "—"));
  const row3 = el("div", "defect-item");
  row3.append(el("span", null, "Контекст:"), el("span", "badge other", [r.near_water && "рядом вода", r.near_residential && "жилая зона"].filter(Boolean).join(", ") || "без чувств. объектов"));
  db.append(row1, row2, row3);
  box.append(db);

  if (r.note) box.append(el("div", "note", "⚠ " + r.note));
  box.append(confBlock(r.confidence, r.image_quality));
  box.append(priorityBanner(r.priority, r.priority_score));
  box.append(factorsBlock(r.factors));
  box.append(el("div", "meta-line", "gemma4:31b-cloud · " + r.latency_ms + " мс · фото: " + r.photos.length));
}

/* ---------- анализ ---------- */
async function analyzeRoad() {
  const files = roadPhotos.files();
  const status = document.getElementById("road-status");
  if (!files.length) {
    status.textContent = "Добавьте хотя бы одно фото.";
    status.classList.add("err");
    return;
  }
  const btn = document.getElementById("road-analyze");
  btn.disabled = true;
  status.classList.remove("err");
  status.textContent = "Анализируем… (обычно 2–6 сек)";
  const fd = new FormData();
  files.forEach((f) => fd.append("files", f));
  fd.append("road_type", document.getElementById("road-type").value);
  fd.append("traffic", document.getElementById("road-traffic").value);
  fd.append("weather", document.getElementById("road-weather").value);
  try {
    const res = await fetch("/api/analyze/road", { method: "POST", body: fd });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || res.statusText);
    renderRoadResult(data);
    status.textContent = "Готово.";
  } catch (e) {
    status.textContent = "Ошибка: " + e.message;
    status.classList.add("err");
  } finally {
    btn.disabled = false;
  }
}

async function analyzeWaste() {
  const files = wastePhotos.files();
  const status = document.getElementById("waste-status");
  if (!files.length) {
    status.textContent = "Добавьте хотя бы одно фото.";
    status.classList.add("err");
    return;
  }
  const btn = document.getElementById("waste-analyze");
  btn.disabled = true;
  status.classList.remove("err");
  status.textContent = "Анализируем… (обычно 2–6 сек)";
  const fd = new FormData();
  files.forEach((f) => fd.append("files", f));
  fd.append("text", document.getElementById("waste-text").value);
  fd.append("lat", document.getElementById("waste-lat").value);
  fd.append("lng", document.getElementById("waste-lng").value);
  fd.append("near_water", document.getElementById("waste-water").checked ? "true" : "false");
  fd.append("near_residential", document.getElementById("waste-res").checked ? "true" : "false");
  try {
    const res = await fetch("/api/analyze/waste", { method: "POST", body: fd });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || res.statusText);
    renderWasteResult(data);
    status.textContent = "Готово.";
  } catch (e) {
    status.textContent = "Ошибка: " + e.message;
    status.classList.add("err");
  } finally {
    btn.disabled = false;
  }
}

document.getElementById("road-analyze").addEventListener("click", analyzeRoad);
document.getElementById("waste-analyze").addEventListener("click", analyzeWaste);

/* ---------- слияние отчётов (демо-данные) ---------- */
const DEMO_REPORTS = [
  { id: "W-101", created_at: "2026-09-11 15:20", lat: 44.8150, lng: 65.5230, near_water: true, near_residential: false, summary: "пластик, разбросан" },
  { id: "W-102", created_at: "2026-09-11 15:44", lat: 44.8153, lng: 65.5234, near_water: true, near_residential: false, summary: "пластик, разбросан" },
  { id: "W-103", created_at: "2026-09-13 09:10", lat: 44.8149, lng: 65.5236, near_water: true, near_residential: false, summary: "смешанные, средняя куча" },
  { id: "W-104", created_at: "2026-09-12 18:00", lat: 44.8210, lng: 65.5310, near_water: false, near_residential: true, summary: "строительные, большая свалка" },
];

async function demoMerge() {
  const out = document.getElementById("waste-merge-out");
  out.innerHTML = "";
  out.append(el("div", "hint", "Загружаем 4 отчёта (3 рядом у канала + 1 в 500 м)…"));
  const res = await fetch("/api/waste/merge", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reports: DEMO_REPORTS }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  out.innerHTML = "";
  data.events.forEach((ev, i) => {
    const merged = ev.reports.length > 1;
    const card = el("div", "event" + (merged ? " merged" : ""));
    const head = el("div", "ehead");
    head.append(el("span", "dot " + (merged ? "merged" : "single")), el("span", null, `Событие ${i + 1} · отчётов: ${ev.reports.length}`));
    card.append(head);
    card.append(el("div", "expl", ev.explanation));
    const ids = el("div", "rids");
    ev.report_ids.forEach((id) => ids.append(el("span", "rid", id)));
    card.append(ids);
    out.append(card);
  });
}
document.getElementById("waste-merge-btn").addEventListener("click", demoMerge);
