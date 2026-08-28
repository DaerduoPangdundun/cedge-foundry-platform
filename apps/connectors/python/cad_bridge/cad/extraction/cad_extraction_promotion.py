"""Staged-to-final promotion of CAD extraction artifacts.

Extraction writes every table and the normalized DWG artifact into a
per-process staging directory first. Only after all payloads are durable
are they promoted next to the manifest, so a mid-extraction failure cannot
leave half-published tables that no manifest references.
"""

from __future__ import annotations

import os
import shutil
from pathlib import Path
from typing import Any

from cad.core.cad_common import replace_with_retry, sha256_file
from cad.document.cad_document_contract import DocumentContext


def promote_staged_tables(staging: Path, artifacts: list[dict[str, Any]]) -> None:
    """Promote staged JSONL tables to their manifest-declared final paths."""
    for entry in artifacts:
        source = staging / f"{entry['table']}.jsonl"
        replace_with_retry(source, Path(entry["path"]))


def promote_staged_normalized(staging: Path, normalized: dict[str, Any] | None) -> None:
    if not normalized:
        return
    name = Path(normalized["path"]).name
    replace_with_retry(staging / name, Path(normalized["path"]))


def discard_staging(staging: Path) -> None:
    shutil.rmtree(staging, ignore_errors=True)


def stage_normalized_artifact(
    context: DocumentContext,
    staging: Path,
    target: Path,
    option_digest: str,
) -> dict[str, Any] | None:
    """Copy the normalized DWG artifact into staging; metadata targets final."""
    if context.source_path.suffix.lower() != ".dwg":
        return None
    normalized_extension = ".dxf"
    staged_file = staging / f"normalized{normalized_extension}"
    final = target / f"normalized{normalized_extension}"
    temporary = staging / f".{staged_file.name}.{os.getpid()}.tmp"
    try:
        shutil.copyfile(context.parsed_path, temporary)
        replace_with_retry(temporary, staged_file)
    except Exception:
        temporary.unlink(missing_ok=True)
        raise
    return {
        "artifactId": f"cad:{context.source_sha256}:normalized-{context.backend}:{option_digest}",
        "kind": "manifest",
        "name": "Normalized DXF",
        "path": str(final),
        "uri": final.as_uri(),
        "mediaType": "application/dxf",
        "byteSize": staged_file.stat().st_size,
        "sha256": sha256_file(staged_file),
    }
