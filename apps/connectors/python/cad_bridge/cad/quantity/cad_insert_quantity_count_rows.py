from __future__ import annotations

from typing import Any

from cad.quantity.cad_insert_quantity_contract import InsertQuantityContext
from cad.quantity.cad_insert_quantity_evidence import expanded_entity_id, insert_member_evidence
from cad.quantity.cad_quantity_affine import LinearTransform, transform_json
from cad.quantity.cad_quantity_contract import quantity_row


def expanded_insert_count_row(
    context: InsertQuantityContext,
    member: dict[str, Any],
    child_definition_name: str,
    child_layer: str,
    child_multiplicity: int,
    child_transform: LinearTransform,
) -> dict[str, Any]:
    member_entity_id = str(member.get("entityId") or "")
    evidence = {
        **insert_member_evidence(context, member_entity_id, child_layer),
        "childDefinitionName": child_definition_name,
        "childLinearTransform": transform_json(child_transform),
        "nestedInsertDepth": context.nesting_depth + 1,
    }
    return quantity_row(
        drawing_id=context.drawing_id,
        source_sha256=context.source_sha256,
        entity_id=expanded_entity_id(context, member_entity_id),
        source_instance_entity_id=context.instance_entity_id,
        handle=member.get("handle"),
        container_type=context.container_type,
        container_name=context.container_name,
        layer=child_layer,
        entity_type="INSERT",
        definition_name=child_definition_name,
        quantity_scope="nested_insert_instance",
        quantity_kind="count",
        source_value=float(child_multiplicity),
        normalized_value=float(child_multiplicity),
        normalized_unit="count",
        unit_code=context.unit_code,
        calculation="nested_insert_instance_count",
        geometry_source="nested_insert_reference",
        evidence=evidence,
    )
