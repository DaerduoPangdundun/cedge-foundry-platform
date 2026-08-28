from __future__ import annotations

import hashlib
from typing import Any

from cad.core.cad_common import canonical_json
from cad.quantity.cad_insert_quantity_contract import (
    INSERT_EXPANSION_MAX_DEFINITION_ENTITIES_PER_INSTANCE,
    INSERT_EXPANSION_MAX_NESTING_DEPTH,
    INSERT_EXPANSION_MAX_PRIMITIVES,
    INSERT_EXPANSION_MAX_REFERENCES,
    INSERT_EXPANSION_MAX_SOURCE_PRIMITIVES,
    InsertExpansionResult,
)
from cad.quantity.cad_quantity_contract import QUANTITY_PRIMITIVE_METHOD_VERSION, TAKEOFF_SUMMARY_METHOD_VERSION
from cad.quantity.cad_quantity_completeness import (
    QUANTITY_COMPLETENESS_METHOD_VERSION,
    quantity_incomplete_reasons,
)


def quantity_coverage_row(
    *,
    drawing_id: str,
    source_sha256: str,
    placed_entity_count: int,
    direct_primitive_count: int,
    insert_instance_count: int,
    expansion: InsertExpansionResult,
    resolution: dict[str, Any],
) -> dict[str, Any]:
    incomplete_reasons = quantity_incomplete_reasons(expansion)
    coverage = {
        "coverageId": "cad-quantity-coverage:" + hashlib.sha256(
            source_sha256.encode("utf-8")
        ).hexdigest()[:32],
        "drawingId": drawing_id,
        "drawingSourceSha256": source_sha256,
        "scope": "placed_entities_and_recursively_nested_insert_definition_geometry",
        "methodVersion": QUANTITY_PRIMITIVE_METHOD_VERSION,
        "placedEntityCount": placed_entity_count,
        "directQuantityPrimitiveCount": direct_primitive_count,
        "insertInstanceCount": insert_instance_count,
        "matchedDefinitionInstanceCount": expansion.matched_insert_count,
        "unmatchedDefinitionInstanceCount": expansion.unmatched_insert_count,
        "expandedDefinitionEntityCount": expansion.expanded_definition_entity_count,
        "expandedQuantityPrimitiveCount": expansion.expanded_primitive_count,
        "expandedSourceQuantityPrimitiveCount": expansion.expanded_source_primitive_count,
        "expandedLengthPrimitiveCount": expansion.expanded_length_count,
        "expandedAreaPrimitiveCount": expansion.expanded_area_count,
        "nonuniformScaleInstanceCount": expansion.nonuniform_insert_count,
        "anisotropicLengthPrimitiveCount": expansion.anisotropic_length_count,
        "unsupportedAnisotropicLengthEntityCount": expansion.unsupported_anisotropic_length_count,
        "arrayInsertInstanceCount": expansion.array_insert_count,
        "arrayItemMultiplicity": expansion.array_item_multiplicity,
        "nestedInsertReferenceCount": expansion.nested_insert_reference_count,
        "nestedInsertExpandedReferenceCount": expansion.nested_insert_expanded_reference_count,
        "nestedInsertUnmatchedReferenceCount": expansion.nested_insert_unmatched_reference_count,
        "nestedInsertCycleCount": expansion.nested_insert_cycle_count,
        "nestedInsertDepthTruncatedCount": expansion.nested_insert_depth_truncated_count,
        "nestedInsertExpansionApplied": True,
        "maximumNestedInsertDepth": INSERT_EXPANSION_MAX_NESTING_DEPTH,
        "maximumNestedInsertDepthReached": expansion.maximum_nested_insert_depth_reached,
        "nestedQuantitySourcePrimitiveCount": expansion.nested_quantity_source_primitive_count,
        "nestedQuantityRollupRowCount": expansion.nested_quantity_rollup_row_count,
        "definitionLayerZeroInheritanceApplied": True,
        "blockDefinitionTemplatesDirectlyCounted": False,
        "maximumDefinitionEntitiesPerInstance": INSERT_EXPANSION_MAX_DEFINITION_ENTITIES_PER_INSTANCE,
        "definitionInstancesTruncated": expansion.truncated_definition_instances,
        "maximumExpandedPrimitives": INSERT_EXPANSION_MAX_PRIMITIVES,
        "maximumExpandedSourcePrimitives": INSERT_EXPANSION_MAX_SOURCE_PRIMITIVES,
        "maximumExpandedInsertReferences": INSERT_EXPANSION_MAX_REFERENCES,
        "insertReferenceBudgetExhausted": expansion.insert_reference_budget_exhausted,
        "sourcePrimitiveBudgetExhausted": expansion.source_primitive_budget_exhausted,
        "primitiveBudgetExhausted": expansion.primitive_budget_exhausted,
        "quantityExpansionComplete": not incomplete_reasons,
        "quantityExpansionStatus": "complete" if not incomplete_reasons else "partial",
        "quantityIncompleteReasonCount": len(incomplete_reasons),
        "quantityIncompleteReasonsJson": canonical_json(incomplete_reasons),
        "quantityCompletenessMethodVersion": QUANTITY_COMPLETENESS_METHOD_VERSION,
        "professionalClassificationApplied": False,
    }
    coverage["evidenceJson"] = canonical_json({
        **coverage,
        "unitSource": resolution["unitSource"],
        "unitScaleToMeters": resolution["scaleToMeters"],
        "summaryMethodVersion": TAKEOFF_SUMMARY_METHOD_VERSION,
    })
    return coverage
