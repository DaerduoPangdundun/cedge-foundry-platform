from __future__ import annotations

from pathlib import Path

from cad.document.cad_document_contract import DocumentContext
from cad.core.cad_source_identity import gltf_content_binding
from cad.native.cad_native_gltf_scan import native_gltf_index


GLTF_EXTENSIONS = frozenset({".gltf", ".glb"})


def open_gltf_document(
    *, source_root: Path, source_path: Path, artifact_root: Path, source_sha256: str,
) -> DocumentContext:
    try:
        binding = gltf_content_binding(source_path)
    except (OSError, RuntimeError, TypeError, ValueError) as exc:
        raise RuntimeError(f"CAD glTF content binding failed: {exc}") from exc
    if binding["fileSourceSha256"] != source_sha256:
        raise RuntimeError("CAD glTF source changed before content binding.")
    binding_sha256 = binding["sourceBindingSha256"]
    index_path = artifact_root / "_native_gltf_index" / f"{binding_sha256}.v2.cgi"
    scan = native_gltf_index(source_path, index_path, expected_binding=binding)
    return DocumentContext(
        source_root=source_root,
        source_path=source_path,
        relative_path=source_path.relative_to(source_root).as_posix(),
        artifact_root=artifact_root,
        parsed_path=source_path,
        source_sha256=binding_sha256,
        drawing_id=f"cad-drawing:{binding_sha256[:32]}",
        recovered=False,
        audit_fix_count=0,
        audit_removed_entity_count=0,
        audit_error_count=0,
        conversion_diagnostics=[
            f"Source passed bounded C++ glTF 2.0 structural validation {scan['methodVersion']}.",
        ],
        backend="mesh_gltf",
        doc=None,
        native_gltf_scan=scan,
        native_mesh_scan=scan,
        native_mesh_index_path=index_path,
    )


__all__ = ["GLTF_EXTENSIONS", "open_gltf_document"]
