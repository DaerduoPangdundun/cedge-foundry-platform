from __future__ import annotations

import math
from typing import Any, Callable

from cad.native.cad_native_block_footprints import native_block_footprint_contacts
from cad.topology.cad_block_footprints import footprint_bounds, segment_contacts_footprint, transformed_definition_footprint
from cad.core.cad_common import point_segment_projection


TOPOLOGY_BLOCK_FOOTPRINT_MAX_CONTACTS_PER_INSTANCE = 32
TOPOLOGY_BLOCK_FOOTPRINT_MAX_SEGMENT_PAIRS_PER_CONTAINER = 1_000_000
TOPOLOGY_BLOCK_FOOTPRINT_MAX_INDEX_CELLS_PER_INSTANCE = 4096


def block_footprint_contacts(
    container_blocks: list[dict[str, Any]],
    definition_footprints: dict[str, dict[str, Any]],
    records: list[dict[str, Any]],
    segment_grid: dict[tuple[int, int], list[int]],
    segment_values: list[tuple[int, tuple[float, float], tuple[float, float], float]],
    segment_cell_size: float,
    tolerance: float,
    component_root_for_entity: Callable[[int], int],
) -> tuple[dict[int, list[dict[str, Any]]], dict[str, Any]]:
    prepared_footprints = []
    instances_missing_definition = 0
    instances_degenerate = 0
    for block in container_blocks:
        definition = definition_footprints.get(str(block["blockName"]).casefold())
        if definition is None:
            instances_missing_definition += 1
            continue
        footprint = transformed_definition_footprint(
            definition["bounds"],
            definition["basePoint"],
            block["anchor"],
            block["scale"],
            block["rotationDegrees"],
            max(tolerance * 0.1, 1e-9),
        )
        if footprint is None:
            instances_degenerate += 1
            continue
        prepared_footprints.append((block, footprint))

    native_result = native_block_footprint_contacts(
        records,
        segment_values,
        prepared_footprints,
        tolerance,
        segment_cell_size,
        TOPOLOGY_BLOCK_FOOTPRINT_MAX_SEGMENT_PAIRS_PER_CONTAINER,
        TOPOLOGY_BLOCK_FOOTPRINT_MAX_CONTACTS_PER_INSTANCE,
        TOPOLOGY_BLOCK_FOOTPRINT_MAX_INDEX_CELLS_PER_INSTANCE,
        component_root_for_entity,
    )
    if native_result is not None:
        contacts, native_metrics = native_result
        return _project_native_contacts(
            contacts,
            native_metrics,
            prepared_footprints,
            records,
            instances_missing_definition,
            instances_degenerate,
        )

    contacts_by_component: dict[int, list[dict[str, Any]]] = {}
    connected_block_entity_ids: set[str] = set()
    contact_candidate_count = 0
    same_layer_contact_candidate_count = 0
    cross_layer_contact_candidate_count = 0
    instances_evaluated = 0
    instances_truncated = 0
    full_scan_instances = 0
    segment_pairs_evaluated = 0
    pair_budget_exhausted = False

    for block, footprint in prepared_footprints:
        instances_evaluated += 1
        footprint_min_x, footprint_min_y, footprint_max_x, footprint_max_y = footprint_bounds(footprint)
        min_cell_x = math.floor((footprint_min_x - tolerance) / segment_cell_size)
        max_cell_x = math.floor((footprint_max_x + tolerance) / segment_cell_size)
        min_cell_y = math.floor((footprint_min_y - tolerance) / segment_cell_size)
        max_cell_y = math.floor((footprint_max_y + tolerance) / segment_cell_size)
        index_cell_count = (max_cell_x - min_cell_x + 1) * (max_cell_y - min_cell_y + 1)
        if index_cell_count <= TOPOLOGY_BLOCK_FOOTPRINT_MAX_INDEX_CELLS_PER_INSTANCE:
            candidate_segment_indexes: set[int] = set()
            for cell_x in range(min_cell_x, max_cell_x + 1):
                for cell_y in range(min_cell_y, max_cell_y + 1):
                    candidate_segment_indexes.update(segment_grid.get((cell_x, cell_y), []))
        else:
            full_scan_instances += 1
            candidate_segment_indexes = set(range(len(segment_values)))

        candidate_distances: dict[int, float] = {}
        for segment_index in sorted(candidate_segment_indexes):
            target_entity, start, end, _segment_length = segment_values[segment_index]
            if not _segment_bbox_overlaps(
                start,
                end,
                (footprint_min_x, footprint_min_y, footprint_max_x, footprint_max_y),
                tolerance,
            ):
                continue
            if segment_pairs_evaluated >= TOPOLOGY_BLOCK_FOOTPRINT_MAX_SEGMENT_PAIRS_PER_CONTAINER:
                pair_budget_exhausted = True
                break
            segment_pairs_evaluated += 1
            if not segment_contacts_footprint(start, end, footprint, tolerance):
                continue
            target_distance = _point_to_segment_distance(block["anchor"], start, end)
            candidate_distances[target_entity] = min(
                target_distance,
                candidate_distances.get(target_entity, math.inf),
            )

        ranked_targets = sorted(
            candidate_distances.items(),
            key=lambda item: (item[1], str(records[item[0]]["row"].get("entityId") or "")),
        )
        if len(ranked_targets) > TOPOLOGY_BLOCK_FOOTPRINT_MAX_CONTACTS_PER_INSTANCE:
            instances_truncated += 1
        block_row = block["row"]
        block_entity_id = str(block_row.get("entityId") or "")
        block_layer = str(block_row.get("layer") or "0")
        for target_entity, distance in ranked_targets[:TOPOLOGY_BLOCK_FOOTPRINT_MAX_CONTACTS_PER_INSTANCE]:
            target_row = records[target_entity]["row"]
            target_layer = str(target_row.get("layer") or "0")
            same_layer = block_layer == target_layer
            component_root = component_root_for_entity(target_entity)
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
            contact_candidate_count += 1
            same_layer_contact_candidate_count += int(same_layer)
            cross_layer_contact_candidate_count += int(not same_layer)
        if pair_budget_exhausted:
            break

    return contacts_by_component, {
        "connectedBlockEntityIds": connected_block_entity_ids,
        "contactCandidateCount": contact_candidate_count,
        "sameLayerContactCandidateCount": same_layer_contact_candidate_count,
        "crossLayerContactCandidateCount": cross_layer_contact_candidate_count,
        "instancesEvaluated": instances_evaluated,
        "instancesMissingDefinition": instances_missing_definition,
        "instancesDegenerate": instances_degenerate,
        "instancesTruncated": instances_truncated,
        "fullScanInstances": full_scan_instances,
        "segmentPairsEvaluated": segment_pairs_evaluated,
        "pairBudgetExhausted": pair_budget_exhausted,
    }


