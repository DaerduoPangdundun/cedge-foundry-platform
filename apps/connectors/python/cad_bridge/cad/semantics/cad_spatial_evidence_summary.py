from __future__ import annotations

from collections import Counter
from typing import Any

from cad.semantics.cad_annotation_index import normalized_annotation
from cad.core.cad_common import finite_number, ranked_counts
from cad.semantics.cad_spatial_evidence_contract import MAX_RELATIONS_PER_ANNOTATION, SPATIAL_EVIDENCE_METHOD_VERSION


def summarize_spatial_evidence(
    rows: list[dict[str, Any]],
    non_empty_annotation_count: int,
    selection_coverage: dict[str, int | bool] | None = None,
) -> dict[str, Any]:
    relationship_types: Counter[str] = Counter()
    annotation_patterns: Counter[str] = Counter()
    subject_entity_types: Counter[str] = Counter()
    linked_annotation_ids: set[str] = set()
    groups: dict[str, dict[str, Any]] = {}
    same_layer_count = 0
    high_confidence_count = 0
    for row in rows:
        relationship = str(row.get("relationship") or "unknown")
        pattern = str(row.get("annotationPattern") or "general_literal")
        subject_type = str(row.get("subjectEntityType") or "UNKNOWN")
        annotation_id = str(row.get("annotationEntityId") or "")
        annotation_text = normalized_annotation(str(row.get("annotationText") or ""))[:500]
        relationship_types[relationship] += 1
        annotation_patterns[pattern] += 1
        subject_entity_types[subject_type] += 1
        if annotation_id:
            linked_annotation_ids.add(annotation_id)
        same_layer = row.get("subjectLayer") == row.get("annotationLayer")
        same_layer_count += int(same_layer)
        confidence = finite_number(row.get("confidence")) or 0.0
        high_confidence_count += int(confidence >= 0.8)
        group = groups.setdefault(annotation_text, {
            "annotationText": annotation_text,
            "annotationPattern": pattern,
            "relationshipCount": 0,
            "annotationEntityIds": set(),
            "subjectEntityTypes": Counter(),
            "subjectLayers": Counter(),
            "annotationLayers": Counter(),
            "confidenceTotal": 0.0,
            "confidenceMax": 0.0,
        })
        group["relationshipCount"] += 1
        group["annotationEntityIds"].add(annotation_id)
        group["subjectEntityTypes"][subject_type] += 1
        group["subjectLayers"][str(row.get("subjectLayer") or "0")] += 1
        group["annotationLayers"][str(row.get("annotationLayer") or "0")] += 1
        group["confidenceTotal"] += confidence
        group["confidenceMax"] = max(group["confidenceMax"], confidence)

    relation_groups = []
    for group in sorted(
        groups.values(),
        key=lambda value: (-value["relationshipCount"], value["annotationText"].casefold()),
    )[:80]:
        count = group["relationshipCount"]
        relation_groups.append({
            "annotationText": group["annotationText"],
            "annotationPattern": group["annotationPattern"],
            "relationshipCount": count,
            "linkedAnnotationEntityCount": len(group["annotationEntityIds"]),
            "confidenceAverage": group["confidenceTotal"] / count if count else 0.0,
            "confidenceMax": group["confidenceMax"],
            "subjectEntityTypes": ranked_counts(group["subjectEntityTypes"], 8, "entityType"),
            "subjectEntityTypesTruncated": len(group["subjectEntityTypes"]) > 8,
            "subjectLayers": ranked_counts(group["subjectLayers"], 8, "layer"),
            "subjectLayersTruncated": len(group["subjectLayers"]) > 8,
            "annotationLayers": ranked_counts(group["annotationLayers"], 4, "layer"),
            "annotationLayersTruncated": len(group["annotationLayers"]) > 4,
        })

    coverage = {
        "scope": "bounded_geometry_to_literal_annotation_relations",
        "methodVersion": SPATIAL_EVIDENCE_METHOD_VERSION,
        "relationshipRows": len(rows),
        "linkedAnnotationEntities": len(linked_annotation_ids),
        "nonEmptyAnnotationEntities": non_empty_annotation_count,
        "maxRelationsPerAnnotation": MAX_RELATIONS_PER_ANNOTATION,
        **(selection_coverage or {}),
        "crossLayerMaxDistanceRatio": 0.45,
        "diameterLiteralSubjectTypes": ["LINE", "LWPOLYLINE", "POLYLINE", "ARC", "CIRCLE", "INSERT"],
        "relationshipsCompleteWithinPolicy": True,
        "exhaustiveAllPossibleAssociations": False,
        "annotationRelationGroups": {
            "totalUniqueTexts": len(groups),
            "returned": len(relation_groups),
            "truncated": len(groups) > len(relation_groups),
        },
        "distanceSemantics": "minimum_supported_geometry_distance",
        "arcDistanceApproximation": "arc_sweep_distance_with_endpoint_fallback",
        "professionalClassificationApplied": False,
    }
    return {
        "relationshipCount": len(rows),
        "linkedAnnotationEntityCount": len(linked_annotation_ids),
        "unlinkedAnnotationEntityCount": max(
            0,
            non_empty_annotation_count - len(linked_annotation_ids),
        ),
        "sameLayerRelationshipCount": same_layer_count,
        "crossLayerRelationshipCount": len(rows) - same_layer_count,
        "highConfidenceRelationshipCount": high_confidence_count,
        "relationshipTypeCounts": ranked_counts(relationship_types, 20, "relationship"),
        "annotationPatternCounts": ranked_counts(annotation_patterns, 20, "annotationPattern"),
        "subjectEntityTypeCounts": ranked_counts(subject_entity_types, 40, "entityType"),
        "annotationRelationGroups": relation_groups,
        "coverage": coverage,
    }
