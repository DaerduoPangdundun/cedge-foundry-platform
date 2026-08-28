from __future__ import annotations

import math
from typing import Any

from cad.core.cad_common import finite_number, note_degraded_evaluation
from cad.geometry.cad_planar_geometry import closed_outline_area

try:
    from ezdxf import path as ezdxf_path
except ImportError:  # pragma: no cover - surfaced by the bridge probe
    ezdxf_path = None  # type: ignore[assignment]


HATCH_FLATTEN_SAGITTA = 0.01


def hatch_boundary_area(entity: Any) -> float | None:
    paths = getattr(entity, "paths", None)
    if paths is None:
        return None
    outer_total = 0.0
    inner_total = 0.0
    largest_single = 0.0
    saw_any = False
    saw_outer = False
    try:
        boundaries = list(paths)
    except Exception:
        note_degraded_evaluation("hatch_boundary_iteration")
        return None
    ocs = entity.ocs()
    elevation = float(getattr(getattr(entity.dxf, "elevation", None), "z", 0.0) or 0.0)
    for boundary in boundaries:
        triplets = hatch_boundary_triplets(boundary, ocs=ocs, elevation=elevation)
        area = closed_outline_area(triplets)
        if area is None or area <= 0.0:
            continue
        saw_any = True
        largest_single = max(largest_single, area)
        flags = int(getattr(boundary, "path_type_flags", 0) or 0)
        if flags & 1 or flags & 16:
            saw_outer = True
            outer_total += area
        else:
            inner_total += area
    if not saw_any:
        return None
    total = outer_total - inner_total if saw_outer else largest_single
    return max(total, 0.0)


def hatch_boundary_triplets(
    boundary: Any,
    *,
    ocs: Any = None,
    elevation: float = 0.0,
) -> list[tuple[float, float, float]]:
    from_boundary = (
        getattr(ezdxf_path, "from_hatch_boundary_path", None)
        if ezdxf_path is not None
        else None
    )
    if callable(from_boundary):
        try:
            path = from_boundary(boundary, ocs=ocs, elevation=elevation)
            flattened = path.flattening(HATCH_FLATTEN_SAGITTA)
            return [(float(value.x), float(value.y), 0.0) for value in flattened]
        except Exception:
            pass
    triplets: list[tuple[float, float, float]] = []
    vertices = getattr(boundary, "vertices", None)
    bulges = getattr(boundary, "bulges", None)
    if isinstance(vertices, list):
        for index, location in enumerate(vertices):
            x, y = finite_number(location[0]), finite_number(location[1])
            if x is None or y is None:
                continue
            bulge = 0.0
            if isinstance(bulges, list) and index < len(bulges):
                bulge = finite_number(bulges[index]) or 0.0
            triplets.append((x, y, bulge))
    if len(triplets) >= 3:
        return triplets

    triplets = []
    edges = getattr(boundary, "edges", None)
    if isinstance(edges, list):
        for edge in edges:
            edge_type = str(getattr(edge, "type", "") or type(edge).__name__)
            start = getattr(edge, "start", None)
            end = getattr(edge, "end", None)
            if start is not None and end is not None and "line" in edge_type.lower():
                x, y = finite_number(start[0]), finite_number(start[1])
                if x is not None and y is not None:
                    triplets.append((x, y, 0.0))
                continue
            center = getattr(edge, "center", None)
            radius = finite_number(getattr(edge, "radius", None))
            if center is None or radius is None or radius <= 0.0:
                continue
            triplets.extend(
                (arc_x, arc_y, 0.0)
                for arc_x, arc_y in hatch_arc_edge_points(edge, center, radius)
            )
    return triplets


def hatch_arc_edge_points(
    edge: Any,
    center: Any,
    radius: float,
) -> list[tuple[float, float]]:
    start_angle = finite_number(getattr(edge, "start_angle", None))
    end_angle = finite_number(getattr(edge, "end_angle", None))
    if start_angle is None or end_angle is None:
        return []
    counter_clockwise = bool(getattr(edge, "is_counter_clockwise", True))
    delta = (
        (end_angle - start_angle) % 360.0
        if counter_clockwise
        else -((start_angle - end_angle) % 360.0)
    )
    steps = max(2, min(32, int(abs(delta) / 11.25) + 2))
    cx, cy = finite_number(center[0]), finite_number(center[1])
    if cx is None or cy is None:
        return []
    return [
        (
            cx + radius * math.cos(math.radians(start_angle + delta * index / steps)),
            cy + radius * math.sin(math.radians(start_angle + delta * index / steps)),
        )
        for index in range(steps + 1)
    ]


def hatch_outer_boundary_triplets(entity: Any) -> list[tuple[float, float, float]]:
    """Return the largest outermost hatch boundary polygon, for space detection."""
    paths = getattr(entity, "paths", None)
    if paths is None:
        return []
    try:
        boundaries = list(paths)
    except Exception:
        return []
    best: list[tuple[float, float, float]] = []
    best_area = 0.0
    saw_outer = False
    ocs = entity.ocs()
    elevation = float(getattr(getattr(entity.dxf, "elevation", None), "z", 0.0) or 0.0)
    for boundary in boundaries:
        try:
            triplets = hatch_boundary_triplets(boundary, ocs=ocs, elevation=elevation)
        except Exception:
            continue
        area = closed_outline_area(triplets)
        if area is None or area <= 0.0:
            continue
        flags = int(getattr(boundary, "path_type_flags", 0) or 0)
        is_outer = bool(flags & 1 or flags & 16)
        if is_outer and not saw_outer:
            saw_outer = True
            best = triplets
            best_area = area
            continue
        if saw_outer and not is_outer:
            continue
        if area > best_area:
            best = triplets
            best_area = area
    return best