def _project_native_contacts(
    contacts: list[dict[str, Any]],
    native_metrics: dict[str, int | bool],
    footprints: list[tuple[dict[str, Any], tuple[tuple[float, float], ...]]],
    records: list[dict[str, Any]],
    instances_missing_definition: int,
    instances_degenerate: int,
) -> tuple[dict[int, list[dict[str, Any]]], dict[str, Any]]:
    contacts_by_component: dict[int, list[dict[str, Any]]] = {}
    connected_block_entity_ids: set[str] = set()
    for contact in contacts:
        block = footprints[contact["footprintIndex"]][0]
        block_row = block["row"]
        target_row = records[contact["targetEntity"]]["row"]
        block_entity_id = str(block_row.get("entityId") or "")
        connected_block_entity_ids.add(block_entity_id)
        contacts_by_component.setdefault(contact["component"], []).append({
            "blockEntityId": block_entity_id,
            "blockName": block["blockName"],
            "blockLayer": str(block_row.get("layer") or "0"),
            "targetEntityId": str(target_row.get("entityId") or ""),
            "targetLayer": str(target_row.get("layer") or "0"),
            "distance": contact["distance"],
            "sameLayer": contact["sameLayer"],
        })
    return contacts_by_component, {
        "connectedBlockEntityIds": connected_block_entity_ids,
        **native_metrics,
        "instancesEvaluated": len(footprints),
        "instancesMissingDefinition": instances_missing_definition,
        "instancesDegenerate": instances_degenerate,
    }


def _segment_bbox_overlaps(
    start: tuple[float, float],
    end: tuple[float, float],
    bounds: tuple[float, float, float, float],
    tolerance: float,
) -> bool:
    min_x, min_y, max_x, max_y = bounds
    return not (
        max(start[0], end[0]) < min_x - tolerance
        or min(start[0], end[0]) > max_x + tolerance
        or max(start[1], end[1]) < min_y - tolerance
        or min(start[1], end[1]) > max_y + tolerance
    )


def _point_to_segment_distance(
    point: tuple[float, float],
    start: tuple[float, float],
    end: tuple[float, float],
) -> float:
    projection = point_segment_projection(point[0], point[1], start[0], start[1], end[0], end[1])
    if projection is None:
        return math.dist(point, start)
    return projection[0]
