from __future__ import annotations

import hashlib
import json
import os
from collections.abc import Callable, Iterable, Iterator
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from cad.core.cad_common import canonical_json, replace_with_retry, sha256_file
from cad.document.cad_document_contract import DocumentContext
from cad.document.cad_binary_dxf_conversion import BINARY_DXF_CANONICALIZATION_VERSION
from cad.document.cad_ezdxf_document import EZDXF_VERSION
from cad.native.cad_native_dxf_entity_index import INDEX_METHOD_VERSION
from cad.native.cad_native_dxf_scan_contract import METHOD_VERSION as DXF_SCAN_METHOD_VERSION
from cad.native.cad_native_step_index import INDEX_METHOD_VERSION as STEP_INDEX_METHOD_VERSION
from cad.native.cad_native_step_index import SCAN_METHOD_VERSION as STEP_SCAN_METHOD_VERSION
from cad.native.cad_native_stl_index import INDEX_METHOD_VERSION as STL_INDEX_METHOD_VERSION
from cad.native.cad_native_stl_index import SCAN_METHOD_VERSION as STL_SCAN_METHOD_VERSION
from cad.native.cad_native_obj_index import INDEX_METHOD_VERSION as OBJ_INDEX_METHOD_VERSION
from cad.native.cad_native_obj_index import SCAN_METHOD_VERSION as OBJ_SCAN_METHOD_VERSION
from cad.native.cad_native_ply_index import INDEX_METHOD_VERSION as PLY_INDEX_METHOD_VERSION
from cad.native.cad_native_ply_index import SCAN_METHOD_VERSION as PLY_SCAN_METHOD_VERSION
from cad.native.cad_native_gltf_scan import INDEX_METHOD_VERSION as GLTF_INDEX_METHOD_VERSION
from cad.native.cad_native_gltf_scan import SCAN_METHOD_VERSION as GLTF_SCAN_METHOD_VERSION
from cad.extraction.cad_extraction_promotion import (
    discard_staging,
    promote_staged_normalized,
    promote_staged_tables,
    stage_normalized_artifact,
)
from cad.schema.cad_schema import SCHEMA_VERSION, SCHEMAS


IterRows = Callable[[DocumentContext, str], Iterator[dict[str, Any]]]

PARSER_CONTRACT_VERSION = (
    f"ezdxf:{EZDXF_VERSION or 'unavailable'}|"
    f"dxf-scan:{DXF_SCAN_METHOD_VERSION}|dxf-index:{INDEX_METHOD_VERSION}|"
    f"binary-dxf:{BINARY_DXF_CANONICALIZATION_VERSION}|"
    f"step-scan:{STEP_SCAN_METHOD_VERSION}|step-index:{STEP_INDEX_METHOD_VERSION}|"
    f"stl-scan:{STL_SCAN_METHOD_VERSION}|stl-index:{STL_INDEX_METHOD_VERSION}|"
    f"obj-scan:{OBJ_SCAN_METHOD_VERSION}|obj-index:{OBJ_INDEX_METHOD_VERSION}|"
    f"ply-scan:{PLY_SCAN_METHOD_VERSION}|ply-index:{PLY_INDEX_METHOD_VERSION}|"
    f"gltf-scan:{GLTF_SCAN_METHOD_VERSION}|gltf-index:{GLTF_INDEX_METHOD_VERSION}"
)


def extraction_option_digest(tables: list[str]) -> str:
    return hashlib.sha256(canonical_json({
        "parserContractVersion": PARSER_CONTRACT_VERSION,
        "schemaVersion": SCHEMA_VERSION,
        "tables": tables,
    }).encode("utf-8")).hexdigest()[:16]


def extraction_target(artifact_root: Path, source_sha256: str, tables: list[str]) -> Path:
    return (
        Path(artifact_root)
        / source_sha256[:2]
        / source_sha256
        / extraction_option_digest(tables)
    )


def write_jsonl(path: Path, rows: Iterable[dict[str, Any]]) -> tuple[int, str, int]:
    """Atomically materialize canonical JSONL and return count, digest, and bytes."""
    temporary = path.with_name(f".{path.name}.{os.getpid()}.tmp")
    digest = hashlib.sha256()
    count = 0
    try:
        with temporary.open("wb") as stream:
            for row in rows:
                encoded = (canonical_json(row) + "\n").encode("utf-8")
                stream.write(encoded)
                digest.update(encoded)
                count += 1
            stream.flush()
            os.fsync(stream.fileno())
        replace_with_retry(temporary, path)
    except Exception:
        temporary.unlink(missing_ok=True)
        raise
    return count, digest.hexdigest(), path.stat().st_size


