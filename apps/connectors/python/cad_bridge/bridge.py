from __future__ import annotations

import argparse
import json
import sys
from typing import Any, Iterator

from cad.core.cad_common import (
    block_definition_family,
    degraded_evaluation_diagnostics,
    reset_degraded_evaluations,
    reset_unicode_replacement_count,
    sanitize_unicode,
    sha256_file,
    unicode_replacement_count,
)
from cad.document.cad_document import open_document
from cad.document.cad_document_contract import DocumentContext
from cad.application.cad_probe import probe_runtime
from cad.document.cad_document_paths import SUPPORTED_EXTENSIONS
from cad.extraction.cad_cached_views import cached_table_view, resolve_verified_extraction
from cad.document.cad_ezdxf_document import (
    EZDXF_IMPORT_ERROR,
    EZDXF_VERSION,
    detected_utf8_dxf_encoding,
)
from cad.semantics.cad_annotation_specs import ANNOTATION_SPEC_METHOD_VERSION
from cad.backend.cad_ezdxf_entity_rows import ezdxf_entity_identity as entity_identity
from cad.scene.cad_ezdxf_inline_scene import build_ezdxf_inline_scene
from cad.scene.cad_inline_scene_protocol import empty_inline_scene
from cad.application.cad_operations import CadOperations
from cad.extraction.cad_preview_bundle_cache import load_preview_bundle, save_preview_bundle
from cad.semantics.cad_leader_contract import LEADER_ASSOCIATION_METHOD_VERSION
from cad.quantity.cad_quantity_contract import QUANTITY_PRIMITIVE_METHOD_VERSION, TAKEOFF_SUMMARY_METHOD_VERSION
from cad.raster.cad_raster_references import RASTER_METHOD_VERSION
from cad.application.cad_row_router import CadRowRouter
from cad.schema.cad_schema import SCHEMA_VERSION, TABLE_NAMES
from cad.semantics.cad_spaces import SPACE_METHOD_VERSION
from cad.semantics.cad_spatial_evidence_contract import MAX_RELATIONS_PER_ANNOTATION
from cad.semantics.cad_spatial_evidence_contract import SPATIAL_EVIDENCE_METHOD_VERSION
from cad.quantity.cad_spec_quantities import SPEC_TAKEOFF_METHOD_VERSION
from cad.semantics.cad_symbol_candidates import SYMBOL_CANDIDATE_METHOD_VERSION
from cad.topology.cad_topology_contract import (
    TOPOLOGY_BLOCK_MAX_CONTACTS_PER_INSTANCE,
    TOPOLOGY_EVIDENCE_METHOD_VERSION,
)
from cad.topology.cad_topology_paths import TOPOLOGY_SEGMENT_GRID_MAX_SAMPLES
from cad.semantics.cad_walls import WALL_METHOD_VERSION

BRIDGE_VERSION = "2026-08-24.cad-bridge.v49"
MAX_REQUEST_BYTES = 1024 * 1024


def load_document(request: dict[str, Any]) -> DocumentContext:
    return open_document(
        source_root_value=required_string(request, "sourceRoot"),
        source_value=required_string(request, "file"),
        artifact_root_value=required_string(request, "artifactRoot"),
        dwgread_value=optional_string(request, "dwgreadPath"),
        timeout_seconds=bounded_int(request.get("timeoutSeconds"), 5, 900, 120),
    )


def reusable_extraction_from_request(
    request: dict[str, Any],
    tables: list[str],
) -> dict[str, Any] | None:
    """Verify prior extraction artifacts without parsing the document."""
    return resolve_verified_extraction(request, tables, bridge_version=BRIDGE_VERSION)


def drawing_scene(context: DocumentContext) -> dict[str, Any]:
    try:
        if context.backend == "ezdxf":
            return build_ezdxf_inline_scene(context)
        return empty_inline_scene("The canonical CAD scene compiler requires a supported document backend.")
    except Exception as exc:
        return empty_inline_scene(f"CAD scene compilation failed: {type(exc).__name__}: {exc}")


ROW_ROUTER = CadRowRouter(
    parser_version=BRIDGE_VERSION,
    scene_builder=drawing_scene,
    entity_identity=entity_identity,
)


def iter_rows(context: DocumentContext, table: str) -> Iterator[dict[str, Any]]:
    """Compatibility entry point for bridge callers and focused tests."""
    yield from ROW_ROUTER.iter_rows(context, table)


# Keep the small legacy surface while domain ownership lives in CadRowRouter.
space_rows = ROW_ROUTER.space_rows
title_block_rows = ROW_ROUTER.title_block_rows
leader_association_rows = ROW_ROUTER.leader_association_rows
wall_rows = ROW_ROUTER.wall_rows


