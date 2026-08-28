from __future__ import annotations

from pathlib import Path
from typing import Any

from cad.document.cad_binary_dxf_conversion import (
    is_binary_dxf,
    normalized_ascii_dxf_for_binary,
)
from cad.document.cad_dwg_conversion import normalized_dxf_for_dwg


def canonical_source_for_document(
    source_path: Path,
    artifact_root: Path,
    source_sha256: str,
    dwgread_value: str | None,
    timeout_seconds: int,
    ezdxf_module: Any,
) -> tuple[Path, list[str], dict[str, Any] | None]:
    if source_path.suffix.lower() == ".dwg":
        return normalized_dxf_for_dwg(
            source_path, artifact_root, source_sha256, dwgread_value, timeout_seconds,
        )
    if is_binary_dxf(source_path):
        path, diagnostics = normalized_ascii_dxf_for_binary(
            source_path, artifact_root, source_sha256, ezdxf_module,
        )
        return path, diagnostics, None
    return source_path, [], None
