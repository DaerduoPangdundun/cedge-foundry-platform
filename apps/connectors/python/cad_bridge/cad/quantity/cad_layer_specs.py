from __future__ import annotations

import re
from typing import Any

from cad.quantity.cad_spec_quantity_index import quantity_measures_by_entity

LAYER_SPEC_METHOD_VERSION = "layer-name-spec-v1"

_DN_PATTERN = re.compile(r"(?:^|[^0-9A-Za-z])(?:DN|DE)\s*-?\s*(\d{2,4})", re.IGNORECASE)
_DIAMETER_SYMBOLS = ("Φ", "φ", "Ø", "ø")
_TRAILING_DIGITS = re.compile(r"(\d{2,4})")


def parse_layer_spec(layer_name: str) -> dict[str, Any] | None:
    """Derive a nominal-diameter spec from an engineering layer name.

    Chinese piping drawings carry the pipe specification on the layer itself
    (``AI_DN150``, ``AI_DN150支管``, ``PL-De110``, ``Φ100``), so every entity
    on such a layer inherits that diameter without needing a nearby label.
    """
    value = str(layer_name or "")
    for symbol in _DIAMETER_SYMBOLS:
        index = value.find(symbol)
        if index < 0:
            continue
        match = _TRAILING_DIGITS.search(value[index + len(symbol):])
        if match is not None:
            return _spec(int(match.group(1)))
    match = _DN_PATTERN.search(value)
    if match is not None:
        return _spec(int(match.group(1)))
    return None


def layer_spec_groups(quantity_rows: list[dict[str, Any]]) -> dict[tuple[str, float, None, str], dict[str, Any]]:
    """Group quantity primitive entities by the spec encoded in their layer."""
    groups: dict[tuple[str, float, None, str], dict[str, Any]] = {}
    measures_by_entity = quantity_measures_by_entity(quantity_rows)
    measured_layers: dict[str, str] = {}
    for row in quantity_rows:
        entity_id = str(row.get("entityId") or "")
        layer = str(row.get("layer") or "")
        if entity_id and layer and entity_id in measures_by_entity:
            measured_layers[entity_id] = layer
    for entity_id, layer in measured_layers.items():
        spec = parse_layer_spec(layer)
        if spec is None:
            continue
        key = (spec["specKind"], spec["valuePrimary"], None, spec["unit"])
        group = groups.setdefault(key, {"entityIds": set(), "layerCounts": {}})
        group["entityIds"].add(entity_id)
        counts = group["layerCounts"]
        counts[layer] = counts.get(layer, 0) + 1
    return groups


def _spec(value: int) -> dict[str, Any] | None:
    if value <= 0:
        return None
    return {
        "specKind": "diameter_nominal",
        "valuePrimary": float(value),
        "unit": "DN",
    }
