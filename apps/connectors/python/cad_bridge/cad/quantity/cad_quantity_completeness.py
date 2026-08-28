from __future__ import annotations

from cad.quantity.cad_insert_quantity_contract import InsertExpansionResult


QUANTITY_COMPLETENESS_METHOD_VERSION = "quantity-expansion-completeness-v1"


def quantity_incomplete_reasons(expansion: InsertExpansionResult) -> list[str]:
    reasons: list[str] = []
    counted_conditions = (
        (expansion.unmatched_insert_count, "root_definition_unmatched"),
        (expansion.nested_insert_unmatched_reference_count, "nested_definition_unmatched"),
        (expansion.nested_insert_cycle_count, "nested_insert_cycle_detected"),
        (expansion.nested_insert_depth_truncated_count, "nested_insert_depth_truncated"),
        (expansion.truncated_definition_instances, "definition_instance_truncated"),
        (
            expansion.unsupported_anisotropic_length_count,
            "anisotropic_length_geometry_unsupported",
        ),
    )
    reasons.extend(reason for count, reason in counted_conditions if count > 0)
    boolean_conditions = (
        (expansion.insert_reference_budget_exhausted, "insert_reference_budget_exhausted"),
        (expansion.source_primitive_budget_exhausted, "source_primitive_budget_exhausted"),
        (expansion.primitive_budget_exhausted, "output_primitive_budget_exhausted"),
    )
    reasons.extend(reason for exhausted, reason in boolean_conditions if exhausted)
    return reasons
