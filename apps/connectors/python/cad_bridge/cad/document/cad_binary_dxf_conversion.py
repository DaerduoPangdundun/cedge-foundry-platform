from __future__ import annotations

import os
from pathlib import Path
from typing import Any
from uuid import uuid4

from cad.core.cad_common import replace_with_retry, sha256_file


BINARY_DXF_SIGNATURE = b"AutoCAD Binary DXF\r\n\x1a\x00"
BINARY_DXF_CANONICALIZATION_VERSION = "binary-dxf-to-ascii.v1"


def is_binary_dxf(path: Path) -> bool:
    if path.suffix.lower() != ".dxf":
        return False
    with path.open("rb") as stream:
        return stream.read(len(BINARY_DXF_SIGNATURE)) == BINARY_DXF_SIGNATURE


def normalized_ascii_dxf_for_binary(
    source_path: Path,
    artifact_root: Path,
    source_sha256: str,
    ezdxf_module: Any,
) -> tuple[Path, list[str]]:
    """Canonicalize a stable Binary DXF to governed ASCII DXF atomically."""
    if sha256_file(source_path) != source_sha256:
        raise RuntimeError("Binary DXF source changed before canonicalization.")
    cache_dir = artifact_root / "_normalized_binary_dxf"
    cache_dir.mkdir(parents=True, exist_ok=True)
    target = cache_dir / f"{source_sha256}.v1.dxf"
    if target.is_file() and target.stat().st_size > 0:
        return target, [
            "Canonicalized Binary DXF to ASCII DXF with ezdxf for bounded native indexing."
        ]
    temporary = cache_dir / f".{target.name}.{os.getpid()}.{uuid4().hex}.tmp"
    try:
        document = ezdxf_module.readfile(source_path)
        document.saveas(temporary, fmt="asc")
        if sha256_file(source_path) != source_sha256:
            raise RuntimeError("Binary DXF source changed during canonicalization.")
        if not temporary.is_file() or temporary.stat().st_size <= 0:
            raise RuntimeError("Binary DXF canonicalization produced no ASCII DXF bytes.")
        replace_with_retry(temporary, target)
    except Exception:
        temporary.unlink(missing_ok=True)
        raise
    return target, [
        "Canonicalized Binary DXF to ASCII DXF with ezdxf for bounded native indexing."
    ]
