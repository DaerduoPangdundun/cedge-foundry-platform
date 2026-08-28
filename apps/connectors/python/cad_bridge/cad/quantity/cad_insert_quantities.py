from __future__ import annotations

from typing import Any

from cad.quantity.cad_insert_quantity_contract import InsertExpansionResult
from cad.quantity.cad_insert_quantity_traversal import InsertQuantityTraversal


def expand_insert_quantities(
    *,
    drawing_id: str,
    source_sha256: str,
    placed_inserts: list[dict[str, Any]],
    definitions: dict[str, list[dict[str, Any]]],
    resolution: dict[str, Any],
    unit_code: int,
) -> InsertExpansionResult:
    traversal = InsertQuantityTraversal(
        drawing_id=drawing_id,
        source_sha256=source_sha256,
        definitions=definitions,
        resolution=resolution,
        unit_code=unit_code,
    )
    for insert in placed_inserts:
        traversal.expand_root(insert)
        if (
            traversal.metrics.primitive_budget_exhausted
            or traversal.metrics.insert_reference_budget_exhausted
        ):
            break
    return traversal.result()
