from __future__ import annotations

from pathlib import Path

from cad.document.cad_document_contract import DocumentContext
from cad.native.cad_native_step_index import native_step_index


STEP_EXTENSIONS = frozenset({".ifc", ".step", ".stp"})


def open_step_document(
    *,
    source_root: Path,
    source_path: Path,
    artifact_root: Path,
    source_sha256: str,
) -> DocumentContext:
    index_path = artifact_root / "_native_step_index" / f"{source_sha256}.v1.csti"
    scan = native_step_index(source_path, index_path)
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
            "Source passed bounded C++ STEP-SPF structural scan and entity indexing "
            f"{scan['methodVersion']} / {scan['indexMethodVersion']}.",
        ],
        backend="step_spf",
        doc=None,
        native_step_scan=scan,
        native_step_index_path=index_path,
    )
