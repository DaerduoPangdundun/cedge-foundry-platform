from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any

from cad.topology.cad_topology_paths import point_to_segment_projection, topology_segment_spatial_index


@dataclass(frozen=True)
class EndpointTopology:
    endpoint_values: list[tuple[int, float, float]]
    endpoint_grid: dict[tuple[int, int], list[int]]
    segment_grid: dict[tuple[int, int], list[int]]
    segment_values: list[tuple[int, tuple[float, float], tuple[float, float], float]]
    segment_cell_size: float
    component_roots: list[int]
    components: dict[int, list[int]]
    nodes_by_component: dict[int, list[dict[str, Any]]]
    excluded_cross_layer_contact_count: int

    def component_root(self, entity_index: int) -> int:
        return self.component_roots[entity_index]


def endpoint_topology(
    records: list[dict[str, Any]],
    tolerance: float,
) -> EndpointTopology:
    """Cluster coincident endpoints and same-layer endpoint/segment contacts."""
    endpoint_values = [
        (entity_index, point_value[0], point_value[1])
        for entity_index, record in enumerate(records)
        for point_value in record["endpoints"]
    ]
    endpoint_parent = list(range(len(endpoint_values)))
    entity_parent = list(range(len(records)))

    def find(parent: list[int], index: int) -> int:
        while parent[index] != index:
            parent[index] = parent[parent[index]]
            index = parent[index]
        return index

    def union(parent: list[int], left: int, right: int) -> None:
        left_root, right_root = find(parent, left), find(parent, right)
        if left_root != right_root:
            if left_root > right_root:
                left_root, right_root = right_root, left_root
            parent[right_root] = left_root

    endpoint_grid: dict[tuple[int, int], list[int]] = {}
    for endpoint_index, (_entity_index, x, y) in enumerate(endpoint_values):
        cell_x, cell_y = math.floor(x / tolerance), math.floor(y / tolerance)
        for delta_x in (-1, 0, 1):
            for delta_y in (-1, 0, 1):
                for other_index in endpoint_grid.get((cell_x + delta_x, cell_y + delta_y), []):
                    _other_entity, other_x, other_y = endpoint_values[other_index]
                    if math.hypot(x - other_x, y - other_y) <= tolerance:
                        union(endpoint_parent, endpoint_index, other_index)
        endpoint_grid.setdefault((cell_x, cell_y), []).append(endpoint_index)

    clustered_endpoints: dict[int, list[int]] = {}
    for endpoint_index in range(len(endpoint_values)):
        clustered_endpoints.setdefault(find(endpoint_parent, endpoint_index), []).append(endpoint_index)

    segment_grid, segment_values, segment_cell_size = topology_segment_spatial_index(records, tolerance)
    excluded_cross_layer_contacts: set[tuple[int, int]] = set()
    nodes: list[dict[str, Any]] = []
    for member_indexes in clustered_endpoints.values():
        incident_entity_set = {endpoint_values[index][0] for index in member_indexes}
        endpoint_to_segment_contacts: set[tuple[int, int]] = set()
        endpoint_to_segment_targets: set[int] = set()
        for endpoint_index in member_indexes:
            source_entity, x, y = endpoint_values[endpoint_index]
            cell = (math.floor(x / segment_cell_size), math.floor(y / segment_cell_size))
            for segment_index in set(segment_grid.get(cell, [])):
                target_entity, start, end, segment_length = segment_values[segment_index]
                if target_entity == source_entity:
                    continue
                projection = point_to_segment_projection((x, y), start, end)
                if projection is None:
                    continue
                distance, parameter = projection
                endpoint_margin = min(0.25, tolerance / segment_length)
                if distance <= tolerance and endpoint_margin < parameter < 1.0 - endpoint_margin:
                    source_layer = str(records[source_entity]["row"].get("layer") or "0")
                    target_layer = str(records[target_entity]["row"].get("layer") or "0")
                    if source_layer != target_layer:
                        excluded_cross_layer_contacts.add(tuple(sorted((source_entity, target_entity))))
                        continue
                    incident_entity_set.add(target_entity)
                    endpoint_to_segment_contacts.add(tuple(sorted((source_entity, target_entity))))
                    endpoint_to_segment_targets.add(target_entity)
        incident_entities = sorted(incident_entity_set)
        if incident_entities:
            first_entity = incident_entities[0]
            for entity_index in incident_entities[1:]:
                union(entity_parent, first_entity, entity_index)
        layers: dict[str, int] = {}
        for entity_index in incident_entities:
            layer = str(records[entity_index]["row"].get("layer") or "0")
            layers[layer] = layers.get(layer, 0) + 1
        incident_count = len(incident_entities)
        total_pairs = incident_count * (incident_count - 1) // 2
        same_layer_pairs = sum(count * (count - 1) // 2 for count in layers.values())
        nodes.append({
            "incidentEntities": incident_entities,
            "degree": incident_count + len(endpoint_to_segment_targets),
            "endpointToSegmentContacts": len(endpoint_to_segment_contacts),
            "sameLayerConnections": same_layer_pairs,
            "crossLayerConnections": total_pairs - same_layer_pairs,
        })

    component_roots = [find(entity_parent, index) for index in range(len(records))]
    components: dict[int, list[int]] = {}
    for entity_index, component_root in enumerate(component_roots):
        components.setdefault(component_root, []).append(entity_index)
    nodes_by_component: dict[int, list[dict[str, Any]]] = {}
    for node in nodes:
        incident_entities = node["incidentEntities"]
        if incident_entities:
            nodes_by_component.setdefault(component_roots[incident_entities[0]], []).append(node)

    return EndpointTopology(
        endpoint_values=endpoint_values,
        endpoint_grid=endpoint_grid,
        segment_grid=segment_grid,
        segment_values=segment_values,
        segment_cell_size=segment_cell_size,
        component_roots=component_roots,
        components=components,
        nodes_by_component=nodes_by_component,
        excluded_cross_layer_contact_count=len(excluded_cross_layer_contacts),
    )
