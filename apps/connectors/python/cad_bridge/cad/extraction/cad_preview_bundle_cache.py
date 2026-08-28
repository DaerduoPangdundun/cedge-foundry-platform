from __future__ import annotations

import gzip
import hashlib
import json
import os
from pathlib import Path
from typing import Any

from cad.core.cad_common import canonical_json
from cad.core.cad_source_identity import source_content_sha256
from cad.document.cad_document_paths import SUPPORTED_EXTENSIONS, resolve_inside
from cad.extraction.cad_extraction_artifacts import PARSER_CONTRACT_VERSION
from cad.schema.cad_schema import SCHEMA_VERSION


MAX_CACHE_BYTES = 16 * 1024 * 1024


def _source_and_target(
    request: dict[str, Any], bridge_version: str
) -> tuple[str, str, Path] | None:
    try:
        _root, source = resolve_inside(
            str(request.get("sourceRoot") or ""),
            str(request.get("file") or ""),
            must_exist=True,
        )
        if not source.is_file() or source.suffix.lower() not in SUPPORTED_EXTENSIONS:
            return None
        source_sha256 = source_content_sha256(source)
        options = canonical_json({
            "bridgeVersion": bridge_version,
            "parserContractVersion": PARSER_CONTRACT_VERSION,
            "schemaVersion": SCHEMA_VERSION,
            "tables": request.get("tables"),
            "tableLimits": request.get("tableLimits"),
            "limit": request.get("limit"),
        })
        options_sha256 = hashlib.sha256(options.encode("utf-8")).hexdigest()
        artifact_root = Path(str(request.get("artifactRoot") or "")).expanduser().resolve()
        target = (
            artifact_root / "_preview_bundle_cache" / source_sha256[:2]
            / source_sha256 / bridge_version / f"{options_sha256}.json.gz"
        )
        return source_sha256, options_sha256, target
    except (OSError, RuntimeError, TypeError, ValueError):
        return None


def load_preview_bundle(
    request: dict[str, Any], *, bridge_version: str
) -> dict[str, Any] | None:
    resolved = _source_and_target(request, bridge_version)
    if resolved is None:
        return None
    source_sha256, options_sha256, target = resolved
    try:
        if target.stat().st_size > MAX_CACHE_BYTES:
            return None
        envelope = json.loads(gzip.decompress(target.read_bytes()).decode("utf-8"))
        response = envelope.get("response") if isinstance(envelope, dict) else None
        if not isinstance(response, dict):
            return None
        payload = canonical_json(response)
        if (
            envelope.get("kind") != "cad_preview_bundle_cache"
            or envelope.get("bridgeVersion") != bridge_version
            or envelope.get("schemaVersion") != SCHEMA_VERSION
            or envelope.get("parserContractVersion") != PARSER_CONTRACT_VERSION
            or envelope.get("sourceSha256") != source_sha256
            or envelope.get("optionsSha256") != options_sha256
            or envelope.get("payloadSha256") != hashlib.sha256(payload.encode("utf-8")).hexdigest()
        ):
            return None
        reused_message = "Reused verified content-addressed CAD preview bundle cache."
        diagnostics = [*list(response.get("diagnostics") or []), reused_message]
        previews = response.get("previews")
        reused_previews = {
            table: {
                **preview,
                "diagnostics": [*list(preview.get("diagnostics") or []), reused_message],
                "reused": True,
            }
            for table, preview in previews.items()
            if isinstance(preview, dict)
        } if isinstance(previews, dict) else previews
        return {
            **response,
            "diagnostics": diagnostics,
            "previews": reused_previews,
            "reused": True,
        }
    except (OSError, ValueError, TypeError, gzip.BadGzipFile):
        return None


def save_preview_bundle(
    request: dict[str, Any], response: dict[str, Any], *, bridge_version: str
) -> None:
    resolved = _source_and_target(request, bridge_version)
    if resolved is None:
        return
    source_sha256, options_sha256, target = resolved
    if response.get("sourceSha256") != source_sha256:
        return
    payload = canonical_json(response)
    envelope = {
        "kind": "cad_preview_bundle_cache",
        "bridgeVersion": bridge_version,
        "schemaVersion": SCHEMA_VERSION,
        "parserContractVersion": PARSER_CONTRACT_VERSION,
        "sourceSha256": source_sha256,
        "optionsSha256": options_sha256,
        "payloadSha256": hashlib.sha256(payload.encode("utf-8")).hexdigest(),
        "response": response,
    }
    target.parent.mkdir(parents=True, exist_ok=True)
    temporary = target.with_name(f".{target.name}.{os.getpid()}.tmp")
    try:
        temporary.write_bytes(gzip.compress(canonical_json(envelope).encode("utf-8"), mtime=0))
        os.replace(temporary, target)
    finally:
        temporary.unlink(missing_ok=True)
