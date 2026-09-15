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
const CTX_RU = {
  road_type: { main_road: "магистраль", school_access: "у школы", bridge: "мост", residential: "двор/внутриквартальная" },
  traffic: { high: "интенсивный трафик", medium: "средний трафик", low: "слабый трафик" },
  weather: { dry: "сухая", wet: "мокрая", ice: "лёд/снег" },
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
function makePhotoManager(inputId, thumbsId) {
  const input = document.getElementById(inputId);
  const thumbs = document.getElementById(thumbsId);
  const photos = []; // {file}

  function render() {
    thumbs.innerHTML = "";
    photos.forEach((p, i) => {
      const div = document.createElement("div");
      div.className = "thumb";
      const img = document.createElement("img");
      img.src = p.url || URL.createObjectURL(p.file);
      p.url = p.url || img.src;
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

  function push(file) {
    if (photos.length >= 3) return;
    if (!file.type.startsWith("image/")) return;
    photos.push({ file: file, url: URL.createObjectURL(file) });
    render();
  }

  return {
    files: () => photos.map((p) => p.file),
    srcs: () => photos.map((p) => p.url || URL.createObjectURL(p.file)),
    push: push,
    clear: () => {
      photos.length = 0;
      render();
    },
  };
}

const roadPhotos = makePhotoManager("road-files", "road-thumbs");
const wastePhotos = makePhotoManager("waste-files", "waste-thumbs");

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

/* Что видит ИИ: фото с рамками-детекциями */
function detectionsBlock(r, srcs) {
  const lists = r.boxes_per_photo || [];
  if (!lists.some((b) => b && b.length)) return null;
  const wrap = el("div", "block");
  wrap.append(el("h3", null, "Что видит ИИ (рамки — обнаруженные объекты)"));
  const grid = el("div", "det-grid");
  lists.forEach((boxes, i) => {
    if (!srcs[i]) return;
    const cell = el("div", "det-cell");
    const rel = el("div", "det-rel");
    const img = el("img");
    img.src = srcs[i];
    rel.append(img);
    (boxes || []).forEach((b) => {
      const rect = el("div", "det-rect");
      rect.style.left = b.x * 100 + "%";
      rect.style.top = b.y * 100 + "%";
      rect.style.width = b.w * 100 + "%";
      rect.style.height = b.h * 100 + "%";
      if (b.label) rect.append(el("span", "det-lbl", b.label));
      rel.append(rect);
    });
    cell.append(rel);
    cell.append(
      el(
        "div",
        "det-cap",
        (boxes || []).length
          ? (boxes.length + " объект(а): " + boxes.map((b) => b.label).filter(Boolean).join(", "))
          : "объекты не отмечены",
      ),
    );
    grid.append(cell);
  });
  wrap.append(grid);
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

  const det = detectionsBlock(r, roadPhotos.srcs());
  if (det) box.append(det);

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
  if (r.context) {
    const cb = el("div", "block");
    cb.append(el("h3", null, r.context_source === "manual" ? "Контекст (задан вручную)" : "Контекст (определён ИИ по фото)"));
    const c = el("div", "factor-item");
    c.textContent = [CTX_RU.road_type[r.context.road_type], CTX_RU.traffic[r.context.traffic_level], CTX_RU.weather[r.context.weather]]
      .filter(Boolean)
      .join(" · ");
    cb.append(c);
    box.append(cb);
  }
  box.append(confBlock(r.confidence, r.image_quality));
  box.append(priorityBanner(r.priority, r.priority_score));
  box.append(factorsBlock(r.factors));
  box.append(el("div", "meta-line", "multimodal AI · " + r.latency_ms + " мс · фото: " + r.photos.length));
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

  const det = detectionsBlock(r, wastePhotos.srcs());
  if (det) box.append(det);

  const db = el("div", "block");
  db.append(el("h3", null, "Характеристики"));
  const row1 = el("div", "defect-item");
  row1.append(el("span", null, "Масштаб:"), el("span", "badge other", SCALE_RU[r.scale] || r.scale));
  const row2 = el("div", "defect-item");
  const hasItems = r.visible_items && r.visible_items.length;
  const items = hasItems ? r.visible_items : (r.waste_types || []).map((w) => WASTE_RU[w] || w);
  row2.append(el("span", null, hasItems ? "Что ИИ видит на фото:" : "Типы отходов:"), el("span", "badge other", items.join(", ") || "—"));
  const row3 = el("div", "defect-item");
  row3.append(el("span", null, r.context_source === "manual" ? "Окружение (вручную):" : "Окружение (ИИ):"), el("span", "badge other", [r.near_water && "рядом вода/канал", r.near_residential && "жилая зона"].filter(Boolean).join(", ") || "без чувств. объектов"));
  db.append(row1, row2, row3);
  box.append(db);

  if (r.note) box.append(el("div", "note", "⚠ " + r.note));
  box.append(confBlock(r.confidence, r.image_quality));
  box.append(priorityBanner(r.priority, r.priority_score));
  box.append(factorsBlock(r.factors));
  box.append(el("div", "meta-line", "multimodal AI · " + r.latency_ms + " мс · фото: " + r.photos.length));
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
  const rt = document.getElementById("road-type-ov").value;
  const tf = document.getElementById("road-traffic-ov").value;
  const wt = document.getElementById("road-weather-ov").value;
  if (rt) fd.append("road_type", rt);
  if (tf) fd.append("traffic", tf);
  if (wt) fd.append("weather", wt);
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
  const nw = document.getElementById("waste-water-ov").value;
  const nr = document.getElementById("waste-res-ov").value;
  if (nw) fd.append("near_water", nw);
  if (nr) fd.append("near_residential", nr);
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
