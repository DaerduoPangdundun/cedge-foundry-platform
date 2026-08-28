from __future__ import annotations

from pathlib import Path

from cad.document.cad_document_contract import DocumentContext
from cad.document.cad_gltf_document import GLTF_EXTENSIONS, open_gltf_document
from cad.document.cad_mesh_document import MESH_EXTENSIONS, open_mesh_document
from cad.document.cad_step_document import STEP_EXTENSIONS, open_step_document


def open_exchange_document(
    *, source_root: Path, source_path: Path, artifact_root: Path, source_sha256: str,
) -> DocumentContext | None:
    extension = source_path.suffix.lower()
    if extension in GLTF_EXTENSIONS:
        opener = open_gltf_document
    elif extension in STEP_EXTENSIONS:
        opener = open_step_document
    elif extension in MESH_EXTENSIONS:
        opener = open_mesh_document
    else:
        return None
    return opener(
        source_root=source_root,
        source_path=source_path,
        artifact_root=artifact_root,
        source_sha256=source_sha256,
    )


__all__ = ["open_exchange_document"]
