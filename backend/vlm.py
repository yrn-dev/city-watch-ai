"""Общий слой обращения к VLM (gemma4 через alem.ai API, OpenAI-совместимый формат).

Модель — «глаза». Мы просим строгий JSON, чтобы дальше спокойно
гнать данные в правила приоритета.
"""
from __future__ import annotations

import base64
import json
import os
import re
import time
from pathlib import Path

import httpx

BASE = Path(__file__).resolve().parent


def _load_env() -> None:
    """Читает .env в корне проекта, не затирая уже заданные переменные."""
    env = BASE.parent / ".env"
    if not env.exists():
        return
    for line in env.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


_load_env()

ALEM_URL = os.environ.get("ALEM_LLM_URL", "https://llm.alem.ai/v1").rstrip("/") + "/chat/completions"
ALEM_KEY = os.environ.get("ALEM_LLM_KEY", "")
MODEL = os.environ.get("ALEM_LLM_MODEL", "gemma4")
TIMEOUT = 120
TEMPERATURE = 0.2


class VLMError(RuntimeError):
    pass


def _b64(path_or_bytes) -> tuple[str, str]:
    """Принимает путь к файлу (str) или сырые байты (bytes) -> (mime, base64)."""
    if isinstance(path_or_bytes, (bytes, bytearray)):
        raw = bytes(path_or_bytes)
    else:
        with open(str(path_or_bytes), "rb") as f:
            raw = f.read()
    if raw.startswith(b"\x89PNG"):
        mime = "image/png"
    elif raw.startswith(b"GIF8"):
        mime = "image/gif"
    elif raw[:4] == b"RIFF" and raw[8:12] == b"WEBP":
        mime = "image/webp"
    else:
        mime = "image/jpeg"
    return mime, base64.b64encode(raw).decode()


def _extract_json(text: str) -> dict:
    """Достаем JSON из ответа модели, игнорируя markdown-заборы и мусор."""
    text = text.strip()
    # Убираем ```json ... ```
    fence = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", text, re.DOTALL)
    if fence:
        text = fence.group(1)
    else:
        # Берем от первой { до последней }
        start = text.find("{")
        end = text.rfind("}")
        if start != -1 and end != -1 and end > start:
            text = text[start : end + 1]
    return json.loads(text)


def ask(prompt: str, images: list[str | bytes], max_retries: int = 2) -> dict:
    """images — список путей к файлам (str) или сырых байтов (bytes)."""
    content: list[dict] = [{"type": "text", "text": prompt}]
    for im in images:
        mime, b64 = _b64(im)
        content.append({"type": "image_url", "image_url": {"url": f"data:{mime};base64,{b64}"}})

    payload = {
        "model": MODEL,
        "temperature": TEMPERATURE,
        "messages": [{"role": "user", "content": content}],
    }
    headers = {
        "Authorization": f"Bearer {ALEM_KEY}",
        "Content-Type": "application/json",
    }

    last_err = None
    for attempt in range(max_retries + 1):
        try:
            t0 = time.time()
            with httpx.Client(timeout=TIMEOUT) as client:
                r = client.post(ALEM_URL, json=payload, headers=headers)
                # 4xx (ключ/модель/формат) повтором не чинится — сразу ошибку
                if 400 <= r.status_code < 500 and r.status_code != 429:
                    raise VLMError(f"HTTP {r.status_code}: {r.text[:300]}")
                r.raise_for_status()
            content_txt = r.json()["choices"][0]["message"]["content"]
            data = _extract_json(content_txt)
            data["_meta"] = {"model": MODEL, "latency_ms": int((time.time() - t0) * 1000)}
            return data
        except json.JSONDecodeError as e:
            last_err = f"JSON parse error: {e}"
        except VLMError:
            raise
        except Exception as e:  # noqa: BLE001
            last_err = str(e)
        if attempt < max_retries:
            time.sleep(1.5)
    raise VLMError(last_err or "unknown VLM error")


# ---------------------------------------------------------------------------
# Промпты
# ---------------------------------------------------------------------------

