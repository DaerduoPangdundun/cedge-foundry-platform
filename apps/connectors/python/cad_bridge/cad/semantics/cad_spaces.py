from __future__ import annotations

import hashlib
import json
from typing import Any, Iterable

from cad.core.cad_common import canonical_json, finite_number, normalize_string, note_degraded_evaluation
from cad.backend.cad_ezdxf_geometry import lwpolyline_geometry, polyline_geometry
from cad.geometry.cad_hatch_geometry import hatch_outer_boundary_triplets
from cad.geometry.cad_planar_geometry import (
    closed_outline_area,
    polyline_triplets,
    segment_chain_length,
)

SPACE_METHOD_VERSION = "closed-outline-and-assembled-regions-v3"
SPACE_MIN_AREA_SQ_METERS = 1.5
SPACE_MAX_AREA_SQ_METERS = 2000.0
SPACE_RAW_AREA_BAND_WHEN_UNITLESS = (1.0, 500_000_000.0)
SPACE_MAX_ROWS = 400
MAX_LABELS_PER_SPACE = 8


def point_in_polygon(x: float, y: float, points: list[tuple[float, float]]) -> bool:
    count = len(points)
    if count < 3:
        return False
    inside = False
    for index in range(count):
        x1, y1 = points[index]
        x2, y2 = points[(index + 1) % count]
        if (y1 > y) != (y2 > y):
            intersection_x = (x2 - x1) * (y - y1) / (y2 - y1) + x1
            if x < intersection_x:
                inside = not inside
    return inside


def polygon_centroid(points: list[tuple[float, float]]) -> tuple[float, float]:
    count = len(points)
    if count == 0:
        return 0.0, 0.0
    signed_total = 0.0
    cx = 0.0
    cy = 0.0
    for index in range(count):
        x1, y1 = points[index]
        x2, y2 = points[(index + 1) % count]
        cross = x1 * y2 - x2 * y1
        signed_total += cross
        cx += (x1 + x2) * cross
        cy += (y1 + y2) * cross
    if abs(signed_total) < 1e-12:
        xs = [value[0] for value in points]
        ys = [value[1] for value in points]
        return sum(xs) / count, sum(ys) / count
    return cx / (3.0 * signed_total), cy / (3.0 * signed_total)


def _candidate_triplets(entity: Any, entity_type: str, geometry: dict[str, Any]) -> list[tuple[float, float, float]]:
    if entity_type == "LWPOLYLINE":
        return polyline_triplets(geometry, from_vertices=False)
    if entity_type == "POLYLINE":
        return polyline_triplets(geometry, from_vertices=True)
    if entity_type == "HATCH":
        return hatch_outer_boundary_triplets(entity)
    return []


