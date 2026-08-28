from __future__ import annotations

import hashlib
import math
from typing import Any

from cad.core.cad_common import canonical_json, finite_number, normalize_string
from cad.semantics.cad_leader_contract import LEADER_ASSOCIATION_METHOD_VERSION, MAX_TARGETS_PER_LEADER
from cad.semantics.cad_leader_geometry import point_to_leader_target_distance


def detect_leader_associations(
    leaders: list[dict[str, Any]],
    text_rows: list[dict[str, Any]],
    target_rows: list[dict[str, Any]],
    tolerance: float,
    source_sha256: str,
    drawing_id: str,
) -> list[dict[str, Any]]:
    """Associate leader arrow tips with nearby entities and tails with labels."""
    associations: list[dict[str, Any]] = []
    search_radius = max(tolerance * 8.0, 1e-9)
    prepared_texts: list[tuple[float, float, dict[str, Any]]] = []
    for row in text_rows:
        x = finite_number(row.get("insertX"))
        y = finite_number(row.get("insertY"))
        label = normalize_string(str(row.get("plainText") or ""))
        if x is None or y is None or not label:
            continue
        prepared_texts.append((x, y, row))
    targets_by_container: dict[str, list[dict[str, Any]]] = {}
    for row in target_rows:
        container = str(row.get("containerName") or "")
        targets_by_container.setdefault(container, []).append(row)

    for leader in leaders:
        vertices = [(finite_number(v[0]), finite_number(v[1])) for v in leader.get("vertices", [])]
        vertices = [(float(vx), float(vy)) for vx, vy in vertices if vx is not None and vy is not None]
        if len(vertices) < 2:
            continue
        tip_x, tip_y = vertices[0]
        tail_x, tail_y = vertices[-1]
        container_name = str(leader.get("containerName") or "")
        leader_id = str(leader.get("entityId") or "")

        override_text = normalize_string(str(leader.get("annotationTextOverride") or ""))
        annotation: dict[str, Any] | None = None
        annotation_distance: float | None = None
        if not override_text:
            for text_x, text_y, row in prepared_texts:
                if str(row.get("containerName") or "") != container_name:
                    continue
                distance = math.hypot(text_x - tail_x, text_y - tail_y)
                if distance > search_radius:
                    continue
                if annotation is None or distance < (annotation_distance or 0.0):
                    annotation = row
                    annotation_distance = distance
            if annotation is None:
                continue
        else:
            annotation = {
                "entityId": str(leader.get("annotationEntityIdOverride") or ""),
                "handle": str(leader.get("handle") or ""),
                "plainText": override_text,
            }
            annotation_distance = 0.0

        ranked_targets: list[tuple[float, str, dict[str, Any]]] = []
        for row in targets_by_container.get(container_name, []):
            if str(row.get("entityId") or "") == leader_id:
                continue
            distance = point_to_leader_target_distance(tip_x, tip_y, row)
            if distance is None or distance > search_radius:
                continue
            ranked_targets.append((distance, str(row.get("entityId") or ""), row))
        ranked_targets.sort(key=lambda item: (item[0], item[1]))

        confidence_base = 0.95
        for rank_index, (distance, _entity_id, row) in enumerate(ranked_targets[:MAX_TARGETS_PER_LEADER]):
            penalty = min(0.4, distance / max(search_radius, 1e-9) * 0.4) + rank_index * 0.05
            association_id = "cad-leader:" + hashlib.sha256(
                f"{source_sha256}:{leader_id}:{row.get('entityId')}:{rank_index}".encode("utf-8")
            ).hexdigest()[:32]
            evidence = {
                "sourceDrawingSha256": source_sha256,
                "leaderEntityId": leader_id,
                "leaderHandle": leader.get("handle"),
                "leaderSource": str(leader.get("source") or "LEADER"),
                "tip": [tip_x, tip_y],
                "tail": [tail_x, tail_y],
                "vertexCount": len(vertices),
                "annotationEntityId": annotation.get("entityId"),
                "targetEntityId": row.get("entityId"),
                "tipDistance": round(distance, 6),
                "annotationTailDistance": round(annotation_distance or 0.0, 6),
                "targetRank": rank_index + 1,
                "methodVersion": LEADER_ASSOCIATION_METHOD_VERSION,
            }
            associations.append({
                "associationId": association_id,
                "drawingId": drawing_id,
                "leaderEntityId": leader_id,
                "leaderHandle": str(leader.get("handle") or ""),
                "containerName": container_name,
                "tipX": tip_x,
                "tipY": tip_y,
                "tailX": tail_x,
                "tailY": tail_y,
                "annotationEntityId": str(annotation.get("entityId") or ""),
                "annotationText": normalize_string(str(annotation.get("plainText") or "")),
                "annotationDistance": round(annotation_distance or 0.0, 6),
                "targetEntityId": str(row.get("entityId") or ""),
                "targetHandle": str(row.get("handle") or ""),
                "targetEntityType": str(row.get("entityType") or ""),
                "targetLayer": str(row.get("layer") or "0"),
                "targetDistance": round(distance, 6),
                "confidence": max(0.05, round(confidence_base - penalty, 4)),
                "methodVersion": LEADER_ASSOCIATION_METHOD_VERSION,
                "evidenceJson": canonical_json(evidence),
            })
    associations.sort(key=lambda row: (row["leaderEntityId"], row["targetEntityId"], row["associationId"]))
    return associations
