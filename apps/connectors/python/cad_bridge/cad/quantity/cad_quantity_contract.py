from __future__ import annotations

import hashlib
from typing import Any

from cad.core.cad_common import canonical_json


QUANTITY_PRIMITIVE_METHOD_VERSION = "recursive-insert-affine-geometry-v4"
TAKEOFF_SUMMARY_METHOD_VERSION = "recursive-insert-affine-aggregation-v4"


def quantity_row(
    *,
    drawing_id: str,
    source_sha256: str,
    entity_id: str,
    handle: Any,
    container_type: str,
    container_name: str,
    layer: str,
    entity_type: str,
    quantity_kind: str,
    source_value: float,
    normalized_value: float | None,
    normalized_unit: str,
    unit_code: int,
    calculation: str,
    geometry_source: str,
    quantity_scope: str,
    definition_name: str,
    source_instance_entity_id: str,
    evidence: dict[str, Any],
) -> dict[str, Any]:
    quantity_id = "cad-quantity:" + hashlib.sha256(
        f"{source_sha256}:{entity_id}:{quantity_kind}:{calculation}".encode("utf-8")
    ).hexdigest()[:32]
    return {
        "quantityId": quantity_id,
        "drawingId": drawing_id,
        "entityId": entity_id,
        "sourceInstanceEntityId": source_instance_entity_id,
        "handle": handle,
        "containerType": container_type,
        "containerName": container_name,
        "layer": layer,
        "entityType": entity_type,
        "definitionName": definition_name,
        "quantityScope": quantity_scope,
        "quantityKind": quantity_kind,
        "sourceValue": source_value,
        "sourceUnitCode": unit_code,
        "normalizedValue": normalized_value,
        "normalizedUnit": normalized_unit if normalized_value is not None else "",
        "calculation": calculation,
        "geometrySource": geometry_source,
        "methodVersion": QUANTITY_PRIMITIVE_METHOD_VERSION,
        "evidenceJson": canonical_json(evidence),
    }
