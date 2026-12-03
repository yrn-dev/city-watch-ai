"""City Watch AI — MVP.

Один бэкенд, два модуля:
  POST /api/analyze/road  — кейс 9: дефекты дороги + приоритет ремонта
  POST /api/analyze/waste — кейс 10: свалка + приоритет уборки
  POST /api/waste/merge   — кейс 10: слияние повторных отчётов
"""
from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI, File, Form, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

import road_rules
import vlm
import waste_rules

try:
    from PIL import Image as _PILImage
except ImportError:  # PIL — опциональный, нужен только для размеров фото
    _PILImage = None


class NoCacheStaticFiles(StaticFiles):
    """Static files без кэширования (Cloudflare/браузер не держат старое)."""

    async def get_response(self, path, scope):
        response = await super().get_response(path, scope)
        response.headers["Cache-Control"] = "no-store, max-age=0"
        return response

app = FastAPI(title="City Watch AI")
app.add_middleware(
    CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"]
)

MAX_PHOTOS = 3
QUALITY_RANK = {"poor": 0, "fair": 1, "good": 2}
SEV_RANK = {"low": 0, "medium": 1, "high": 2}
ROAD_CONTEXT_KEYS = ("main_road", "school_access", "bridge", "residential")
TRAFFIC_KEYS = ("high", "medium", "low")
WEATHER_KEYS = ("dry", "wet", "ice")


async def read_photos(files: list[UploadFile]) -> list[bytes]:
    """До MAX_PHOTOS фото -> сырые байты."""
    out = []
    for f in files[:MAX_PHOTOS]:
        out.append(await f.read())
    return out


def merge_road_photos(photo_results: list[dict]) -> dict:
    """Объединяем результаты по 1-3 фото: дефекты по типам (макс серьёзности),
    confidence — среднее, качество — худшее, контекст — из самого уверенного фото."""
    by_type: dict[str, dict] = {}
    confs, qualities = [], []
    for r in photo_results:
        confs.append(r.get("confidence", 50))
        qualities.append(QUALITY_RANK.get(r.get("image_quality", "fair"), 1))
        if r.get("has_defect"):
            for d in r.get("defects", []):
                t = d.get("type", "other")
                if t not in by_type or SEV_RANK.get(d.get("severity", "medium"), 0) > SEV_RANK.get(
                    by_type[t].get("severity", "medium"), 0
                ):
                    by_type[t] = d
    defects = [d for t, d in by_type.items() if t != "none"]
    best = max(photo_results, key=lambda r: r.get("confidence", 0))
    context = {
        "road_type": best.get("road_type") if best.get("road_type") in ROAD_CONTEXT_KEYS else "residential",
        "traffic_level": best.get("traffic_level") if best.get("traffic_level") in TRAFFIC_KEYS else "medium",
        "weather": best.get("weather") if best.get("weather") in WEATHER_KEYS else "dry",
    }
    return {
        "defects": defects,
        "has_defect": bool(defects),
        "confidence": round(sum(confs) / len(confs)) if confs else 0,
        "image_quality": ["poor", "fair", "good"][max(qualities)] if qualities else "good",
        "context": context,
    }


def merge_waste_photos(photo_results: list[dict]) -> dict:
    SCALE_RANK = {"none": 0, "scattered": 1, "small_pile": 2, "medium_pile": 3, "large_pile": 4}
    classes, scales, types, confs, qualities = [], [], set(), [], []
    for r in photo_results:
        classes.append(r.get("classification", "uncertain"))
        scales.append(r.get("scale", "none"))
        types.update(r.get("waste_types", []))
        confs.append(r.get("confidence", 50))
        qualities.append(QUALITY_RANK.get(r.get("image_quality", "fair"), 1))
    if "likely_dump" in classes:
        classification = "likely_dump"
    elif classes and all(c == "normal_object" for c in classes):
        classification = "normal_object"
    else:
        classification = "uncertain"
    scale = max((s for s in scales if s), key=lambda s: SCALE_RANK.get(s, 0), default="none")
    waste_types = [t for t in types if t != "none"]
    best = max(photo_results, key=lambda r: r.get("confidence", 0))
    return {
        "classification": classification,
        "scale": scale,
        "waste_types": waste_types,
        "near_water": bool(best.get("near_water", False)),
        "near_residential": bool(best.get("near_residential", False)),
        "confidence": round(sum(confs) / len(confs)) if confs else 0,
        "image_quality": ["poor", "fair", "good"][max(qualities)] if qualities else "good",
    }


def _image_size(raw: bytes) -> tuple[int, int]:
    """Размеры фото в пикселях; (0,0) если не удалось определить."""
    if _PILImage is None:
        return 0, 0
    try:
        import io
        with _PILImage.open(io.BytesIO(raw)) as im:
            return im.size
    except Exception:  # noqa: BLE001
        return 0, 0


