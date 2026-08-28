from __future__ import annotations

import math
from typing import Any

from cad.scene.cad_scene_contract import (
    SCENE_FLATTEN_MIN_TOLERANCE,
    SCENE_FLATTEN_RELATIVE_TOLERANCE,
)


def xy(value: Any) -> list[float] | None:
    if isinstance(value, (list, tuple)) and len(value) >= 2:
        try:
            return [float(value[0]), float(value[1])]
        except (TypeError, ValueError):
            return None
    return None


def flatten_tolerance(
    bounds: tuple[float | None, float | None, float | None, float | None],
) -> float:
    if bounds[0] is None or bounds[3] is None:
        return 0.01
    diagonal = math.hypot(
        float(bounds[2]) - float(bounds[0]),
        float(bounds[3]) - float(bounds[1]),
    )
    return max(
        diagonal * SCENE_FLATTEN_RELATIVE_TOLERANCE,
        SCENE_FLATTEN_MIN_TOLERANCE,
    )


def polyline_scene_geometry(
    points: list[Any],
    bulges: list[float],
    closed: bool,
) -> dict[str, Any]:
    clean_points = [resolved for item in points if (resolved := xy(item)) is not None]
    while len(bulges) < len(clean_points):
        bulges.append(0.0)
    return {
        "points": clean_points,
        "bulges": [float(value) for value in bulges[: len(clean_points)]],
        "closed": bool(closed),
    }


def dimension_segment_geometry(geometry: dict[str, Any]) -> dict[str, Any] | None:
    points = geometry.get("points") if isinstance(geometry.get("points"), dict) else {}
    first = xy(geometry.get("extensionLine1Point") or points.get("defpoint2"))
    second = xy(geometry.get("extensionLine2Point") or points.get("defpoint3"))
    definition = xy(geometry.get("definitionPoint") or points.get("defpoint"))
    if first is None or second is None or definition is None:
        return None
    delta_x = second[0] - first[0]
    delta_y = second[1] - first[1]
    axis_length = math.hypot(delta_x, delta_y)
    if axis_length <= 1e-12:
        return None
    normal_x = -delta_y / axis_length
    normal_y = delta_x / axis_length
    offset = (
        (definition[0] - first[0]) * normal_x
        + (definition[1] - first[1]) * normal_y
    )
    dimension_first = [
        first[0] + normal_x * offset,
        first[1] + normal_y * offset,
    ]
    dimension_second = [
        second[0] + normal_x * offset,
        second[1] + normal_y * offset,
    ]
    return {
        "points": [
            first,
            dimension_first,
            dimension_first,
            dimension_second,
            dimension_second,
            second,
        ],
        "representation": "aligned_dimension_definition_geometry",
    }
