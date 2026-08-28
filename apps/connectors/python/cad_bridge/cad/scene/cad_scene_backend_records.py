from __future__ import annotations

from typing import Any, Callable

from cad.core.cad_common import note_degraded_evaluation
from cad.document.cad_document_contract import DocumentContext
from cad.backend.cad_ezdxf_geometry import entity_bounds, entity_geometry
from cad.scene.cad_scene_backend_geometry import (
    POLYLINE_SPLINE_FIT_FLAG,
    TEXT_ENTITY_TYPES,
    ezdxf_ellipse_scene_geometry,
    ezdxf_hatch_paths,
    ezdxf_leader_scene_geometry,
    ezdxf_scene_text_alignment,
    ezdxf_spline_fit_polyline_points,
)
from cad.scene.cad_scene_contract import EZDXF_DISCRETIZED_TYPES
from cad.scene.cad_scene_bounds import scene_record_bounds
from cad.scene.cad_scene_normalization import flatten_tolerance
from cad.scene.cad_scene_projection import scene_record

EzdxfEntityIdentity = Callable[[DocumentContext, str, str, Any], str]


def ezdxf_scene_geometry(entity: Any) -> dict[str, Any]:
    geometry = entity_geometry(entity)
    entity_type = entity.dxftype()
    if entity_type in {"LEADER", "MULTILEADER"}:
        leader_geometry = ezdxf_leader_scene_geometry(entity)
        if leader_geometry is not None:
            return leader_geometry
    if entity_type == "HATCH":
        return {
            **geometry,
            "boundaryPaths": [
                {"points": points, "closed": True}
                for points in ezdxf_hatch_paths(entity)
            ],
        }
    if entity_type == "WIPEOUT":
        try:
            points = [
                [float(value[0]), float(value[1])]
                for value in entity.boundary_path_wcs()
            ]
        except Exception:
            note_degraded_evaluation("scene_wipeout_boundary")
            points = []
        return {
            **geometry,
            "flattenedPoints": points,
            "flattenTolerance": 0.0,
            "closed": True,
        }
    if entity_type == "ELLIPSE":
        return ezdxf_ellipse_scene_geometry(entity, geometry)
    if entity_type in EZDXF_DISCRETIZED_TYPES:
        tolerance = flatten_tolerance(entity_bounds(entity))
        try:
            flattened = [[float(value[0]), float(value[1])] for value in entity.flattening(tolerance)]
        except Exception:
            note_degraded_evaluation("scene_flatten")
            flattened = []
        return {**geometry, "flattenedPoints": flattened, "flattenTolerance": tolerance}
    if entity_type in TEXT_ENTITY_TYPES:
        dxf = entity.dxf
        height_name = "height" if dxf.hasattr("height") else "char_height"
        return ezdxf_scene_text_alignment(entity, {
            **geometry,
            "height": float(getattr(dxf, height_name, 0.0) or 0.0),
            "rotation": float(getattr(dxf, "rotation", 0.0) or 0.0),
            "widthFactor": float(getattr(dxf, "width", 1.0) or 1.0),
        })
    if entity_type == "POLYLINE":
        flags = int(getattr(entity.dxf, "flags", 0) or 0)
        if flags & POLYLINE_SPLINE_FIT_FLAG:
            tolerance = flatten_tolerance(entity_bounds(entity))
            flattened = ezdxf_spline_fit_polyline_points(entity, tolerance)
            if len(flattened) >= 2:
                return {
                    **geometry,
                    "splineFit": True,
                    "flattenedPoints": flattened,
                    "flattenTolerance": tolerance,
                }
    return geometry


def ezdxf_scene_record(
    context: DocumentContext,
    record_index: int,
    container_type: str,
    container_name: str,
    entity: Any,
    identity_for_entity: EzdxfEntityIdentity,
) -> dict[str, Any] | None:
    entity_type = entity.dxftype()
    geometry = ezdxf_scene_geometry(entity)
    flattened_points = geometry.get("flattenedPoints") if isinstance(geometry.get("flattenedPoints"), list) else None
    mapped = scene_record(
        entity_type,
        geometry,
        flattened_points=flattened_points,
        flatten_tolerance_used=geometry.get("flattenTolerance"),
    )
    if mapped is None:
        return None
    record_kind, scene_geometry = mapped
    bounds = scene_record_bounds(record_kind, scene_geometry)
    entity_id = identity_for_entity(context, container_type, container_name, entity)
    return {
        "recordId": entity_id,
        "recordIndex": record_index,
        "containerType": container_type,
        "containerName": container_name,
        "entityId": entity_id,
        "handle": str(getattr(entity.dxf, "handle", "") or ""),
        "entityType": entity_type,
        "recordKind": record_kind,
        "geometry": scene_geometry,
        "layerName": str(getattr(entity.dxf, "layer", "0") or "0"),
        "colorIndex": int(getattr(entity.dxf, "color", 256) or 256),
        "trueColorRaw": str(getattr(entity.dxf, "true_color", "") or ""),
        "discretized": bool(scene_geometry.get("discretized")),
        "bboxMinX": bounds[0],
        "bboxMinY": bounds[1],
        "bboxMaxX": bounds[2],
        "bboxMaxY": bounds[3],
    }
