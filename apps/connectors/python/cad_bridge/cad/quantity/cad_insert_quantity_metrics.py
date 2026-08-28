from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from cad.quantity.cad_insert_quantity_contract import InsertExpansionResult, InsertMemberQuantityResult


@dataclass
class InsertExpansionAccumulator:
    rows: list[dict[str, Any]] = field(default_factory=list)
    matched_insert_count: int = 0
    unmatched_insert_count: int = 0
    expanded_definition_entity_count: int = 0
    expanded_length_count: int = 0
    expanded_area_count: int = 0
    expanded_source_primitive_count: int = 0
    nonuniform_insert_count: int = 0
    anisotropic_length_count: int = 0
    unsupported_anisotropic_length_count: int = 0
    array_insert_count: int = 0
    array_item_multiplicity: int = 0
    nested_insert_reference_count: int = 0
    nested_insert_expanded_reference_count: int = 0
    nested_insert_unmatched_reference_count: int = 0
    nested_insert_cycle_count: int = 0
    nested_insert_depth_truncated_count: int = 0
    maximum_nested_insert_depth_reached: int = 0
    truncated_definition_instances: int = 0
    insert_reference_budget_exhausted: bool = False
    source_primitive_budget_exhausted: bool = False
    primitive_budget_exhausted: bool = False

    def absorb_member(
        self,
        result: InsertMemberQuantityResult,
        *,
        include_rows: bool = True,
    ) -> None:
        if include_rows:
            self.rows.extend(result.rows)
        self.expanded_definition_entity_count += int(bool(result.rows))
        self.expanded_source_primitive_count += len(result.rows)
        self.expanded_length_count += result.length_count
        self.expanded_area_count += result.area_count
        self.anisotropic_length_count += result.anisotropic_length_count
        self.unsupported_anisotropic_length_count += result.unsupported_anisotropic_length_count

    def absorb_count_row(self, row: dict[str, Any]) -> None:
        self.rows.append(row)
        self.expanded_definition_entity_count += 1
        self.expanded_source_primitive_count += 1

    def result(
        self,
        *,
        nested_source_primitive_count: int = 0,
        nested_rollup_row_count: int = 0,
    ) -> InsertExpansionResult:
        return InsertExpansionResult(
            rows=self.rows,
            matched_insert_count=self.matched_insert_count,
            unmatched_insert_count=self.unmatched_insert_count,
            expanded_definition_entity_count=self.expanded_definition_entity_count,
            expanded_primitive_count=len(self.rows),
            expanded_source_primitive_count=self.expanded_source_primitive_count,
            expanded_length_count=self.expanded_length_count,
            expanded_area_count=self.expanded_area_count,
            nonuniform_insert_count=self.nonuniform_insert_count,
            anisotropic_length_count=self.anisotropic_length_count,
            unsupported_anisotropic_length_count=self.unsupported_anisotropic_length_count,
            array_insert_count=self.array_insert_count,
            array_item_multiplicity=self.array_item_multiplicity,
            nested_insert_reference_count=self.nested_insert_reference_count,
            nested_insert_expanded_reference_count=self.nested_insert_expanded_reference_count,
            nested_insert_unmatched_reference_count=self.nested_insert_unmatched_reference_count,
            nested_insert_cycle_count=self.nested_insert_cycle_count,
            nested_insert_depth_truncated_count=self.nested_insert_depth_truncated_count,
            maximum_nested_insert_depth_reached=self.maximum_nested_insert_depth_reached,
            nested_quantity_source_primitive_count=nested_source_primitive_count,
            nested_quantity_rollup_row_count=nested_rollup_row_count,
            truncated_definition_instances=self.truncated_definition_instances,
            insert_reference_budget_exhausted=self.insert_reference_budget_exhausted,
            source_primitive_budget_exhausted=self.source_primitive_budget_exhausted,
            primitive_budget_exhausted=self.primitive_budget_exhausted,
        )
