from __future__ import annotations

from typing import Any

from cad.core.cad_common import canonical_json, normalize_string
from cad.schema.cad_schema import SCHEMAS


def table_name(request: dict[str, Any]) -> str:
    value = request.get("table")
    table = value.strip() if isinstance(value, str) and value.strip() else "drawings"
    if table not in SCHEMAS:
        raise ValueError(f"Unsupported CAD table: {table}")
    return table


def bounded_int(value: Any, minimum: int, maximum: int, default: int) -> int:
    try:
        parsed = int(value)
    except (TypeError, ValueError):
        return default
    return max(minimum, min(maximum, parsed))


def selected_fields(table: str, request: dict[str, Any]) -> list[str]:
    requested = request.get("fieldNames")
    available = {item["name"] for item in SCHEMAS[table]}
    if isinstance(requested, list) and requested:
        return [str(name) for name in requested if str(name) in available]
    return [item["name"] for item in SCHEMAS[table]]


def row_values(
    table: str,
    row: dict[str, Any],
    fields: list[str] | None = None,
) -> list[str]:
    names = fields or [item["name"] for item in SCHEMAS[table]]
    values = []
    for name in names:
        value = row.get(name)
        if value is None:
            values.append("")
        elif isinstance(value, bool):
            values.append("true" if value else "false")
        elif isinstance(value, (dict, list)):
            values.append(canonical_json(value))
        else:
            values.append(normalize_string(str(value)))
    return values
