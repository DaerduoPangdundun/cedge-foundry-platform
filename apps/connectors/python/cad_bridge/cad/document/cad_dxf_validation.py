from __future__ import annotations

from pathlib import Path
from typing import Mapping

import ezdxf

try:
    from ezdxf import recover as ezdxf_recover
except ImportError:  # pragma: no cover - version-specific optional module
    ezdxf_recover = None


def validate_normalized_dxf(
    path: Path,
    native_report: Mapping[str, int | bool] | None = None,
) -> None:
    """Refuse normalized output that neither strict nor recovery parsing accepts."""
    if native_report is None:
        _python_marker_validation(path)
    else:
        expected_bytes = path.stat().st_size
        if native_report["inputBytes"] != expected_bytes:
            raise RuntimeError(
                "Native DXF scan byte count changed while validating normalized output."
            )
        if not native_report["structureOk"]:
            raise RuntimeError(
                "LibreDWG produced a structurally invalid normalized DXF: "
                f"tags={native_report['tagCount']}, sections={native_report['sectionCount']}, "
                f"endSections={native_report['endSectionCount']}, eof={native_report['eofCount']}, "
                f"invalidGroupCodes={native_report['invalidGroupCodeLine']}, "
                f"tagsAfterEof={native_report['tagsAfterEof']}."
            )
    try:
        ezdxf.readfile(str(path))
        return
    except Exception as strict_error:
        if ezdxf_recover is None:
            raise RuntimeError(
                f"LibreDWG produced an unreadable normalized DXF: {strict_error}"
            ) from strict_error
        try:
            ezdxf_recover.readfile(str(path))
        except Exception as recovery_error:
            raise RuntimeError(
                "LibreDWG produced a normalized DXF that neither ezdxf nor "
                f"ezdxf.recover could read (strict: {strict_error}; "
                f"recover: {recovery_error})"
            ) from recovery_error


def _python_marker_validation(path: Path) -> None:
    """Development-only marker gate when no optional native kernel is configured."""
    try:
        with path.open("rb") as stream:
            head = stream.read(64 * 1024).upper()
            stream.seek(max(0, path.stat().st_size - 64 * 1024))
            tail = stream.read().upper()
    except OSError as exc:
        raise RuntimeError(f"LibreDWG produced an unreadable normalized DXF: {exc}") from exc
    if b"SECTION" not in head or b"EOF" not in tail:
        raise RuntimeError(
            "LibreDWG produced an unreadable normalized DXF: required SECTION/EOF markers are missing"
        )
