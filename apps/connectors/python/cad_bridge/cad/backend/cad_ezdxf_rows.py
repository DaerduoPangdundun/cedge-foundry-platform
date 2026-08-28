from __future__ import annotations

from typing import Any, Iterator

from cad.document.cad_document_contract import DocumentContext
from cad.backend.cad_ezdxf_catalog_rows import (
    SceneBuilder,
    ezdxf_block_rows,
    ezdxf_drawing_row,
    ezdxf_layer_rows,
    ezdxf_xref_rows,
)
from cad.document.cad_ezdxf_document import entity_containers
from cad.backend.cad_ezdxf_entity_rows import (
    ezdxf_dimension_row,
    ezdxf_entity_row,
    ezdxf_insert_row,
    ezdxf_text_row,
)
from cad.native.cad_native_dxf_entity_index import iter_native_dxf_entity_index
from cad.backend.cad_ezdxf_proxy_rows import ezdxf_proxy_entity_rows


def iter_ezdxf_rows(
    context: DocumentContext,
    table: str,
    *,
    parser_version: str,
    scene_builder: SceneBuilder,
) -> Iterator[dict[str, Any]]:
    """Route an ezdxf document to the connector's governed base tables."""
    if table == "drawings":
        yield ezdxf_drawing_row(
            context,
            parser_version=parser_version,
            scene_builder=scene_builder,
        )
        return
    if table == "layers":
        yield from ezdxf_layer_rows(context)
        return
    if table == "blocks":
        yield from ezdxf_block_rows(context)
        return
    if table == "xrefs":
        yield from ezdxf_xref_rows(context)
        return
    if table == "native_entity_index":
        index_path = context.native_dxf_index_path
        if index_path is not None:
            yield from iter_native_dxf_entity_index(
                index_path,
                drawing_id=context.drawing_id,
                utf8_valid=bool((context.native_dxf_scan or {}).get("utf8Valid")),
            )
        return
    if table == "proxy_entities":
        yield from ezdxf_proxy_entity_rows(context)
        return
    for container_type, container_name, entity in entity_containers(context.doc):
        entity_type = entity.dxftype()
        if table == "entities":
            yield ezdxf_entity_row(context, container_type, container_name, entity)
        elif table == "texts" and entity_type in {"TEXT", "MTEXT", "ATTRIB", "ATTDEF", "MULTILEADER"}:
            yield ezdxf_text_row(context, container_type, container_name, entity)
        elif table == "dimensions" and entity_type == "DIMENSION":
            yield ezdxf_dimension_row(context, container_type, container_name, entity)
        elif table == "inserts" and entity_type == "INSERT":
            yield ezdxf_insert_row(context, container_type, container_name, entity)