def sanitize_boxes(boxes, width: int = 0, height: int = 0) -> list[dict]:
    """Нормализуем рамки модели в доли 0.0-1.0.
    Если координата >1 — считаем пикселями и делим на размер фото.
    Клампим в допустимый диапазон, до 5 рамок."""
    out: list[dict] = []
    if not isinstance(boxes, list):
        return out
    for b in boxes:
        if len(out) >= 5:
            break
        if not isinstance(b, dict):
            continue
        try:
            x, y, w, h = float(b.get("x")), float(b.get("y")), float(b.get("w")), float(b.get("h"))
        except (TypeError, ValueError):
            continue
        if width and x > 1: x /= width
        if height and y > 1: y /= height
        if width and w > 1: w /= width
        if height and h > 1: h /= height
        x = min(max(x, 0.0), 1.0)
        y = min(max(y, 0.0), 1.0)
        w = min(max(w, 0.01), 1.0 - x)
        h = min(max(h, 0.01), 1.0 - y)
        label = str(b.get("label") or "").strip()[:40]
        out.append({"label": label, "x": round(x, 4), "y": round(y, 4), "w": round(w, 4), "h": round(h, 4)})
    return out


def _visible_items(raw) -> list[str]:
    """До 4 конкретных предметов, строки, без дублей."""
    if not isinstance(raw, list):
        return []
    out = []
    for it in raw:
        t = str(it).strip()
        if t and t.lower() != "none" and t not in out:
            out.append(t[:60])
            if len(out) >= 4:
                break
    return out


def vlm_error_response(e: vlm.VLMError) -> JSONResponse:
    """Ответ клиенту при ошибке VLM. Статус 424, а не 502: Cloudflare подменяет
    тело 5xx-ответов origin своей страницей ошибки, и браузер получает HTML
    вместо JSON (фронт падает на res.json())."""
    msg = str(e)
    if len(msg) > 300:
        msg = msg[:300] + "…"
    return JSONResponse(status_code=424, content={"error": f"ИИ-модель недоступна: {msg}"})


@app.post("/api/analyze/road")
async def analyze_road(
    files: list[UploadFile] = File(...),
    road_type: str = Form(""),
    traffic: str = Form(""),
    weather: str = Form(""),
):
    photos = await read_photos(files)
    photo_results = []
    for raw in photos:
        try:
            photo_results.append(vlm.ask(vlm.ROAD_PROMPT, [raw]))
        except vlm.VLMError as e:
            return vlm_error_response(e)
    merged = merge_road_photos(photo_results)
    ctx = merged["context"]
    ctx_source = "ai"
    if road_type in ROAD_CONTEXT_KEYS:
        ctx["road_type"] = road_type
        ctx_source = "manual"
    if traffic in TRAFFIC_KEYS:
        ctx["traffic_level"] = traffic
        ctx_source = "manual"
    if weather in WEATHER_KEYS:
        ctx["weather"] = weather
        ctx_source = "manual"
    priority = road_rules.compute_priority(merged["defects"], ctx["road_type"], ctx["traffic_level"], ctx["weather"])
    if merged["confidence"] < 50:
        priority["note"] = "Низкая уверенность: качество фото неудовлетворительное, рекомендуется повторный выезд/пересъёмка."
    sizes = [_image_size(raw) for raw in photos]
    boxes_per_photo = [sanitize_boxes(p.get("boxes"), *sz) for p, sz in zip(photo_results, sizes)]
    return {
        "photos": photo_results,
        "boxes_per_photo": boxes_per_photo,
        **merged,
        "context_source": ctx_source,
        "priority": priority["priority"],
        "priority_score": priority["score"],
        "factors": priority["factors"],
        "note": priority.get("note"),
        "latency_ms": max(p.get("_meta", {}).get("latency_ms", 0) for p in photo_results),
    }


def analyze_report_text(text: str) -> dict | None:
    """Кейс 10: разбор текста обращения. None — текста нет или модель не ответила
    (анализ фото при этом не падает)."""
    text = (text or "").strip()[:1000]
    if not text:
        return None
    try:
        r = vlm.ask(vlm.TEXT_PROMPT + text, [])
    except vlm.VLMError:
        return None
    lower = text.lower()
    keywords = [str(k).strip()[:60] for k in (r.get("keywords") or []) if str(k).strip()]
    scale = r.get("scale_hint")
    return {
        "text": text,
        "mentions_waste": r.get("mentions_waste") if isinstance(r.get("mentions_waste"), bool) else None,
        "waste_types": [t for t in (r.get("waste_types") or []) if t in waste_rules.WASTE_RU and t != "none"],
        "scale_hint": scale if scale in waste_rules.SCALE_RU else "none",
        "near_water": r.get("near_water") is True,
        "near_residential": r.get("near_residential") is True,
        # только фразы, которые реально есть в тексте — модель не должна их выдумывать
        "keywords": [k for k in keywords if k.lower() in lower][:5],
        "summary": str(r.get("summary") or "")[:300],
        "latency_ms": r.get("_meta", {}).get("latency_ms", 0),
    }


