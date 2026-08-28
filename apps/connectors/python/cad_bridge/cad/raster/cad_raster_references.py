from __future__ import annotations

import hashlib
from typing import Any, Iterable

from cad.core.cad_common import canonical_json, finite_number, normalize_string
from cad.raster.cad_raster_geometry import image_definition, image_pixel_size, image_unit_size

RASTER_METHOD_VERSION = "image-pixel-and-drawing-extents-v2"


def _basename(path_value: str) -> str:
    normalized = str(path_value or "").replace("\\", "/")
    return normalized.rsplit("/", 1)[-1][:260]


def raster_reference_rows(
    entities: Iterable[tuple[str, str, Any]],
    source_sha256: str,
    drawing_id: str,
) -> list[dict[str, Any]]:
    """Expose raster underlay IMAGE entities (file name, placement, size).

    OCR itself stays external; this table makes raster content addressable so a
    downstream service can locate and process embedded scans.
    """
    rows: list[dict[str, Any]] = []
    for container_type, container_name, entity in entities:
        try:
            if entity.dxftype() != "IMAGE":
                continue
            image_def = image_definition(entity)
            filename = ""
            if image_def is not None:
                filename = normalize_string(str(image_def.dxfattribs().get("filename") or ""))
            pixel_width, pixel_height = image_pixel_size(entity, image_def)
            insert = getattr(entity.dxf, "insert", None)
            insert_x = insert_y = None
            if insert is not None and len(insert) >= 2:
                insert_x = finite_number(insert[0])
                insert_y = finite_number(insert[1])
            width_units, height_units = image_unit_size(entity, pixel_width, pixel_height)
        except Exception:
            continue
        if insert_x is None or insert_y is None:
            continue
        handle = str(getattr(entity.dxf, "handle", "") or "")
        identity_seed = f"{container_type}:{container_name}:{handle}:IMAGE"
        reference_id = "cad-raster:" + hashlib.sha256(
            f"{source_sha256}:{identity_seed}".encode("utf-8")
        ).hexdigest()[:32]
        evidence = {
            "sourceDrawingSha256": source_sha256,
            "entityId": f"cad-entity:{hashlib.sha256(f'{source_sha256}:{identity_seed}'.encode('utf-8')).hexdigest()[:32]}",
            "handle": handle,
            "fileName": _basename(filename),
            "pathSha256": hashlib.sha256(normalize_string(filename).encode("utf-8")).hexdigest()[:16],
            "pixelSize": [pixel_width, pixel_height],
            "unitSize": [width_units, height_units],
            "containerType": container_type,
            "methodVersion": RASTER_METHOD_VERSION,
        }
        rows.append({
            "referenceId": reference_id,
            "drawingId": drawing_id,
            "handle": handle,
            "layer": normalize_string(str(getattr(entity.dxf, "layer", "0") or "0")),
            "containerName": container_name,
            "fileName": _basename(filename),
            "pathSha256": hashlib.sha256(normalize_string(filename).encode("utf-8")).hexdigest()[:16],
            "pixelWidth": pixel_width,
            "pixelHeight": pixel_height,
            "insertX": insert_x,
            "insertY": insert_y,
            "rotationDeg": round(float(getattr(entity.dxf, "rotation", 0.0) or 0.0), 4),
            "widthUnits": round(width_units, 6) if width_units is not None else None,
            "heightUnits": round(height_units, 6) if height_units is not None else None,
            "methodVersion": RASTER_METHOD_VERSION,
            "evidenceJson": canonical_json(evidence),
        })
    rows.sort(key=lambda row: row["referenceId"])
    return rows
