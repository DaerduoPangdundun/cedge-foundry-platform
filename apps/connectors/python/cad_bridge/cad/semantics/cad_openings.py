from __future__ import annotations

import hashlib
import json
from collections.abc import Iterable
from typing import Any

from cad.core.cad_common import canonical_json, finite_number, normalize_string
from cad.semantics.cad_layer_roles import classify_layer_role

OPENINGS_METHOD_VERSION = "door-window-role-instances-v1"
DIMENSION_SEMANTICS = "axis_aligned_insert_extents"
MAX_SUMMARY_EVIDENCE_IDS = 80


def _spec_matched_text(spec: dict[str, Any]) -> str:
    matched = normalize_string(str(spec.get("matchedText") or ""))
    if matched:
        return matched
    try:
        evidence = json.loads(str(spec.get("evidenceJson") or "{}"))
    except (TypeError, ValueError):
        return ""
    return normalize_string(str(evidence.get("matchedText") or ""))


def linked_door_window_tags(
    spec_rows: list[dict[str, Any]],
    leader_rows: list[dict[str, Any]],
    spatial_rows: list[dict[str, Any]],
) -> dict[str, dict[str, Any]]:
    """Map target entity ids to their best door/window tag.

    Leader links win over proximity links; within a method the closest
    association wins.  Only specs classified as ``door_window_tag`` participate;
    ``matchedText`` (for example ``"M-0921"``) becomes the tag.
    """
    tag_by_text_source: dict[str, dict[str, Any]] = {}
    for spec in spec_rows:
        if str(spec.get("specKind") or "") != "door_window_tag":
            continue
        source_id = str(spec.get("sourceEntityId") or "")
        matched = _spec_matched_text(spec)
        if not source_id or not matched:
            continue
        tag_by_text_source[source_id] = {
            "tag": matched[:24],
            "rawText": str(spec.get("rawText") or "")[:60],
            "textEntityId": source_id,
        }

    linked: dict[str, dict[str, Any]] = {}

    def offer(entity_id: str, info: dict[str, Any], priority: int, distance: float | None) -> None:
        if not entity_id:
            return
        current = linked.get(entity_id)
        rank = (priority, -(distance if distance is not None else float("inf")))
        if current is None or rank > current["_rank"]:
            linked[entity_id] = {**info, "_rank": rank}

    for row in leader_rows:
        annotation_id = str(row.get("annotationEntityId") or "")
        info = tag_by_text_source.get(annotation_id)
        if info is None:
            continue
        offer(str(row.get("targetEntityId") or ""), info, 1, finite_number(row.get("targetDistance")))
    for row in spatial_rows:
        annotation_id = str(row.get("annotationEntityId") or "")
        info = tag_by_text_source.get(annotation_id)
        if info is None:
            continue
        offer(str(row.get("subjectEntityId") or ""), info, 0, finite_number(row.get("distance")))
    for entity_id, info in linked.items():
        info.pop("_rank", None)
    return linked


def _geometry_dict(row: dict[str, Any]) -> dict[str, Any]:
    try:
        geometry = json.loads(str(row.get("geometryJson") or "{}"))
    except Exception:
        return {}
    return geometry if isinstance(geometry, dict) else {}


def _insert_placement(geometry: dict[str, Any]) -> tuple[float, int]:
    rotation = finite_number(geometry.get("rotation"))
    row_count = max(int(finite_number(geometry.get("rowCount")) or 1), 1)
    column_count = max(int(finite_number(geometry.get("columnCount")) or 1), 1)
    return float(rotation or 0.0), row_count * column_count