@app.post("/api/analyze/waste")
async def analyze_waste(
    files: list[UploadFile] = File(...),
    near_water: str = Form(""),
    near_residential: str = Form(""),
    text: str = Form(""),
):
    photos = await read_photos(files)
    photo_results = []
    for raw in photos:
        try:
            photo_results.append(vlm.ask(vlm.WASTE_PROMPT, [raw]))
        except vlm.VLMError as e:
            return vlm_error_response(e)
    merged = merge_waste_photos(photo_results)
    text_analysis = analyze_report_text(text)
    text_factors: list[str] = []
    ctx_source = "ai"
    if text_analysis:
        # Текст дополняет фото: окружение, которое не попало в кадр, и типы отходов
        if text_analysis["near_water"] and not merged["near_water"]:
            merged["near_water"] = True
            text_factors.append("вода/канал упомянуты в тексте обращения")
        if text_analysis["near_residential"] and not merged["near_residential"]:
            merged["near_residential"] = True
            text_factors.append("жилая зона упомянута в тексте обращения")
        extra = [t for t in text_analysis["waste_types"] if t not in merged["waste_types"]]
        if extra and merged["classification"] != "normal_object":
            merged["waste_types"] += extra
            text_factors.append("типы отходов из текста: " + ", ".join(waste_rules.WASTE_RU[t][0] for t in extra))
    if near_water in ("true", "false"):
        merged["near_water"] = near_water == "true"
        ctx_source = "manual"
    if near_residential in ("true", "false"):
        merged["near_residential"] = near_residential == "true"
        ctx_source = "manual"
    if merged["classification"] == "normal_object":
        priority, score, factors = "none", 0.0, [
            "нормальный объект (контейнерная площадка / чистая территория) — уборка не требуется"
        ]
    else:
        pr = waste_rules.compute_priority(
            merged["scale"], merged["waste_types"], merged["near_water"], merged["near_residential"]
        )
        priority, score, factors = pr["priority"], pr["score"], pr["factors"] + text_factors
    notes = []
    if merged["confidence"] < 50:
        notes.append("Низкая уверенность: фото неудовлетворительное, результат — ориентировочный.")
    if text_analysis:
        says_waste = text_analysis["mentions_waste"]
        if says_waste and merged["classification"] == "normal_object":
            notes.append("Текст сообщает о мусоре, а на фото его не видно — рекомендуется выездная проверка.")
        elif says_waste is False and merged["classification"] == "likely_dump":
            notes.append("На фото вероятная свалка, но текст обращения о мусоре не говорит — сверьте обращение.")
    note = " ".join(notes) or None
    sizes = [_image_size(raw) for raw in photos]
    boxes_per_photo = [sanitize_boxes(p.get("boxes"), *sz) for p, sz in zip(photo_results, sizes)]
    all_items = [it for p in photo_results for it in (p.get("visible_items") or [])]
    return {
        "photos": photo_results,
        "boxes_per_photo": boxes_per_photo,
        "visible_items": _visible_items(all_items),
        "text_analysis": text_analysis,
        **merged,
        "context_source": ctx_source,
        "priority": priority,
        "priority_score": score,
        "factors": factors,
        "note": note,
        "latency_ms": max(p.get("_meta", {}).get("latency_ms", 0) for p in photo_results),
    }


@app.post("/api/waste/merge")
async def waste_merge(payload: dict):
    reports = payload.get("reports", [])
    if not reports:
        return JSONResponse(status_code=400, content={"error": "reports пуст"})
    events = waste_rules.merge_reports(reports)
    return {"events": events}


# Статика: фронтенд + демо-фото
FRONTEND_DIR = Path(__file__).resolve().parent.parent / "frontend"
app.mount("/static", NoCacheStaticFiles(directory=FRONTEND_DIR), name="static")
DEMO_DIR = Path(__file__).resolve().parent.parent / "demo"
if DEMO_DIR.exists():
    app.mount("/demo", NoCacheStaticFiles(directory=DEMO_DIR), name="demo")


@app.get("/", response_class=HTMLResponse)
async def index():
    html = (FRONTEND_DIR / "index.html").read_text()
    return HTMLResponse(html, headers={"Cache-Control": "no-store, max-age=0"})
