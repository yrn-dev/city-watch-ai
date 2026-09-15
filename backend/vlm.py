"""Общий слой обращения к VLM (gemma4:31b-cloud через Ollama).

Модель — «глаза». Мы просим строгий JSON, чтобы дальше спокойно
гнать данные в правила приоритета.
"""
from __future__ import annotations

import base64
import json
import re
import time

import httpx

OLLAMA_URL = "http://localhost:11434/api/chat"
MODEL = "gemma4:31b-cloud"
TIMEOUT = 120
TEMPERATURE = 0.2


class VLMError(RuntimeError):
    pass


def _b64(path_or_bytes) -> str:
    """Принимает путь к файлу (str) или сырые байты (bytes) -> base64."""
    if isinstance(path_or_bytes, (bytes, bytearray)):
        return base64.b64encode(bytes(path_or_bytes)).decode()
    with open(str(path_or_bytes), "rb") as f:
        return base64.b64encode(f.read()).decode()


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
    imgs_b64 = [_b64(im) for im in images]

    payload = {
        "model": MODEL,
        "stream": False,
        "messages": [{"role": "user", "content": prompt, "images": imgs_b64}],
        "options": {"temperature": TEMPERATURE},
    }

    last_err = None
    for _ in range(max_retries + 1):
        try:
            t0 = time.time()
            with httpx.Client(timeout=TIMEOUT) as client:
                r = client.post(OLLAMA_URL, json=payload)
                r.raise_for_status()
            content = r.json()["message"]["content"]
            data = _extract_json(content)
            data["_meta"] = {"model": MODEL, "latency_ms": int((time.time() - t0) * 1000)}
            return data
        except json.JSONDecodeError as e:
            last_err = f"JSON parse error: {e}"
        except Exception as e:  # noqa: BLE001
            last_err = str(e)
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
  "road_type": "main_road | school_access | bridge | residential",
  "traffic_level": "high | medium | low",
  "weather": "dry | wet | ice",
  "image_quality": "good | fair | poor",
  "confidence": 0,
  "description": "2-3 предложения: состояние покрытия, дефекты, контекст (тип дороги, машины, здания, люди)"
}
Правила:
- road_type определи по фото: широкая дорога с разметкой/несколькими полосами — main_road; видны школа, дети, пешеходный переход — school_access; мост/надземное сооружение — bridge; узкая дорога во дворе/микрорайоне — residential.
- traffic_level оцени по количеству видимых машин и масштабу дороги (пусто — low, немного — medium, много/поток — high).
- weather — по покрытию: лужи/мокрое — wet, лёд/снег — ice, иначе — dry.
- Если дефектов нет — has_defect: false, defects: [].
- Если фото тёмное, размытое или под неудобным углом — понизи confidence и укажи image_quality: "poor".
- confidence — число 0-100 (уверенность в оценке дефектов).
- Ответ — только JSON, без markdown и текста вокруг."""

WASTE_PROMPT = """Ты — система мониторинга незаконных свалок. Внимательно и детально проанализируй фото. Ответь ТОЛЬКО строгим JSON:
{
  "classification": "likely_dump | normal_object | uncertain",
  "waste_types": ["plastic | construction | organic | mixed | none"],
  "scale": "scattered | small_pile | medium_pile | large_pile | none",
  "near_water": true,
  "near_residential": true,
  "image_quality": "good | fair | poor",
  "confidence": 0,
  "description": "2-3 предложения: что видно, масштаб, окружение"
}
Правила:
- classification "normal_object" — обычная контейнерная площадка, стройплощадка с материалами в порядке, чистая территория.
- classification "uncertain" + пониженный confidence — тёмное/размытое фото или непонятный объект.
- scale: scattered = разбросан по поверхности; small/medium/large_pile = куча от малой к огромной.
- near_water — true, если на фото рядом видны вода, канал, река, пруд или ливневая канава.
- near_residential — true, если рядом видны дома, заборы, дворы, окна.
- confidence — число 0-100.
- Ответ — только JSON, без markdown и пояснений."""
