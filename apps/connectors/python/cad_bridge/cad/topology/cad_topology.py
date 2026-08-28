from __future__ import annotations

from collections import Counter
from typing import Any, Iterable

from cad.topology.cad_block_footprint_topology import block_footprint_contacts
from cad.topology.cad_block_footprints import path_definition_bounds
from cad.topology.cad_block_anchor_topology import block_anchor_contacts, block_anchor_record
from cad.topology.cad_curve_topology import curve_intersection_candidates
from cad.topology.cad_endpoint_topology import endpoint_topology
from cad.topology.cad_segment_topology import segment_intersection_candidates
from cad.topology.cad_topology_contract import TOPOLOGY_EVIDENCE_METHOD_VERSION
from cad.topology.cad_topology_coverage import topology_coverage
from cad.topology.cad_topology_metrics import TopologyMetrics
from cad.topology.cad_topology_paths import (
    point_to_segment_projection,
    topology_connection_tolerance,
    topology_path_record,
    topology_point,
)
from cad.topology.cad_topology_components import topology_component_row


def topology_component_rows(
    entity_rows: Iterable[dict[str, Any]],
    block_definition_base_points: dict[str, tuple[float, float]] | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    records_by_container: dict[str, list[dict[str, Any]]] = {}
    definition_records_by_name: dict[str, list[dict[str, Any]]] = {}
    block_anchors_by_container: dict[str, list[dict[str, Any]]] = {}
    unsupported_entity_types: Counter[str] = Counter()
    for row in entity_rows:
        entity_type = str(row.get("entityType") or "")
        if entity_type == "INSERT":
            block = block_anchor_record(row)
            if block is not None:
                block_anchors_by_container.setdefault(
                    str(row.get("containerName") or ""),
                    [],
                ).append(block)
            continue
        record = topology_path_record(row)
        if record is None:
            unsupported_entity_types[entity_type or "UNKNOWN"] += 1
            continue
        container_name = str(row.get("containerName") or "")
        records_by_container.setdefault(container_name, []).append(record)
        if str(row.get("containerType") or "").casefold() == "block":
            definition_records_by_name.setdefault(container_name.casefold(), []).append(record)

    normalized_base_points = {
        name.casefold(): value
        for name, value in (block_definition_base_points or {}).items()
    }
    definition_footprints = {
        name: {
            "bounds": bounds,
            "basePoint": normalized_base_points[name],
            "supportedPathEntityCount": len(records),
        }
        for name, records in definition_records_by_name.items()
        if name in normalized_base_points and (bounds := path_definition_bounds(records)) is not None
    }

    component_rows: list[dict[str, Any]] = []
    metrics = TopologyMetrics(
        containers_analyzed=len(records_by_container),
        unsupported_entity_types=unsupported_entity_types,
    )

    for container_name, records in sorted(records_by_container.items()):
        tolerance = topology_connection_tolerance(records)
        endpoint_analysis = endpoint_topology(records, tolerance)
        metrics.absorb_endpoint(endpoint_analysis, tolerance)
        segment_grid = endpoint_analysis.segment_grid
        segment_values = endpoint_analysis.segment_values
        segment_cell_size = endpoint_analysis.segment_cell_size

        container_blocks = block_anchors_by_container.get(container_name, [])
        block_contacts_by_component, block_anchor_metrics = block_anchor_contacts(
            container_blocks,
            records,
            endpoint_analysis,
            tolerance,
        )
        metrics.absorb_anchor(block_anchor_metrics)

        block_footprint_contacts_by_component, footprint_metrics = block_footprint_contacts(
            container_blocks,
            definition_footprints,
            records,
            segment_grid,
            segment_values,
            segment_cell_size,
            tolerance,
            endpoint_analysis.component_root,
        )
        metrics.absorb_footprint(footprint_metrics)

        (
            intersection_candidates_by_component,
            overlap_candidates_by_component,
            segment_metrics,
        ) = segment_intersection_candidates(
            records,
            segment_grid,
            segment_values,
            tolerance,
            endpoint_analysis.component_root,
        )
        metrics.absorb_segment(segment_metrics)

        curve_candidates_by_component, curve_metrics = curve_intersection_candidates(
            records,
            segment_grid,
            segment_values,
            segment_cell_size,
            tolerance,
            endpoint_analysis.component_root,
        )
        metrics.absorb_curve(curve_metrics)

        for component_root, entity_indexes in endpoint_analysis.components.items():
            component_nodes = endpoint_analysis.nodes_by_component.get(component_root, [])
            component_block_contacts = block_contacts_by_component.get(component_root, [])
            component_footprint_contacts = block_footprint_contacts_by_component.get(component_root, [])
            component_intersection_candidates = intersection_candidates_by_component.get(component_root, [])
            component_curve_candidates = curve_candidates_by_component.get(component_root, [])
            component_overlap_candidates = overlap_candidates_by_component.get(component_root, [])
            component_row = topology_component_row(
                container_name=container_name,
                entity_indexes=entity_indexes,
                records=records,
                nodes=component_nodes,
                block_contacts=component_block_contacts,
                footprint_contacts=component_footprint_contacts,
                intersection_candidates=component_intersection_candidates,
                curve_candidates=component_curve_candidates,
                overlap_candidates=component_overlap_candidates,
                tolerance=tolerance,
            )
            component_rows.append(component_row)
            metrics.absorb_component(component_row)

    component_rows.sort(key=lambda row: (-row["entityCount"], -row["totalLength"], row["containerName"], row["entityIds"][0]))
    for rank, row in enumerate(component_rows, start=1):
        row["componentRank"] = rank

    return component_rows, {
        "coverage": topology_coverage(metrics.coverage_metrics()),
        **metrics.totals(),
    }
