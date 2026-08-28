"""Compatibility exports for the canonical CAD scene subsystem.

Production modules should import the contract, record normalization, or
manifest assembly module directly. This facade remains for external callers
and tests that historically imported ``cad_scene``.
"""

from cad.scene.cad_scene_contract import (
    EZDXF_DISCRETIZED_TYPES,
    SCENE_CHUNK_RECORD_BUDGET,
    SCENE_FLATTEN_MIN_TOLERANCE,
    SCENE_FLATTEN_RELATIVE_TOLERANCE,
    SCENE_INDEX_ENTRY_BUDGET,
    SCENE_METHOD_VERSION,
    SCENE_PROTOCOL_VERSION,
    SCENE_UNSUPPORTED_SAMPLE_HANDLE_BUDGET,
    SUPPORTED_RECORD_KINDS,
)
from cad.scene.cad_scene_chunks import chunk_id_for, merge_bounds
from cad.scene.cad_scene_integrity import ranked_unsupported
from cad.scene.cad_scene_manifest import build_scene_analysis
from cad.scene.cad_scene_bounds import scene_record_bounds
from cad.scene.cad_scene_normalization import (
    dimension_segment_geometry,
    flatten_tolerance,
    polyline_scene_geometry,
    xy,
)
from cad.scene.cad_scene_projection import scene_record


__all__ = [
    "EZDXF_DISCRETIZED_TYPES",
    "SCENE_CHUNK_RECORD_BUDGET",
    "SCENE_FLATTEN_MIN_TOLERANCE",
    "SCENE_FLATTEN_RELATIVE_TOLERANCE",
    "SCENE_INDEX_ENTRY_BUDGET",
    "SCENE_METHOD_VERSION",
    "SCENE_PROTOCOL_VERSION",
    "SCENE_UNSUPPORTED_SAMPLE_HANDLE_BUDGET",
    "SUPPORTED_RECORD_KINDS",
    "build_scene_analysis",
    "chunk_id_for",
    "dimension_segment_geometry",
    "flatten_tolerance",
    "merge_bounds",
    "polyline_scene_geometry",
    "ranked_unsupported",
    "scene_record",
    "scene_record_bounds",
    "xy",
]
