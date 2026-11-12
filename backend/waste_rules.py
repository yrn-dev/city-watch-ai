"""Кейс 10: приоритет уборки свалки + слияние повторных отчётов."""
from __future__ import annotations

import math
from datetime import datetime

SCALE_RU = {
    "scattered": "разбросан по поверхности",
    "small_pile": "небольшая куча",
    "medium_pile": "средняя куча",
    "large_pile": "большая свалка",
    "none": "масштаб не установлен",
}
SCALE_SCORE = {"scattered": 1.0, "small_pile": 2.0, "medium_pile": 3.0, "large_pile": 4.0, "none": 0.0}

WASTE_RU = {
    "plastic": ("пластик", 1.0),
    "mixed": ("смешанные отходы", 1.5),
    "construction": ("строительные отходы", 2.0),
    "organic": ("органика", 1.0),
    "none": (None, 0.0),
}

CLASS_RU = {
    "likely_dump": "вероятная свалка",
    "normal_object": "нормальный объект",
    "uncertain": "неопределённо",
}

MERGE_MAX_METERS = 150.0
MERGE_MAX_DAYS = 7


def compute_priority(
    scale: str, waste_types: list[str], near_water: bool, near_residential: bool
) -> dict:
    factors: list[str] = []
    score = 0.0

    s = scale or "none"
    score += SCALE_SCORE.get(s, 0.0)
    factors.append(f"масштаб: {SCALE_RU.get(s, s)} (+{SCALE_SCORE.get(s, 0.0):.1f})")

    labels = []
    for t in waste_types or []:
        label, add = WASTE_RU.get(t, (None, 0.0))
        score += add
        if label:
            labels.append(label)
    if labels:
        factors.append("типы: " + ", ".join(labels))

    if near_water:
        score += 3.0
        factors.append("близко к воде/каналу (+3.0)")
    if near_residential:
        score += 2.0
        factors.append("близко к жилой зоне (+2.0)")

    if score >= 6.0:
        priority = "high"
    elif score >= 3.0:
        priority = "medium"
    else:
        priority = "low"

    return {"priority": priority, "score": round(score, 1), "factors": factors}


def haversine_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def _parse_dt(s: str) -> datetime | None:
    for fmt in ("%Y-%m-%d %H:%M", "%Y-%m-%dT%H:%M", "%Y-%m-%d"):
        try:
            return datetime.strptime(s, fmt)
        except ValueError:
            continue
    return None


def merge_reports(reports: list[dict]) -> list[dict]:
    """Грейдийное слияние: отчёты ближе MERGE_MAX_METERS и в пределах
    MERGE_MAX_DAYS попадают в одно событие. Дальние — свои события.
    Возвращает события с объяснением."""
    reports = sorted(reports, key=lambda r: r.get("created_at", ""))
    events: list[dict] = []

    for rep in reports:
        lat, lng = float(rep.get("lat", 0)), float(rep.get("lng", 0))
        rtype = rep.get("waste_type")
        placed = False
        for ev in events:
            d = haversine_m(lat, lng, ev["centroid"][0], ev["centroid"][1])
            days_ok = True
            dt = _parse_dt(rep.get("created_at", ""))
            if dt:
                first = _parse_dt(ev["first_at"])
                if first:
                    days_ok = abs((dt - first).days) <= MERGE_MAX_DAYS
            if d <= MERGE_MAX_METERS and days_ok and not _types_compatible(rtype, ev):
                # Рядом, но другой тип отходов — это другая свалка (защита от переобъединения)
                rep["_near_other"] = (ev, d)
                continue
            if d <= MERGE_MAX_METERS and days_ok:
                ev["reports"].append(rep)
                # centroid = среднее
                n = len(ev["reports"])
                ev["centroid"] = (
                    sum(float(x.get("lat", 0)) for x in ev["reports"]) / n,
                    sum(float(x.get("lng", 0)) for x in ev["reports"]) / n,
                )
                placed = True
                break
        if not placed:
            events.append(
                {
                    "centroid": (lat, lng),
                    "first_at": rep.get("created_at", ""),
                    "reports": [rep],
                }
            )

    # Объяснения
    for ev in events:
        reps = ev["reports"]
        if len(reps) > 1:
            max_d = max(
                haversine_m(float(a.get("lat", 0)), float(a.get("lng", 0)), float(b.get("lat", 0)), float(b.get("lng", 0)))
                for i, a in enumerate(reps)
                for b in reps[i + 1 :]
            )
            parts = [
                f"{len(reps)} отчёта",
                f"точки в пределах {int(round(max_d))} м друг от друга",
                f"время: {reps[0].get('created_at', '?')} … {reps[-1].get('created_at', '?')}",
            ]
            types = _main_types(ev)
            if types:
                parts.append("тип отходов совпадает: " + ", ".join(WASTE_RU[t][0] for t in types if t in WASTE_RU))
            if all(r.get("near_water") for r in reps):
                parts.append("общий фактор: рядом вода")
            if all(r.get("near_residential") for r in reps):
                parts.append("общий фактор: жилая зона")
            ev["explanation"] = "Слиты в одно событие: " + ", ".join(parts) + "."
        elif reps[0].get("_near_other"):
            other, d = reps[0]["_near_other"]
            mine = WASTE_RU.get(reps[0].get("waste_type"), (reps[0].get("waste_type"),))[0]
            theirs = ", ".join(WASTE_RU[t][0] for t in _main_types(other) if t in WASTE_RU)
            ev["explanation"] = (
                f"Оставлен отдельным: рядом ({int(round(d))} м) есть отчёт {other['reports'][0].get('id')}, "
                f"но тип отходов другой ({mine} ≠ {theirs}) — это другая свалка."
            )
        else:
            ev["explanation"] = "Оставлен отдельным событием (нет близких отчётов)."
        ev["report_ids"] = [r.get("id") for r in reps]
        for r in reps:
            r.pop("_near_other", None)
    return events


def _main_types(ev: dict) -> set[str]:
    """Конкретные типы отходов события ("смешанные" не считаются — совместимы с любым)."""
    return {r.get("waste_type") for r in ev["reports"] if r.get("waste_type") and r.get("waste_type") != "mixed"}


def _types_compatible(rtype: str | None, ev: dict) -> bool:
    """Тип не указан или «смешанные» — совместим; иначе должен совпасть с типом события."""
    if not rtype or rtype == "mixed":
        return True
    types = _main_types(ev)
    return not types or rtype in types
