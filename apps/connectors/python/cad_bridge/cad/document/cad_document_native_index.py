from __future__ import annotations

from pathlib import Path
from typing import Any

from cad.native.cad_native_dxf_scan import native_dxf_scan


def native_index_for_document(
    parsed_path: Path,
    artifact_root: Path,
    source_sha256: str,
    conversion_scan: dict[str, Any] | None,
    diagnostics: list[str],
) -> tuple[dict[str, Any] | None, Path | None]:
    index_path = artifact_root / "_native_dxf_index" / f"{source_sha256}.v2.cdxi"
    scan = native_dxf_scan(parsed_path, index_path)
    if conversion_scan is not None and scan is not None:
        _require_scan_parity(conversion_scan, scan)
    if scan is not None:
        diagnostics.append(
            "Canonical DXF passed bounded C++ structural scan and entity indexing "
            f"{scan['methodVersion']} / {scan['entityIndexMethodVersion']}."
        )
    return scan, index_path if scan is not None else None


def _require_scan_parity(first: dict[str, Any], second: dict[str, Any]) -> None:
    for field in (
        "inputBytes", "tagCount", "entityRecordCount",
        "entitiesSectionRecordCount", "blocksSectionRecordCount",
    ):
        if first.get(field) != second.get(field):
            raise RuntimeError(
                f"Canonical DXF changed between conversion validation and indexing: {field}."
            )
