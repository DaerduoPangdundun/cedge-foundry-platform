from __future__ import annotations

from collections.abc import Iterable
from typing import Any

from cad.quantity.cad_insert_quantities import expand_insert_quantities
from cad.quantity.cad_placed_quantities import placed_quantity_rows
from cad.quantity.cad_quantity_coverage import quantity_coverage_row


def quantity_analysis(
    *,
    drawing_id: str,
    source_sha256: str,
    entity_rows: Iterable[dict[str, Any]],
    resolution: dict[str, Any],
    unit_code: int,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    entities = list(entity_rows)
    placed = [row for row in entities if row.get("containerType") != "block"]
    definitions: dict[str, list[dict[str, Any]]] = {}
    for row in entities:
        if row.get("containerType") == "block":
            definitions.setdefault(str(row.get("containerName") or ""), []).append(row)

    direct_rows = placed_quantity_rows(
        drawing_id=drawing_id,
        source_sha256=source_sha256,
        placed_entities=placed,
        resolution=resolution,
        unit_code=unit_code,
    )
    placed_inserts = [row for row in placed if row.get("entityType") == "INSERT"]
    expansion = expand_insert_quantities(
        drawing_id=drawing_id,
        source_sha256=source_sha256,
        placed_inserts=placed_inserts,
        definitions=definitions,
        resolution=resolution,
        unit_code=unit_code,
    )
    rows = [*direct_rows, *expansion.rows]
    coverage = quantity_coverage_row(
        drawing_id=drawing_id,
        source_sha256=source_sha256,
        placed_entity_count=len(placed),
        direct_primitive_count=len(direct_rows),
        insert_instance_count=len(placed_inserts),
        expansion=expansion,
        resolution=resolution,
    )
    return rows, coverage


__all__ = ["quantity_analysis"]
