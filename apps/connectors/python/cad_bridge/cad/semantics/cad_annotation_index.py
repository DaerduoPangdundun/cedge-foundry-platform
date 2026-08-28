from __future__ import annotations

import math
import re
from collections.abc import Iterable
from typing import Any

from cad.core.cad_common import finite_number


def normalized_annotation(value: str) -> str:
    return re.sub(r"\s+", " ", value).strip()


def text_spatial_index(
    text_rows: Iterable[dict[str, Any]],
) -> tuple[dict[tuple[str, int, int], list[dict[str, Any]]], float]:
    texts = [
        row
        for row in text_rows
        if str(row.get("plainText") or "").strip()
        and finite_number(row.get("insertX")) is not None
        and finite_number(row.get("insertY")) is not None
    ]
    heights = sorted(
        value
        for value in (finite_number(row.get("height")) for row in texts)
        if value is not None and value > 0
    )
    median_height = heights[len(heights) // 2] if heights else 1.0
    radius = max(median_height * 8.0, 1.0)
    grid: dict[tuple[str, int, int], list[dict[str, Any]]] = {}
    for row in texts:
        x = finite_number(row.get("insertX"))
        y = finite_number(row.get("insertY"))
        if x is None or y is None:
            continue
        key = (
            str(row.get("containerName") or ""),
            math.floor(x / radius),
            math.floor(y / radius),
        )
        grid.setdefault(key, []).append(row)
    return grid, radius
