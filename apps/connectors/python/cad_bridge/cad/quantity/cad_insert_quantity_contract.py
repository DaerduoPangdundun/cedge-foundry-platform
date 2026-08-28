from __future__ import annotations

from dataclasses import dataclass
from typing import Any, TypeAlias


LinearTransform: TypeAlias = tuple[float, float, float, float]


INSERT_EXPANSION_MAX_DEFINITION_ENTITIES_PER_INSTANCE = 65_536
INSERT_EXPANSION_MAX_PRIMITIVES = 250_000
INSERT_EXPANSION_MAX_SOURCE_PRIMITIVES = 1_000_000
INSERT_EXPANSION_MAX_REFERENCES = 250_000
INSERT_EXPANSION_MAX_NESTING_DEPTH = 32


@dataclass(frozen=True)
class InsertQuantityContext:
    drawing_id: str
    source_sha256: str
    instance_entity_id: str
    container_type: str
    container_name: str
    insert_layer: str
    definition_name: str
    definition_path: tuple[str, ...]
    entity_path: tuple[str, ...]
    linear_transform: LinearTransform
    multiplicity: int
    scale_to_meters: float | None
    unit_source: str
    unit_code: int
    nonuniform: bool
    nesting_depth: int


@dataclass(frozen=True)
class InsertMemberQuantityResult:
    rows: list[dict[str, Any]]
    length_count: int
    area_count: int
    anisotropic_length_count: int
    unsupported_anisotropic_length_count: int
    primitive_budget_exhausted: bool


@dataclass(frozen=True)
class InsertExpansionResult:
    rows: list[dict[str, Any]]
    matched_insert_count: int
    unmatched_insert_count: int
    expanded_definition_entity_count: int
    expanded_primitive_count: int
    expanded_source_primitive_count: int
    expanded_length_count: int
    expanded_area_count: int
    nonuniform_insert_count: int
    anisotropic_length_count: int
    unsupported_anisotropic_length_count: int
    array_insert_count: int
    array_item_multiplicity: int
    nested_insert_reference_count: int
    nested_insert_expanded_reference_count: int
    nested_insert_unmatched_reference_count: int
    nested_insert_cycle_count: int
    nested_insert_depth_truncated_count: int
    maximum_nested_insert_depth_reached: int
    nested_quantity_source_primitive_count: int
    nested_quantity_rollup_row_count: int
    truncated_definition_instances: int
    insert_reference_budget_exhausted: bool
    source_primitive_budget_exhausted: bool
    primitive_budget_exhausted: bool