def detect_space_rows(
    entities: Iterable[tuple[str, str, Any]],
    text_rows: list[dict[str, Any]],
    scale_to_meters: float | None,
    unit_source: str,
    source_sha256: str,
    drawing_id: str,
    *,
    extra_closed_polygons: Iterable[Iterable[tuple[float, float]]] | None = None,
) -> list[dict[str, Any]]:
    """Detect room-like closed outlines that contain at least one text label.

    ``extra_closed_polygons`` carries outlines assembled from exploded line
    networks (see ``cad_region_assembly``) so rooms drawn as independent LINE
    entities are detected alongside native closed polylines and hatches.
    """
    prepared_texts: list[dict[str, Any]] = []
    for row in text_rows:
        x = finite_number(row.get("insertX"))
        y = finite_number(row.get("insertY"))
        label = normalize_string(str(row.get("plainText") or ""))
        height = finite_number(row.get("height"))
        if x is None or y is None or not label:
            continue
        prepared_texts.append({"x": x, "y": y, "text": label, "height": height or 0.0})

    detected: list[dict[str, Any]] = []
    for container_type, container_name, entity in entities:
        try:
            entity_type = str(entity.dxftype())
        except Exception:
            note_degraded_evaluation("space_candidate_dxftype")
            continue
        if entity_type not in {"LWPOLYLINE", "POLYLINE", "HATCH"}:
            continue
        try:
            if entity_type == "HATCH":
                geometry: dict[str, Any] = {}
            elif entity_type == "POLYLINE":
                geometry = polyline_geometry(entity)
            else:
                geometry = lwpolyline_geometry(entity)
            triplets = _candidate_triplets(entity, entity_type, geometry)
        except Exception:
            note_degraded_evaluation("space_candidate_outline")
            continue
        if len(triplets) < 3:
            continue
        area_raw = closed_outline_area(triplets)
        if area_raw is None or area_raw <= 0.0:
            continue
        if scale_to_meters is not None and scale_to_meters > 0.0:
            area_m2 = area_raw * scale_to_meters * scale_to_meters
            if area_m2 < SPACE_MIN_AREA_SQ_METERS or area_m2 > SPACE_MAX_AREA_SQ_METERS:
                continue
        else:
            low, high = SPACE_RAW_AREA_BAND_WHEN_UNITLESS
            if area_raw < low or area_raw > high:
                continue
            area_m2 = None
        polygon = [(x, y) for x, y, _bulge in triplets]
        inner_labels = [
            item for item in prepared_texts if point_in_polygon(item["x"], item["y"], polygon)
        ]
        if not inner_labels:
            continue
        labeled = [item for item in inner_labels if any(char.isalpha() or "\u4e00" <= char <= "\u9fff" for char in item["text"])]
        pool = labeled or inner_labels
        primary = max(pool, key=lambda item: (item["height"], len(item["text"])))
        perimeter = segment_chain_length(triplets, True)
        centroid_x, centroid_y = polygon_centroid(polygon)
        entity_id_value = ""
        handle_value = ""
        layer_value = "0"
        try:
            handle_value = str(getattr(entity.dxf, "handle", "") or "")
        except Exception:
            handle_value = ""
        try:
            layer_value = normalize_string(str(getattr(entity.dxf, "layer", "0") or "0"))
        except Exception:
            layer_value = "0"
        identity_seed = f"{container_type}:{container_name}:{handle_value}:{entity_type}"
        space_id = "cad-space:" + hashlib.sha256(f"{source_sha256}:{identity_seed}".encode("utf-8")).hexdigest()[:32]
        labels_bounded = sorted(
            inner_labels,
            key=lambda item: (-item["height"], -len(item["text"]), item["text"]),
        )[:MAX_LABELS_PER_SPACE]
        detected.append({
            "row": {
                "spaceId": space_id,
                "drawingId": drawing_id,
                "entityType": entity_type,
                "containerType": container_type,
                "containerName": container_name,
                "layer": layer_value,
                "areaRaw": round(area_raw, 6),
                "areaNormalizedM2": round(area_m2, 6) if area_m2 is not None else None,
                "perimeterRaw": round(perimeter, 6) if perimeter is not None else None,
                "centroidX": round(centroid_x, 6),
                "centroidY": round(centroid_y, 6),
                "primaryLabel": primary["text"],
                "primaryLabelHeight": primary["height"],
                "labelCount": len(inner_labels),
                "labelsJson": canonical_json([
                    {"text": item["text"], "height": item["height"], "x": item["x"], "y": item["y"]}
                    for item in labels_bounded
                ]),
                "unitSource": unit_source,
                "methodVersion": SPACE_METHOD_VERSION,
            },
            "polygon": polygon,
            "centroid": (centroid_x, centroid_y),
        })
    for index, polygon in enumerate(extra_closed_polygons or ()):
        points = [(finite_number(x), finite_number(y)) for x, y in polygon]
        if any(point[0] is None or point[1] is None for point in points):
            continue
        clean = list(points)
        if len(clean) >= 2 and clean[0] == clean[-1]:
            clean = clean[:-1]
        if len(clean) < 3:
            continue
        triplets = [(x, y, 0.0) for x, y in clean]
        area_raw = closed_outline_area(triplets)
        if area_raw is None or area_raw <= 0.0:
            continue
        if scale_to_meters is not None and scale_to_meters > 0.0:
            area_m2 = area_raw * scale_to_meters * scale_to_meters
            if area_m2 < SPACE_MIN_AREA_SQ_METERS or area_m2 > SPACE_MAX_AREA_SQ_METERS:
                continue
        else:
            low, high = SPACE_RAW_AREA_BAND_WHEN_UNITLESS
            if area_raw < low or area_raw > high:
                continue
            area_m2 = None
        inner_labels = [
            item for item in prepared_texts if point_in_polygon(item["x"], item["y"], clean)
        ]
        if not inner_labels:
            continue
        labeled = [item for item in inner_labels if any(char.isalpha() or "\u4e00" <= char <= "\u9fff" for char in item["text"])]
        pool = labeled or inner_labels
        primary = max(pool, key=lambda item: (item["height"], len(item["text"])))
        perimeter = segment_chain_length(triplets, True)
        centroid_x, centroid_y = polygon_centroid(clean)
        anchor = f"{clean[0][0]:.6f}:{clean[0][1]:.6f}:{len(clean)}"
        space_id = "cad-space:" + hashlib.sha256(
            f"{source_sha256}:assembled-region:{anchor}".encode("utf-8")
        ).hexdigest()[:32]
        labels_bounded = sorted(
            inner_labels,
            key=lambda item: (-item["height"], -len(item["text"]), item["text"]),
        )[:MAX_LABELS_PER_SPACE]
        detected.append({
            "row": {
                "spaceId": space_id,
                "drawingId": drawing_id,
                "entityType": "ASSEMBLED_CLOSED_REGION",
                "containerType": "layout",
                "containerName": "Model",
                "layer": "0",
                "areaRaw": round(area_raw, 6),
                "areaNormalizedM2": round(area_m2, 6) if area_m2 is not None else None,
                "perimeterRaw": round(perimeter, 6) if perimeter is not None else None,
                "centroidX": round(centroid_x, 6),
                "centroidY": round(centroid_y, 6),
                "primaryLabel": primary["text"],
                "primaryLabelHeight": primary["height"],
                "labelCount": len(inner_labels),
                "labelsJson": canonical_json([
                    {"text": item["text"], "height": item["height"], "x": item["x"], "y": item["y"]}
                    for item in labels_bounded
                ]),
                "unitSource": unit_source,
                "methodVersion": SPACE_METHOD_VERSION,
            },
            "polygon": clean,
            "centroid": (centroid_x, centroid_y),
        })
    # Sheet frames and storey outlines contain other candidate rooms; a real room
    # never contains another room's centroid, so drop container-like polygons.
    centroids = [entry["centroid"] for entry in detected]
    contained_counts = [0] * len(detected)
    for outer_index, entry in enumerate(detected):
        polygon = entry["polygon"]
        for inner_index, point_value in enumerate(centroids):
            if inner_index == outer_index:
                continue
            if point_in_polygon(point_value[0], point_value[1], polygon):
                contained_counts[outer_index] += 1
    rows = [
        entry["row"]
        for index, entry in enumerate(detected)
        if contained_counts[index] == 0 or len(detected) == 1
    ]
    rows.sort(key=lambda row: (-(row["areaNormalizedM2"] or row["areaRaw"]), row["spaceId"]))
    if len(rows) > SPACE_MAX_ROWS:
        rows = rows[:SPACE_MAX_ROWS]
    return rows
