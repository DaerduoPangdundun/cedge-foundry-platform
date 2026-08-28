from __future__ import annotations

from typing import Any

from cad.document.cad_document_contract import DocumentContext
from cad.semantics.cad_scale_inference import resolve_unit_scale


def scene_document_unit_code(context: DocumentContext) -> int:
    if context.backend != "ezdxf":
        raise ValueError(f"Unsupported canonical CAD backend: {context.backend}")
    return int(getattr(context.doc, "units", 0) or 0)


def scene_unit_resolution(context: DocumentContext) -> dict[str, Any]:
    return resolve_unit_scale(
        scene_document_unit_code(context),
        context.dim_scale_ratio,
        context.dim_scale_sample_count,
    )


def scene_layers(context: DocumentContext) -> list[dict[str, Any]]:
    if context.backend != "ezdxf":
        raise ValueError(f"Unsupported canonical CAD backend: {context.backend}")
    return _ezdxf_layers(context.doc)


def _ezdxf_layers(doc: Any) -> list[dict[str, Any]]:
    entries = []
    for layer in doc.layers:
        try:
            color = int(getattr(layer.dxf, "color", 7) or 7)
            flags = int(getattr(layer.dxf, "flags", 0) or 0)
            entries.append({
                "name": str(layer.dxf.name),
                "colorIndex": abs(color),
                "isOff": color < 0,
                "isFrozen": bool(flags & 1),
            })
        except Exception:
            continue
    return entries
