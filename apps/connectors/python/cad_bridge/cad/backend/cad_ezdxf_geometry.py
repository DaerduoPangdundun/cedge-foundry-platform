from __future__ import annotations

import math
from typing import Any

from cad.core.cad_common import normalize_string, note_degraded_evaluation, scalar
from cad.geometry.cad_hatch_geometry import hatch_boundary_area
from cad.backend.cad_ezdxf_mleader import mleader_annotation
from cad.geometry.cad_planar_geometry import (
    closed_outline_area,
    ellipse_axis_lengths,
    ellipse_perimeter,
    normalized_ellipse_sweep,
    point,
    polyline_triplets,
    segment_chain_length,
)

try:
    from ezdxf import bbox as ezdxf_bbox
except ImportError:  # pragma: no cover - surfaced by the bridge probe
    ezdxf_bbox = None  # type: ignore[assignment]


def entity_text(entity: Any) -> str:
    entity_type = entity.dxftype()
    if entity_type in {"TEXT", "ATTRIB", "ATTDEF"}:
        return normalize_string(str(getattr(entity.dxf, "text", "") or ""))
    if entity_type == "MTEXT":
        return normalize_string(str(getattr(entity, "text", "") or ""))
    if entity_type == "DIMENSION":
        return normalize_string(str(getattr(entity.dxf, "text", "") or ""))
    if entity_type == "MULTILEADER":
        annotation = mleader_annotation(entity)
        return annotation.text if annotation is not None else ""
    return ""


def plain_text(entity: Any) -> str:
    if entity.dxftype() == "MTEXT" and hasattr(entity, "plain_text"):
        try:
            return str(entity.plain_text())
        except Exception:
            pass
    return entity_text(entity)


def lwpolyline_geometry(entity: Any) -> dict[str, Any]:
    points = [
        {
            "x": float(item[0]),
            "y": float(item[1]),
            "startWidth": float(item[2]),
            "endWidth": float(item[3]),
            "bulge": float(item[4]),
        }
        for item in entity.get_points("xyseb")
    ]
    return {
        "type": "LWPOLYLINE",
        "closed": bool(entity.closed),
        "elevation": scalar(entity.dxf.elevation),
        "points": points,
    }


def polyline_geometry(entity: Any) -> dict[str, Any]:
    vertices = [
        {
            "location": point(getattr(vertex.dxf, "location", None)),
            "bulge": float(getattr(vertex.dxf, "bulge", 0.0) or 0.0),
            "startWidth": float(getattr(vertex.dxf, "start_width", 0.0) or 0.0),
            "endWidth": float(getattr(vertex.dxf, "end_width", 0.0) or 0.0),
        }
        for vertex in entity.vertices
    ]
    return {"type": "POLYLINE", "closed": bool(entity.is_closed), "vertices": vertices}


def entity_geometry(entity: Any) -> dict[str, Any]:
    entity_type = entity.dxftype()
    dxf = entity.dxf
    if entity_type == "LINE":
        return {"type": entity_type, "start": point(dxf.start), "end": point(dxf.end)}
    if entity_type == "POINT":
        return {"type": entity_type, "location": point(dxf.location)}
    if entity_type == "CIRCLE":
        return {"type": entity_type, "center": point(dxf.center), "radius": float(dxf.radius)}
    if entity_type == "ARC":
        return {
            "type": entity_type,
            "center": point(dxf.center),
            "radius": float(dxf.radius),
            "startAngle": float(dxf.start_angle),
            "endAngle": float(dxf.end_angle),
        }
    if entity_type == "ELLIPSE":
        return {
            "type": entity_type,
            "center": point(dxf.center),
            "majorAxis": point(dxf.major_axis),
            "extrusion": point(getattr(dxf, "extrusion", (0.0, 0.0, 1.0))),
            "ratio": float(dxf.ratio),
            "startParam": float(dxf.start_param),
            "endParam": float(dxf.end_param),
        }
    if entity_type in {"3DFACE", "SOLID", "TRACE"}:
        names = (
            ("vtx0", "vtx1", "vtx3", "vtx2")
            if entity_type in {"SOLID", "TRACE"}
            else ("vtx0", "vtx1", "vtx2", "vtx3")
        )
        vertices = [point(getattr(dxf, name)) for name in names if dxf.hasattr(name)]
        while len(vertices) > 2 and vertices[-1] == vertices[-2]:
            vertices.pop()
        return {"type": entity_type, "vertices": vertices}
    if entity_type == "LWPOLYLINE":
        return lwpolyline_geometry(entity)
    if entity_type == "POLYLINE":
        return polyline_geometry(entity)
    if entity_type in {"TEXT", "ATTRIB", "ATTDEF", "MTEXT"}:
        return {"type": entity_type, "insert": point(dxf.insert), "text": entity_text(entity)}
    if entity_type == "INSERT":
        return {
            "type": entity_type,
            "name": str(dxf.name),
            "insert": point(dxf.insert),
            "scale": [float(dxf.xscale), float(dxf.yscale), float(dxf.zscale)],
            "rotation": float(dxf.rotation),
            "rowCount": int(getattr(dxf, "row_count", 1) or 1),
            "columnCount": int(getattr(dxf, "column_count", 1) or 1),
            "rowSpacing": float(getattr(dxf, "row_spacing", 0.0) or 0.0),
            "columnSpacing": float(getattr(dxf, "column_spacing", 0.0) or 0.0),
        }
    if entity_type == "DIMENSION":
        points = {
            name: point(getattr(dxf, name))
            for name in ("defpoint", "defpoint2", "defpoint3", "defpoint4", "defpoint5")
            if dxf.hasattr(name)
        }
        return {
            "type": entity_type,
            "dimensionType": int(dxf.dimtype),
            "points": points,
            "text": entity_text(entity),
        }
    try:
        attributes = {str(name): scalar(value) for name, value in entity.dxfattribs().items()}
    except Exception:
        attributes = {"handle": str(getattr(dxf, "handle", "") or "")}
    return {"type": entity_type, "dxf": attributes}


