from __future__ import annotations

import json
import math
from typing import Any

from cad.core.cad_common import finite_number
from cad.geometry.cad_planar_geometry import polyline_triplets
from cad.geometry.cad_curve_geometry import bulge_arc_curve
from cad.quantity.cad_quantity_affine import LinearTransform, conformal_scale, transform_vector
from cad.quantity.cad_quantity_curve_transforms import integrated_affine_arc_length


def json_geometry(row: dict[str, Any]) -> dict[str, Any]:
    try:
        value = json.loads(str(row.get("geometryJson") or "{}"))
    except json.JSONDecodeError:
        return {}
    return value if isinstance(value, dict) else {}


def scale_pair(geometry: dict[str, Any]) -> tuple[float, float]:
    scale = geometry.get("scale")
    scale_x = finite_number(scale[0]) if isinstance(scale, list) and len(scale) > 0 else 1.0
    scale_y = finite_number(scale[1]) if isinstance(scale, list) and len(scale) > 1 else 1.0
    return (
        scale_x if scale_x is not None else 1.0,
        scale_y if scale_y is not None else 1.0,
    )


def array_multiplicity(geometry: dict[str, Any]) -> int:
    rows = max(1, int(finite_number(geometry.get("rowCount")) or 1))
    columns = max(1, int(finite_number(geometry.get("columnCount")) or 1))
    return rows * columns


def transformed_segment_length(
    start: tuple[float, float],
    end: tuple[float, float],
    transform: LinearTransform,
) -> float:
    x, y = transform_vector(transform, end[0] - start[0], end[1] - start[1])
    return math.hypot(x, y)


def transformed_entity_length(
    row: dict[str, Any],
    transform: LinearTransform,
) -> tuple[float | None, str]:
    source_length = finite_number(row.get("length"))
    if source_length is None or source_length <= 0.0:
        return None, "no_source_length"
    uniform_scale = conformal_scale(transform)
    if uniform_scale is not None:
        return source_length * uniform_scale, "conformal_affine_scale"

    geometry = json_geometry(row)
    entity_type = str(row.get("entityType") or geometry.get("type") or "")
    if entity_type == "LINE":
        start, end = geometry.get("start"), geometry.get("end")
        if (
            isinstance(start, list)
            and len(start) >= 2
            and isinstance(end, list)
            and len(end) >= 2
        ):
            return transformed_segment_length(
                (float(start[0]), float(start[1])),
                (float(end[0]), float(end[1])),
                transform,
            ), "affine_line_exact"
    if entity_type == "CIRCLE":
        radius = finite_number(geometry.get("radius"))
        if radius is not None:
            return integrated_affine_arc_length(
                radius,
                transform,
                0.0,
                360.0,
            ), "affine_circle_simpson"
    if entity_type == "ARC":
        radius = finite_number(geometry.get("radius"))
        start = finite_number(geometry.get("startAngle"))
        end = finite_number(geometry.get("endAngle"))
        if radius is not None and start is not None and end is not None:
            return integrated_affine_arc_length(
                radius,
                transform,
                start,
                (end - start) % 360.0,
            ), "affine_arc_simpson"
    if entity_type in {"LWPOLYLINE", "POLYLINE"}:
        triplets = polyline_triplets(
            geometry,
            from_vertices=entity_type == "POLYLINE",
        )
        pairs = list(zip(triplets, triplets[1:]))
        if geometry.get("closed") and len(triplets) > 1:
            pairs.append((triplets[-1], triplets[0]))
        total = 0.0
        for start, end in pairs:
            start_point, end_point = (start[0], start[1]), (end[0], end[1])
            curve = bulge_arc_curve(start_point, end_point, start[2])
            if curve is None:
                total += transformed_segment_length(
                    start_point,
                    end_point,
                    transform,
                )
            else:
                total += integrated_affine_arc_length(
                    float(curve["radius"]),
                    transform,
                    float(curve["startAngle"]),
                    float(curve["sweepAngle"]),
                )
        return total, "affine_polyline_exact_and_simpson"
    return None, "affine_entity_type_unsupported"
