from __future__ import annotations

from typing import Any

from cad.core.cad_common import note_degraded_evaluation
from cad.document.cad_document_contract import DocumentContext
from cad.document.cad_ezdxf_document import entity_containers
from cad.raster.cad_raster_paths import governed_raster_path
from cad.raster.cad_raster_references import raster_reference_rows
from cad.raster.cad_raster_ocr import raster_text_rows as build_raster_text_rows, resolve_rapidocr_engine


def ezdxf_raster_reference_rows(context: DocumentContext) -> list[dict[str, Any]]:
    """Adapt an ezdxf document to backend-neutral raster evidence rows."""
    return raster_reference_rows(
        entity_containers(context.doc),
        context.source_sha256,
        context.drawing_id,
    )


def ezdxf_raster_text_rows(context: DocumentContext):
    """OCR raster underlays when the optional RapidOCR runtime is installed.

    Without the dependency this yields nothing instead of failing, keeping the
    governed extraction pipeline usable on lean deployments.
    """
    entities = list(entity_containers(context.doc))
    if not any(entity.dxftype() == "IMAGE" for _, _, entity in entities):
        return []
    engine = resolve_rapidocr_engine()
    if engine is None:
        note_degraded_evaluation("raster_ocr_runtime_unavailable")
        return []
    return build_raster_text_rows(
        entities,
        engine,
        lambda reference: governed_raster_path(
            context.source_root,
            context.source_path,
            reference,
        ),
        context.source_sha256,
        context.drawing_id,
    )
