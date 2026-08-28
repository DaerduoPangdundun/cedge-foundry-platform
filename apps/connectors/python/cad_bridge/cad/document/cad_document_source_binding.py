from __future__ import annotations

from pathlib import Path
from typing import Any

from cad.core.cad_common import sha256_file


def require_native_source_stable(
    parsed_path: Path,
    native_scan: dict[str, Any] | None,
    original_source_path: Path | None = None,
    original_source_sha256: str | None = None,
) -> None:
    if native_scan is None:
        return
    expected = native_scan.get("sourceSha256")
    if not isinstance(expected, str) or len(expected) != 64:
        raise RuntimeError("CAD native DXF scan lacks canonical source identity.")
    if sha256_file(parsed_path) != expected:
        raise RuntimeError("Canonical DXF changed after native indexing.")
    if original_source_path is not None:
        if sha256_file(original_source_path) != original_source_sha256:
            raise RuntimeError("CAD source changed after canonicalization or native indexing.")
        if parsed_path == original_source_path and expected != original_source_sha256:
            raise RuntimeError("CAD source changed before native DXF indexing.")
