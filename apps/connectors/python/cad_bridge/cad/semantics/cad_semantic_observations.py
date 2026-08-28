from __future__ import annotations

from typing import Iterator

from cad.core.cad_common import normalize_string
from cad.document.cad_document_contract import DocumentContext
from cad.document.cad_ezdxf_document import entity_containers
from cad.backend.cad_ezdxf_geometry import entity_text, plain_text


def semantic_observations(context: DocumentContext) -> Iterator[dict[str, str]]:
    """Yield backend-neutral structural facts for the complete drawing."""
    if context.backend != "ezdxf":
        raise ValueError(f"Unsupported canonical CAD backend: {context.backend}")

    for container_type, container_name, entity in entity_containers(context.doc):
        entity_type = normalize_string(str(entity.dxftype() or "UNKNOWN"))
        layer = normalize_string(str(getattr(entity.dxf, "layer", "0") or "0"))
        annotation = ""
        if entity_type in {"TEXT", "MTEXT", "ATTRIB", "ATTDEF", "MULTILEADER"}:
            try:
                annotation = normalize_string(str(plain_text(entity) or ""))
            except Exception:
                annotation = normalize_string(str(entity_text(entity) or ""))
        block_name = (
            normalize_string(str(getattr(entity.dxf, "name", "") or ""))
            if entity_type == "INSERT"
            else ""
        )
        yield {
            "entityType": entity_type,
            "layer": layer,
            "containerType": normalize_string(str(container_type or "")),
            "containerName": normalize_string(str(container_name or "")),
            "annotation": annotation,
            "blockName": block_name,
        }
