from __future__ import annotations

from pathlib import Path

from cad.core.cad_common import is_transient_lock_error, open_file_with_retry, sha256_file
from cad.document.cad_document_contract import DocumentContext
from cad.document.cad_document_context import build_document_context
from cad.document.cad_document_canonical_source import canonical_source_for_document
from cad.document.cad_document_native_index import native_index_for_document
from cad.document.cad_document_source_binding import require_native_source_stable
from cad.document.cad_document_paths import SUPPORTED_EXTENSIONS, resolve_inside
from cad.document.cad_ezdxf_document import (
    EZDXF_IMPORT_ERROR,
    EZDXF_VERSION,
    detected_utf8_dxf_encoding,
    entity_containers,
    ezdxf,
    ezdxf_recover,
)
from cad.document.cad_dwg_conversion import resolved_command, subprocess_summary
from cad.document.cad_exchange_document import open_exchange_document

def open_document(
    *,
    source_root_value: str,
    source_value: str,
    artifact_root_value: str,
    dwgread_value: str | None,
    timeout_seconds: int,
) -> DocumentContext:
    """Open a governed DXF/DWG or STEP-SPF document with a validated backend."""
    artifact_root = Path(artifact_root_value).expanduser().resolve()
    artifact_root.mkdir(parents=True, exist_ok=True)
    source_root, source_path = resolve_inside(source_root_value, source_value, must_exist=True)
    if not source_path.is_file() or source_path.suffix.lower() not in SUPPORTED_EXTENSIONS:
        raise ValueError(f"Unsupported CAD source: {source_path}")

    source_sha256 = sha256_file(source_path)
    exchange_document = open_exchange_document(
        source_root=source_root, source_path=source_path, artifact_root=artifact_root,
        source_sha256=source_sha256,
    )
    if exchange_document is not None:
        return exchange_document
    if EZDXF_IMPORT_ERROR is not None or ezdxf is None:
        raise RuntimeError(f"ezdxf is unavailable: {EZDXF_IMPORT_ERROR}")
    parsed_path, conversion_diagnostics, native_scan = canonical_source_for_document(
        source_path, artifact_root, source_sha256, dwgread_value, timeout_seconds, ezdxf,
    )

    native_scan, native_index_path = native_index_for_document(
        parsed_path,
        artifact_root,
        source_sha256,
        native_scan,
        conversion_diagnostics,
    )
    require_native_source_stable(parsed_path, native_scan, source_path, source_sha256)

    recovered = False
    backend = "ezdxf"
    encoding_override = detected_utf8_dxf_encoding(parsed_path)
    if encoding_override:
        conversion_diagnostics.append(
            "Read DXF as validated UTF-8 instead of trusting a potentially stale $DWGCODEPAGE header."
        )
    try:
        doc = ezdxf.readfile(parsed_path, encoding=encoding_override)
        if encoding_override:
            doc.encoding = encoding_override
    except Exception as first_error:
        # A transient exclusive lock (AutoCAD save, AV scan) surfaces as an
        # OS-level read error inside ezdxf; retry the whole load before
        # escalating to recovery/backends so healthy drawings don't fail.
        transient_reload = is_transient_lock_error(first_error) or (
            isinstance(first_error.__cause__, OSError)
            and is_transient_lock_error(first_error.__cause__)
        )
        if transient_reload:
            try:
                with open_file_with_retry(parsed_path, "rb"):
                    pass
                retried_doc = ezdxf.readfile(parsed_path, encoding=encoding_override)
                if encoding_override:
                    retried_doc.encoding = encoding_override
            except Exception:
                retried_doc = None
            if retried_doc is not None:
                require_native_source_stable(parsed_path, native_scan)
                return build_document_context(
                    source_root=source_root,
                    source_path=source_path,
                    artifact_root=artifact_root,
                    source_sha256=source_sha256,
                    doc=retried_doc,
                    backend="ezdxf",
                    recovered=False,
                    diagnostics=[
                        *conversion_diagnostics,
                        "Source file was transiently locked; reload succeeded after retry.",
                    ],
                    parsed_path=parsed_path,
                    native_dxf_scan=native_scan,
                    native_dxf_index_path=native_index_path,
                )
        if ezdxf_recover is None:
            raise
        try:
            doc, _auditor = ezdxf_recover.readfile(parsed_path)
            recovered = True
            conversion_diagnostics.append(f"DXF recovery was required after {type(first_error).__name__}.")
        except Exception as recovery_error:
            raise RuntimeError(
                "Canonical DXF could not be read by ezdxf or ezdxf.recover; "
                "no degraded document backend is permitted."
            ) from recovery_error

    require_native_source_stable(parsed_path, native_scan)
    return build_document_context(
        source_root=source_root,
        source_path=source_path,
        artifact_root=artifact_root,
        source_sha256=source_sha256,
        doc=doc,
        backend=backend,
        recovered=recovered,
        diagnostics=conversion_diagnostics,
        parsed_path=parsed_path,
        native_dxf_scan=native_scan,
        native_dxf_index_path=native_index_path,
    )


__all__ = [
    "DocumentContext",
    "EZDXF_IMPORT_ERROR",
    "EZDXF_VERSION",
    "SUPPORTED_EXTENSIONS",
    "detected_utf8_dxf_encoding",
    "entity_containers",
    "open_document",
    "resolve_inside",
    "resolved_command",
    "subprocess_summary",
]
