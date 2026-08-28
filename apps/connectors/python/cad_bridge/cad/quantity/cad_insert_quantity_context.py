from __future__ import annotations

from typing import Any

from cad.core.cad_common import finite_number
from cad.quantity.cad_insert_quantity_contract import InsertQuantityContext
from cad.quantity.cad_quantity_affine import compose_transforms, conformal_scale, scale_rotation_transform
from cad.quantity.cad_quantity_transforms import array_multiplicity, json_geometry, scale_pair


def root_insert_context(
    *,
    drawing_id: str,
    source_sha256: str,
    insert: dict[str, Any],
    resolution: dict[str, Any],
    unit_code: int,
) -> tuple[InsertQuantityContext, dict[str, Any]]:
    geometry = json_geometry(insert)
    definition_name = str(geometry.get("name") or "")
    transform = _insert_transform(geometry)
    return InsertQuantityContext(
        drawing_id=drawing_id,
        source_sha256=source_sha256,
        instance_entity_id=str(insert.get("entityId") or ""),
        container_type=str(insert.get("containerType") or ""),
        container_name=str(insert.get("containerName") or ""),
        insert_layer=str(insert.get("layer") or "0"),
        definition_name=definition_name,
        definition_path=(definition_name,),
        entity_path=(),
        linear_transform=transform,
        multiplicity=array_multiplicity(geometry),
        scale_to_meters=resolution["scaleToMeters"],
        unit_source=resolution["unitSource"],
        unit_code=unit_code,
        nonuniform=conformal_scale(transform) is None,
        nesting_depth=0,
    ), geometry


def nested_insert_context(
    parent: InsertQuantityContext,
    member: dict[str, Any],
) -> tuple[InsertQuantityContext, dict[str, Any]]:
    geometry = json_geometry(member)
    definition_name = str(geometry.get("name") or "")
    member_layer = str(member.get("layer") or "0")
    insert_layer = parent.insert_layer if member_layer == "0" else member_layer
    transform = compose_transforms(parent.linear_transform, _insert_transform(geometry))
    member_entity_id = str(member.get("entityId") or "")
    return InsertQuantityContext(
        drawing_id=parent.drawing_id,
        source_sha256=parent.source_sha256,
        instance_entity_id=parent.instance_entity_id,
        container_type=parent.container_type,
        container_name=parent.container_name,
        insert_layer=insert_layer,
        definition_name=definition_name,
        definition_path=(*parent.definition_path, definition_name),
        entity_path=(*parent.entity_path, member_entity_id),
        linear_transform=transform,
        multiplicity=parent.multiplicity * array_multiplicity(geometry),
        scale_to_meters=parent.scale_to_meters,
        unit_source=parent.unit_source,
        unit_code=parent.unit_code,
        nonuniform=conformal_scale(transform) is None,
        nesting_depth=parent.nesting_depth + 1,
    ), geometry


def _insert_transform(geometry: dict[str, Any]) -> tuple[float, float, float, float]:
    scale_x, scale_y = scale_pair(geometry)
    rotation = finite_number(geometry.get("rotation")) or 0.0
    return scale_rotation_transform(scale_x, scale_y, rotation)
