from __future__ import annotations

import os
from pathlib import Path
from typing import Any

from cad.core.cad_common import replace_with_retry, sha256_file
from cad.document.cad_process import resolved_command, subprocess_summary
from cad.document.cad_dwg_line_endings import normalize_libredwg_line_endings
from cad.document.cad_dxf_validation import validate_normalized_dxf
from cad.native.cad_native_dxf_scan import native_dxf_scan


def _dwgread(command_value: str | None) -> Path:
    command = resolved_command(command_value)
    if command is None:
        raise RuntimeError(
            "DWG input requires CAD_CONNECTOR_DWGREAD_PATH pointing to GNU LibreDWG dwgread."
        )
    return command


def normalized_dxf_for_dwg(
    source_path: Path,
    artifact_root: Path,
    source_sha256: str,
    dwgread_value: str | None,
    timeout_seconds: int,
) -> tuple[Path, list[str], dict[str, Any] | None]:
    """Convert DWG to the one canonical DXF parser input, or fail closed."""
    dwgread = _dwgread(dwgread_value)
    cache_dir = artifact_root / "_normalized_dxf"
    cache_dir.mkdir(parents=True, exist_ok=True)
    target = validated_dxf_cache_path(cache_dir, source_sha256)
    if sha256_file(source_path) != source_sha256:
        raise RuntimeError("DWG source changed before canonical conversion.")
    if target.is_file() and target.stat().st_size > 0:
        return target, ["Normalized DWG to canonical DXF with GNU LibreDWG."], None
    temporary = cache_dir / f".{target.name}.{os.getpid()}.tmp"
    code, stdout, stderr = subprocess_summary(
        [str(dwgread), "-O", "DXF", "-o", str(temporary), str(source_path)],
        timeout_seconds,
    )
    if sha256_file(source_path) != source_sha256:
        temporary.unlink(missing_ok=True)
        raise RuntimeError("DWG source changed during canonical conversion.")
    diagnostics = [part.strip() for part in (stdout, stderr) if part.strip()]
    if code != 0 or not temporary.is_file() or temporary.stat().st_size <= 0:
        temporary.unlink(missing_ok=True)
        message = diagnostics[-1] if diagnostics else f"dwgread exited with code {code}."
        raise RuntimeError(f"LibreDWG conversion failed: {message}")
    line_endings_normalized = False
    native_scan_report = None
    try:
        line_endings_normalized = normalize_libredwg_line_endings(temporary)
        native_scan_report = native_dxf_scan(temporary)
        validate_normalized_dxf(temporary, native_scan_report)
        replace_with_retry(temporary, target)
    except Exception as exc:
        temporary.unlink(missing_ok=True)
        raise RuntimeError(
            "LibreDWG did not produce a canonical DXF readable by the governed parser; "
            "no degraded JSON backend is permitted."
        ) from exc
    if line_endings_normalized:
        diagnostics.append(
            "Normalized LibreDWG CRCRLF terminators to canonical CRLF before validation."
        )
    if native_scan_report is not None:
        diagnostics.append(
            "Native ASCII DXF v3 scan validated "
            f"{native_scan_report['tagCount']} tag pair(s), "
            f"{native_scan_report['entityRecordCount']} entity record(s), and "
            f"{native_scan_report['sectionCount']} section(s)."
        )
    return (
        target,
        [
            *diagnostics,
            "Normalized DWG to canonical DXF with GNU LibreDWG.",
            "Canonical DXF was verified readable by ezdxf before caching.",
        ],
        native_scan_report,
    )


def validated_dxf_cache_path(cache_dir: Path, source_sha256: str) -> Path:
    return cache_dir / f"{source_sha256}.v5.dxf"