def opening_instance_rows(
    entity_rows: Iterable[dict[str, Any]],
    linked_tags: dict[str, dict[str, Any]],
    scale_to_meters: float | None,
    source_sha256: str,
    drawing_id: str,
) -> list[dict[str, Any]]:
    """Extract governed door/window block instances with tags and sizes.

    A placed INSERT qualifies only when its layer carries the bilingual
    ``door_window`` role or a leader/spatial annotation links a
    ``door_window_tag`` spec to it. Block-definition copies (nested block
    containers) never qualify so definitions stay out of instance counts.
    """
    rows: list[dict[str, Any]] = []
    scale = scale_to_meters if scale_to_meters is not None and scale_to_meters > 0.0 else None
    for row in entity_rows:
        try:
            if str(row.get("entityType") or "") != "INSERT":
                continue
            if str(row.get("containerType") or "") != "layout":
                continue
            min_x = finite_number(row.get("bboxMinX"))
            min_y = finite_number(row.get("bboxMinY"))
            max_x = finite_number(row.get("bboxMaxX"))
            max_y = finite_number(row.get("bboxMaxY"))
        except Exception:
            continue
        if None in (min_x, min_y, max_x, max_y):
            continue
        width_raw = abs(max_x - min_x)
        height_raw = abs(max_y - min_y)
        if width_raw <= 0.0 or height_raw <= 0.0:
            continue
        entity_id = str(row.get("entityId") or "")
        handle = str(row.get("handle") or "")
        layer = normalize_string(str(row.get("layer") or "0"))
        layer_role_door_window = classify_layer_role(layer) == "door_window"
        tag_info = linked_tags.get(entity_id)
        if tag_info is None and not layer_role_door_window:
            continue
        geometry = _geometry_dict(row)
        block_name = normalize_string(str(geometry.get("name") or ""))
        rotation_deg, placement_count = _insert_placement(geometry)
        tag = tag_info["tag"] if tag_info else block_name
        type_key = f"{block_name}|{tag}"
        opening_id = "cad-opening:" + hashlib.sha256(
            f"{source_sha256}:{entity_id}".encode("utf-8")
        ).hexdigest()[:32]
        evidence = {
            "sourceDrawingSha256": source_sha256,
            "entityId": entity_id,
            "handle": handle,
            "blockName": block_name,
            "typeKey": type_key,
            "tagSource": (tag_info or {}).get("textEntityId"),
            "tagRawText": (tag_info or {}).get("rawText"),
            "classificationSignals": {
                "layerRoleDoorWindow": layer_role_door_window,
                "linkedTag": tag_info is not None,
            },
            "dimensionSemantics": DIMENSION_SEMANTICS,
            "placementCount": placement_count,
            "scaleToMeters": scale,
            "methodVersion": OPENINGS_METHOD_VERSION,
        }
        rows.append({
            "openingId": opening_id,
            "drawingId": drawing_id,
            "entityId": entity_id,
            "handle": handle,
            "layer": layer,
            "containerName": str(row.get("containerName") or ""),
            "blockName": block_name,
            "typeKey": type_key,
            "tag": tag,
            "anchorX": round((min_x + max_x) / 2.0, 6),
            "anchorY": round((min_y + max_y) / 2.0, 6),
            "rotationDeg": round(rotation_deg, 6),
            "placementCount": float(placement_count),
            "widthRaw": round(width_raw, 6),
            "heightRaw": round(height_raw, 6),
            "widthNormalizedM": round(width_raw * scale, 6) if scale else None,
            "heightNormalizedM": round(height_raw * scale, 6) if scale else None,
            "methodVersion": OPENINGS_METHOD_VERSION,
            "evidenceJson": canonical_json(evidence),
        })
    rows.sort(key=lambda row: (row["typeKey"], row["openingId"]))
    return rows


def opening_type_summary(
    instance_rows: list[dict[str, Any]],
    source_sha256: str,
    drawing_id: str,
) -> list[dict[str, Any]]:
    """Aggregate opening instances into per-type governed count multiplicity.

    ``instanceCount`` sums placement multiplicity (array rowCount x columnCount)
    so an annotated 2x3 INSERT array contributes six items rather than one.
    """
    groups: dict[str, dict[str, Any]] = {}
    order: list[str] = []
    for row in instance_rows:
        key = str(row.get("typeKey") or "")
        group = groups.get(key)
        if group is None:
            group = {
                "placements": 0,
                "inserts": 0,
                "widthRaw": row.get("widthRaw"),
                "heightRaw": row.get("heightRaw"),
                "widthNormalizedM": row.get("widthNormalizedM"),
                "heightNormalizedM": row.get("heightNormalizedM"),
                "blockName": row.get("blockName"),
                "tag": row.get("tag"),
                "memberEntityIds": [],
                "layerCounts": {},
            }
            groups[key] = group
            order.append(key)
        group["placements"] += int(float(row.get("placementCount") or 1.0))
        group["inserts"] += 1
        group["memberEntityIds"].append(str(row.get("entityId") or ""))
        layer = str(row.get("layer") or "0")
        group["layerCounts"][layer] = group["layerCounts"].get(layer, 0) + 1
    summary: list[dict[str, Any]] = []
    for key in sorted(order):
        group = groups[key]
        summary_id = "cad-opening-type:" + hashlib.sha256(
            f"{source_sha256}:{drawing_id}:{key}".encode("utf-8")
        ).hexdigest()[:32]
        evidence = {
            "sourceDrawingSha256": source_sha256,
            "typeKey": key,
            "blockName": group["blockName"],
            "tag": group["tag"],
            "insertRowCount": group["inserts"],
            "placementCount": group["placements"],
            "layerCounts": group["layerCounts"],
            "memberEntityIds": group["memberEntityIds"][:MAX_SUMMARY_EVIDENCE_IDS],
            "truncated": len(group["memberEntityIds"]) > MAX_SUMMARY_EVIDENCE_IDS,
            "methodVersion": OPENINGS_METHOD_VERSION,
        }
        summary.append({
            "summaryId": summary_id,
            "drawingId": drawing_id,
            "typeKey": key,
            "blockName": group["blockName"],
            "tag": group["tag"],
            "instanceCount": float(group["placements"]),
            "widthRaw": group["widthRaw"],
            "heightRaw": group["heightRaw"],
            "widthNormalizedM": group["widthNormalizedM"],
            "heightNormalizedM": group["heightNormalizedM"],
            "methodVersion": OPENINGS_METHOD_VERSION,
            "evidenceJson": canonical_json(evidence),
        })
    summary.sort(key=lambda row: (-row["instanceCount"], row["typeKey"]))
    return summary


def opening_analysis(
    entity_rows: Iterable[dict[str, Any]],
    spec_rows: list[dict[str, Any]],
    leader_rows: list[dict[str, Any]],
    spatial_rows: list[dict[str, Any]],
    scale_to_meters: float | None,
    source_sha256: str,
    drawing_id: str,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Compose tag linkage, instance extraction, and per-type rollup once."""
    tags = linked_door_window_tags(spec_rows, leader_rows, spatial_rows)
    entities = list(entity_rows)
    instances = opening_instance_rows(entities, tags, scale_to_meters, source_sha256, drawing_id)
    return instances, opening_type_summary(instances, source_sha256, drawing_id)
