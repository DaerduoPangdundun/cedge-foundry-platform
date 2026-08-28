from __future__ import annotations

import math
from typing import Any

from cad.core.cad_common import finite_number, row_geometry
from cad.semantics.cad_spatial_geometry_core import entity_row_anchor, normalized_polyline_points


def sampled_segment_points(
    start: Any,
    end: Any,
    radius: float,
    limit: int = 24,
) -> list[tuple[float, float, float]]:
    if (
        not isinstance(start, (list, tuple))
        or not isinstance(end, (list, tuple))
        or len(start) < 2
        or len(end) < 2
    ):
        return []
    start_x, start_y = finite_number(start[0]), finite_number(start[1])
    end_x, end_y = finite_number(end[0]), finite_number(end[1])
    if None in {start_x, start_y, end_x, end_y}:
        return []
    length = math.hypot(end_x - start_x, end_y - start_y)
    steps = max(1, min(limit - 1, math.ceil(length / max(radius, 1e-9))))
    return [
        (
            start_x + (end_x - start_x) * index / steps,
            start_y + (end_y - start_y) * index / steps,
            0.0,
        )
        for index in range(steps + 1)
    ]


def entity_relation_search_points(
    row: dict[str, Any],
    radius: float,
) -> list[tuple[float, float, float]]:
    geometry = row_geometry(row)
    entity_type = str(row.get("entityType") or "")
    points: list[tuple[float, float, float]] = []
    if entity_type == "LINE":
        points.extend(sampled_segment_points(geometry.get("start"), geometry.get("end"), radius))
    elif entity_type in {"LWPOLYLINE", "POLYLINE"}:
        converted = [(x, y, 0.0) for x, y in normalized_polyline_points(geometry, entity_type)]
        if len(converted) > 32:
            converted = [
                converted[round(index * (len(converted) - 1) / 31)]
                for index in range(32)
            ]
        points.extend(converted)
    elif entity_type in {"CIRCLE", "ARC"}:
        center = geometry.get("center")
        circle_radius = finite_number(geometry.get("radius"))
        if isinstance(center, list) and len(center) >= 2 and circle_radius is not None:
            center_x, center_y = finite_number(center[0]), finite_number(center[1])
            if center_x is not None and center_y is not None:
                points.append((center_x, center_y, 0.0))
                points.extend(
                    (
                        center_x + math.cos(index * math.pi / 4.0) * circle_radius,
                        center_y + math.sin(index * math.pi / 4.0) * circle_radius,
                        0.0,
                    )
                    for index in range(8)
                )
    anchor = entity_row_anchor(row)
    if anchor is not None:
        points.append(anchor)
    deduplicated: dict[tuple[int, int], tuple[float, float, float]] = {}
    precision = max(radius / 1000.0, 1e-9)
    for point_value in points:
        deduplicated[
            (
                round(point_value[0] / precision),
                round(point_value[1] / precision),
            )
        ] = point_value
    return list(deduplicated.values())[:40]
