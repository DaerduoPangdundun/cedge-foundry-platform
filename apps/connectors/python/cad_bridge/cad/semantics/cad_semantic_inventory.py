from __future__ import annotations

from collections import Counter
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from typing import Any

from cad.semantics.cad_annotation_index import normalized_annotation
from cad.core.cad_common import ranked_counts
from cad.semantics.cad_layer_roles import (
    LAYER_ROLE_METHOD_VERSION,
    classify_layer_role,
    summarize_layer_role_entities,
    summarize_layer_roles,
)


LAYER_LIMIT = 50
ANNOTATION_LIMIT = 80
BLOCK_LIMIT = 80
CONTAINER_LIMIT = 40


@dataclass(frozen=True)
class SemanticInventory:
    records_scanned: int
    entity_types: Counter[str]
    structural_record_types: Counter[str]
    layers: Counter[str]
    containers: Counter[str]
    annotations: Counter[str]
    block_names: Counter[str]
    layer_profiles: list[dict[str, Any]]
    annotation_vocabulary: list[dict[str, Any]]
    block_usage: list[dict[str, Any]]
    text_entity_count: int
    insert_entity_count: int

    @property
    def drawable_entity_count(self) -> int:
        return sum(self.entity_types.values())

    @property
    def structural_record_count(self) -> int:
        return sum(self.structural_record_types.values())


def build_semantic_inventory(
    observations: Iterable[Mapping[str, str]],
) -> SemanticInventory:
    records_scanned = 0
    entity_types: Counter[str] = Counter()
    structural_record_types: Counter[str] = Counter()
    layers: Counter[str] = Counter()
    containers: Counter[str] = Counter()
    annotations: Counter[str] = Counter()
    block_names: Counter[str] = Counter()
    layer_entity_types: dict[str, Counter[str]] = {}
    layer_text_counts: Counter[str] = Counter()
    layer_insert_counts: Counter[str] = Counter()
    annotation_layers: dict[str, Counter[str]] = {}
    block_layers: dict[str, Counter[str]] = {}
    text_entity_count = 0
    insert_entity_count = 0

    for observation in observations:
        records_scanned += 1
        entity_type = observation["entityType"] or "UNKNOWN"
        if entity_type in {"BLOCK", "ENDBLK", "SEQEND"}:
            structural_record_types[entity_type] += 1
            continue
        layer = observation["layer"] or "0"
        container_key = f"{observation['containerType']}:{observation['containerName']}"
        entity_types[entity_type] += 1
        layers[layer] += 1
        containers[container_key] += 1
        layer_entity_types.setdefault(layer, Counter())[entity_type] += 1

        if entity_type in {"TEXT", "MTEXT", "ATTRIB", "ATTDEF"}:
            text_entity_count += 1
        annotation = normalized_annotation(observation["annotation"])
        if annotation:
            annotation = annotation[:500]
            annotations[annotation] += 1
            annotation_layers.setdefault(annotation, Counter())[layer] += 1
            layer_text_counts[layer] += 1

        if entity_type == "INSERT":
            insert_entity_count += 1
        block_name = observation["blockName"].strip()
        if block_name:
            block_names[block_name] += 1
            block_layers.setdefault(block_name, Counter())[layer] += 1
            layer_insert_counts[layer] += 1

    ranked_layers = sorted(
        layers.items(),
        key=lambda item: (-item[1], item[0].casefold()),
    )[:LAYER_LIMIT]
    layer_profiles = [
        {
            "layer": layer,
            "role": classify_layer_role(layer),
            "entityCount": count,
            "textEntityCount": layer_text_counts[layer],
            "insertEntityCount": layer_insert_counts[layer],
            "entityTypes": ranked_counts(layer_entity_types[layer], 16, "entityType"),
            "entityTypesTruncated": len(layer_entity_types[layer]) > 16,
        }
        for layer, count in ranked_layers
    ]
    annotation_vocabulary = [
        {
            "text": text,
            "count": count,
            "layers": ranked_counts(annotation_layers[text], 8, "layer"),
            "layersTruncated": len(annotation_layers[text]) > 8,
        }
        for text, count in sorted(
            annotations.items(),
            key=lambda item: (-item[1], item[0].casefold()),
        )[:ANNOTATION_LIMIT]
    ]
    block_usage = [
        {
            "blockName": block_name,
            "count": count,
            "layers": ranked_counts(block_layers[block_name], 8, "layer"),
            "layersTruncated": len(block_layers[block_name]) > 8,
        }
        for block_name, count in sorted(
            block_names.items(),
            key=lambda item: (-item[1], item[0].casefold()),
        )[:BLOCK_LIMIT]
    ]
    return SemanticInventory(
        records_scanned=records_scanned,
        entity_types=entity_types,
        structural_record_types=structural_record_types,
        layers=layers,
        containers=containers,
        annotations=annotations,
        block_names=block_names,
        layer_profiles=layer_profiles,
        annotation_vocabulary=annotation_vocabulary,
        block_usage=block_usage,
        text_entity_count=text_entity_count,
        insert_entity_count=insert_entity_count,
    )


def semantic_inventory_coverage(
    inventory: SemanticInventory,
    relationship_summary: Mapping[str, Any],
    topology_summary: Mapping[str, Any],
) -> dict[str, Any]:
    unknown_layer_count = sum(
        1 for name in inventory.layers if classify_layer_role(name) == "unknown"
    )
    unknown_entity_count = sum(
        count
        for name, count in inventory.layers.items()
        if classify_layer_role(name) == "unknown"
    )
    return {
        "scope": "all_parsed_entities",
        "entitiesComplete": True,
        "recordsScanned": inventory.records_scanned,
        "drawableEntities": inventory.drawable_entity_count,
        "structuralRecordsExcludedFromSemanticCounts": inventory.structural_record_count,
        "entityTypes": {
            "total": len(inventory.entity_types),
            "returned": min(len(inventory.entity_types), 100),
            "truncated": len(inventory.entity_types) > 100,
        },
        "layers": {
            "total": len(inventory.layers),
            "returned": len(inventory.layer_profiles),
            "truncated": len(inventory.layers) > len(inventory.layer_profiles),
        },
        "containers": {
            "total": len(inventory.containers),
            "returned": min(len(inventory.containers), CONTAINER_LIMIT),
            "truncated": len(inventory.containers) > CONTAINER_LIMIT,
        },
        "annotations": {
            "totalUnique": len(inventory.annotations),
            "returned": len(inventory.annotation_vocabulary),
            "truncated": len(inventory.annotations) > len(inventory.annotation_vocabulary),
        },
        "blockNames": {
            "totalUnique": len(inventory.block_names),
            "returned": len(inventory.block_usage),
            "truncated": len(inventory.block_names) > len(inventory.block_usage),
        },
        "spatialRelationships": relationship_summary["coverage"],
        "geometricTopology": topology_summary["coverage"],
        "semantics": "structural_literal_annotation_and_layer_role_evidence",
        "professionalClassificationApplied": True,
        "professionalClassificationScope": "bilingual_layer_name_roles_only",
        "professionalClassificationMethodVersion": LAYER_ROLE_METHOD_VERSION,
        "classifiedLayerCount": len(inventory.layers) - unknown_layer_count,
        "unclassifiedLayerCount": unknown_layer_count,
        "classifiedEntityCount": inventory.drawable_entity_count - unknown_entity_count,
        "unclassifiedEntityCount": unknown_entity_count,
        "layerRoleSummary": summarize_layer_roles(list(inventory.layers)),
        "layerRoleEntitySummary": summarize_layer_role_entities(inventory.layers),
    }
