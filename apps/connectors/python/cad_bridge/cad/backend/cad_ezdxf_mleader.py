from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from cad.core.cad_common import finite_number, normalize_string


@dataclass(frozen=True)
class MLeaderAnnotation:
    text: str
    anchor: tuple[float, float, float]
    height: float


def mleader_annotation(entity: Any) -> MLeaderAnnotation | None:
    """Read embedded MULTILEADER text without creating virtual entities."""
    if entity.dxftype() != "MULTILEADER":
        return None
    context = getattr(entity, "context", None)
    mtext = getattr(context, "mtext", None)
    text = normalize_string(str(getattr(mtext, "default_content", "") or ""))
    anchor = _point3(getattr(mtext, "insert", None))
    if anchor is None:
        leaders = list(getattr(context, "leaders", None) or [])
        anchor = _point3(getattr(leaders[0], "last_leader_point", None)) if leaders else None
    if not text or anchor is None:
        return None
    height = finite_number(getattr(mtext, "char_height", None)) or 0.0
    return MLeaderAnnotation(text=text, anchor=anchor, height=height)


def _point3(value: Any) -> tuple[float, float, float] | None:
    try:
        if value is None or len(value) < 2:
            return None
    except TypeError:
        return None
    x, y = finite_number(value[0]), finite_number(value[1])
    z = finite_number(value[2]) if len(value) > 2 else 0.0
    return (float(x), float(y), float(z or 0.0)) if x is not None and y is not None else None
