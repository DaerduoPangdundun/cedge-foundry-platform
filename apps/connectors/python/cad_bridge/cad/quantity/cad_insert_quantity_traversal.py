from __future__ import annotations

from typing import Any

import cad.quantity.cad_insert_quantity_contract as contract
from cad.quantity.cad_insert_quantity_contract import InsertQuantityContext
from cad.quantity.cad_insert_quantity_count_rows import expanded_insert_count_row
from cad.quantity.cad_insert_quantity_context import nested_insert_context, root_insert_context
from cad.quantity.cad_insert_quantity_metrics import InsertExpansionAccumulator
from cad.quantity.cad_insert_quantity_rows import expanded_member_quantity_rows
from cad.quantity.cad_nested_quantity_rollups import NestedQuantityRollupAccumulator
from cad.quantity.cad_quantity_transforms import array_multiplicity


class InsertQuantityTraversal:
    """Expand placed and nested block definitions under explicit global budgets."""

    def __init__(
        self,
        *,
        drawing_id: str,
        source_sha256: str,
        definitions: dict[str, list[dict[str, Any]]],
        resolution: dict[str, Any],
        unit_code: int,
    ) -> None:
        self.drawing_id = drawing_id
        self.source_sha256 = source_sha256
        self.definitions = definitions
        self.resolution = resolution
        self.unit_code = unit_code
        self.metrics = InsertExpansionAccumulator()
        self.nested_rollups = NestedQuantityRollupAccumulator()

    def result(self):
        rollup_rows = self.nested_rollups.rows(self.source_sha256, self.drawing_id)
        self.metrics.rows.extend(rollup_rows)
        return self.metrics.result(
            nested_source_primitive_count=self.nested_rollups.source_primitive_count,
            nested_rollup_row_count=len(rollup_rows),
        )

    def expand_root(self, insert: dict[str, Any]) -> None:
        context, geometry = root_insert_context(
            drawing_id=self.drawing_id,
            source_sha256=self.source_sha256,
            insert=insert,
            resolution=self.resolution,
            unit_code=self.unit_code,
        )
        definition_name = context.definition_name
        if definition_name not in self.definitions:
            self.metrics.unmatched_insert_count += 1
            return
        self.metrics.matched_insert_count += 1
        self._record_insert_metrics(context, geometry)
        self._walk_definition(context, (definition_name,))

    def _walk_definition(
        self,
        context: InsertQuantityContext,
        active_definitions: tuple[str, ...],
    ) -> None:
        members = self.definitions[context.definition_name]
        if len(members) > contract.INSERT_EXPANSION_MAX_DEFINITION_ENTITIES_PER_INSTANCE:
            self.metrics.truncated_definition_instances += 1
            return
        for member in members:
            if self._budgets_exhausted():
                return
            if member.get("entityType") == "INSERT":
                self._visit_nested_insert(context, active_definitions, member)
                continue
            source_remaining = (
                contract.INSERT_EXPANSION_MAX_SOURCE_PRIMITIVES
                - self.metrics.expanded_source_primitive_count
            )
            output_remaining = (
                contract.INSERT_EXPANSION_MAX_PRIMITIVES
                - len(self.metrics.rows)
                - self.nested_rollups.row_count
            )
            member_budget = (
                source_remaining
                if context.nesting_depth > 0
                else min(source_remaining, output_remaining)
            )
            result = expanded_member_quantity_rows(context, member, member_budget)
            if context.nesting_depth > 0:
                self.nested_rollups.absorb(result.rows)
                self.metrics.absorb_member(result, include_rows=False)
            else:
                self.metrics.absorb_member(result)
            if result.primitive_budget_exhausted:
                if source_remaining <= output_remaining or context.nesting_depth > 0:
                    self.metrics.source_primitive_budget_exhausted = True
                if context.nesting_depth == 0 and output_remaining <= source_remaining:
                    self.metrics.primitive_budget_exhausted = True
                return
            if self.metrics.expanded_source_primitive_count >= contract.INSERT_EXPANSION_MAX_SOURCE_PRIMITIVES:
                self.metrics.source_primitive_budget_exhausted = True
                return

    def _visit_nested_insert(
        self,
        parent: InsertQuantityContext,
        active_definitions: tuple[str, ...],
        member: dict[str, Any],
    ) -> None:
        if self.metrics.nested_insert_reference_count >= contract.INSERT_EXPANSION_MAX_REFERENCES:
            self.metrics.insert_reference_budget_exhausted = True
            return
        self.metrics.nested_insert_reference_count += 1
        child, geometry = nested_insert_context(parent, member)
        child_name = child.definition_name
        child_layer = child.insert_layer
        self.metrics.absorb_count_row(expanded_insert_count_row(
            parent,
            member,
            child_name,
            child_layer,
            child.multiplicity,
            child.linear_transform,
        ))
        child_depth = child.nesting_depth
        self.metrics.maximum_nested_insert_depth_reached = max(
            self.metrics.maximum_nested_insert_depth_reached,
            child_depth,
        )
        if child_depth > contract.INSERT_EXPANSION_MAX_NESTING_DEPTH:
            self.metrics.nested_insert_depth_truncated_count += 1
            return
        if child_name not in self.definitions:
            self.metrics.nested_insert_unmatched_reference_count += 1
            return
        if child_name in active_definitions:
            self.metrics.nested_insert_cycle_count += 1
            return
        self.metrics.nested_insert_expanded_reference_count += 1
        self._record_insert_metrics(child, geometry)
        self._walk_definition(child, (*active_definitions, child_name))

    def _record_insert_metrics(
        self,
        context: InsertQuantityContext,
        geometry: dict[str, Any],
    ) -> None:
        self.metrics.nonuniform_insert_count += int(context.nonuniform)
        local_multiplicity = array_multiplicity(geometry)
        if local_multiplicity > 1:
            self.metrics.array_insert_count += 1
            self.metrics.array_item_multiplicity += context.multiplicity

    def _budgets_exhausted(self) -> bool:
        output_rows = len(self.metrics.rows) + self.nested_rollups.row_count
        if output_rows >= contract.INSERT_EXPANSION_MAX_PRIMITIVES:
            self.metrics.primitive_budget_exhausted = True
            return True
        if self.metrics.expanded_source_primitive_count >= contract.INSERT_EXPANSION_MAX_SOURCE_PRIMITIVES:
            self.metrics.source_primitive_budget_exhausted = True
            return True
        return (
            self.metrics.insert_reference_budget_exhausted
            or self.metrics.source_primitive_budget_exhausted
        )
