from __future__ import annotations

import math
import re
from collections.abc import Iterable
from typing import Any

from cad.core.cad_common import finite_number


DIMENSION_TEXT_OVERRIDE_NUMBER = re.compile(r"-?\d+(?:\.\d+)?")


def _override_ratio(text: str, measurement: float | None) -> float | None:
    if not text.strip() or "<>" in text or measurement is None:
        return None
    if re.search(r"\d(?:\.\d+)?[eE][+-]?\d", text):
        return None
    match = DIMENSION_TEXT_OVERRIDE_NUMBER.search(text.replace(",", ""))
    if match is None:
        return None
    try:
        annotated = float(match.group())
    except ValueError:
        return None
    if measurement <= 1e-9 or annotated <= 0.0:
        return None
    ratio = annotated / measurement
    return ratio if 1e-6 < ratio < 1e6 and math.isfinite(ratio) else None


def dimension_measurement(entity: Any) -> float | None:
    try:
        return finite_number(entity.get_measurement())
    except Exception:
        return None


def dimension_text_override_samples(entities: Iterable[Any]) -> list[float]:
    """Collect annotation-units-per-drawing-unit ratios from ezdxf entities."""
    samples: list[float] = []
    for entity in entities:
        try:
            if entity.dxftype() != "DIMENSION":
                continue
        except Exception:
            continue
        ratio = _override_ratio(
            str(getattr(entity.dxf, "text", "") or ""),
            dimension_measurement(entity),
        )
        if ratio is not None:
            samples.append(ratio)
    return samples
