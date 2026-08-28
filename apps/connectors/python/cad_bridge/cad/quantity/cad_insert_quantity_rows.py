from __future__ import annotations

from typing import Any

from cad.core.cad_common import finite_number
from cad.quantity.cad_insert_quantity_contract import InsertMemberQuantityResult, InsertQuantityContext
from cad.quantity.cad_insert_quantity_evidence import expanded_entity_id, insert_member_evidence
from cad.quantity.cad_quantity_contract import QUANTITY_PRIMITIVE_METHOD_VERSION, quantity_row
from cad.quantity.cad_quantity_affine import transform_determinant
from cad.quantity.cad_quantity_transforms import transformed_entity_length


def expanded_member_quantity_rows(
    context: InsertQuantityContext,
    member: dict[str, Any],
    primitive_budget_remaining: int,
) -> InsertMemberQuantityResult:
    member_length = finite_number(member.get("length"))
    member_area = finite_number(member.get("area"))
    if (
        (member_length is None or member_length <= 0.0)
        and (member_area is None or member_area <= 0.0)
    ):
        return InsertMemberQuantityResult([], 0, 0, 0, 0, False)

    member_entity_id = str(member.get("entityId") or "")
    entity_id = expanded_entity_id(context, member_entity_id)
    member_layer = str(member.get("layer") or "0")
    resolved_layer = context.insert_layer if member_layer == "0" else member_layer
    common_evidence = {
        **insert_member_evidence(context, member_entity_id, resolved_layer),
        "definitionEntityLayer": member_layer,
    }
    rows: list[dict[str, Any]] = []
    length_count = 0
    area_count = 0
    anisotropic_length_count = 0
    unsupported_anisotropic_length_count = 0
    primitive_budget_exhausted = False

    if member_length is not None and member_length > 0.0:
        transformed_length, length_method = transformed_entity_length(
            member,
            context.linear_transform,
        )
        if transformed_length is None:
            unsupported_anisotropic_length_count += int(context.nonuniform)
        else:
            anisotropic_length_count += int(context.nonuniform)
            source_value = transformed_length * context.multiplicity
            normalized_value = (
                source_value * context.scale_to_meters
                if context.scale_to_meters is not None
                else None
            )
            rows.append(quantity_row(
                drawing_id=context.drawing_id,
                source_sha256=context.source_sha256,
                entity_id=entity_id,
                source_instance_entity_id=context.instance_entity_id,
                handle=member.get("handle"),
                container_type=context.container_type,
                container_name=context.container_name,
                layer=resolved_layer,
                entity_type=str(member.get("entityType") or "UNKNOWN"),
                definition_name=context.definition_name,
                quantity_scope="inserted_block_definition_geometry",
                quantity_kind="length",
                source_value=source_value,
                normalized_value=normalized_value,
                normalized_unit="m",
                unit_code=context.unit_code,
                calculation="insert_definition_length",
                geometry_source="inserted_block_definition_geometry",
                evidence={**common_evidence, "lengthTransformMethod": length_method},
            ))
            length_count = 1

    if member_area is not None and member_area > 0.0:
        if len(rows) >= primitive_budget_remaining:
            primitive_budget_exhausted = True
        else:
            source_value = (
                member_area
                * abs(transform_determinant(context.linear_transform))
                * context.multiplicity
            )
            normalized_value = (
                source_value * context.scale_to_meters * context.scale_to_meters
                if context.scale_to_meters is not None
                else None
            )
            rows.append(quantity_row(
                drawing_id=context.drawing_id,
                source_sha256=context.source_sha256,
                entity_id=entity_id,
                source_instance_entity_id=context.instance_entity_id,
                handle=member.get("handle"),
                container_type=context.container_type,
                container_name=context.container_name,
                layer=resolved_layer,
                entity_type=str(member.get("entityType") or "UNKNOWN"),
                definition_name=context.definition_name,
                quantity_scope="inserted_block_definition_geometry",
                quantity_kind="area",
                source_value=source_value,
                normalized_value=normalized_value,
                normalized_unit="m2",
                unit_code=context.unit_code,
                calculation="insert_definition_area",
                geometry_source="inserted_block_definition_geometry",
                evidence={
                    **common_evidence,
                    "areaTransformMethod": "absolute_xy_determinant",
                },
            ))
            area_count = 1

    return InsertMemberQuantityResult(
        rows=rows,
        length_count=length_count,
        area_count=area_count,
        anisotropic_length_count=anisotropic_length_count,
        unsupported_anisotropic_length_count=unsupported_anisotropic_length_count,
        primitive_budget_exhausted=primitive_budget_exhausted,
    )
