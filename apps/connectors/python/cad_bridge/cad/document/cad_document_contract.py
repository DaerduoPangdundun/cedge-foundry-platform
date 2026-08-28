from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any


@dataclass
class DocumentContext:
    source_root: Path
    source_path: Path
    relative_path: str
    artifact_root: Path
    parsed_path: Path
    source_sha256: str
    drawing_id: str
    recovered: bool
    audit_fix_count: int
    audit_removed_entity_count: int
    audit_error_count: int
    conversion_diagnostics: list[str]
    backend: str
    doc: Any
    native_dxf_scan: dict[str, Any] | None = None
    native_dxf_index_path: Path | None = None
    native_step_scan: dict[str, Any] | None = None
    native_step_index_path: Path | None = None
    native_mesh_scan: dict[str, Any] | None = None
    native_mesh_index_path: Path | None = None
    native_gltf_scan: dict[str, Any] | None = None
    dim_scale_ratio: float | None = None
    dim_scale_sample_count: int = 0
    cached_quantity_analysis: tuple[list[dict[str, Any]], dict[str, Any]] | None = None
    cached_scene_analysis: tuple[dict[str, Any], list[dict[str, Any]]] | None = None
    cached_spatial_evidence_analysis: tuple[list[dict[str, Any]], dict[str, Any]] | None = None
    cached_opening_analysis: tuple[list[dict[str, Any]], list[dict[str, Any]]] | None = None
    cached_topology_analysis: tuple[list[dict[str, Any]], dict[str, Any]] | None = None
