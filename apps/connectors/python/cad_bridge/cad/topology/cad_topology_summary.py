from __future__ import annotations

from collections import Counter
from typing import Any

from cad.core.cad_common import ranked_counts


def component_projection(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "componentRank": row["componentRank"],
        "containerName": row["containerName"],
        "entityCount": row["entityCount"],
        "endpointNodeCount": row["endpointNodeCount"],
        "openEndpointCount": row["openEndpointCount"],
        "junctionNodeCount": row["junctionNodeCount"],
        "endpointToSegmentContactCount": row["endpointToSegmentContactCount"],
        "connectedBlockInstanceCount": row["connectedBlockInstanceCount"],
        "blockAnchorContactCount": row["blockAnchorContactCount"],
        "sameLayerBlockAnchorContactCount": row["sameLayerBlockAnchorContactCount"],
        "crossLayerBlockAnchorContactCount": row["crossLayerBlockAnchorContactCount"],
        "footprintConnectedBlockInstanceCount": row["footprintConnectedBlockInstanceCount"],
        "blockFootprintContactCandidateCount": row["blockFootprintContactCandidateCount"],
        "sameLayerBlockFootprintContactCandidateCount": row["sameLayerBlockFootprintContactCandidateCount"],
        "crossLayerBlockFootprintContactCandidateCount": row["crossLayerBlockFootprintContactCandidateCount"],
        "blockFootprintNameCounts": row["blockFootprintNameCounts"],
        "blockNameCounts": row["blockNameCounts"],
        "blockFamilyCounts": row["blockFamilyCounts"],
        "interiorIntersectionCandidateCount": row["interiorIntersectionCandidateCount"],
        "sameLayerInteriorIntersectionCandidateCount": row["sameLayerInteriorIntersectionCandidateCount"],
        "crossLayerInteriorIntersectionCandidateCount": row["crossLayerInteriorIntersectionCandidateCount"],
        "crossComponentInteriorIntersectionCandidateCount": row["crossComponentInteriorIntersectionCandidateCount"],
        "curveIntersectionCandidateCount": row["curveIntersectionCandidateCount"],
        "straightCurveIntersectionCandidateCount": row["straightCurveIntersectionCandidateCount"],
        "curveCurveIntersectionCandidateCount": row["curveCurveIntersectionCandidateCount"],
        "sameLayerCurveIntersectionCandidateCount": row["sameLayerCurveIntersectionCandidateCount"],
        "crossLayerCurveIntersectionCandidateCount": row["crossLayerCurveIntersectionCandidateCount"],
        "crossComponentCurveIntersectionCandidateCount": row["crossComponentCurveIntersectionCandidateCount"],
        "collinearOverlapCandidateCount": row["collinearOverlapCandidateCount"],
        "sameLayerCollinearOverlapCandidateCount": row["sameLayerCollinearOverlapCandidateCount"],
        "crossLayerCollinearOverlapCandidateCount": row["crossLayerCollinearOverlapCandidateCount"],
        "crossComponentCollinearOverlapCandidateCount": row["crossComponentCollinearOverlapCandidateCount"],
        "sameLayerConnectionCount": row["sameLayerConnectionCount"],
        "crossLayerConnectionCount": row["crossLayerConnectionCount"],
        "closedEntityCount": row["closedEntityCount"],
        "totalLength": row["totalLength"],
        "primaryLayer": row["primaryLayer"],
        "layerCounts": row["layerCounts"][:8],
        "entityTypeCounts": row["entityTypeCounts"],
        "connectionTolerance": row["connectionTolerance"],
    }


