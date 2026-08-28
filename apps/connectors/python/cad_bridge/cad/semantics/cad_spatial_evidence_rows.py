from __future__ import annotations

import hashlib
from collections import Counter
from typing import Any

from cad.core.cad_common import canonical_json
from cad.semantics.cad_spatial_evidence_contract import SPATIAL_EVIDENCE_METHOD_VERSION


def spatial_evidence_rows_from_candidates(
    drawing_id: str,
    source_sha256: str,
    candidates: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    ranks: Counter[str] = Counter()
    rows: list[dict[str, Any]] = []
    for candidate in candidates:
        row = candidate["subject"]
        association = candidate["association"]
        text = association["text"]
        annotation_entity_id = str(text.get("entityId") or "")
        ranks[annotation_entity_id] += 1
        evidence_id = "cad-evidence:" + hashlib.sha256(
            (
                f"{source_sha256}:{row.get('entityId')}:{text.get('entityId')}:"
                f"{association['relationship']}"
            ).encode("utf-8")
        ).hexdigest()[:32]
        evidence = {
            "sourceDrawingSha256": source_sha256,
            "subject": {
                "entityId": row.get("entityId"),
                "handle": row.get("handle"),
                "layer": row.get("layer"),
                "entityType": row.get("entityType"),
                "geometryJson": row.get("geometryJson"),
            },
            "annotation": {
                "entityId": text.get("entityId"),
                "handle": text.get("handle"),
                "layer": text.get("layer"),
                "plainText": text.get("plainText"),
            },
            "relationship": association["relationship"],
            "distance": association["distance"],
            "score": association["score"],
            "annotationPattern": association["annotationPattern"],
            "rankForAnnotation": ranks[annotation_entity_id],
            "methodVersion": SPATIAL_EVIDENCE_METHOD_VERSION,
        }
        rows.append({
            "evidenceId": evidence_id,
            "drawingId": drawing_id,
            "subjectEntityId": row.get("entityId"),
            "subjectHandle": row.get("handle"),
            "subjectLayer": row.get("layer"),
            "subjectEntityType": row.get("entityType"),
            "annotationEntityId": text.get("entityId"),
            "annotationHandle": text.get("handle"),
            "annotationLayer": text.get("layer"),
            "annotationText": text.get("plainText"),
            "anchorX": association["anchor"][0],
            "anchorY": association["anchor"][1],
            "distance": association["distance"],
            "associationRadius": association["radius"],
            "relationship": association["relationship"],
            "confidence": association["confidence"],
            "annotationPattern": association["annotationPattern"],
            "rankForAnnotation": ranks[annotation_entity_id],
            "methodVersion": SPATIAL_EVIDENCE_METHOD_VERSION,
            "evidenceJson": canonical_json(evidence),
        })
    return rows
