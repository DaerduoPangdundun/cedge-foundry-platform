from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any
from uuid import uuid4

from cad.core.cad_common import replace_with_retry, sha256_file
from cad.document.cad_process import resolved_command, subprocess_summary
from cad.native.cad_native_dxf_entity_index import (
    validate_native_dxf_entity_index,
    validated_native_dxf_entity_index_fields,
)
from cad.native.cad_native_dxf_scan_contract import (
    validated_dxf_scan_report as _validated_report,
)


def native_dxf_scan(
    path: Path,
    entity_index_path: Path | None = None,
) -> dict[str, Any] | None:
    """Run the bounded C++ DXF tag scanner when configured.

    A configured or required kernel is fail-closed; only an entirely absent
    optional kernel permits the Python development fallback.
    """
    configured = os.environ.get("CAD_NATIVE_GEOMETRY_KERNEL_PATH", "").strip()
    required = os.environ.get("CAD_NATIVE_GEOMETRY_REQUIRED", "").strip().casefold() in {
        "1", "true", "yes", "on",
    }
    executable = resolved_command(configured or None)
    if executable is None:
        if configured or required:
            raise RuntimeError("CAD native DXF scan is required but the kernel is unavailable.")
        return None
    source_sha256_before = sha256_file(path)
    temporary = None
    command = [str(executable), "--scan-dxf", str(path)]
    if entity_index_path is not None:
        entity_index_path.parent.mkdir(parents=True, exist_ok=True)
        temporary = entity_index_path.parent / (
            f".{entity_index_path.name}.{os.getpid()}.{uuid4().hex}.tmp"
        )
        command = [str(executable), "--index-dxf", str(path), str(temporary)]
    try:
        code, stdout, stderr = subprocess_summary(
            command,
            _bounded_timeout(os.environ.get("CAD_NATIVE_GEOMETRY_TIMEOUT_SECONDS")),
        )
        source_sha256_after = sha256_file(path)
        if source_sha256_after != source_sha256_before:
            raise RuntimeError("CAD source changed during native DXF scan.")
        if code != 0:
            raise RuntimeError(
                "CAD native DXF scan failed: "
                + (stderr.strip() or stdout.strip() or f"exit {code}")
            )
        try:
            raw_report = json.loads(stdout)
        except (TypeError, ValueError) as exc:
            raise RuntimeError("CAD native DXF scan returned invalid JSON metrics.") from exc
        report = _validated_report(raw_report)
        if report["inputBytes"] != path.stat().st_size:
            raise RuntimeError("CAD source size changed during native DXF scan.")
        report["sourceSha256"] = source_sha256_after
        if temporary is not None and entity_index_path is not None:
            report.update(validated_native_dxf_entity_index_fields(raw_report))
            summary = validate_native_dxf_entity_index(temporary, report)
            report["entityIndexSummary"] = summary
            replace_with_retry(temporary, entity_index_path)
            report["entityIndexSha256"] = sha256_file(entity_index_path)
        return report
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)

def _bounded_timeout(value: str | None) -> int:
    try:
        parsed = int(value or "120")
    except ValueError:
        parsed = 120
    return max(1, min(900, parsed))
