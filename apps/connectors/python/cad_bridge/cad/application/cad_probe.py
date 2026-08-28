from __future__ import annotations

import os
import shutil
import sys
from pathlib import Path
from typing import Any, Iterable

from cad.document.cad_document_paths import SUPPORTED_EXTENSIONS
from cad.document.cad_process import resolved_command, subprocess_summary


def _required_string(request: dict[str, Any], name: str) -> str:
    value = request.get(name)
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"CAD bridge request requires non-empty {name}.")
    return value.strip()


def probe_runtime(
    request: dict[str, Any],
    *,
    bridge_version: str,
    schema_version: str,
    table_names: Iterable[str],
    ezdxf_version: str | None,
    ezdxf_import_error: Exception | None,
) -> dict[str, Any]:
    source_root = Path(_required_string(request, "sourceRoot")).expanduser().resolve(strict=True)
    artifact_root = Path(_required_string(request, "artifactRoot")).expanduser().resolve()
    artifact_root.mkdir(parents=True, exist_ok=True)
    diagnostics: list[str] = []
    dwgread = resolved_command(str(request.get("dwgreadPath") or "").strip() or None)
    dwgread_version = None
    if dwgread is not None:
        try:
            code, stdout, stderr = subprocess_summary([str(dwgread), "--version"], 10)
            dwgread_version = (stdout.strip() or stderr.strip() or f"exit:{code}")[:500]
        except Exception as exc:
            diagnostics.append(str(exc))
    native_geometry = resolved_command(os.environ.get("CAD_NATIVE_GEOMETRY_KERNEL_PATH"))
    native_required = os.environ.get("CAD_NATIVE_GEOMETRY_REQUIRED", "").strip().casefold() in {
        "1", "true", "yes", "on",
    }
    native_version = None
    native_ready = False
    if native_geometry is not None:
        try:
            code, stdout, stderr = subprocess_summary([str(native_geometry), "--probe"], 10)
            native_version = (stdout.strip() or stderr.strip() or f"exit:{code}")[:500]
            native_ready = code == 0 and all(
                capability in native_version
                for capability in (
                    "protocol/1",
                    "segment-topology",
                    "stream-normalize-crcrlf",
                    "dxf-scan-ascii-v3",
                    "dxf-entity-index-v2",
                    "dxf-proxy-evidence-v1",
                    "step-spf-index-v1",
                    "stl-facet-index-v1",
                    "obj-triangle-index-v1",
                    "ply-mesh-index-v1",
                    "gltf2-structural-scan-v1",
                    "gltf2-geometry-index-v2",
                    "block-footprint-contacts-v1",
                    "curve-topology-v1",
                )
            )
            if not native_ready:
                diagnostics.append("native CAD kernel probe lacks required parsing capabilities")
        except Exception as exc:
            diagnostics.append(f"native geometry kernel probe failed: {exc}")
    try:
        artifact_root_free_bytes = shutil.disk_usage(artifact_root).free
    except OSError as exc:
        artifact_root_free_bytes = None
        diagnostics.append(f"disk usage unavailable: {exc}")
    return {
        "ok": ezdxf_import_error is None and source_root.is_dir() and artifact_root.is_dir()
        and (native_ready or not native_required),
        "operation": "probe",
        "bridgeVersion": bridge_version,
        "schemaVersion": schema_version,
        "pythonVersion": sys.version.split()[0],
        "ezdxfVersion": ezdxf_version,
        "ezdxfReady": ezdxf_import_error is None,
        "dwgreadPath": str(dwgread) if dwgread is not None else None,
        "dwgreadReady": dwgread is not None,
        "dwgreadVersion": dwgread_version,
        "nativeGeometryPath": str(native_geometry) if native_geometry is not None else None,
        "nativeGeometryReady": native_ready,
        "nativeGeometryRequired": native_required,
        "nativeGeometryVersion": native_version,
        "documentBackendPolicy": "canonical_dxf_step_mesh_and_gltf2",
        "degradedDocumentBackendAllowed": False,
        "artifactRootFreeBytes": artifact_root_free_bytes,
        "sourceRoot": str(source_root),
        "artifactRoot": str(artifact_root),
        "supportedExtensions": sorted(SUPPORTED_EXTENSIONS),
        "tables": list(table_names),
        "licenses": {
            "ezdxf": "MIT",
            "libredwg": "GPL-3.0-or-later",
            "foundryCadGeometryKernel": "proprietary",
        },
        "diagnostics": [
            *diagnostics,
            *([f"ezdxf import failed: {ezdxf_import_error}"] if ezdxf_import_error is not None else []),
        ],
    }
