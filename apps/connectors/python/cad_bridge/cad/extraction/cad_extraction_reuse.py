from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from cad.core.cad_common import sha256_file
from cad.extraction.cad_extraction_artifacts import (
    PARSER_CONTRACT_VERSION,
    extraction_option_digest,
    extraction_target,
)
from cad.schema.cad_schema import SCHEMA_VERSION


def _verified_file(path: Path, expected_sha256: Any, expected_bytes: Any) -> bool:
    try:
        if path.stat().st_size != int(expected_bytes):
            return False
        return sha256_file(path) == str(expected_sha256)
    except (OSError, TypeError, ValueError):
        return False


def _dedupe_requested(tables: list[str]) -> list[str]:
    seen: set[str] = set()
    ordered = []
    for table in tables:
        if table not in seen:
            seen.add(table)
            ordered.append(table)
    return ordered


def _load_verified_manifest(
    manifest_path: Path,
    source_sha256: str,
    requested: list[str],
    bridge_version: str,
) -> tuple[dict[str, Any], dict[str, dict[str, Any]]] | None:
    """Load one candidate manifest when its recorded tables cover the request."""
    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    if not isinstance(manifest, dict):
        return None
    if manifest.get("kind") != "cad_extraction_manifest":
        return None
    if manifest.get("schemaVersion") != SCHEMA_VERSION or manifest.get("bridgeVersion") != bridge_version:
        return None
    parser = manifest.get("parser")
    if not isinstance(parser, dict) or parser.get("contractVersion") != PARSER_CONTRACT_VERSION:
        return None
    recorded = manifest.get("artifacts")
    if not isinstance(recorded, list):
        return None
    by_table: dict[str, dict[str, Any]] = {}
    for entry in recorded:
        if not isinstance(entry, dict):
            return None
        table = str(entry.get("table") or "")
        if not table or table in by_table:
            return None
        by_table[table] = entry
    if any(table not in by_table for table in requested):
        return None
    return manifest, by_table


def verified_existing_extraction(
    *,
    artifact_root: Path,
    source_sha256: str,
    tables: list[str],
    bridge_version: str,
) -> dict[str, Any] | None:
    """Return a prior extraction response when every needed artifact verifies.

    A cache hit lets callers skip document parsing entirely. Requests may ask
    for a subset of a previously extracted table set; the response then carries
    only the requested tables in request order. The manifest is trusted only
    after its schema version, bridge version, parser contract, coverage, and
    per-table content digests all match. File locations are always rebuilt from the deterministic
    target directory instead of trusting paths recorded inside the manifest.
    """
    requested = _dedupe_requested(tables)
    if not requested:
        return None
    family_root = Path(artifact_root) / source_sha256[:2] / source_sha256
    exact_target = extraction_target(artifact_root, source_sha256, requested)
    candidates: list[Path] = []
    if exact_target.is_dir():
        candidates.append(exact_target)
    try:
        siblings = sorted(
            (
                path
                for path in family_root.glob("*/manifest.json")
                if path.is_file() and path.parent != exact_target
            ),
            key=lambda path: path.parent.name,
        )
        candidates.extend(path.parent for path in siblings)
    except OSError:
        pass
    for target in candidates:
        manifest_path = target / "manifest.json"
        loaded = _load_verified_manifest(manifest_path, source_sha256, requested, bridge_version)
        if loaded is None:
            continue
        manifest, by_table = loaded
        artifacts: list[dict[str, Any]] = []
        for table in requested:
            entry = by_table[table]
            path = target / f"{table}.jsonl"
            if not _verified_file(path, entry.get("sha256"), entry.get("byteSize")):
                break
            artifacts.append({**entry, "path": str(path), "uri": path.as_uri()})
        else:
            normalized = manifest.get("normalizedArtifact")
            if normalized is not None:
                if not isinstance(normalized, dict) or not str(normalized.get("artifactId") or "").startswith(
                    f"cad:{source_sha256}:normalized-"
                ):
                    continue
                path = target / "normalized.dxf"
                if not _verified_file(path, normalized.get("sha256"), normalized.get("byteSize")):
                    continue
                normalized = {**normalized, "path": str(path), "uri": path.as_uri()}
            return {
                "ok": True,
                "operation": "extract",
                "drawingId": (manifest.get("source") or {}).get("drawingId"),
                "sourceSha256": source_sha256,
                "manifestPath": str(manifest_path),
                "manifestUri": manifest_path.as_uri(),
                "manifestSha256": sha256_file(manifest_path),
                "artifacts": artifacts,
                "normalizedArtifact": normalized,
                "diagnostics": [
                    *(manifest.get("diagnostics") or []),
                    f"Extraction reused from verified artifact cache {target.name}"
                    + ("." if target == exact_target else f" covering {len(by_table)} tables."),
                ],
                "reused": True,
            }
    return None
