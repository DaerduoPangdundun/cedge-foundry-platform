from __future__ import annotations

import json
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from cad.extraction.cad_artifact_retention_fs import apply_retention_deletions, directory_bytes

RETENTION_METHOD_VERSION = "family-generations-manifest-guarded-v1"
DEFAULT_KEEP_GENERATIONS = 2
DEFAULT_GENERATION_GRACE_SECONDS = 3_600
DEFAULT_TMP_GRACE_SECONDS = 3_600


def _has_manifest(generation: Path) -> bool:
    try:
        manifest = json.loads((generation / "manifest.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return False
    return isinstance(manifest, dict) and manifest.get("kind") == "cad_extraction_manifest"


def sweep_extraction_artifacts(
    artifact_root_value: str,
    *,
    keep_generations_per_source: int = DEFAULT_KEEP_GENERATIONS,
    generation_grace_seconds: int = DEFAULT_GENERATION_GRACE_SECONDS,
    tmp_grace_seconds: int = DEFAULT_TMP_GRACE_SECONDS,
    dry_run: bool = True,
    now: float | None = None,
) -> dict[str, Any]:
    """Retire superseded extraction generations under a governed size policy.

    Every source gets its own ``<sha2>/<sha>`` family; within a family the
    newest ``keep_generations_per_source`` verified generations are always
    kept, and older ones become deletable only after a grace period so a slow
    racing writer can never lose its output. Atomic-write ``.tmp`` residue is
    swept independently. Nothing outside extraction families (for example the
    LibreDWG conversion cache) is ever touched. The default ``dry_run`` mode
    only reports the plan.
    """
    started = time.time() if now is None else now
    artifact_root = Path(artifact_root_value).expanduser().resolve()
    candidates: list[dict[str, Any]] = []
    tmp_residue: list[dict[str, Any]] = []
    families_scanned = 0
    generations_kept = 0
    junk_families: set[str] = set()
    try:
        shard_roots = sorted(path for path in artifact_root.iterdir() if path.is_dir())
        residue_paths = sorted(artifact_root.glob("*/*/*/.*tmp"))
    except OSError:
        shard_roots, residue_paths = [], []
    for shard_root in shard_roots:
        if shard_root.name.startswith("_"):
            continue  # Conversion caches own their lifecycle.
        if len(shard_root.name) != 2 or any(char not in "0123456789abcdef" for char in shard_root.name.lower()):
            continue
        try:
            family_dirs = sorted(path for path in shard_root.iterdir() if path.is_dir())
        except OSError:
            continue
        for family_root in family_dirs:
            if len(family_root.name) != 64 or not family_root.name.lower().startswith(shard_root.name.lower()):
                continue
            try:
                generations = sorted(
                    (path for path in family_root.iterdir() if path.is_dir()),
                    key=lambda path: path.stat().st_mtime,
                    reverse=True,
                )
            except OSError:
                continue
            if not generations:
                continue
            families_scanned += 1
            verified = [path for path in generations if _has_manifest(path)]
            if len(verified) != len(generations):
                junk_families.add(family_root.name)
            generations_kept += min(len(verified), keep_generations_per_source)
            for index, generation in enumerate(verified):
                protected = index < keep_generations_per_source
                try:
                    age_seconds = max(started - generation.stat().st_mtime, 0.0)
                except OSError:
                    continue
                eligible = (not protected) and age_seconds >= generation_grace_seconds
                candidates.append({
                    "path": str(generation),
                    "sourceSha256": family_root.name,
                    "generationRank": index + 1,
                    "byteSize": directory_bytes(generation),
                    "ageSeconds": round(age_seconds, 3),
                    "action": "keep" if not eligible else "delete",
                })
    for tmp_path in residue_paths:
        try:
            age_seconds = max(started - tmp_path.stat().st_mtime, 0.0)
            byte_size = tmp_path.stat().st_size
        except OSError:
            continue
        removable = age_seconds >= tmp_grace_seconds
        tmp_residue.append({
            "path": str(tmp_path),
            "byteSize": byte_size,
            "ageSeconds": round(age_seconds, 3),
            "action": "keep" if not removable else "delete",
        })
    planned = [entry for entry in [*candidates, *tmp_residue] if entry["action"] == "delete"]
    projected_bytes = sum(int(entry["byteSize"]) for entry in planned)
    bytes_reclaimed, delete_failures = (0, []) if dry_run else apply_retention_deletions(planned)
    return {
        "ok": True,
        "operation": "maintain",
        "methodVersion": RETENTION_METHOD_VERSION,
        "generatedAt": datetime.fromtimestamp(started, timezone.utc).isoformat().replace("+00:00", "Z"),
        "artifactRoot": str(artifact_root),
        "dryRun": bool(dry_run),
        "policy": {
            "keepGenerationsPerSource": int(keep_generations_per_source),
            "generationGraceSeconds": int(generation_grace_seconds),
            "tmpGraceSeconds": int(tmp_grace_seconds),
        },
        "familiesScanned": families_scanned,
        "generationsKept": generations_kept,
        "generations": sorted(candidates, key=lambda entry: (entry["sourceSha256"], entry["generationRank"])),
        "tmpResidue": sorted(tmp_residue, key=lambda entry: entry["path"]),
        "junkFamiliesReportOnly": sorted(junk_families),
        "bytesReclaimed": bytes_reclaimed,
        "bytesProjectedReclaimable": projected_bytes,
        "diagnostics": [
            f"Dry run: no changes written ({len(planned)} deletion(s) projected)."
            if dry_run
            else f"Applied {len(planned) - len(delete_failures)} of {len(planned)} deletion(s).",
            *[f"Retention deletion failed: {failure}" for failure in delete_failures],
        ],
    }
