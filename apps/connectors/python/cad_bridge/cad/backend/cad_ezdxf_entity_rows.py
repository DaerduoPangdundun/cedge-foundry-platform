from __future__ import annotations

import hashlib
from typing import Any

from cad.core.cad_common import canonical_json, note_degraded_evaluation
from cad.document.cad_document_contract import DocumentContext
from cad.backend.cad_ezdxf_geometry import (
    entity_area,
    entity_bounds,
    entity_geometry,
    entity_length,
    entity_text,
    plain_text,
)
from cad.backend.cad_ezdxf_mleader import mleader_annotation
from cad.geometry.cad_planar_geometry import point
from cad.semantics.cad_text_roles import classify_text_role


def ezdxf_entity_identity(
    context: DocumentContext,
    container_type: str,
    container_name: str,
    entity: Any,
) -> str:
    handle = str(getattr(entity.dxf, "handle", "") or "")
    identity = f"{context.source_sha256}:{container_type}:{container_name}:{handle}:{entity.dxftype()}"
    return f"cad-entity:{hashlib.sha256(identity.encode('utf-8')).hexdigest()[:32]}"


def ezdxf_entity_row(
    context: DocumentContext,
    container_type: str,
    container_name: str,
    entity: Any,
) -> dict[str, Any]:
    geometry = entity_geometry(entity)
    geometry_json = canonical_json(geometry)
    bounds = entity_bounds(entity)
    fingerprint_payload = canonical_json({
        "type": entity.dxftype(),
        "layer": str(getattr(entity.dxf, "layer", "0") or "0"),
        "geometry": geometry,
        "text": entity_text(entity),
    })
    return {
        "drawingId": context.drawing_id,
        "entityId": ezdxf_entity_identity(context, container_type, container_name, entity),
        "handle": str(getattr(entity.dxf, "handle", "") or ""),
        "ownerHandle": str(getattr(entity.dxf, "owner", "") or ""),
        "containerType": container_type,
        "containerName": container_name,
        "entityType": entity.dxftype(),
        "layer": str(getattr(entity.dxf, "layer", "0") or "0"),
        "color": int(getattr(entity.dxf, "color", 256) or 256),
        "trueColor": str(getattr(entity.dxf, "true_color", "") or ""),
        "linetype": str(getattr(entity.dxf, "linetype", "BYLAYER") or "BYLAYER"),
        "geometryType": str(geometry.get("type", entity.dxftype())),
        "geometryJson": geometry_json,
        "bboxMinX": bounds[0],
        "bboxMinY": bounds[1],
        "bboxMaxX": bounds[2],
        "bboxMaxY": bounds[3],
        "length": entity_length(entity, geometry),
        "area": entity_area(entity, geometry),
        "text": entity_text(entity),
        "fingerprint": hashlib.sha256(fingerprint_payload.encode("utf-8")).hexdigest(),
    }


def ezdxf_text_row(
    context: DocumentContext,
    container_type: str,
    container_name: str,
    entity: Any,
) -> dict[str, Any]:
    mleader = mleader_annotation(entity) if entity.dxftype() == "MULTILEADER" else None
    insert = list(mleader.anchor) if mleader is not None else (
        point(getattr(entity.dxf, "insert", None)) or [None, None, None]
    )
    text_role, elevation_meters = classify_text_role(plain_text(entity))
    return {
        "drawingId": context.drawing_id,
        "entityId": ezdxf_entity_identity(context, container_type, container_name, entity),
        "handle": str(getattr(entity.dxf, "handle", "") or ""),
        "containerName": container_name,
        "entityType": entity.dxftype(),
        "layer": str(getattr(entity.dxf, "layer", "0") or "0"),
        "text": entity_text(entity),
        "plainText": plain_text(entity),
        "textRole": text_role,
        "elevationMeters": elevation_meters,
        "insertX": insert[0],
        "insertY": insert[1],
        "insertZ": insert[2],
        "height": (
            mleader.height
            if mleader is not None
            else float(getattr(entity.dxf, "height", getattr(entity.dxf, "char_height", 0.0)) or 0.0)
        ),
        "rotation": float(getattr(entity.dxf, "rotation", 0.0) or 0.0),
        "style": str(getattr(entity.dxf, "style", "") or ""),
    }


def ezdxf_dimension_row(
    context: DocumentContext,
    container_type: str,
    container_name: str,
    entity: Any,
) -> dict[str, Any]:
    measurement = None
    try:
        measurement = float(entity.get_measurement())
    except Exception:
        note_degraded_evaluation("dimension_measurement")
    return {
        "drawingId": context.drawing_id,
        "entityId": ezdxf_entity_identity(context, container_type, container_name, entity),
        "handle": str(getattr(entity.dxf, "handle", "") or ""),
        "containerName": container_name,
        "layer": str(getattr(entity.dxf, "layer", "0") or "0"),
        "dimensionType": int(getattr(entity.dxf, "dimtype", 0) or 0),
        "measurement": measurement,
        "text": entity_text(entity),
        "geometryJson": canonical_json(entity_geometry(entity)),
    }


def ezdxf_insert_row(
    context: DocumentContext,
    container_type: str,
    container_name: str,
    entity: Any,
) -> dict[str, Any]:
    insert = point(entity.dxf.insert) or [None, None, None]
    attributes = {
        str(getattr(attribute.dxf, "tag", "") or ""): str(getattr(attribute.dxf, "text", "") or "")
        for attribute in getattr(entity, "attribs", [])
    }
    return {
        "drawingId": context.drawing_id,
        "entityId": ezdxf_entity_identity(context, container_type, container_name, entity),
        "handle": str(getattr(entity.dxf, "handle", "") or ""),
        "containerName": container_name,
        "layer": str(getattr(entity.dxf, "layer", "0") or "0"),
        "blockName": str(entity.dxf.name),
        "insertX": insert[0],
        "insertY": insert[1],
        "insertZ": insert[2],
        "scaleX": float(getattr(entity.dxf, "xscale", 1.0) or 1.0),
        "scaleY": float(getattr(entity.dxf, "yscale", 1.0) or 1.0),
        "scaleZ": float(getattr(entity.dxf, "zscale", 1.0) or 1.0),
        "rotation": float(getattr(entity.dxf, "rotation", 0.0) or 0.0),
        "rowCount": int(getattr(entity.dxf, "row_count", 1) or 1),
        "columnCount": int(getattr(entity.dxf, "column_count", 1) or 1),
        "attributesJson": canonical_json(attributes),
    }
