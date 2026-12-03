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
  likely_dump: { icon: "alert", tone: "high", t: "Вероятная свалка" },
  normal_object: { icon: "check", tone: "low", t: "Нормальный объект" },
  uncertain: { icon: "help", tone: "medium", t: "Неопределённо" },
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
const QUALITY_RU = { good: "хорошее", fair: "среднее", poor: "плохое" };

const SVG_ATTR = 'viewBox="0 0 24 24" aria-hidden="true"';
const ICONS = {
  check: `<svg ${SVG_ATTR}><path d="M20 6 9 17l-5-5"/></svg>`,
  alert: `<svg ${SVG_ATTR}><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>`,
  help: `<svg ${SVG_ATTR}><circle cx="12" cy="12" r="9"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01"/></svg>`,
  road: `<svg ${SVG_ATTR}><path d="M8 3 4 21M16 3l4 18M12 5v2M12 11v2M12 17v2"/></svg>`,
  info: `<svg ${SVG_ATTR}><circle cx="12" cy="12" r="9"/><path d="M12 8h.01M11 12h1v4h1"/></svg>`,
};

/* ---------- утилиты ---------- */
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function icon(name, cls) {
  const s = el("span", cls);
  s.innerHTML = ICONS[name] || "";
  return s;
}

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function countUp(node, to, fmt, delay) {
  const target = Number(to) || 0;
  if (reduceMotion) {
    node.textContent = fmt(target);
    return;
  }
  const dur = 900;
  node.textContent = fmt(0);
  setTimeout(() => {
    const t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      node.textContent = fmt(k < 1 ? target * e : target);
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }, delay || 0);
}

/* Поочерёдное появление блоков результата */
function reveal(box) {
  [...box.children].forEach((c, i) => {
    c.classList.add("rise");
    c.style.animationDelay = i * 70 + "ms";
  });
}

/* ---------- шапка ---------- */
const topbar = document.querySelector(".topbar");
window.addEventListener("scroll", () => topbar.classList.toggle("scrolled", window.scrollY > 4), { passive: true });

/* ---------- вкладки ---------- */
const tabInd = document.querySelector(".tab-ind");
function moveIndicator() {
  const active = document.querySelector(".tab.active");
  if (!active) return;
  tabInd.style.width = active.offsetWidth + "px";
  tabInd.style.transform = `translateX(${active.offsetLeft}px)`;
}
document.querySelectorAll(".tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    if (btn.classList.contains("active")) return;
    document.querySelectorAll(".tab").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active", "enter"));
    btn.classList.add("active");
    const panel = document.getElementById("tab-" + btn.dataset.tab);
    panel.classList.add("active");
    void panel.offsetWidth;
    panel.classList.add("enter");
    moveIndicator();
  });
});
window.addEventListener("resize", moveIndicator);
if (document.fonts && document.fonts.ready) document.fonts.ready.then(moveIndicator);
moveIndicator();
document.querySelector(".tab-panel.active").classList.add("enter");