def entity_bounds(entity: Any) -> tuple[float | None, float | None, float | None, float | None]:
    if ezdxf_bbox is None:
        return None, None, None, None
    try:
        box = ezdxf_bbox.extents([entity], fast=True)
        if not box.has_data:
            return None, None, None, None
        return float(box.extmin.x), float(box.extmin.y), float(box.extmax.x), float(box.extmax.y)
    except Exception:
        note_degraded_evaluation("entity_bounds")
        return None, None, None, None


def spline_flattened_length(entity: Any) -> float | None:
    flattening = getattr(entity, "flattening", None)
    if not callable(flattening):
        return None
    try:
        points = [(value.x, value.y) for value in flattening(spline_flatten_distance(entity))]
    except Exception:
        note_degraded_evaluation("spline_length_flattening")
        return None
    if len(points) < 2:
        return None
    return sum(math.dist(points[index], points[index + 1]) for index in range(len(points) - 1))


def spline_flatten_distance(entity: Any) -> float:
    diagonal = 0.0
    try:
        control_points = list(entity.control_points)
        xs = [float(value[0]) for value in control_points]
        ys = [float(value[1]) for value in control_points]
        if xs and ys:
            diagonal = math.hypot(max(xs) - min(xs), max(ys) - min(ys))
    except Exception:
        diagonal = 0.0
    distance = diagonal * 1e-4 if diagonal > 0.0 else 0.01
    return min(max(distance, 1e-9), 100.0)


def entity_length(entity: Any, geometry: dict[str, Any]) -> float | None:
    entity_type = entity.dxftype()
    if entity_type == "LINE":
        start, end = geometry.get("start"), geometry.get("end")
        return math.dist(start, end) if start and end else None
    if entity_type == "CIRCLE":
        return 2.0 * math.pi * float(geometry["radius"])
    if entity_type == "ARC":
        sweep = (float(geometry["endAngle"]) - float(geometry["startAngle"])) % 360.0
        return math.radians(sweep) * float(geometry["radius"])
    if entity_type in {"LWPOLYLINE", "POLYLINE"}:
        return segment_chain_length(
            polyline_triplets(geometry, from_vertices=entity_type == "POLYLINE"),
            bool(geometry.get("closed")),
        )
    if entity_type == "ELLIPSE":
        axes = ellipse_axis_lengths(geometry)
        if axes is None:
            return None
        return ellipse_perimeter(axes[0], axes[1], normalized_ellipse_sweep(geometry))
    if entity_type == "SPLINE":
        return spline_flattened_length(entity)
    return None


def entity_area(entity: Any, geometry: dict[str, Any]) -> float | None:
    entity_type = entity.dxftype()
    if entity_type == "CIRCLE":
        return math.pi * float(geometry["radius"]) ** 2
    if entity_type == "ELLIPSE":
        axes = ellipse_axis_lengths(geometry)
        if axes is None:
            return None
        sweep = normalized_ellipse_sweep(geometry)
        return (
            math.pi * axes[0] * axes[1]
            if sweep >= math.tau - 1e-9
            else 0.5 * axes[0] * axes[1] * sweep
        )
    if entity_type == "HATCH":
        return hatch_boundary_area(entity)
    if entity_type in {"LWPOLYLINE", "POLYLINE"} and bool(geometry.get("closed")):
        return closed_outline_area(
            polyline_triplets(geometry, from_vertices=entity_type == "POLYLINE")
        )
    return None
