from __future__ import annotations

from pathlib import Path
from typing import Any

from cad.semantics.cad_dimension_scale_evidence import dimension_text_override_samples
from cad.document.cad_document_audit import audit_canonical_document
from cad.document.cad_document_contract import DocumentContext
from cad.document.cad_ezdxf_document import entity_containers
from cad.semantics.cad_scale_inference import infer_dimension_text_ratio


def build_document_context(
    *,
    source_root: Path,
    source_path: Path,
    artifact_root: Path,
    source_sha256: str,
    doc: Any,
    backend: str,
    recovered: bool,
    diagnostics: list[str],
    parsed_path: Path,
    native_dxf_scan: dict[str, Any] | None,
    native_dxf_index_path: Path | None = None,
) -> DocumentContext:
    if backend != "ezdxf":
        raise ValueError(f"Unsupported canonical CAD backend: {backend}")
    audit = audit_canonical_document(doc)
    samples = dimension_text_override_samples(
        entity for _, _, entity in entity_containers(doc)
    )
    dim_scale_ratio, dim_scale_sample_count = infer_dimension_text_ratio(samples)
    return DocumentContext(
        source_root=source_root,
        source_path=source_path,
        relative_path=source_path.relative_to(source_root).as_posix(),
        artifact_root=artifact_root,
        parsed_path=parsed_path,
        source_sha256=source_sha256,
        drawing_id=f"cad-drawing:{source_sha256[:32]}",
        recovered=recovered,
        audit_fix_count=audit.fix_count,
        audit_removed_entity_count=audit.removed_entity_count,
        audit_error_count=audit.error_count,
        conversion_diagnostics=[*diagnostics, *audit.diagnostics],
        backend=backend,
        doc=doc,
        native_dxf_scan=native_dxf_scan,
        native_dxf_index_path=native_dxf_index_path,
        dim_scale_ratio=dim_scale_ratio,
        dim_scale_sample_count=dim_scale_sample_count,
    )
