from __future__ import annotations

from typing import Any


SUPPORTED_FIELD_TYPES = frozenset({"BOOLEAN", "CHAR", "DOUBLE"})


def field(name: str, data_type: str) -> dict[str, Any]:
    return {
        "name": name,
        "type": data_type,
        "origin": "Open-source CAD bridge",
        "sourceField": name,
    }
