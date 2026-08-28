from __future__ import annotations

import json
import math
from typing import Any

from cad.core.cad_common import finite_number, point_segment_projection


def entity_row_anchor(row: dict[str, Any]) -> tuple[float, float, float] | None:
    values = [
        finite_number(row.get(name))
        for name in ("bboxMinX", "bboxMinY", "bboxMaxX", "bboxMaxY")
    ]
    if all(value is not None for value in values):
        min_x, min_y, max_x, max_y = values
        return ((min_x + max_x) / 2.0, (min_y + max_y) / 2.0, 0.0)
    try:
        geometry = json.loads(str(row.get("geometryJson") or "{}"))
    except json.JSONDecodeError:
        return None
    for key in ("insert", "center", "location", "start"):
        point_value = geometry.get(key)
        if isinstance(point_value, list) and len(point_value) >= 2:
            x, y = finite_number(point_value[0]), finite_number(point_value[1])
            z = finite_number(point_value[2]) if len(point_value) > 2 else 0.0
            if x is not None and y is not None:
                return x, y, z or 0.0
    return None


def point_to_segment_distance(x: float, y: float, start: Any, end: Any) -> float | None:
    if (
        not isinstance(start, (list, tuple))
        or not isinstance(end, (list, tuple))
        or len(start) < 2
        or len(end) < 2
    ):
        return None
    start_x, start_y = finite_number(start[0]), finite_number(start[1])
    end_x, end_y = finite_number(end[0]), finite_number(end[1])
    if None in {start_x, start_y, end_x, end_y}:
        return None
    projection = point_segment_projection(x, y, start_x, start_y, end_x, end_y)
    return projection[0] if projection is not None else math.hypot(x - start_x, y - start_y)


def normalized_polyline_points(
    geometry: dict[str, Any],
    entity_type: str,
) -> list[tuple[float, float]]:
    raw_points = geometry.get("points") if entity_type == "LWPOLYLINE" else geometry.get("vertices")
    converted: list[tuple[float, float]] = []
    for value in raw_points if isinstance(raw_points, list) else []:
        if isinstance(value, dict) and "location" in value:
            value = value["location"]
        if isinstance(value, dict):
            x_value, y_value = finite_number(value.get("x")), finite_number(value.get("y"))
        elif isinstance(value, (list, tuple)) and len(value) >= 2:
            x_value, y_value = finite_number(value[0]), finite_number(value[1])
        else:
            continue
        if x_value is not None and y_value is not None:
            converted.append((x_value, y_value))
    return converted


def arc_sweep_distance(
    x: float,
    y: float,
    center_x: float,
    center_y: float,
    radius: float,
    start_angle_degrees: Any,
    end_angle_degrees: Any,
) -> float | None:
    """Return distance to a CCW arc, using endpoints outside its sweep."""
    start_angle = finite_number(start_angle_degrees)
    end_angle = finite_number(end_angle_degrees)
    radial_offset = abs(math.hypot(x - center_x, y - center_y) - radius)
    if start_angle is None or end_angle is None:
        return radial_offset
    sweep = (end_angle - start_angle) % 360.0
    if sweep <= 1e-9:
        return radial_offset
    point_angle = math.degrees(math.atan2(y - center_y, x - center_x))
    if (point_angle - start_angle) % 360.0 <= sweep:
        return radial_offset
    start_x = center_x + radius * math.cos(math.radians(start_angle))
    start_y = center_y + radius * math.sin(math.radians(start_angle))
    end_x = center_x + radius * math.cos(math.radians(end_angle))
    end_y = center_y + radius * math.sin(math.radians(end_angle))
    return min(
        math.hypot(x - start_x, y - start_y),
        math.hypot(x - end_x, y - end_y),
    )