CAD_OPERATIONS = CadOperations(
    bridge_version=BRIDGE_VERSION,
    load_document=load_document,
    iter_rows=iter_rows,
    reuse_probe=reusable_extraction_from_request,
    cached_preview=lambda request, table: cached_table_view(
        request, table, bridge_version=BRIDGE_VERSION
    ),
)


def probe_operation(request: dict[str, Any]) -> dict[str, Any]:
    return probe_runtime(
        request,
        bridge_version=BRIDGE_VERSION,
        schema_version=SCHEMA_VERSION,
        table_names=TABLE_NAMES,
        ezdxf_version=EZDXF_VERSION,
        ezdxf_import_error=EZDXF_IMPORT_ERROR,
    )


def dispatch(request: dict[str, Any]) -> dict[str, Any]:
    reset_unicode_replacement_count()
    reset_degraded_evaluations()
    operation = required_string(request, "operation")
    if operation == "probe":
        result = probe_operation(request)
    elif operation == "inspect":
        result = CAD_OPERATIONS.inspect(request)
    elif operation == "preview":
        result = CAD_OPERATIONS.preview(request)
    elif operation == "preview_bundle":
        result = load_preview_bundle(request, bridge_version=BRIDGE_VERSION)
        if result is None:
            result = CAD_OPERATIONS.preview_bundle(request)
            save_preview_bundle(request, result, bridge_version=BRIDGE_VERSION)
    elif operation == "extract":
        result = CAD_OPERATIONS.extract(request)
    elif operation == "maintain":
        result = maintain_operation(request)
    else:
        raise ValueError(f"Unsupported CAD bridge operation: {operation}")
    diagnostics = result.setdefault("diagnostics", [])
    replacement_count = unicode_replacement_count()
    if replacement_count:
        diagnostics.append(
            f"Normalized {replacement_count} invalid UTF-16 surrogate occurrence(s) to U+FFFD."
        )
    diagnostics.extend(degraded_evaluation_diagnostics())
    return result


def maintain_operation(request: dict[str, Any]) -> dict[str, Any]:
    from cad.extraction.cad_artifact_retention import sweep_extraction_artifacts

    return sweep_extraction_artifacts(
        required_string(request, "artifactRoot"),
        keep_generations_per_source=bounded_int(
            request.get("keepGenerationsPerSource"), 1, 8, 2
        ),
        generation_grace_seconds=bounded_int(
            request.get("generationGraceSeconds"), 0, 2_592_000, 3_600
        ),
        tmp_grace_seconds=bounded_int(request.get("tmpGraceSeconds"), 0, 2_592_000, 3_600),
        dry_run=request.get("dryRun") is not False,
    )


def required_string(request: dict[str, Any], name: str) -> str:
    value = request.get(name)
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"CAD bridge request requires non-empty {name}.")
    return value.strip()


def optional_string(request: dict[str, Any], name: str) -> str | None:
    value = request.get(name)
    return value.strip() if isinstance(value, str) and value.strip() else None


def bounded_int(value: Any, minimum: int, maximum: int, default: int) -> int:
    try:
        parsed = int(value)
    except (TypeError, ValueError):
        return default
    return max(minimum, min(maximum, parsed))


def json_rpc() -> int:
    raw = sys.stdin.buffer.read(MAX_REQUEST_BYTES + 1)
    if len(raw) > MAX_REQUEST_BYTES:
        response = {
            "ok": False,
            "error": {
                "code": "request_too_large",
                "message": "CAD bridge request exceeded 1 MiB.",
            },
        }
    else:
        try:
            value = json.loads(raw.decode("utf-8"))
            if not isinstance(value, dict):
                raise ValueError("CAD bridge request must be a JSON object.")
            response = dispatch(value)
        except Exception as exc:
            response = {
                "ok": False,
                "error": {
                    "code": "cad_bridge_failed",
                    "message": str(exc),
                    "type": type(exc).__name__,
                },
            }
    sys.stdout.write(json.dumps(sanitize_unicode(response), ensure_ascii=False, separators=(",", ":")))
    sys.stdout.write("\n")
    return 0


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="strict")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(description="Open-source Foundry CAD parsing bridge")
    parser.add_argument(
        "--json-rpc",
        action="store_true",
        help="Read one JSON request from stdin and write one JSON response to stdout",
    )
    args = parser.parse_args()
    if not args.json_rpc:
        parser.error("--json-rpc is required")
    return json_rpc()


if __name__ == "__main__":
    raise SystemExit(main())
