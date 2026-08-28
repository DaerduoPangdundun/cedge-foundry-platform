from __future__ import annotations

from typing import Any

from cad.scene.cad_scene_contract import EZDXF_DISCRETIZED_TYPES
from cad.scene.cad_scene_normalization import (
    dimension_segment_geometry,
    polyline_scene_geometry,
    xy,
)


def scene_record(
    entity_type: str,
    geometry: dict[str, Any],
    *,
    flattened_points: list[list[float]] | None = None,
    flatten_tolerance_used: float | None = None,
) -> tuple[str, dict[str, Any]] | None:
    """Map a parsed entity into the canonical scene record kind."""
    if entity_type == "LINE":
        start = xy(geometry.get("start"))
        end = xy(geometry.get("end"))
        return ("segments", {"points": [start, end]}) if start and end else None
    if entity_type in {"POINT", "VERTEX", "VERTEX_MESH"}:
        location = xy(
            geometry.get("location")
            or geometry.get("point")
            or geometry.get("pt")
        )
        return (
            ("point", {"x": location[0], "y": location[1]})
            if location is not None
            else None
        )
    if entity_type == "CIRCLE":
        center = xy(geometry.get("center"))
        radius = geometry.get("radius")
        if center is None or not isinstance(radius, (int, float)):
            return None
        return "circle", {"cx": center[0], "cy": center[1], "r": float(radius)}
    if entity_type == "ARC":
        center = xy(geometry.get("center"))
        radius = geometry.get("radius")
        start_angle = geometry.get("startAngle")
        end_angle = geometry.get("endAngle")
        if center is None or not isinstance(radius, (int, float)):
            return None
        if not isinstance(start_angle, (int, float)) or not isinstance(end_angle, (int, float)):
            return None
        return "arc", {
            "cx": center[0],
            "cy": center[1],
            "r": float(radius),
            "startDeg": float(start_angle),
            "endDeg": float(end_angle),
        }
    if entity_type in {"LWPOLYLINE", "POLYLINE"}:
        if geometry.get("splineFit"):
            if not flattened_points or len(flattened_points) < 2:
                return None
            payload = polyline_scene_geometry(flattened_points, [], bool(geometry.get("closed")))
            payload["discretized"] = True
            payload["tolerance"] = float(flatten_tolerance_used or 0.01)
            payload["representation"] = "spline_fit_control_frame"
            return "polyline", payload
        raw_points: list[Any] = []
        bulge_values: list[float] = []
        source_points = (
            geometry.get("points")
            if entity_type == "LWPOLYLINE"
            else geometry.get("vertices")
        )
        for item in source_points or []:
            if isinstance(item, dict):
                raw_points.append(
                    item.get("location")
                    if "location" in item
                    else [item.get("x"), item.get("y")]
                )
                bulge_values.append(float(item.get("bulge") or 0.0))
        if len(raw_points) < 2:
            return None
        return "polyline", polyline_scene_geometry(
            raw_points,
            bulge_values,
            bool(geometry.get("closed")),
        )
    if entity_type == "LEADER":
        raw_points = [xy(value) for value in geometry.get("points") or []]
        points = [value for value in raw_points if value is not None]
        if len(points) < 2:
            return None
        return "polyline", polyline_scene_geometry(points, [], False)
    if entity_type == "MULTILEADER":
        raw_points = [xy(value) for value in geometry.get("points") or []]
        points = [value for value in raw_points if value is not None]
        if len(points) < 2:
            return None
        # Chains expand into flat point PAIRS so the "S" primitive keeps every joint.
        points = (
            [joint for start, end in zip(points, points[1:]) for joint in (start, end)]
            if len(points) > 2
            else points
        )
        return "segments", {"points": points}
    if entity_type in {"3DFACE", "SOLID", "TRACE"}:
        payload = polyline_scene_geometry(
            list(geometry.get("vertices") or []),
            [],
            True,
        )
        if len(payload["points"]) < 3:
            return None
        payload["representation"] = "projected_face_boundary"
        return "polyline", payload
    if entity_type in EZDXF_DISCRETIZED_TYPES:
        if not flattened_points or len(flattened_points) < 2:
            return None
        payload = polyline_scene_geometry(flattened_points, [], bool(geometry.get("ellipseClosed")))
        payload["discretized"] = True
        payload["tolerance"] = float(flatten_tolerance_used or 0.01)
        return "polyline", payload
    if entity_type in {"POLYLINE_MESH", "WIPEOUT"}:
        if not flattened_points or len(flattened_points) < 2:
            return None
        payload = polyline_scene_geometry(flattened_points, [], bool(geometry.get("closed")))
        payload["discretized"] = True
        payload["representation"] = f"projected_{entity_type.lower()}_boundary"
        return "polyline", payload
    if entity_type == "HATCH":
        paths: list[dict[str, Any]] = []
        for value in geometry.get("boundaryPaths") or []:
            raw_points = value.get("points") if isinstance(value, dict) else value
            if not isinstance(raw_points, list):
                continue
            path = polyline_scene_geometry(raw_points, [], True)
            if len(path["points"]) >= 2:
                paths.append(path)
        if not paths:
            return None
        return "hatch", {
            "paths": paths,
            "representation": "boundary_paths_only",
        }
    if entity_type == "DIMENSION" or entity_type.startswith("DIMENSION_"):
        dimension_geometry = dimension_segment_geometry(geometry)
        return ("segments", dimension_geometry) if dimension_geometry is not None else None
    if entity_type in {"TEXT", "MTEXT", "ATTRIB", "ATTDEF"}:
        insert_point = xy(geometry.get("insert"))
        if insert_point is None:
            return None
        width_factor = geometry.get("widthFactor")
        payload = {
            "x": insert_point[0],
            "y": insert_point[1],
            "height": float(geometry.get("height") or 0.0),
            "rotationDeg": float(geometry.get("rotation") or 0.0),
            "widthFactor": (
                float(width_factor)
                if isinstance(width_factor, (int, float))
                else 1.0
            ),
            "text": str(geometry.get("text") or ""),
        }
        halign = int(geometry.get("halign") or 0)
        valign = int(geometry.get("valign") or 0)
        if halign:
            payload["halign"] = halign
        if valign:
            payload["valign"] = valign
        return "text", payload
    if entity_type == "INSERT":
        insert_point = xy(geometry.get("insert"))
        block_name = str(geometry.get("name") or "")
        scale = (
            geometry.get("scale")
            if isinstance(geometry.get("scale"), (list, tuple))
            else []
        )
        if insert_point is None or not block_name:
            return None

        def scale_axis(index: int) -> float:
            value = scale[index] if len(scale) > index else 1.0
            return float(value) if isinstance(value, (int, float)) else 1.0

        return "insert", {
            "blockName": block_name,
            "x": insert_point[0],
            "y": insert_point[1],
            "scaleX": scale_axis(0),
            "scaleY": scale_axis(1),
            "rotationDeg": float(geometry.get("rotation") or 0.0),
            "rowCount": int(geometry.get("rowCount") or 1),
            "columnCount": int(geometry.get("columnCount") or 1),
            "rowSpacing": float(geometry.get("rowSpacing") or 0.0),
            "columnSpacing": float(geometry.get("columnSpacing") or 0.0),
        }
    return None
