from __future__ import annotations

import json
import os
from pathlib import Path

from cad.core.cad_common import replace_with_retry
from cad.document.cad_process import resolved_command, subprocess_summary


def normalize_libredwg_line_endings(path: Path) -> bool:
    """Collapse LibreDWG CRCRLF terminators with native fail-closed semantics."""
    normalized = path.with_name(f".{path.name}.crlf.{os.getpid()}.tmp")
    try:
        native_kernel = resolved_command(os.environ.get("CAD_NATIVE_GEOMETRY_KERNEL_PATH"))
        native_required = os.environ.get("CAD_NATIVE_GEOMETRY_REQUIRED", "").strip().casefold() in {
            "1", "true", "yes", "on",
        }
        if native_required and native_kernel is None:
            raise RuntimeError(
                "CAD native geometry is required but CAD_NATIVE_GEOMETRY_KERNEL_PATH is unavailable."
            )
        if native_kernel is None:
            changed = _python_normalize_libredwg_line_endings(path, normalized)
        else:
            code, stdout, stderr = subprocess_summary(
                [str(native_kernel), "--normalize-crcrlf", str(path), str(normalized)], 900
            )
            if code != 0:
                raise RuntimeError(
                    "Native LibreDWG stream normalization failed: "
                    + (stderr.strip() or stdout.strip() or f"exit {code}")
                )
            try:
                report = json.loads(stdout)
            except (TypeError, ValueError) as exc:
                raise RuntimeError("Native LibreDWG stream normalization returned invalid metrics.") from exc
            changed = bool(report.get("changed"))
        if changed:
            replace_with_retry(normalized, path)
        else:
            normalized.unlink(missing_ok=True)
        return changed
    except Exception:
        normalized.unlink(missing_ok=True)
        raise


def _python_normalize_libredwg_line_endings(source: Path, target: Path) -> bool:
    """Bounded-memory reference fallback for development without the C++ kernel."""
    changed = False
    pending_carriage_returns = 0
    with source.open("rb") as input_stream, target.open("wb") as output_stream:
        while chunk := input_stream.read(1024 * 1024):
            output = bytearray()
            for value in chunk:
                if value == 13:
                    pending_carriage_returns += 1
                    continue
                if value == 10 and pending_carriage_returns >= 2:
                    output.extend(b"\r" * (pending_carriage_returns - 1))
                    changed = True
                else:
                    output.extend(b"\r" * pending_carriage_returns)
                pending_carriage_returns = 0
                output.append(value)
            output_stream.write(output)
        if pending_carriage_returns:
            output_stream.write(b"\r" * pending_carriage_returns)
        output_stream.flush()
        os.fsync(output_stream.fileno())
    return changed
