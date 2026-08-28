from __future__ import annotations

import hashlib
from collections.abc import Mapping
from typing import Any

from cad.core.cad_common import canonical_json, ranked_counts
from cad.document.cad_document_contract import DocumentContext
from cad.semantics.cad_semantic_inventory import CONTAINER_LIMIT, SemanticInventory


def semantic_profile_projection(
    context: DocumentContext,
    *,
    schema_version: str,
    inventory: SemanticInventory,
    relationship_summary: Mapping[str, Any],
    topology_summary: Mapping[str, Any],
    coverage: Mapping[str, Any],
) -> dict[str, Any]:
    """Project governed semantic inventory and analyses into the 70-field row."""
    return {
        "profileId": "cad-semantic-profile:" + hashlib.sha256(
            f"{context.source_sha256}:{schema_version}".encode("utf-8")
        ).hexdigest()[:32],
        "drawingId": context.drawing_id,
        "drawingSourceSha256": context.source_sha256,
        "profileVersion": schema_version,
        "entitiesScanned": inventory.records_scanned,
        "drawableEntityCount": inventory.drawable_entity_count,
        "structuralRecordCount": inventory.structural_record_count,
        "structuralRecordTypeCountsJson": canonical_json(
            ranked_counts(inventory.structural_record_types, 20, "entityType")
        ),
        "entityTypeCount": len(inventory.entity_types),
        "entityTypeCountsJson": canonical_json(
            ranked_counts(inventory.entity_types, 100, "entityType")
        ),
        "layerCountWithEntities": len(inventory.layers),
        "layerProfilesJson": canonical_json(inventory.layer_profiles),
        "containerCount": len(inventory.containers),
        "containerProfilesJson": canonical_json(
            ranked_counts(inventory.containers, CONTAINER_LIMIT, "container")
        ),
        "textEntityCount": inventory.text_entity_count,
        "nonEmptyAnnotationEntityCount": sum(inventory.annotations.values()),
        "uniqueAnnotationCount": len(inventory.annotations),
        "annotationVocabularyJson": canonical_json(inventory.annotation_vocabulary),
        "insertEntityCount": inventory.insert_entity_count,
        "namedInsertEntityCount": sum(inventory.block_names.values()),
        "uniqueBlockNameCount": len(inventory.block_names),
        "blockUsageJson": canonical_json(inventory.block_usage),
        "spatialRelationshipCount": relationship_summary["relationshipCount"],
        "linkedAnnotationEntityCount": relationship_summary["linkedAnnotationEntityCount"],
        "unlinkedAnnotationEntityCount": relationship_summary["unlinkedAnnotationEntityCount"],
        "sameLayerRelationshipCount": relationship_summary["sameLayerRelationshipCount"],
        "crossLayerRelationshipCount": relationship_summary["crossLayerRelationshipCount"],
        "highConfidenceRelationshipCount": relationship_summary["highConfidenceRelationshipCount"],
        "relationshipTypeCountsJson": canonical_json(relationship_summary["relationshipTypeCounts"]),
        "annotationPatternCountsJson": canonical_json(relationship_summary["annotationPatternCounts"]),
        "relationSubjectEntityTypeCountsJson": canonical_json(
            relationship_summary["subjectEntityTypeCounts"]
        ),
        "annotationRelationGroupsJson": canonical_json(relationship_summary["annotationRelationGroups"]),
        "relationCoverageJson": canonical_json(relationship_summary["coverage"]),
        "topologyEntityCount": topology_summary["entityCount"],
        "topologyComponentCount": topology_summary["componentCount"],
        "connectedTopologyComponentCount": topology_summary["connectedComponentCount"],
        "isolatedTopologyComponentCount": topology_summary["isolatedComponentCount"],
        "largestTopologyComponentEntityCount": topology_summary["largestComponentEntityCount"],
        "topologyEndpointNodeCount": topology_summary["endpointNodeCount"],
        "topologyOpenEndpointCount": topology_summary["openEndpointCount"],
        "topologyJunctionNodeCount": topology_summary["junctionNodeCount"],
        "endpointToSegmentTopologyContactCount": topology_summary["endpointToSegmentContactCount"],
        "connectedBlockInstanceCount": topology_summary["connectedBlockInstanceCount"],
        "blockAnchorTopologyContactCount": topology_summary["blockAnchorContactCount"],
        "footprintConnectedBlockInstanceCount": topology_summary["footprintConnectedBlockInstanceCount"],
        "blockFootprintContactCandidateCount": topology_summary["blockFootprintContactCandidateCount"],
        "sameLayerBlockFootprintContactCandidateCount": topology_summary[
            "sameLayerBlockFootprintContactCandidateCount"
        ],
        "crossLayerBlockFootprintContactCandidateCount": topology_summary[
            "crossLayerBlockFootprintContactCandidateCount"
        ],
        "interiorSegmentIntersectionCandidateCount": topology_summary["interiorIntersectionCandidateCount"],
        "sameLayerInteriorSegmentIntersectionCandidateCount": topology_summary[
            "sameLayerInteriorIntersectionCandidateCount"
        ],
        "crossLayerInteriorSegmentIntersectionCandidateCount": topology_summary[
            "crossLayerInteriorIntersectionCandidateCount"
        ],
        "crossComponentInteriorSegmentIntersectionCandidateCount": topology_summary[
            "crossComponentInteriorIntersectionCandidateCount"
        ],
        "curveIntersectionCandidateCount": topology_summary["curveIntersectionCandidateCount"],
        "straightCurveIntersectionCandidateCount": topology_summary["straightCurveIntersectionCandidateCount"],
        "curveCurveIntersectionCandidateCount": topology_summary["curveCurveIntersectionCandidateCount"],
        "sameLayerCurveIntersectionCandidateCount": topology_summary[
            "sameLayerCurveIntersectionCandidateCount"
        ],
        "crossLayerCurveIntersectionCandidateCount": topology_summary[
            "crossLayerCurveIntersectionCandidateCount"
        ],
        "crossComponentCurveIntersectionCandidateCount": topology_summary[
            "crossComponentCurveIntersectionCandidateCount"
        ],
        "collinearOverlapCandidateCount": topology_summary["collinearOverlapCandidateCount"],
        "sameLayerCollinearOverlapCandidateCount": topology_summary["sameLayerCollinearOverlapCandidateCount"],
        "crossLayerCollinearOverlapCandidateCount": topology_summary[
            "crossLayerCollinearOverlapCandidateCount"
        ],
        "crossComponentCollinearOverlapCandidateCount": topology_summary[
            "crossComponentCollinearOverlapCandidateCount"
        ],
        "sameLayerTopologyConnectionCount": topology_summary["sameLayerConnectionCount"],
        "crossLayerTopologyConnectionCount": topology_summary["crossLayerConnectionCount"],
        "topologyEntityTypeCountsJson": canonical_json(topology_summary["entityTypeCounts"]),
        "topologyLayerCountsJson": canonical_json(topology_summary["layerCounts"]),
        "largestTopologyComponentsJson": canonical_json(topology_summary["largestComponents"]),
        "modelSpaceTopologyComponentsJson": canonical_json(topology_summary["modelSpaceComponents"]),
        "topologyCoverageJson": canonical_json(topology_summary["coverage"]),
        "coverageJson": canonical_json(coverage),
    }
