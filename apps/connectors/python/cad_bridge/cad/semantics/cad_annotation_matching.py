from __future__ import annotations

from collections.abc import Iterable
from typing import Any

from cad.semantics.cad_annotation_index import text_spatial_index
from cad.semantics.cad_annotation_scoring import nearest_text_evidence
from cad.semantics.cad_spatial_evidence_contract import MAX_RELATIONS_PER_ANNOTATION


def spatial_association_analysis(
    entity_rows: Iterable[dict[str, Any]],
    text_rows: Iterable[dict[str, Any]],
) -> tuple[list[dict[str, Any]], dict[str, int | bool]]:
    grid, radius = text_spatial_index(text_rows)
    candidates = []
    for row in entity_rows:
        if row.get("entityType") in {"TEXT", "MTEXT", "ATTRIB", "ATTDEF"}:
            continue
        association = nearest_text_evidence(row, grid, radius)
        if association is not None:
            candidates.append({"subject": row, "association": association})

    by_annotation: dict[str, list[dict[str, Any]]] = {}
    for candidate in candidates:
        text = candidate["association"]["text"]
        by_annotation.setdefault(str(text.get("entityId") or ""), []).append(candidate)

    selected: list[dict[str, Any]] = []
    truncated_annotation_count = 0
    dropped_relationship_count = 0
    maximum_candidates_for_annotation = 0
    for annotation_candidates in by_annotation.values():
        candidate_count = len(annotation_candidates)
        maximum_candidates_for_annotation = max(maximum_candidates_for_annotation, candidate_count)
        if candidate_count > MAX_RELATIONS_PER_ANNOTATION:
            truncated_annotation_count += 1
            dropped_relationship_count += candidate_count - MAX_RELATIONS_PER_ANNOTATION
        selected.extend(
            sorted(
                annotation_candidates,
                key=lambda candidate: (
                    candidate["association"]["score"],
                    candidate["association"]["distance"],
                    str(candidate["subject"].get("entityId") or ""),
                ),
            )[:MAX_RELATIONS_PER_ANNOTATION]
        )
    selected.sort(
        key=lambda candidate: (
            str(candidate["association"]["text"].get("entityId") or ""),
            candidate["association"]["score"],
            str(candidate["subject"].get("entityId") or ""),
        )
    )
    return selected, {
        "candidateRelationshipCountBeforeAnnotationLimit": len(candidates),
        "selectedRelationshipCount": len(selected),
        "annotationsWithCandidates": len(by_annotation),
        "annotationsTruncatedAtRelationLimit": truncated_annotation_count,
        "relationshipsDroppedByAnnotationLimit": dropped_relationship_count,
        "maximumCandidateRelationshipsForAnnotation": maximum_candidates_for_annotation,
        "candidateSelectionTruncated": truncated_annotation_count > 0,
    }


def spatial_association_candidates(
    entity_rows: Iterable[dict[str, Any]],
    text_rows: Iterable[dict[str, Any]],
) -> list[dict[str, Any]]:
    selected, _coverage = spatial_association_analysis(entity_rows, text_rows)
    return selected