def extract_document(
    context: DocumentContext,
    tables: list[str],
    *,
    bridge_version: str,
    iter_rows: IterRows,
) -> dict[str, Any]:
    option_digest = extraction_option_digest(tables)
    target = extraction_target(context.artifact_root, context.source_sha256, tables)
    target.mkdir(parents=True, exist_ok=True)
    staging = target / f".staging.{os.getpid()}"
    staging.mkdir(exist_ok=True)
    try:
        artifacts = []
        for table in tables:
            path = staging / f"{table}.jsonl"
            row_count, content_digest, byte_size = write_jsonl(path, iter_rows(context, table))
            final = target / f"{table}.jsonl"
            artifacts.append({
                "artifactId": f"cad:{context.source_sha256}:{table}:{option_digest}",
                "kind": "snapshot_table",
                "name": f"CAD {table}",
                "entityRef": f"drawing:{context.source_sha256}/table:{table}",
                "table": table,
                "path": str(final),
                "uri": final.as_uri(),
                "mediaType": "application/x-ndjson",
                "byteSize": byte_size,
                "sha256": content_digest,
                "rowCount": row_count,
                "schema": SCHEMAS[table],
            })
        normalized = stage_normalized_artifact(context, staging, target, option_digest)
    except Exception:
        discard_staging(staging)
        raise
    promote_staged_tables(staging, artifacts)
    promote_staged_normalized(staging, normalized)
    manifest = extraction_manifest(context, artifacts, normalized, bridge_version)
    manifest_path = target / "manifest.json"
    write_manifest(manifest_path, manifest)
    discard_staging(staging)
    return {
        "ok": True,
        "operation": "extract",
        "drawingId": context.drawing_id,
        "sourceSha256": context.source_sha256,
        "manifestPath": str(manifest_path),
        "manifestUri": manifest_path.as_uri(),
        "manifestSha256": sha256_file(manifest_path),
        "artifacts": artifacts,
        "normalizedArtifact": normalized,
        "diagnostics": context.conversion_diagnostics,
    }


def write_manifest(manifest_path: Path, manifest: dict[str, Any]) -> None:
    """Atomically publish the extraction manifest with durability guarantees.

    The manifest is the publication contract: it is fsynced like the JSONL
    tables so a power event cannot leave an empty or partial manifest behind
    otherwise complete artifacts, and the rename tolerates transient locks.
    """
    manifest_bytes = (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    manifest_tmp = manifest_path.with_name(f".{manifest_path.name}.{os.getpid()}.tmp")
    try:
        with manifest_tmp.open("wb") as stream:
            stream.write(manifest_bytes)
            stream.flush()
            os.fsync(stream.fileno())
        replace_with_retry(manifest_tmp, manifest_path)
    except Exception:
        manifest_tmp.unlink(missing_ok=True)
        raise


def extraction_manifest(
    context: DocumentContext,
    artifacts: list[dict[str, Any]],
    normalized: dict[str, Any] | None,
    bridge_version: str,
) -> dict[str, Any]:
    return {
        "kind": "cad_extraction_manifest",
        "schemaVersion": SCHEMA_VERSION,
        "bridgeVersion": bridge_version,
        "generatedAt": datetime.fromtimestamp(
            context.source_path.stat().st_mtime,
            timezone.utc,
        ).isoformat().replace("+00:00", "Z"),
        "source": {
            "drawingId": context.drawing_id,
            "relativePath": context.relative_path,
            "fileName": context.source_path.name,
            "format": context.source_path.suffix.lower().lstrip("."),
            "byteSize": context.source_path.stat().st_size,
            "sha256": context.source_sha256,
        },
        "parser": {
            "contractVersion": PARSER_CONTRACT_VERSION,
            "ezdxfVersion": EZDXF_VERSION or "unknown",
            "libreDwgUsed": context.source_path.suffix.lower() == ".dwg",
            "backend": context.backend,
            "licenses": {
                "ezdxf": "MIT",
                "libredwg": "GPL-3.0-or-later",
                "foundryCadGeometryKernel": "proprietary",
            },
        },
        "artifacts": artifacts,
        "normalizedArtifact": normalized,
        "diagnostics": context.conversion_diagnostics,
    }
