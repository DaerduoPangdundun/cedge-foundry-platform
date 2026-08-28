from __future__ import annotations

import hashlib
from typing import Any

from cad.quantity.cad_insert_quantity_contract import InsertQuantityContext
from cad.quantity.cad_quantity_affine import transform_json
from cad.quantity.cad_quantity_contract import QUANTITY_PRIMITIVE_METHOD_VERSION


def expanded_entity_id(
    context: InsertQuantityContext,
    member_entity_id: str,
) -> str:
    path = "/".join((*context.entity_path, member_entity_id))
    return "cad-expanded-entity:" + hashlib.sha256(
        f"{context.source_sha256}:{context.instance_entity_id}:{path}".encode("utf-8")
    ).hexdigest()[:32]


def insert_member_evidence(
    context: InsertQuantityContext,
    member_entity_id: str,
    resolved_layer: str,
) -> dict[str, Any]:
    return {
        "sourceDrawingSha256": context.source_sha256,
        "sourceInstanceEntityId": context.instance_entity_id,
        "definitionEntityId": member_entity_id,
        "definitionName": context.definition_name,
        "definitionPath": list(context.definition_path),
        "definitionEntityPath": [*context.entity_path, member_entity_id],
        "resolvedLayer": resolved_layer,
        "containerType": context.container_type,
        "containerName": context.container_name,
        "linearTransform": transform_json(context.linear_transform),
        "arrayMultiplicity": context.multiplicity,
        "nestingDepth": context.nesting_depth,
        "methodVersion": QUANTITY_PRIMITIVE_METHOD_VERSION,
        "unitScaleToMeters": context.scale_to_meters,
        "unitSource": context.unit_source,
        "nestedInsertExpansionApplied": True,
    }
