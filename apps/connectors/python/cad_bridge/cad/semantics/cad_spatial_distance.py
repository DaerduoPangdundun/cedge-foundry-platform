from __future__ import annotations

import math
from typing import Any

from cad.core.cad_common import finite_number, row_geometry
from cad.semantics.cad_spatial_geometry_core import (
    arc_sweep_distance,
    entity_row_anchor,
    normalized_polyline_points,
    point_to_segment_distance,
)


def geometry_distance_to_annotation(row: dict[str, Any], x: float, y: float) -> float | None:
    geometry = row_geometry(row)
    entity_type = str(row.get("entityType") or "")
    distances: list[float] = []
    if entity_type == "LINE":
        distance = point_to_segment_distance(x, y, geometry.get("start"), geometry.get("end"))
        if distance is not None:
            distances.append(distance)
    elif entity_type in {"LWPOLYLINE", "POLYLINE"}:
        points = normalized_polyline_points(geometry, entity_type)
        pairs = list(zip(points, points[1:]))
        if geometry.get("closed") and len(points) > 1:
            pairs.append((points[-1], points[0]))
        distances.extend(
            distance
            for distance in (
                point_to_segment_distance(x, y, start, end)
                for start, end in pairs
            )
            if distance is not None
        )
    elif entity_type in {"CIRCLE", "ARC"}:
        center = geometry.get("center")
        circle_radius = finite_number(geometry.get("radius"))
        if isinstance(center, list) and len(center) >= 2 and circle_radius is not None:
            center_x, center_y = finite_number(center[0]), finite_number(center[1])
            if center_x is not None and center_y is not None:
                if entity_type == "CIRCLE":
                    distances.append(abs(math.hypot(x - center_x, y - center_y) - circle_radius))
                else:
                    distance = arc_sweep_distance(
                        x,
                        y,
                        center_x,
                        center_y,
                        circle_radius,
                        geometry.get("startAngle"),
                        geometry.get("endAngle"),
                    )
                    if distance is not None:
                        distances.append(distance)
    if distances:
        return min(distances)
    bounds = [
        finite_number(row.get(name))
        for name in ("bboxMinX", "bboxMinY", "bboxMaxX", "bboxMaxY")
    ]
    if all(value is not None for value in bounds):
        min_x, min_y, max_x, max_y = bounds
        delta_x = max(min_x - x, 0.0, x - max_x)
        delta_y = max(min_y - y, 0.0, y - max_y)
        return math.hypot(delta_x, delta_y)
    anchor = entity_row_anchor(row)
    return math.hypot(x - anchor[0], y - anchor[1]) if anchor is not None else None
