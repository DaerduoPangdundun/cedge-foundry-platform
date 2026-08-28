from __future__ import annotations

import math
import re
from typing import Any

from cad.semantics.cad_annotation_index import normalized_annotation
from cad.core.cad_common import finite_number
from cad.semantics.cad_spatial_distance import geometry_distance_to_annotation
from cad.semantics.cad_spatial_geometry_core import entity_row_anchor
from cad.semantics.cad_spatial_search_points import entity_relation_search_points


def annotation_literal_pattern(value: Any) -> str:
    text = normalized_annotation(str(value or ""))
    compact = re.sub(r"\s+", "", text).upper()
    diameter_prefix = r"(?:DN|DE|D|\u03a6|\u00d8|\u2205|\u0424)"
    if re.search(
        rf"(?:^|[^A-Z]){diameter_prefix}[-:]?\d+(?:\.\d+)?(?:$|[^0-9])",
        compact,
    ):
        return "diameter_literal"
    if re.search(r"\d+(?:\.\d+)?[X\u00d7*]\d+(?:\.\d+)?", compact):
        return "size_literal"
    if re.fullmatch(r"[+-]?\d+(?:\.\d+)?", compact):
        return "numeric_literal"
    return "general_literal"


def annotation_subject_penalty(pattern: str, entity_type: str) -> float:
    if pattern == "diameter_literal":
        if entity_type in {"LINE", "LWPOLYLINE", "POLYLINE", "ARC"}:
            return 0.0
        if entity_type in {"INSERT", "CIRCLE"}:
            return 0.08
        return 0.2
    if pattern == "size_literal":
        if entity_type in {"INSERT", "LWPOLYLINE", "POLYLINE", "HATCH", "REGION"}:
            return 0.0
        return 0.08
    return 0.0


def nearest_text_evidence(
    row: dict[str, Any],
    grid: dict[tuple[str, int, int], list[dict[str, Any]]],
    radius: float,
) -> dict[str, Any] | None:
    search_points = entity_relation_search_points(row, radius)
    if not search_points:
        return None
    container = str(row.get("containerName") or "")
    nearby: dict[str, dict[str, Any]] = {}
    for x, y, _z in search_points:
        cell_x, cell_y = math.floor(x / radius), math.floor(y / radius)
        for delta_x in (-1, 0, 1):
            for delta_y in (-1, 0, 1):
                for text in grid.get((container, cell_x + delta_x, cell_y + delta_y), []):
                    if text.get("entityId") != row.get("entityId"):
                        nearby[str(text.get("entityId") or id(text))] = text

    candidates: list[tuple[float, float, int, float, str, dict[str, Any]]] = []
    for text in nearby.values():
        text_x = finite_number(text.get("insertX"))
        text_y = finite_number(text.get("insertY"))
        if text_x is None or text_y is None:
            continue
        distance = geometry_distance_to_annotation(row, text_x, text_y)
        if distance is None or distance > radius:
            continue
        layer_penalty = 0 if text.get("layer") == row.get("layer") else 1
        pattern = annotation_literal_pattern(text.get("plainText"))
        entity_type = str(row.get("entityType") or "")
        if (
            pattern == "diameter_literal"
            and entity_type not in {"LINE", "LWPOLYLINE", "POLYLINE", "ARC", "CIRCLE", "INSERT"}
        ):
            continue
        if layer_penalty and distance > radius * 0.45:
            continue
        subject_penalty = annotation_subject_penalty(pattern, entity_type)
        score = distance / radius + 0.12 * layer_penalty + subject_penalty
        candidates.append((score, distance, layer_penalty, subject_penalty, pattern, text))
    if not candidates:
        return None

    score, distance, layer_penalty, subject_penalty, pattern, text = min(
        candidates,
        key=lambda item: (item[0], item[1]),
    )
    confidence = max(
        0.35,
        0.98
        - 0.62 * (distance / radius)
        - 0.18 * layer_penalty
        - 0.35 * subject_penalty,
    )
    if layer_penalty:
        confidence = min(confidence, 0.78)
    anchor = entity_row_anchor(row) or search_points[0]
    return {
        "text": text,
        "distance": distance,
        "radius": radius,
        "relationship": (
            "nearest_geometry_text_same_layer"
            if layer_penalty == 0
            else "nearest_geometry_text_same_container"
        ),
        "confidence": confidence,
        "score": score,
        "annotationPattern": pattern,
        "anchor": anchor,
    }
