from __future__ import annotations

import math
from typing import Any


def quantity_measures_by_entity(
    quantity_rows: list[dict[str, Any]],
) -> dict[str, dict[str, float]]:
    """Index governed quantity facts without discarding count multiplicity."""
    indexed: dict[str, dict[str, float]] = {}
    for row in quantity_rows:
        entity_id = str(row.get("entityId") or "")
        if not entity_id:
            continue
        quantity_kind = str(row.get("quantityKind") or "")
        source_value = positive_float(row.get("sourceValue"))
        if source_value is None:
            continue
        bucket = indexed.setdefault(entity_id, {})
        if quantity_kind == "count":
            bucket["count"] = bucket.get("count", 0.0) + source_value
            continue
        if quantity_kind not in {"length", "area"}:
            continue
        bucket[quantity_kind] = max(bucket.get(quantity_kind, 0.0), source_value)
        normalized_value = positive_float(row.get("normalizedValue"))
        expected_unit = "m" if quantity_kind == "length" else "m2"
        if normalized_value is not None and row.get("normalizedUnit") == expected_unit:
            key = f"{quantity_kind}Normalized"
            bucket[key] = max(bucket.get(key, 0.0), normalized_value)
    return indexed


def positive_float(value: Any) -> float | None:
    try:
        converted = float(value) if value is not None else None
    except (TypeError, ValueError):
        return None
    return (
        converted
        if converted is not None and math.isfinite(converted) and converted > 0.0
        else None
    )
