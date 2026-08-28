from __future__ import annotations

from collections import Counter
from typing import Any

from cad.core.cad_common import block_definition_family, finite_number, ranked_counts


def topology_component_row(
    *,
    container_name: str,
    entity_indexes: list[int],
    records: list[dict[str, Any]],
    nodes: list[dict[str, Any]],
    block_contacts: list[dict[str, Any]],
    footprint_contacts: list[dict[str, Any]],
    intersection_candidates: list[dict[str, Any]],
    curve_candidates: list[dict[str, Any]],
    overlap_candidates: list[dict[str, Any]],
    tolerance: float,
) -> dict[str, Any]:
    """Project one connected path component into its governed evidence row."""
    connected_blocks = {
        contact["blockEntityId"]: contact["blockName"]
        for contact in block_contacts
    }
    footprint_connected_blocks = {
        contact["blockEntityId"]: contact["blockName"]
        for contact in footprint_contacts
    }
    block_names = Counter(connected_blocks.values())
    block_families = Counter(block_definition_family(name) for name in connected_blocks.values())
    footprint_block_names = Counter(footprint_connected_blocks.values())
    layers = Counter(str(records[index]["row"].get("layer") or "0") for index in entity_indexes)
    entity_types = Counter(
        str(records[index]["row"].get("entityType") or "UNKNOWN")
        for index in entity_indexes
    )
    entity_ids = sorted(str(records[index]["row"].get("entityId") or "") for index in entity_indexes)
    open_endpoints = sum(1 for node in nodes if node["degree"] == 1)
    junction_nodes = sum(1 for node in nodes if node["degree"] >= 3)
    endpoint_to_segment_contacts = sum(node["endpointToSegmentContacts"] for node in nodes)
    same_layer_connections = sum(node["sameLayerConnections"] for node in nodes)
    cross_layer_connections = sum(node["crossLayerConnections"] for node in nodes)
    total_length = sum(
        value
        for value in (finite_number(records[index].get("length")) for index in entity_indexes)
        if value is not None
    )
    return {
        "containerName": container_name,
        "entityCount": len(entity_indexes),
        "endpointNodeCount": len(nodes),
        "openEndpointCount": open_endpoints,
        "junctionNodeCount": junction_nodes,
        "endpointToSegmentContactCount": endpoint_to_segment_contacts,
        "connectedBlockInstanceCount": len(connected_blocks),
        "blockAnchorContactCount": len(block_contacts),
        "sameLayerBlockAnchorContactCount": sum(int(contact["sameLayer"]) for contact in block_contacts),
        "crossLayerBlockAnchorContactCount": sum(int(not contact["sameLayer"]) for contact in block_contacts),
        "blockNameCounts": ranked_counts(block_names, 20, "blockName"),
        "blockFamilyCounts": ranked_counts(block_families, 20, "blockFamily"),
        "_blockEntityIds": sorted(connected_blocks),
        "footprintConnectedBlockInstanceCount": len(footprint_connected_blocks),
        "blockFootprintContactCandidateCount": len(footprint_contacts),
        "sameLayerBlockFootprintContactCandidateCount": sum(
            int(contact["sameLayer"]) for contact in footprint_contacts
        ),
        "crossLayerBlockFootprintContactCandidateCount": sum(
            int(not contact["sameLayer"]) for contact in footprint_contacts
        ),
        "blockFootprintNameCounts": ranked_counts(footprint_block_names, 20, "blockName"),
        "_footprintBlockEntityIds": sorted(footprint_connected_blocks),
        "interiorIntersectionCandidateCount": len(intersection_candidates),
        "sameLayerInteriorIntersectionCandidateCount": sum(
            int(candidate["sameLayer"]) for candidate in intersection_candidates
        ),
        "crossLayerInteriorIntersectionCandidateCount": sum(
            int(not candidate["sameLayer"]) for candidate in intersection_candidates
        ),
        "crossComponentInteriorIntersectionCandidateCount": sum(
            int(candidate["crossComponent"]) for candidate in intersection_candidates
        ),
        "curveIntersectionCandidateCount": len(curve_candidates),
        "straightCurveIntersectionCandidateCount": sum(
            int(candidate["pairKind"] == "straight_curve") for candidate in curve_candidates
        ),
        "curveCurveIntersectionCandidateCount": sum(
            int(candidate["pairKind"] == "curve_curve") for candidate in curve_candidates
        ),
        "sameLayerCurveIntersectionCandidateCount": sum(
            int(candidate["sameLayer"]) for candidate in curve_candidates
        ),
        "crossLayerCurveIntersectionCandidateCount": sum(
            int(not candidate["sameLayer"]) for candidate in curve_candidates
        ),
        "crossComponentCurveIntersectionCandidateCount": sum(
            int(candidate["crossComponent"]) for candidate in curve_candidates
        ),
        "collinearOverlapCandidateCount": len(overlap_candidates),
        "sameLayerCollinearOverlapCandidateCount": sum(
            int(candidate["sameLayer"]) for candidate in overlap_candidates
        ),
        "crossLayerCollinearOverlapCandidateCount": sum(
            int(not candidate["sameLayer"]) for candidate in overlap_candidates
        ),
        "crossComponentCollinearOverlapCandidateCount": sum(
            int(candidate["crossComponent"]) for candidate in overlap_candidates
        ),
        "sameLayerConnectionCount": same_layer_connections,
        "crossLayerConnectionCount": cross_layer_connections,
        "closedEntityCount": sum(int(records[index]["closed"]) for index in entity_indexes),
        "isIsolated": len(entity_indexes) == 1 and same_layer_connections + cross_layer_connections == 0,
        "totalLength": total_length,
        "primaryLayer": sorted(layers.items(), key=lambda item: (-item[1], item[0].casefold()))[0][0],
        "layerCounts": ranked_counts(layers, 20, "layer"),
        "entityTypeCounts": ranked_counts(entity_types, 10, "entityType"),
        "_layerCountsCounter": layers,
        "_entityTypeCountsCounter": entity_types,
        "entityIds": entity_ids,
        "connectionTolerance": tolerance,
    }
