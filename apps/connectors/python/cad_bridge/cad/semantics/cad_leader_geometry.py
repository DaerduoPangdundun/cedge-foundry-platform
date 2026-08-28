from __future__ import annotations

import math
from typing import Any

from cad.core.cad_common import finite_number, row_geometry
from cad.topology.cad_topology_paths import point_to_segment_projection


def point_to_leader_target_distance(x: float, y: float, row: dict[str, Any]) -> float | None:
    geometry = row_geometry(row)
    entity_type = str(row.get("entityType") or "")
    if entity_type == "LINE":
        start = geometry.get("start")
        end = geometry.get("end")
        if isinstance(start, (list, tuple)) and isinstance(end, (list, tuple)):
            projection = point_to_segment_projection(
                (x, y),
                (float(start[0]), float(start[1])),
                (float(end[0]), float(end[1])),
            )
            return projection[0] if projection is not None else None
    if entity_type in {"LWPOLYLINE", "POLYLINE"}:
        raw_points = geometry.get("points") if entity_type == "LWPOLYLINE" else geometry.get("vertices")
        converted: list[tuple[float, float]] = []
        for value in raw_points if isinstance(raw_points, list) else []:
            location = value.get("location") if isinstance(value, dict) and "location" in value else value
            if isinstance(location, (list, tuple)) and len(location) >= 2:
                point_x, point_y = finite_number(location[0]), finite_number(location[1])
                if point_x is not None and point_y is not None:
                    converted.append((point_x, point_y))
        pairs = list(zip(converted, converted[1:]))
        if bool(geometry.get("closed")) and len(converted) > 1:
            pairs.append((converted[-1], converted[0]))
        best: float | None = None
        for start, end in pairs:
            projection = point_to_segment_projection((x, y), start, end)
            if projection is not None:
                best = projection[0] if best is None else min(best, projection[0])
        if best is not None:
            return best
    if entity_type in {"CIRCLE", "ARC"}:
        center = geometry.get("center")
        radius = finite_number(geometry.get("radius"))
        if isinstance(center, (list, tuple)) and radius is not None:
            center_x, center_y = finite_number(center[0]), finite_number(center[1])
            if center_x is not None and center_y is not None:
                return abs(math.hypot(x - center_x, y - center_y) - radius)
    bounds = [finite_number(row.get(name)) for name in ("bboxMinX", "bboxMinY", "bboxMaxX", "bboxMaxY")]
    if all(value is not None for value in bounds):
        min_x, min_y, max_x, max_y = bounds
        delta_x = max(min_x - x, 0.0, x - max_x)  # type: ignore[operator]
        delta_y = max(min_y - y, 0.0, y - max_y)  # type: ignore[operator]
        return math.hypot(delta_x, delta_y)
    return None
