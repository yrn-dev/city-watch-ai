"""Кейс 9: правила приоритета ремонта дороги.

Модель говорит ЧТО видит (дефекты + серьёзность). Приоритет решает
детерминированная функция от дефектов и контекста — это и даёт
объяснимость: каждый фактор виден в ответе.
"""
from __future__ import annotations

TYPE_RU = {
    "pothole": "яма/выбоина",
    "crack": "трещина",
    "erosion": "эрозия/износ покрытия",
    "other": "другой дефект",
    "none": "",
}
SEV_RU = {"low": "низкая", "medium": "средняя", "high": "высокая"}

# База по типу дефекта (насколько сам по себе опасен)
BASE_SCORE = {"pothole": 2.5, "crack": 1.5, "erosion": 1.5, "other": 1.0}
# Множитель по серьёзности
SEV_MULT = {"low": 0.5, "medium": 1.0, "high": 1.4}
# Надбавка за каждый дополнительный дефект (сверх самого опасного)
EXTRA_DEFECT = 0.5
# Контекст: тип дороги (вклад, подпись)
ROAD_CONTEXT = {
    "main_road": (2.0, "магистральная дорога"),
    "school_access": (3.0, "зона у школы"),
    "bridge": (3.0, "мост"),
    "residential": (1.0, "дворовая/внутриквартальная"),
}
TRAFFIC = {"high": (1.0, "интенсивный трафик"), "medium": (0.5, "средний трафик"), "low": (0.0, None)}
WEATHER = {"dry": (0.0, None), "wet": (0.5, "мокрое покрытие"), "ice": (1.0, "льдо/снег — скользко")}


def compute_priority(defects: list[dict], road_type: str, traffic: str, weather: str) -> dict:
    """defects — объединённый список {"type","severity","location"} по всем фото."""
    factors: list[str] = []
    score = 0.0

    if not defects:
        return {"priority": "none", "score": 0.0, "factors": ["дефекты не обнаружены"]}

    # Основу даёт самый опасный дефект; остальные — небольшая надбавка.
    # Иначе сумма нескольких дефектов перебивает контекст (двор ≈ магистраль).
    def _weight(d: dict) -> float:
        return BASE_SCORE.get(d.get("type", "other"), 1.0) * SEV_MULT.get(d.get("severity", "medium"), 1.0)

    ranked = sorted(defects, key=_weight, reverse=True)
    for i, d in enumerate(ranked):
        t = d.get("type", "other")
        s = d.get("severity", "medium")
        label = f"{TYPE_RU.get(t, 'дефект')}: серьёзность {SEV_RU.get(s, 'средняя')}"
        if i == 0:
            add = _weight(d)
            factors.append(f"{label} — самый опасный дефект (+{add:.1f})")
        else:
            add = EXTRA_DEFECT
            factors.append(f"ещё дефект — {label} (+{add:.1f})")
        score += add

    r_add, r_label = ROAD_CONTEXT.get(road_type, (0.0, None))
    score += r_add
    if r_label:
        factors.append(f"контекст: {r_label} (+{r_add:.1f})")

    t_add, t_label = TRAFFIC.get(traffic, (0.0, None))
    score += t_add
    if t_label:
        factors.append(t_label + f" (+{t_add:.1f})")

    w_add, w_label = WEATHER.get(weather, (0.0, None))
    score += w_add
    if w_label:
        factors.append(w_label + f" (+{w_add:.1f})")

    if score >= 5.5:
        priority = "high"
    elif score >= 3.0:
        priority = "medium"
    else:
        priority = "low"

    return {"priority": priority, "score": round(score, 1), "factors": factors}
