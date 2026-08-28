from __future__ import annotations

import hashlib
import math
from collections.abc import Callable, Iterable
from typing import Any

from cad.core.cad_common import canonical_json, finite_number, normalize_string
from cad.raster.cad_raster_geometry import image_definition, image_pixel_size

RASTER_TEXT_METHOD_VERSION = "raster-ocr-pixel-affine-v1"

OcrEngine = Callable[[str, int, int], list[dict[str, Any]]]
RasterPathResolver = Callable[[str], str | None]


def resolve_rapidocr_engine() -> OcrEngine | None:
    """Return a RapidOCR engine callable when the optional package is installed."""
    try:
        from rapidocr_onnxruntime import RapidOCR  # type: ignore[import-not-found]
    except Exception:
        return None
    try:
        instance = RapidOCR()
    except Exception:
        return None

    def engine(image_path: str, _pixel_width: int, _pixel_height: int) -> list[dict[str, Any]]:
        result, _elapsed = instance(image_path)
        boxes: list[dict[str, Any]] = []
        for item in result or []:
            try:
                box_points, text, score = item
                boxes.append({
                    "text": str(text),
                    "confidence": float(score),
                    "bboxPx": [[float(point[0]), float(point[1])] for point in box_points],
                })
            except (TypeError, ValueError, IndexError):
                continue
        return boxes

    return engine


def pixel_point_to_units(
    px: float,
    py: float,
    pixel_width: float,
    pixel_height: float,
    insert_x: float,
    insert_y: float,
    u_x: float,
    u_y: float,
    v_x: float,
    v_y: float,
) -> tuple[float | None, float | None]:
    """Map top-left-origin pixel coordinates onto the drawing-unit plane.

    A DXF image places ``insert`` at the lower-left corner while ``u_pixel``
    and ``v_pixel`` are the world-space step vectors of a single pixel column
    and row.  OCR boxes use image coordinates whose origin is the top-left
    corner, so rows count upward from the bottom before interpolation.
    """
    if pixel_width <= 0.0 or pixel_height <= 0.0:
        return None, None
    row_from_bottom = pixel_height - py
    unit_x = insert_x + u_x * px + v_x * row_from_bottom
    unit_y = insert_y + u_y * px + v_y * row_from_bottom
    if not (math.isfinite(unit_x) and math.isfinite(unit_y)):
        return None, None
    return unit_x, unit_y


def raster_text_rows(
    entities: Iterable[tuple[str, str, Any]],
    engine: OcrEngine,
    resolve_image_path: RasterPathResolver,
    source_sha256: str,
    drawing_id: str,
    max_images: int = 32,
) -> list[dict[str, Any]]:
    """Run OCR over raster underlays and map recognized text into unit space."""
    rows: list[dict[str, Any]] = []
    processed = 0
    for container_type, container_name, entity in entities:
        if processed >= max_images:
            break
        try:
            if entity.dxftype() != "IMAGE":
                continue
            definition = image_definition(entity)
            filename = ""
            if definition is not None:
                filename = str(definition.dxfattribs().get("filename") or "")
            pixel_width, pixel_height = image_pixel_size(entity, definition)
            insert = getattr(entity.dxf, "insert", None)
            insert_x = finite_number(insert[0]) if insert is not None and len(insert) >= 2 else None
            insert_y = finite_number(insert[1]) if insert is not None and len(insert) >= 2 else None
            u_value = getattr(entity.dxf, "u_pixel", None)
            v_value = getattr(entity.dxf, "v_pixel", None)
            u_x = finite_number(u_value[0]) if u_value is not None else None
            u_y = finite_number(u_value[1]) if u_value is not None else None
            v_x = finite_number(v_value[0]) if v_value is not None else None
            v_y = finite_number(v_value[1]) if v_value is not None else None
        except Exception:
            continue
        if (
            not filename
            or pixel_width is None
            or pixel_height is None
            or insert_x is None
            or insert_y is None
            or u_x is None
            or u_y is None
            or v_x is None
            or v_y is None
        ):
            continue
        resolved_image_path = resolve_image_path(filename)
        if resolved_image_path is None:
            continue
        try:
            detections = engine(resolved_image_path, int(pixel_width), int(pixel_height))
        except Exception:
            continue
        processed += 1
        handle = str(getattr(entity.dxf, "handle", "") or "")
        normalized_name = normalize_string(filename).replace("\\", "/").rsplit("/", 1)[-1][:260]
        for index, detection in enumerate(detections[:64]):
            text = normalize_string(str(detection.get("text") or ""))
            confidence = finite_number(detection.get("confidence"))
            bbox_px = detection.get("bboxPx")
            if not text or confidence is None or confidence <= 0.0:
                continue
            anchors: list[tuple[float, float]] = []
            for point_item in bbox_px if isinstance(bbox_px, list) else []:
                if isinstance(point_item, (list, tuple)) and len(point_item) >= 2:
                    px = finite_number(point_item[0])
                    py = finite_number(point_item[1])
                    if px is None or py is None:
                        continue
                    unit_point = pixel_point_to_units(
                        px, py, pixel_width, pixel_height,
                        insert_x, insert_y, u_x, u_y, v_x, v_y,
                    )
                    if None not in unit_point:
                        anchors.append(unit_point)
            xs = [point[0] for point in anchors] or [None]
            ys = [point[1] for point in anchors] or [None]
            min_unit_x = min(value for value in xs if value is not None) if any(v is not None for v in xs) else None
            max_unit_x = max(value for value in xs if value is not None) if any(v is not None for v in xs) else None
            min_unit_y = min(value for value in ys if value is not None) if any(v is not None for v in ys) else None
            max_unit_y = max(value for value in ys if value is not None) if any(v is not None for v in ys) else None
            anchor_x = (min_unit_x + max_unit_x) / 2.0 if min_unit_x is not None and max_unit_x is not None else None
            anchor_y = (min_unit_y + max_unit_y) / 2.0 if min_unit_y is not None and max_unit_y is not None else None
            raster_text_id = "cad-raster-text:" + hashlib.sha256(
                f"{source_sha256}:{handle}:{index}:{text}".encode("utf-8")
            ).hexdigest()[:32]
            evidence = {
                "sourceDrawingSha256": source_sha256,
                "imageHandle": handle,
                "fileName": normalized_name,
                "pixelSize": [pixel_width, pixel_height],
                "bboxPx": bbox_px if isinstance(bbox_px, list) else [],
                "containerType": container_type,
                "methodVersion": RASTER_TEXT_METHOD_VERSION,
            }
            rows.append({
                "rasterTextId": raster_text_id,
                "drawingId": drawing_id,
                "imageHandle": handle,
                "fileName": normalized_name,
                "text": text[:300],
                "confidence": round(confidence, 4),
                "anchorUnitX": round(anchor_x, 6) if anchor_x is not None else None,
                "anchorUnitY": round(anchor_y, 6) if anchor_y is not None else None,
                "minUnitX": round(min_unit_x, 6) if min_unit_x is not None else None,
                "minUnitY": round(min_unit_y, 6) if min_unit_y is not None else None,
                "maxUnitX": round(max_unit_x, 6) if max_unit_x is not None else None,
                "maxUnitY": round(max_unit_y, 6) if max_unit_y is not None else None,
                "methodVersion": RASTER_TEXT_METHOD_VERSION,
                "evidenceJson": canonical_json(evidence),
            })
    rows.sort(key=lambda row: (row["imageHandle"], -(row["confidence"]), row["rasterTextId"]))
    return rows