ROAD_PROMPT = """Ты — система диагностики дорожного покрытия. Внимательно и детально проанализируй фото дороги. Ответь ТОЛЬКО строгим JSON без пояснений:
{
  "has_defect": true,
  "defects": [
    {"type": "pothole | crack | erosion | other | none",
     "severity": "low | medium | high",
     "location": "короткое описание, где на фото (левая/правая часть, центр, передний план)"}
  ],
  "boxes": [
    {"label": "1-3 слова: что помечено (яма, трещина, эрозия)",
     "x": 0.0, "y": 0.0, "w": 0.0, "h": 0.0}
  ],
  "road_type": "main_road | school_access | bridge | residential",
  "traffic_level": "high | medium | low",
  "weather": "dry | wet | ice",
  "image_quality": "good | fair | poor",
  "confidence": 0,
  "description": "2-3 предложения: состояние покрытия, дефекты, контекст (тип дороги, машины, здания, люди)"
}
Правила:
- boxes — прямоугольники вокруг каждого обнаруженного дефекта. Координаты x,y,w,h — ТОЛЬКО доли от 0.0 до 1.0 относительно ширины/высоты фото (НЕ пиксели!). (x,y) — левый верхний угол рамки, (w,h) — ширина/высота рамки. Рамка плотно обнимает дефект. Не более 5 рамок; если дефектов нет — boxes: [].
- road_type определи по фото: широкая дорога с разметкой/несколькими полосами — main_road; видны школа, дети, пешеходный переход — school_access; мост/надземное сооружение — bridge; узкая дорога во дворе/микрорайоне — residential.
- traffic_level оцени по количеству видимых машин и масштабу дороги (пусто — low, немного — medium, много/поток — high).
- weather — по покрытию: лужи/мокрое — wet, лёд/снег — ice, иначе — dry.
- Если дефектов нет — has_defect: false, defects: [].
- Если фото тёмное, размытое или под неудобным углом — понизи confidence и укажи image_quality: "poor".
- confidence — число 0-100 (уверенность в оценке дефектов).
- Ответ — только JSON, без markdown и текста вокруг."""

TEXT_PROMPT = """Ты — система разбора обращений граждан о мусоре (оператор 109). Текст может быть на русском или казахском. Проанализируй обращение и ответь ТОЛЬКО строгим JSON:
{
  "mentions_waste": true,
  "waste_types": ["plastic | construction | organic | mixed"],
  "scale_hint": "scattered | small_pile | medium_pile | large_pile | none",
  "near_water": true,
  "near_residential": false,
  "keywords": ["до 5 коротких фраз ДОСЛОВНО из текста, на которых основан вывод"],
  "summary": "одно предложение на русском: что и где сообщает житель"
}
Правила:
- mentions_waste — сообщает ли текст о мусоре/свалке.
- near_water — true, если упомянуты канал, река, арык, вода, берег, пруд (су, арна, өзен, жаға); null, если не упомянуто.
- near_residential — true, если упомянуты дома, двор, школа, жилой массив (үй, аула, мектеп); null, если не упомянуто.
- waste_types — только то, что следует из текста; если не ясно — [].
- scale_hint — по словам «большая», «гора», «немного», «разбросан»; если не ясно — "none".
- Ответ — только JSON, без markdown.

Обращение:
"""

WASTE_PROMPT = """Ты — система мониторинга незаконных свалок. Внимательно и детально проанализируй фото. Ответь ТОЛЬКО строгим JSON:
{
  "classification": "likely_dump | normal_object | uncertain",
  "waste_types": ["plastic | construction | organic | mixed | none"],
  "visible_items": ["до 4 конкретных предметов, реально видимых на фото (мешки, бутылки, шины, кирпичи)"],
  "scale": "scattered | small_pile | medium_pile | large_pile | none",
  "boxes": [
    {"label": "1-3 слова: что помечено (мусор, куча, мешки)",
     "x": 0.0, "y": 0.0, "w": 0.0, "h": 0.0}
  ],
  "near_water": true,
  "near_residential": true,
  "image_quality": "good | fair | poor",
  "confidence": 0,
  "description": "2-3 предложения: что видно, масштаб, окружение"
}
Правила:
- visible_items — до 4 КОНКРЕТНЫХ предметов мусора, реально видимых на фото (не категории, а что видишь: "мешки", "пластиковые бутылки", "шины"). Если мусора нет — [].
- boxes — прямоугольники вокруг мусора. Координаты x,y,w,h — ТОЛЬКО доли от 0.0 до 1.0 относительно ширины/высоты фото (НЕ пиксели!). (x,y) — левый верхний угол, (w,h) — размер. Не более 5 рамок; если мусора нет — [].
- classification "normal_object" — обычная контейнерная площадка, стройплощадка с материалами в порядке, чистая территория.
- classification "uncertain" + пониженный confidence — тёмное/размытое фото или непонятный объект.
- scale: scattered = разбросан по поверхности; small/medium/large_pile = куча от малой к огромной.
- near_water — true, если на фото рядом видны вода, канал, река, пруд или ливневая канава.
- near_residential — true, если рядом видны дома, заборы, дворы, окна.
- confidence — число 0-100.
- Ответ — только JSON, без markdown и пояснений."""
