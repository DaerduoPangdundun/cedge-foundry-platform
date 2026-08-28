from __future__ import annotations

import math
from typing import Any

DXF_UNIT_TO_METERS = {
    1: 0.0254,          # inches
    2: 0.3048,          # feet
    3: 1609.344,        # miles
    4: 0.001,           # millimetres
    5: 0.01,            # centimetres
    6: 1.0,             # metres
    7: 1000.0,          # kilometres
    10: 0.9144,         # yards
    13: 0.000001,       # micrometres
    14: 0.1,            # decimetres
}

SCALE_INFERENCE_METHOD_VERSION = "dimension-text-median-v1"
SCALE_INFERENCE_MIN_SAMPLES = 3
SCALE_INFERENCE_MAX_RELATIVE_MAD = 0.05
SCALE_INFERENCE_METRE_RATIO = 1000.0
SCALE_INFERENCE_MILLIMETRE_RATIO = 0.001

def infer_dimension_text_ratio(samples: list[float]) -> tuple[float | None, int]:
    """Return (median ratio, sample count) when samples are tightly clustered."""
    values = sorted(value for value in samples if value > 0.0 and math.isfinite(value))
    count = len(values)
    if count < SCALE_INFERENCE_MIN_SAMPLES:
        return None, count
    median = values[count // 2] if count % 2 else (values[count // 2 - 1] + values[count // 2]) / 2.0
    if median <= 0.0:
        return None, count
    deviations = sorted(abs(value - median) for value in values)
    mad = deviations[count // 2] if count % 2 else (deviations[count // 2 - 1] + deviations[count // 2]) / 2.0
    if mad / median > SCALE_INFERENCE_MAX_RELATIVE_MAD:
        return None, count
    return median, count


def resolve_unit_scale(unit_code: int, ratio: float | None, sample_count: int) -> dict[str, Any]:
    """Resolve meters-per-drawing-unit from $INSUNITS first, then dimension inference.

    A median annotation ratio of ~1000 means annotations are millimetres while
    geometry units are metres; ~0.001 is the inverse convention.
    """
    factor = DXF_UNIT_TO_METERS.get(unit_code)
    source = "insunits" if factor is not None else "unknown"
    if factor is None and ratio is not None:
        if abs(ratio - SCALE_INFERENCE_METRE_RATIO) <= SCALE_INFERENCE_METRE_RATIO * SCALE_INFERENCE_MAX_RELATIVE_MAD:
            factor = 1.0
            source = "dimension_text_inference_metres"
        elif abs(ratio - SCALE_INFERENCE_MILLIMETRE_RATIO) <= (
            SCALE_INFERENCE_MILLIMETRE_RATIO * SCALE_INFERENCE_MAX_RELATIVE_MAD
        ):
            factor = SCALE_INFERENCE_MILLIMETRE_RATIO
            source = "dimension_text_inference_millimetres"
    return {
        "scaleToMeters": factor,
        "unitSource": source,
        "dimensionTextScaleRatio": ratio,
        "scaleInferenceSampleCount": sample_count,
        "methodVersion": SCALE_INFERENCE_METHOD_VERSION,
        "scaleInferenceMethodVersion": SCALE_INFERENCE_METHOD_VERSION,
    }
