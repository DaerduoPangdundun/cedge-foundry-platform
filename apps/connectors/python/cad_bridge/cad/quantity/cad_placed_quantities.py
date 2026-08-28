from __future__ import annotations

from collections.abc import Iterable
from typing import Any

from cad.core.cad_common import finite_number
from cad.quantity.cad_quantity_contract import QUANTITY_PRIMITIVE_METHOD_VERSION, quantity_row
from cad.quantity.cad_quantity_transforms import array_multiplicity, json_geometry
from cad.semantics.cad_symbol_candidates import symbol_candidate_kind


def placed_quantity_rows(
    *,
    drawing_id: str,
    source_sha256: str,
    placed_entities: Iterable[dict[str, Any]],
    resolution: dict[str, Any],
    unit_code: int,
) -> list[dict[str, Any]]:
    scale_to_meters = resolution["scaleToMeters"]
    unit_source = resolution["unitSource"]
    rows: list[dict[str, Any]] = []
    for row in placed_entities:
        geometry = json_geometry(row)
        entity_type = str(row.get("entityType") or "UNKNOWN")
        definition_name = str(geometry.get("name") or "") if entity_type == "INSERT" else ""
        container_type = str(row.get("containerType") or "")
        container_name = str(row.get("containerName") or "")
        layer = str(row.get("layer") or "0")
        base_evidence = {
            "sourceDrawingSha256": source_sha256,
            "entityId": row.get("entityId"),
            "handle": row.get("handle"),
            "containerType": container_type,
            "containerName": container_name,
            "layer": layer,
            "entityType": entity_type,
            "definitionName": definition_name,
            "geometryJson": row.get("geometryJson"),
            "methodVersion": QUANTITY_PRIMITIVE_METHOD_VERSION,
            "unitScaleToMeters": scale_to_meters,
            "unitSource": unit_source,
            "dimensionTextScaleRatio": resolution["dimensionTextScaleRatio"],
        }
        primitives: list[tuple[str, float, float | None, str, str]] = []
        length = finite_number(row.get("length"))
        area = finite_number(row.get("area"))
        if length is not None and length > 0:
            primitives.append((
                "length",
                length,
                length * scale_to_meters if scale_to_meters is not None else None,
                "m",
                "entity_length",
            ))
        if area is not None and area > 0:
            primitives.append((
                "area",
                area,
                area * scale_to_meters * scale_to_meters if scale_to_meters is not None else None,
                "m2",
                "entity_area",
            ))
        if symbol_candidate_kind(row) is not None:
            multiplicity = array_multiplicity(geometry) if entity_type == "INSERT" else 1
            calculation = "insert_array_item_count" if multiplicity > 1 else "symbol_candidate_count"
            primitives.append((
                "count",
                float(multiplicity),
                float(multiplicity),
                "count",
                calculation,
            ))

        for kind, source_value, normalized_value, normalized_unit, calculation in primitives:
            evidence = {
                **base_evidence,
                "calculation": calculation,
                "quantityScope": "placed_entity",
            }
            rows.append(quantity_row(
                drawing_id=drawing_id,
                source_sha256=source_sha256,
                entity_id=str(row.get("entityId") or ""),
                source_instance_entity_id="",
                handle=row.get("handle"),
                container_type=container_type,
                container_name=container_name,
                layer=layer,
                entity_type=entity_type,
                definition_name=definition_name,
                quantity_scope="placed_entity",
                quantity_kind=kind,
                source_value=source_value,
                normalized_value=normalized_value,
                normalized_unit=normalized_unit,
                unit_code=unit_code,
                calculation=calculation,
                geometry_source="placed_cad_entity_geometry",
                evidence=evidence,
            ))
    return rows
