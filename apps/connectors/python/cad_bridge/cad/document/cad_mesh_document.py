from __future__ import annotations

from pathlib import Path

from cad.document.cad_document_contract import DocumentContext
from cad.native.cad_native_stl_index import native_stl_index
from cad.native.cad_native_obj_index import native_obj_index
from cad.native.cad_native_ply_index import native_ply_index


MESH_EXTENSIONS = frozenset({".stl", ".obj", ".ply"})


def open_mesh_document(
    *, source_root: Path, source_path: Path, artifact_root: Path, source_sha256: str,
) -> DocumentContext:
    extension = source_path.suffix.lower()
    backend, index_directory, index_suffix, indexer = {
        ".obj": ("mesh_obj", "_native_obj_index", ".v1.cobi", native_obj_index),
        ".ply": ("mesh_ply", "_native_ply_index", ".v1.cpli", native_ply_index),
        ".stl": ("mesh_stl", "_native_stl_index", ".v1.csti", native_stl_index),
    }[extension]
    index_path = artifact_root / index_directory / f"{source_sha256}{index_suffix}"
    scan = indexer(source_path, index_path)
    return DocumentContext(
        source_root=source_root,
        source_path=source_path,
        relative_path=source_path.relative_to(source_root).as_posix(),
        artifact_root=artifact_root,
        parsed_path=source_path,
        source_sha256=source_sha256,
        drawing_id=f"cad-drawing:{source_sha256[:32]}",
        recovered=False,
        audit_fix_count=0,
        audit_removed_entity_count=0,
        audit_error_count=0,
        conversion_diagnostics=[
            f"Source passed bounded C++ {extension[1:].upper()} structural scan and mesh indexing "
            f"{scan['methodVersion']} / {scan['indexMethodVersion']}.",
        ],
        backend=backend,
        doc=None,
        native_mesh_scan=scan,
        native_mesh_index_path=index_path,
    )
