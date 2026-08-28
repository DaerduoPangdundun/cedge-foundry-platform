from __future__ import annotations

import math
from typing import Any

from cad.core.cad_common import note_degraded_evaluation
from cad.backend.cad_ezdxf_geometry import entity_bounds
from cad.geometry.cad_hatch_geometry import hatch_boundary_triplets
from cad.scene.cad_scene_ellipse import ellipse_scene_points
from cad.scene.cad_scene_normalization import flatten_tolerance


def scene_xy(value: Any) -> list[float] | None:
    if isinstance(value, dict) and "x" in value and "y" in value:
        value = [value.get("x"), value.get("y")]
    if not isinstance(value, (list, tuple)) or len(value) < 2:
        return None
    try:
        result = [float(value[0]), float(value[1])]
        return result if all(math.isfinite(item) for item in result) else None
    except (TypeError, ValueError):
        return None


def scene_number(value: Any, default: float = 0.0) -> float:
    try:
        result = float(value)
        return result if math.isfinite(result) else default
    except (TypeError, ValueError):
        return default


def flatten_polyline(values: Any, bulges: Any = None, closed: bool = False) -> list[float]:
    """Flatten a canonical polyline, including bulge arcs, to XY pairs."""
    parsed: list[tuple[list[float], float]] = []
    for index, value in enumerate(values if isinstance(values, list) else []):
        location = scene_xy(value.get("point") if isinstance(value, dict) and "point" in value else value)
        if location is None:
            continue
        bulge_value = (
            value.get("bulge")
            if isinstance(value, dict)
            else (bulges[index] if isinstance(bulges, list) and index < len(bulges) else 0)
        )
        parsed.append((location, scene_number(bulge_value)))
    if len(parsed) < 2:
        return []
    pairs = list(zip(parsed, parsed[1:])) + ([(parsed[-1], parsed[0])] if closed else [])
    result: list[float] = []
    for (start, bulge), (end, _next_bulge) in pairs:
        if abs(bulge) < 1e-10:
            segment = [*start, *end]
        else:
            dx, dy = end[0] - start[0], end[1] - start[1]
            chord = math.hypot(dx, dy)
            if chord < 1e-10:
                segment = [*start]
            else:
                distance = chord * (1 - bulge * bulge) / (4 * bulge)
                center = [
                    (start[0] + end[0]) / 2 - dy / chord * distance,
                    (start[1] + end[1]) / 2 + dx / chord * distance,
                ]
                sweep = 4 * math.atan(bulge)
                radius = math.dist(start, center)
                angle = math.atan2(start[1] - center[1], start[0] - center[0])
                steps = max(4, min(64, int(abs(sweep) / (math.pi / 24)) + 1))
                segment = []
                for step in range(steps + 1):
                    current = angle + sweep * step / steps
                    segment.extend((
                        center[0] + radius * math.cos(current),
                        center[1] + radius * math.sin(current),
                    ))
        if result and len(segment) >= 2 and result[-2:] == segment[:2]:
            segment = segment[2:]
        result.extend(segment)
    return result


def ezdxf_hatch_paths(entity: Any) -> list[list[list[float]]]:
    result: list[list[list[float]]] = []
    paths = getattr(entity, "paths", None)
    if paths is None:
        return result
    try:
        boundaries = list(paths)
    except Exception:
        return result
    ocs = entity.ocs()
    elevation = float(getattr(getattr(entity.dxf, "elevation", None), "z", 0.0) or 0.0)
    for boundary in boundaries:
        points = [
            [float(x), float(y)]
            for x, y, _bulge in hatch_boundary_triplets(
                boundary, ocs=ocs, elevation=elevation
            )
        ]
        if len(points) >= 3:
            result.append(points)
    return result


TEXT_ENTITY_TYPES = frozenset({"TEXT", "MTEXT", "ATTRIB", "ATTDEF"})
POLYLINE_SPLINE_FIT_FLAG = 4

try:
    from ezdxf.math import BSpline as _ezdxf_bspline
except ImportError:  # pragma: no cover - ezdxf is a required runtime dependency
    _ezdxf_bspline = None  # type: ignore[assignment]


def ezdxf_scene_text_alignment(entity: Any, geometry: dict[str, Any]) -> dict[str, Any]:
    dxf = entity.dxf
    halign = int(getattr(dxf, "halign", 0) or 0)
    valign = int(getattr(dxf, "valign", 0) or 0)
    enriched = {**geometry, "halign": halign, "valign": valign}
    if (halign or valign) and dxf.hasattr("align_point"):
        anchor = scene_xy(dxf.align_point)
        if anchor is not None:
            enriched["insert"] = anchor
    return enriched


def ezdxf_spline_fit_polyline_points(entity: Any, tolerance: float) -> list[list[float]]:
    """Flatten a spline-fit POLYLINE control frame into the fitted curve."""
    if _ezdxf_bspline is None:
        return []
    try:
        controls = [(scene_number(v.dxf.location[0]), scene_number(v.dxf.location[1])) for v in entity.vertices]
        if len(controls) < 3:
            return []
        return [[p[0], p[1]] for p in _ezdxf_bspline(controls, order=min(4, len(controls))).flattening(tolerance)]
    except Exception:
        note_degraded_evaluation("scene_spline_fit_polyline")
        return []


def ezdxf_ellipse_scene_geometry(
    entity: Any,
    geometry: dict[str, Any],
) -> dict[str, Any]:
    tolerance = flatten_tolerance(entity_bounds(entity))
    points, closed = ellipse_scene_points(geometry, tolerance)
    return {
        **geometry,
        "flattenedPoints": points,
        "flattenTolerance": tolerance,
        "ellipseClosed": closed,
    }


def ezdxf_leader_scene_geometry(entity: Any) -> dict[str, Any] | None:
    """Normalize LEADER/MULTILEADER into a drawable point chain."""
    entity_type = entity.dxftype()
    try:
        if entity_type == "LEADER":
            points = [
                [float(vertex[0]), float(vertex[1])]
                for vertex in (entity.vertices or [])
                if len(tuple(vertex)) >= 2
            ]
            return {"type": entity_type, "points": points} if len(points) >= 2 else None
        if entity_type == "MULTILEADER":
            context = getattr(entity, "context", None)
            points: list[list[float]] = []
            for leader_data in getattr(context, "leaders", None) or []:
                for line in getattr(leader_data, "lines", None) or []:
                    for vertex in getattr(line, "vertices", None) or []:
                        if len(tuple(vertex)) >= 2:
                            candidate = [float(vertex[0]), float(vertex[1])]
                            if not points or points[-1] != candidate:
                                points.append(candidate)
            if len(points) == 1:
                from cad.backend.cad_ezdxf_mleader import mleader_annotation

                annotation = mleader_annotation(entity)
                if annotation is not None:
                    anchor = annotation.anchor[:2]
                    if [float(anchor[0]), float(anchor[1])] != points[0]:
                        points.append([float(anchor[0]), float(anchor[1])])
            if len(points) >= 2:
                return {"type": entity_type, "points": points}
    except Exception:
        note_degraded_evaluation("scene_leader_geometry")
    return None
