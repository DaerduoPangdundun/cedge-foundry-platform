from __future__ import annotations

from typing import Any

from cad.document.cad_document_contract import DocumentContext
from cad.semantics.cad_scale_inference import resolve_unit_scale


def document_unit_code(context: DocumentContext) -> int:
    if context.backend != "ezdxf":
        raise ValueError(f"Unsupported canonical CAD backend: {context.backend}")
    return int(getattr(context.doc, "units", 0) or 0)


def drawing_unit_resolution(context: DocumentContext) -> dict[str, Any]:
    return resolve_unit_scale(
        document_unit_code(context),
        context.dim_scale_ratio,
        context.dim_scale_sample_count,
    )


def drawing_unit_resolution_row(context: DocumentContext) -> dict[str, Any]:
    resolution = drawing_unit_resolution(context)
    return {
        "unitSource": resolution["unitSource"],
        "inferredScaleToMeters": resolution["scaleToMeters"],
        "dimensionTextScaleRatio": resolution["dimensionTextScaleRatio"],
        "scaleInferenceSampleCount": resolution["scaleInferenceSampleCount"],
        "scaleInferenceMethodVersion": resolution["scaleInferenceMethodVersion"],
    }