/* ---------- фото (до 3) ---------- */
function makePhotoManager(inputId, thumbsId) {
  const input = document.getElementById(inputId);
  const thumbs = document.getElementById(thumbsId);
  const zone = input.closest(".file-zone");
  const count = zone.querySelector(".count");
  const photos = []; // {file}

  function render() {
    thumbs.innerHTML = "";
    photos.forEach((p, i) => {
      const div = el("div", "thumb");
      div.style.animationDelay = i * 50 + "ms";
      const img = document.createElement("img");
      img.src = p.url || URL.createObjectURL(p.file);
      p.url = p.url || img.src;
      img.alt = "Фото " + (i + 1);
      const rm = document.createElement("button");
      rm.textContent = "✕";
      rm.title = "Убрать фото";
      rm.onclick = (e) => {
        e.preventDefault();
        photos.splice(i, 1);
        render();
      };
      div.append(img, el("span", "thumb-n", String(i + 1)), rm);
      thumbs.append(div);
    });
    count.textContent = photos.length;
    zone.classList.toggle("full", photos.length >= 3);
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

  ["dragenter", "dragover"].forEach((t) =>
    zone.addEventListener(t, (e) => {
      e.preventDefault();
      zone.classList.add("drag");
    }),
  );
  ["dragleave", "dragend"].forEach((t) => zone.addEventListener(t, () => zone.classList.remove("drag")));
  zone.addEventListener("drop", (e) => {
    e.preventDefault();
    zone.classList.remove("drag");
    if (e.dataTransfer && e.dataTransfer.files) addFiles(e.dataTransfer.files);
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

/* ---------- состояния карточки результата ---------- */
const EMPTY_HTML = document.querySelector(".result-card .empty").outerHTML;

function showLoading(box, srcs) {
  box.innerHTML = "";
  const l = el("div", "loading");
  const grid = el("div", "scan-grid");
  srcs.forEach((s, i) => {
    const cell = el("div", "scan-cell");
    const img = el("img");
    img.src = s;
    img.alt = "";
    const line = el("div", "scan-line");
    line.style.animationDelay = i * 180 + "ms";
    cell.append(img, line);
    grid.append(cell);
  });
  const t = el("div", "loading-t");
  t.append(el("span", "pulse"), el("span", null, "ИИ изучает фото"), el("span", "loading-sub", "обычно 2–6 сек"));
  l.append(grid, t);
  [92, 76, 84, 58].forEach((w) => {
    const s = el("div", "skel");
    s.style.width = w + "%";
    l.append(s);
  });
  box.append(l);
}

async function readJson(res) {
  // Безопасный парсинг: если сервер вернул не JSON (HTML-страница ошибки от
  // Cloudflare/прокси), не падаем с "Unexpected token '<'", а даём понятный текст
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Сервер вернул не JSON (HTTP ${res.status}). Попробуйте ещё раз.`);
  }
}

function showError(box, msg) {
  box.innerHTML = EMPTY_HTML;
  const e = box.querySelector(".empty");
  e.classList.add("error", "rise");
  e.querySelector(".empty-t").textContent = "Не удалось проанализировать";
  e.querySelector(".empty-s").textContent = msg;
}

/* ---------- рендер результатов ---------- */
function confBlock(conf, quality) {
  const wrap = el("div", "block conf-box");
  const head = el("div", "block-head");
  head.append(el("h3", null, "Уверенность"));
  wrap.append(head);
  const num = el("div", "conf-num", "0%");
  wrap.append(num);
  const bar = el("div", "conf-bar");
  const fill = el("div", "conf-fill " + (conf >= 75 ? "lvl-ok" : conf >= 50 ? "lvl-mid" : "lvl-low"));
  bar.append(fill);
  wrap.append(bar);
  wrap.append(el("div", "hint", "качество фото: " + (QUALITY_RU[quality] || quality || "—")));
  countUp(num, conf, (v) => Math.round(v) + "%", 250);
  setTimeout(() => (fill.style.width = Math.max(0, Math.min(100, conf)) + "%"), 250);
  return wrap;
}

function priorityBanner(priority, score) {
  const b = el("div", "priority pb-" + priority);
  b.append(el("div", "lbl", "Приоритет"));
  const row = el("div", "row");
  const chip = el("span", "score-chip");
  row.append(el("div", "val", PRIORITY_RU[priority] || priority), chip);
  b.append(row);
  const decimals = Number.isInteger(Number(score)) ? 0 : 1;
  countUp(chip, score, (v) => "score " + Number(v).toFixed(decimals), 300);
  const lvl = { none: 0, low: 1, medium: 2, high: 3 }[priority] || 0;
  const scale = el("div", "pscale");
  for (let i = 1; i <= 3; i++) {
    const seg = el("i");
    scale.append(seg);
    if (i <= lvl) setTimeout(() => seg.classList.add("on"), 350 + i * 120);
  }
  b.append(scale);
  b.append(el("div", "hint pnote", "рассчитан правилами — факторы ниже"));
  return b;
}

function summaryRow(conf, quality, priority, score) {
  const row = el("div", "two-col");
  row.append(priorityBanner(priority, score), confBlock(conf, quality));
  return row;
}

function factorsBlock(factors) {
  const wrap = el("div", "block");
  wrap.append(el("h3", null, "Почему такой приоритет"));
  const list = el("div", "list");
  factors.forEach((f) => {
    const item = el("div", "factor-item");
    const txt = String(f).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
    item.innerHTML = "<span>" + txt.replace(/\s*\(?(\+\d+(\.\d+)?)\)?/g, "") + "</span>";
    const m = txt.match(/\+\d+(\.\d+)?/g);
    if (m) m.forEach((x) => item.insertAdjacentHTML("beforeend", "<b>" + x + "</b>"));
    list.append(item);
  });
  wrap.append(list);
  return wrap;
}

/* Что видит ИИ: фото с рамками-детекциями */
function detectionsBlock(r, srcs) {
  const lists = r.boxes_per_photo || [];
  if (!lists.some((b) => b && b.length)) return null;
  const wrap = el("div", "block");
  wrap.append(el("h3", null, "Что видит ИИ"));
  const grid = el("div", "det-grid");
  lists.forEach((boxes, i) => {
    if (!srcs[i]) return;
    const cell = el("div", "det-cell");
    const rel = el("div", "det-rel");
    const img = el("img");
    img.src = srcs[i];
    img.alt = "Фото " + (i + 1) + " с отмеченными объектами";
    rel.append(img);
    (boxes || []).forEach((b, j) => {
      const rect = el("div", "det-rect" + (b.y < 0.08 ? " top-edge" : ""));
      rect.style.left = b.x * 100 + "%";
      rect.style.top = b.y * 100 + "%";
      rect.style.width = b.w * 100 + "%";
      rect.style.height = b.h * 100 + "%";
      rect.style.animationDelay = 300 + j * 120 + "ms";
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

function verdict(iconName, tone, title, sub) {
  const v = el("div", "verdict");
  const vtext = el("div");
  vtext.append(el("div", "t", title), el("div", "s", sub || ""));
  v.append(icon(iconName, "icon tone-" + tone), vtext);
  return v;
}

function note(text) {
  const n = el("div", "note");
  n.append(icon("alert"), el("span", null, text));
  return n;
}

function metaLine(r) {
  const m = el("div", "meta-line");
  ["multimodal AI", r.latency_ms + " мс", "фото: " + r.photos.length].forEach((t) => m.append(el("span", null, t)));
  return m;
}

function renderRoadResult(r) {
  const box = document.getElementById("road-result");
  box.innerHTML = "";

  const tone = r.has_defect ? (r.priority === "none" ? "medium" : r.priority) : "low";
  box.append(verdict(r.has_defect ? "alert" : "check", tone, r.has_defect ? "Дефекты обнаружены" : "Покрытие в норме", r.description));

  box.append(summaryRow(r.confidence, r.image_quality, r.priority, r.priority_score));
  if (r.note) box.append(note(r.note));

  const det = detectionsBlock(r, roadPhotos.srcs());
  if (det) box.append(det);

  if (r.priority === "none") {
    const d = el("div", "desc");
    d.append(icon("check"), el("span", null, "По фото дефекты не обнаружены — ложного срабатывания нет. Покрытие в удовлетворительном состоянии."));
    box.append(d);
  } else {
    const db = el("div", "block");
    db.append(el("h3", null, "Обнаруженные дефекты"));
    const list = el("div", "list");
    r.defects.forEach((d) => {
      const item = el("div", "defect-item");
      const left = el("div");
      left.append(el("span", null, TYPE_RU[d.type] || d.type));
      item.append(left, el("span", "badge " + d.type, (SEV_RU[d.severity] || d.severity) + (d.location ? " · " + d.location : "")));
      list.append(item);
    });
    db.append(list);
    box.append(db);
  }

  if (r.context) {
    const cb = el("div", "block");
    cb.append(el("h3", null, r.context_source === "manual" ? "Контекст · задан вручную" : "Контекст · определён ИИ"));
    const chips = el("div", "ctx-chips");
    [CTX_RU.road_type[r.context.road_type], CTX_RU.traffic[r.context.traffic_level], CTX_RU.weather[r.context.weather]]
      .filter(Boolean)
      .forEach((t) => chips.append(el("span", "chip", t)));
    cb.append(chips);
    box.append(cb);
  }
  box.append(factorsBlock(r.factors));
  box.append(metaLine(r));
  reveal(box);
}

/* Анализ текста обращения: цитата с подсветкой ключевых фраз + извлечённые сигналы */
function textBlock(t) {
  if (!t) return null;
  const wrap = el("div", "block");
  wrap.append(el("h3", null, "Анализ текста обращения"));
  const card = el("div", "text-card");

  const quote = el("p", "text-quote");
  const keys = (t.keywords || []).filter(Boolean).sort((a, b) => b.length - a.length);
  let rest = t.text;
  while (rest) {
    const low = rest.toLowerCase();
    let at = -1, key = "";
    keys.forEach((k) => {
      const i = low.indexOf(k.toLowerCase());
      if (i !== -1 && (at === -1 || i < at)) { at = i; key = k; }
    });
    if (at === -1) { quote.append(rest); break; }
    quote.append(rest.slice(0, at), el("mark", null, rest.slice(at, at + key.length)));
    rest = rest.slice(at + key.length);
  }
  card.append(quote);
  if (t.summary) card.append(el("div", "text-sum", t.summary));

  const chips = el("div", "ctx-chips");
  const add = (txt, on) => chips.append(el("span", "chip" + (on ? " on" : ""), txt));
  add(t.mentions_waste === false ? "мусор не упомянут" : t.mentions_waste ? "сообщает о мусоре" : "о мусоре неясно", t.mentions_waste);
  if (t.near_water) add("упомянута вода/канал", true);
  if (t.near_residential) add("упомянута жилая зона", true);
  if (t.scale_hint && t.scale_hint !== "none") add("масштаб: " + (SCALE_RU[t.scale_hint] || t.scale_hint), false);
  (t.waste_types || []).forEach((w) => add(WASTE_RU[w] || w, false));
  card.append(chips);
  wrap.append(card);
  return wrap;
}

function renderWasteResult(r) {
  const box = document.getElementById("waste-result");
  box.innerHTML = "";
  const c = CLASS_RU[r.classification] || CLASS_RU.uncertain;

  box.append(verdict(c.icon, c.tone, c.t, r.description));
  box.append(summaryRow(r.confidence, r.image_quality, r.priority, r.priority_score));
  if (r.note) box.append(note(r.note));

  const det = detectionsBlock(r, wastePhotos.srcs());
  if (det) box.append(det);

  const db = el("div", "block");
  db.append(el("h3", null, "Характеристики"));
  const list = el("div", "list");
  const row1 = el("div", "defect-item");
  row1.append(el("span", null, "Масштаб"), el("span", "badge other", SCALE_RU[r.scale] || r.scale));
  const row2 = el("div", "defect-item");
  const hasItems = r.visible_items && r.visible_items.length;
  const items = hasItems ? r.visible_items : (r.waste_types || []).map((w) => WASTE_RU[w] || w);
  row2.append(el("span", null, hasItems ? "Что ИИ видит на фото" : "Типы отходов"), el("span", "badge other", items.join(", ") || "—"));
  const row3 = el("div", "defect-item");
  row3.append(el("span", null, r.context_source === "manual" ? "Окружение (вручную)" : "Окружение (ИИ)"), el("span", "badge other", [r.near_water && "рядом вода/канал", r.near_residential && "жилая зона"].filter(Boolean).join(", ") || "без чувств. объектов"));
  list.append(row1, row2, row3);
  db.append(list);
  box.append(db);

  const tb = textBlock(r.text_analysis);
  if (tb) box.append(tb);

  box.append(factorsBlock(r.factors));
  box.append(metaLine(r));
  reveal(box);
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
  const box = document.getElementById("road-result");
  btn.disabled = true;
  btn.firstElementChild.textContent = "Анализируем…";
  status.classList.remove("err");
  status.textContent = "";
  showLoading(box, roadPhotos.srcs());
  if (window.innerWidth <= 920) box.scrollIntoView({ behavior: "smooth", block: "start" });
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
    const data = await readJson(res);
    if (!res.ok) throw new Error(data.error || res.statusText);
    renderRoadResult(data);
    status.textContent = "Готово.";
  } catch (e) {
    status.textContent = "Ошибка: " + e.message;
    status.classList.add("err");
    showError(box, e.message);
  } finally {
    btn.disabled = false;
    btn.firstElementChild.textContent = "Анализировать";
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
  const box = document.getElementById("waste-result");
  btn.disabled = true;
  btn.firstElementChild.textContent = "Анализируем…";
  status.classList.remove("err");
  status.textContent = "";
  showLoading(box, wastePhotos.srcs());
  if (window.innerWidth <= 920) box.scrollIntoView({ behavior: "smooth", block: "start" });
  const fd = new FormData();
  files.forEach((f) => fd.append("files", f));
  const nw = document.getElementById("waste-water-ov").value;
  const nr = document.getElementById("waste-res-ov").value;
  if (nw) fd.append("near_water", nw);
  if (nr) fd.append("near_residential", nr);
  const txt = document.getElementById("waste-text").value.trim();
  if (txt) fd.append("text", txt);
  try {
    const res = await fetch("/api/analyze/waste", { method: "POST", body: fd });
    const data = await readJson(res);
    if (!res.ok) throw new Error(data.error || res.statusText);
    renderWasteResult(data);
    status.textContent = "Готово.";
  } catch (e) {
    status.textContent = "Ошибка: " + e.message;
    status.classList.add("err");
    showError(box, e.message);
  } finally {
    btn.disabled = false;
    btn.firstElementChild.textContent = "Анализировать";
  }
}

document.getElementById("road-analyze").addEventListener("click", analyzeRoad);
document.getElementById("waste-analyze").addEventListener("click", analyzeWaste);

/* ---------- слияние отчётов (демо-данные) ---------- */
const DEMO_REPORTS = [
  { id: "W-101", created_at: "2026-09-11 15:20", lat: 44.8150, lng: 65.5230, near_water: true, near_residential: false, waste_type: "plastic", summary: "пластик, разбросан" },
  { id: "W-102", created_at: "2026-09-11 15:44", lat: 44.8153, lng: 65.5234, near_water: true, near_residential: false, waste_type: "plastic", summary: "пластик, разбросан" },
  { id: "W-103", created_at: "2026-09-13 09:10", lat: 44.8149, lng: 65.5236, near_water: true, near_residential: false, waste_type: "mixed", summary: "смешанные, средняя куча" },
  { id: "W-105", created_at: "2026-09-12 11:30", lat: 44.8159, lng: 65.5230, near_water: false, near_residential: false, waste_type: "construction", summary: "строительные, куча у дороги" },
  { id: "W-104", created_at: "2026-09-12 18:00", lat: 44.8210, lng: 65.5310, near_water: false, near_residential: true, waste_type: "construction", summary: "строительные, большая свалка" },
];

/* Схема точек: отчёты на плоскости, объединённые — в общем круге */
function mergeMap(events) {
  const W = 600, H = 280, P = 60;
  // Метры от первой точки; расстояние сжимаем корнем, чтобы соседние свалки (десятки метров)
  // не слипались на фоне далёкой (сотни метров). Направление сохраняется — это схема, не карта.
  const o = DEMO_REPORTS[0];
  const raw = Object.fromEntries(DEMO_REPORTS.map((r) => {
    const dx = (r.lng - o.lng) * 111320 * Math.cos((o.lat * Math.PI) / 180);
    const dy = (r.lat - o.lat) * 111320;
    const d = Math.hypot(dx, dy), k = d ? Math.sqrt(d) / d : 0;
    return [r.id, [dx * k, dy * k]];
  }));
  const xs = Object.values(raw).map((p) => p[0]), ys = Object.values(raw).map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const s = Math.min((W - 2 * P) / (maxX - minX || 1), (H - 2 * P) / (maxY - minY || 1));
  const offX = (W - (maxX - minX) * s) / 2, offY = (H - (maxY - minY) * s) / 2;
  const pos = (id) => [offX + (raw[id][0] - minX) * s, H - offY - (raw[id][1] - minY) * s];

  const groups = events.map((ev) => {
    const pts = ev.report_ids.filter((id) => raw[id]).map((id) => [...pos(id), id]);
    const cx = pts.reduce((a, p) => a + p[0], 0) / (pts.length || 1);
    const cy = pts.reduce((a, p) => a + p[1], 0) / (pts.length || 1);
    const rad = Math.max(24, ...pts.map((p) => Math.hypot(p[0] - cx, p[1] - cy) + 18));
    return { pts, cx, cy, rad, merged: ev.report_ids.length > 1 };
  });

  let halos = "", pins = "", n = 0;
  groups.forEach((g, i) => {
    if (!g.pts.length) return;
    const color = g.merged ? "#2563eb" : "#7b8494";
    // Номер события — на краю круга, с противоположной стороны от ближайшего соседа
    const near = groups.filter((h, j) => j !== i && h.pts.length)
      .sort((a, b) => Math.hypot(a.cx - g.cx, a.cy - g.cy) - Math.hypot(b.cx - g.cx, b.cy - g.cy))[0];
    const ang = near ? Math.atan2(g.cy - near.cy, g.cx - near.cx) : -Math.PI / 4;
    const bx = Math.min(W - 14, Math.max(14, g.cx + (g.rad + 4) * Math.cos(ang)));
    const by = Math.min(H - 14, Math.max(14, g.cy + (g.rad + 4) * Math.sin(ang)));
    halos += `<g class="halo" style="animation-delay:${i * 150}ms"><circle cx="${g.cx}" cy="${g.cy}" r="${g.rad}" fill="${color}" fill-opacity="0.08" stroke="${color}" stroke-opacity="0.35" stroke-dasharray="4 4"/>` +
      `<circle cx="${bx}" cy="${by}" r="11" fill="${color}" stroke="#fff" stroke-width="2"/>` +
      `<text x="${bx}" y="${by + 4}" text-anchor="middle" font-size="12" font-weight="700" fill="#fff">${i + 1}</text></g>`;
    g.pts.forEach((p) => {
      pins += `<g class="pin" style="animation-delay:${200 + n++ * 110}ms"><circle cx="${p[0]}" cy="${p[1]}" r="6" fill="${color}" stroke="#fff" stroke-width="2.5"/></g>`;
    });
  });
  const grid = Array.from({ length: 9 }, (_, i) => `<path d="M${(i + 1) * 60} 0V${H}" /><path d="M0 ${(i + 1) * 26}H${W}" />`).join("");
  const wrap = el("div", "merge-map");
  wrap.innerHTML =
    `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Схема расположения отчётов">` +
    `<g stroke="#e7e9ee" stroke-width="1">${grid}</g>` +
    `<path d="M0 ${H * 0.78} C ${W * 0.2} ${H * 0.72}, ${W * 0.3} ${H * 0.95}, ${W * 0.55} ${H * 0.86} S ${W * 0.85} ${H * 0.7}, ${W} ${H * 0.8}" fill="none" stroke="#bfdbfe" stroke-width="10" stroke-linecap="round"/>` +
    halos + pins + `</svg>` +
    `<div class="map-cap"><span><i style="background:#2563eb"></i>объединённое событие</span><span><i style="background:#7b8494"></i>отдельный отчёт</span></div>`;
  return wrap;
}

async function demoMerge() {
  const btn = document.getElementById("waste-merge-btn");
  const out = document.getElementById("waste-merge-out");
  btn.disabled = true;
  out.innerHTML = "";
  out.append(el("div", "hint", "Загружаем 5 отчётов (3 у канала + 1 рядом, но другой мусор + 1 далеко)…"));
  try {
    const res = await fetch("/api/waste/merge", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reports: DEMO_REPORTS }),
    });
    const data = await readJson(res);
    if (!res.ok) throw new Error(data.error);
    out.innerHTML = "";
    out.append(mergeMap(data.events));
    const list = el("div", "events");
    data.events.forEach((ev, i) => {
      const merged = ev.reports.length > 1;
      const card = el("div", "event rise" + (merged ? " merged" : ""));
      card.style.animationDelay = 150 + i * 120 + "ms";
      const head = el("div", "ehead");
      head.append(el("span", "dot " + (merged ? "merged" : "single")), el("span", null, `Событие ${i + 1} · отчётов: ${ev.reports.length}`));
      card.append(head);
      card.append(el("div", "expl", ev.explanation));
      const ids = el("div", "rids");
      ev.report_ids.forEach((id) => ids.append(el("span", "rid", id)));
      card.append(ids);
      list.append(card);
    });
    out.append(list);
  } catch (e) {
    out.innerHTML = "";
    const err = el("div", "hint", "Ошибка: " + e.message);
    err.style.color = "var(--high)";
    out.append(err);
  } finally {
    btn.disabled = false;
  }
}
document.getElementById("waste-merge-btn").addEventListener("click", demoMerge);
