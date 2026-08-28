from __future__ import annotations

import hashlib
import json
from collections import Counter
from collections.abc import Callable, Iterable, Iterator
from typing import Any

from cad.core.cad_common import canonical_json, finite_number, normalize_string


SYMBOL_CANDIDATE_METHOD_VERSION = "grouped-placed-instances-v2"

Anchor = tuple[float, float, float]
EntityAnchor = Callable[[dict[str, Any]], Anchor | None]
NearestTextEvidence = Callable[[dict[str, Any], Any, float], dict[str, Any] | None]


def symbol_candidate_kind(row: dict[str, Any]) -> tuple[str, float] | None:
    entity_type = str(row.get("entityType") or "")
    if entity_type == "INSERT":
        return "block_instance", 1.0
    if entity_type == "POINT":
        return "point_marker", 0.9
    if entity_type == "CIRCLE":
        return "circle_marker", 0.85
    if entity_type in {"SOLID", "HATCH"}:
        return "closed_region", 0.8
    if entity_type in {"LWPOLYLINE", "POLYLINE"}:
        try:
            geometry = json.loads(str(row.get("geometryJson") or "{}"))
        except json.JSONDecodeError:
            return None
        if geometry.get("closed"):
            return "closed_outline", 0.75
    return None


def symbol_signature_key(
    kind: str,
    definition_name: str,
    container_name: Any,
    layer: Any,
    width: Any,
    height: Any,
    rotation: Any,
) -> str:
    def quantize(value: Any) -> str:
        converted = finite_number(value)
        return "" if converted is None else f"{converted:.6f}"

    container = normalize_string(str(container_name or ""))
    if kind == "block_instance":
        normalized_rotation = (finite_number(rotation) or 0.0) % 360.0
        return "|".join([
            kind,
            container,
            definition_name,
            quantize(width),
            quantize(height),
            quantize(normalized_rotation),
        ])
    return "|".join([
        kind,
        container,
        normalize_string(str(layer or "")),
        quantize(width),
        quantize(height),
    ])


def symbol_candidate_rows(
    *,
    drawing_id: str,
    source_sha256: str,
    entity_rows: Iterable[dict[str, Any]],
    text_grid: Any,
    text_radius: float,
    entity_anchor: EntityAnchor,
    nearest_text_evidence: NearestTextEvidence,
) -> Iterator[dict[str, Any]]:
    groups: dict[str, dict[str, Any]] = {}
    for row in entity_rows:
        # Definition geometry is a reusable template, not a placed symbol.
        if row.get("containerType") == "block":
            continue
        candidate = symbol_candidate_kind(row)
        anchor = entity_anchor(row)
        if candidate is None or anchor is None:
            continue
        kind, confidence = candidate
        association = nearest_text_evidence(row, text_grid, text_radius)
        try:
            geometry = json.loads(str(row.get("geometryJson") or "{}"))
        except json.JSONDecodeError:
            geometry = {}
        min_x, min_y = finite_number(row.get("bboxMinX")), finite_number(row.get("bboxMinY"))
        max_x, max_y = finite_number(row.get("bboxMaxX")), finite_number(row.get("bboxMaxY"))
        width = max_x - min_x if min_x is not None and max_x is not None else None
        height = max_y - min_y if min_y is not None and max_y is not None else None
        definition_name = str(geometry.get("name") or "") if kind == "block_instance" else ""
        rotation = finite_number(geometry.get("rotation")) or 0.0
        signature = symbol_signature_key(
            kind,
            definition_name,
            row.get("containerName"),
            row.get("layer"),
            width,
            height,
            rotation,
        )
        group = groups.get(signature)
        if group is None:
            group = {
                "row": row,
                "kind": kind,
                "confidence": confidence,
                "definitionName": definition_name,
                "anchor": anchor,
                "width": width,
                "height": height,
                "rotation": rotation,
                "association": association,
                "memberEntityIds": [],
                "linkedTextCounts": Counter(),
            }
            groups[signature] = group
        entity_id = str(row.get("entityId") or "")
        group["memberEntityIds"].append(entity_id)
        linked_text = association["text"] if association else {}
        label = normalize_string(str(linked_text.get("plainText") or ""))
        if label:
            group["linkedTextCounts"][label[:200]] += 1

    for signature, group in groups.items():
        row: dict[str, Any] = group["row"]
        association: dict[str, Any] | None = group["association"]
        linked_text = association["text"] if association else {}
        members = sorted(group["memberEntityIds"])
        evidence = {
            "sourceDrawingSha256": source_sha256,
            "entityId": row.get("entityId"),
            "handle": row.get("handle"),
            "containerName": row.get("containerName"),
            "layer": row.get("layer"),
            "geometryJson": row.get("geometryJson"),
            "candidateKind": group["kind"],
            "methodVersion": SYMBOL_CANDIDATE_METHOD_VERSION,
            "instanceCount": len(members),
            "representativeMemberEntityId": row.get("entityId"),
            "memberEntityIds": members[:50],
            "memberEntityIdsTruncated": len(members) > 50,
            "linkedTextEntityId": linked_text.get("entityId"),
            "linkedTextCounts": [
                {"text": text, "count": count}
                for text, count in sorted(group["linkedTextCounts"].items(), key=lambda item: (-item[1], item[0]))[:8]
            ],
        }
        yield {
            "candidateId": "cad-symbol:" + hashlib.sha256(
                f"{source_sha256}:{signature}".encode("utf-8")
            ).hexdigest()[:32],
            "drawingId": drawing_id,
            "entityId": row.get("entityId"),
            "handle": row.get("handle"),
            "containerName": row.get("containerName"),
            "layer": row.get("layer"),
            "entityType": row.get("entityType"),
            "candidateKind": group["kind"],
            "definitionName": group["definitionName"],
            "anchorX": group["anchor"][0],
            "anchorY": group["anchor"][1],
            "anchorZ": group["anchor"][2],
            "width": group["width"],
            "height": group["height"],
            "rotation": group["rotation"],
            "instanceCount": len(members),
            "linkedTextEntityId": linked_text.get("entityId"),
            "linkedText": linked_text.get("plainText"),
            "linkedTextDistance": association["distance"] if association else None,
            "candidateConfidence": group["confidence"],
            "evidenceJson": canonical_json(evidence),
        }
