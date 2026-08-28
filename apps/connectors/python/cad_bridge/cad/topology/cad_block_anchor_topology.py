from __future__ import annotations

import math
from typing import Any

from cad.core.cad_common import finite_number, row_geometry
from cad.topology.cad_endpoint_topology import EndpointTopology
from cad.topology.cad_topology_contract import TOPOLOGY_BLOCK_MAX_CONTACTS_PER_INSTANCE
from cad.topology.cad_topology_paths import point_to_segment_projection, topology_point


def block_anchor_record(row: dict[str, Any]) -> dict[str, Any] | None:
    """Normalize one INSERT row into the shared anchor/transform contract."""
    geometry = row_geometry(row)
    anchor = topology_point(geometry.get("insert"))
    if anchor is None:
        return None
    raw_scale = geometry.get("scale")
    scale_x = finite_number(raw_scale[0]) if isinstance(raw_scale, list) and len(raw_scale) > 0 else 1.0
    scale_y = finite_number(raw_scale[1]) if isinstance(raw_scale, list) and len(raw_scale) > 1 else 1.0
    rotation_degrees = finite_number(geometry.get("rotation"))
    if rotation_degrees is None:
        rotation_radians = finite_number(geometry.get("rotationRadians"))
        rotation_degrees = math.degrees(rotation_radians) if rotation_radians is not None else 0.0
    return {
        "row": row,
        "anchor": anchor,
        "blockName": str(geometry.get("name") or ""),
        "scale": (
            scale_x if scale_x is not None else 1.0,
            scale_y if scale_y is not None else 1.0,
        ),
        "rotationDegrees": rotation_degrees,
    }


def block_anchor_contacts(
    container_blocks: list[dict[str, Any]],
    records: list[dict[str, Any]],
    endpoint_analysis: EndpointTopology,
    tolerance: float,
) -> tuple[dict[int, list[dict[str, Any]]], dict[str, Any]]:
    """Find path contacts at INSERT anchors without merging path components."""
    contacts_by_component: dict[int, list[dict[str, Any]]] = {}
    connected_block_entity_ids: set[str] = set()
    contact_count = 0
    same_layer_contact_count = 0
    cross_layer_contact_count = 0
    instances_truncated = 0

    for block in container_blocks:
        anchor_x, anchor_y = block["anchor"]
        candidate_distances: dict[int, float] = {}
        endpoint_cell_x = math.floor(anchor_x / tolerance)
        endpoint_cell_y = math.floor(anchor_y / tolerance)
        for delta_x in (-1, 0, 1):
            for delta_y in (-1, 0, 1):
                for endpoint_index in endpoint_analysis.endpoint_grid.get(
                    (endpoint_cell_x + delta_x, endpoint_cell_y + delta_y),
                    [],
                ):
                    target_entity, endpoint_x, endpoint_y = endpoint_analysis.endpoint_values[endpoint_index]
                    distance = math.hypot(anchor_x - endpoint_x, anchor_y - endpoint_y)
                    if distance <= tolerance:
                        candidate_distances[target_entity] = min(
                            distance,
                            candidate_distances.get(target_entity, math.inf),
                        )
        segment_cell = (
            math.floor(anchor_x / endpoint_analysis.segment_cell_size),
            math.floor(anchor_y / endpoint_analysis.segment_cell_size),
        )
        for segment_index in set(endpoint_analysis.segment_grid.get(segment_cell, [])):
            target_entity, start, end, _segment_length = endpoint_analysis.segment_values[segment_index]
            projection = point_to_segment_projection((anchor_x, anchor_y), start, end)
            if projection is None:
                continue
            distance, parameter = projection
            if distance <= tolerance and 0.0 <= parameter <= 1.0:
                candidate_distances[target_entity] = min(
                    distance,
                    candidate_distances.get(target_entity, math.inf),
                )

        ranked_targets = sorted(
            candidate_distances.items(),
            key=lambda item: (item[1], str(records[item[0]]["row"].get("entityId") or "")),
        )
        if len(ranked_targets) > TOPOLOGY_BLOCK_MAX_CONTACTS_PER_INSTANCE:
            instances_truncated += 1
        block_row = block["row"]
        block_entity_id = str(block_row.get("entityId") or "")
        block_layer = str(block_row.get("layer") or "0")
        for target_entity, distance in ranked_targets[:TOPOLOGY_BLOCK_MAX_CONTACTS_PER_INSTANCE]:
            target_row = records[target_entity]["row"]
            target_layer = str(target_row.get("layer") or "0")
            same_layer = block_layer == target_layer
            component_root = endpoint_analysis.component_root(target_entity)
            contacts_by_component.setdefault(component_root, []).append({
                "blockEntityId": block_entity_id,
                "blockName": block["blockName"],
                "blockLayer": block_layer,
                "targetEntityId": str(target_row.get("entityId") or ""),
                "targetLayer": target_layer,
                "distance": distance,
                "sameLayer": same_layer,
            })
            connected_block_entity_ids.add(block_entity_id)
            contact_count += 1
            same_layer_contact_count += int(same_layer)
            cross_layer_contact_count += int(not same_layer)

    return contacts_by_component, {
        "connectedBlockEntityIds": connected_block_entity_ids,
        "contactCount": contact_count,
        "sameLayerContactCount": same_layer_contact_count,
        "crossLayerContactCount": cross_layer_contact_count,
        "instancesTruncated": instances_truncated,
    }