def summarize_topology_relations(
    component_rows: list[dict[str, Any]],
    metadata: dict[str, Any],
) -> dict[str, Any]:
    entity_types: Counter[str] = Counter()
    layers: Counter[str] = Counter()
    for component in component_rows:
        entity_types.update(component["_entityTypeCountsCounter"])
        layers.update(component["_layerCountsCounter"])
    largest_components = [component_projection(row) for row in component_rows[:40]]
    model_rows = [row for row in component_rows if row["containerName"].casefold() == "model"]
    model_space_components = [component_projection(row) for row in model_rows[:40]]
    entity_count = sum(row["entityCount"] for row in component_rows)
    isolated_count = sum(int(row["isIsolated"]) for row in component_rows)
    return {
        "entityCount": entity_count,
        "componentCount": len(component_rows),
        "connectedComponentCount": len(component_rows) - isolated_count,
        "isolatedComponentCount": isolated_count,
        "largestComponentEntityCount": component_rows[0]["entityCount"] if component_rows else 0,
        "endpointNodeCount": metadata["endpointNodeCount"],
        "openEndpointCount": metadata["openEndpointCount"],
        "junctionNodeCount": metadata["junctionNodeCount"],
        "endpointToSegmentContactCount": metadata["endpointToSegmentContactCount"],
        "connectedBlockInstanceCount": metadata["connectedBlockInstanceCount"],
        "blockAnchorContactCount": metadata["blockAnchorContactCount"],
        "sameLayerBlockAnchorContactCount": metadata["sameLayerBlockAnchorContactCount"],
        "crossLayerBlockAnchorContactCount": metadata["crossLayerBlockAnchorContactCount"],
        "footprintConnectedBlockInstanceCount": metadata["footprintConnectedBlockInstanceCount"],
        "blockFootprintContactCandidateCount": metadata["blockFootprintContactCandidateCount"],
        "sameLayerBlockFootprintContactCandidateCount": metadata["sameLayerBlockFootprintContactCandidateCount"],
        "crossLayerBlockFootprintContactCandidateCount": metadata["crossLayerBlockFootprintContactCandidateCount"],
        "interiorIntersectionCandidateCount": metadata["interiorIntersectionCandidateCount"],
        "sameLayerInteriorIntersectionCandidateCount": metadata["sameLayerInteriorIntersectionCandidateCount"],
        "crossLayerInteriorIntersectionCandidateCount": metadata["crossLayerInteriorIntersectionCandidateCount"],
        "crossComponentInteriorIntersectionCandidateCount": metadata["crossComponentInteriorIntersectionCandidateCount"],
        "curveIntersectionCandidateCount": metadata["curveIntersectionCandidateCount"],
        "straightCurveIntersectionCandidateCount": metadata["straightCurveIntersectionCandidateCount"],
        "curveCurveIntersectionCandidateCount": metadata["curveCurveIntersectionCandidateCount"],
        "sameLayerCurveIntersectionCandidateCount": metadata["sameLayerCurveIntersectionCandidateCount"],
        "crossLayerCurveIntersectionCandidateCount": metadata["crossLayerCurveIntersectionCandidateCount"],
        "crossComponentCurveIntersectionCandidateCount": metadata["crossComponentCurveIntersectionCandidateCount"],
        "collinearOverlapCandidateCount": metadata["collinearOverlapCandidateCount"],
        "sameLayerCollinearOverlapCandidateCount": metadata["sameLayerCollinearOverlapCandidateCount"],
        "crossLayerCollinearOverlapCandidateCount": metadata["crossLayerCollinearOverlapCandidateCount"],
        "crossComponentCollinearOverlapCandidateCount": metadata["crossComponentCollinearOverlapCandidateCount"],
        "sameLayerConnectionCount": metadata["sameLayerConnectionCount"],
        "crossLayerConnectionCount": metadata["crossLayerConnectionCount"],
        "entityTypeCounts": ranked_counts(entity_types, 20, "entityType"),
        "layerCounts": ranked_counts(layers, 40, "layer"),
        "largestComponents": largest_components,
        "modelSpaceComponents": model_space_components,
        "coverage": {
            **metadata["coverage"],
            "componentRows": len(component_rows),
            "largestComponentsReturned": len(largest_components),
            "largestComponentsTruncated": len(component_rows) > len(largest_components),
            "modelSpaceComponentRows": len(model_rows),
            "modelSpaceComponentsReturned": len(model_space_components),
            "modelSpaceComponentsTruncated": len(model_rows) > len(model_space_components),
        },
    }
