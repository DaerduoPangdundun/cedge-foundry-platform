"""Compatibility facade for the split CAD geometry subsystems.

Production modules should import the specific backend or planar module they own.
"""

from cad.backend.cad_ezdxf_geometry import (
    entity_area,
    entity_bounds,
    entity_geometry,
    entity_length,
    entity_text,
    lwpolyline_geometry,
    plain_text,
    polyline_geometry,
    spline_flatten_distance,
    spline_flattened_length,
)
from cad.geometry.cad_hatch_geometry import (
    HATCH_FLATTEN_SAGITTA,
    hatch_arc_edge_points,
    hatch_boundary_area,
    hatch_boundary_triplets,
    hatch_outer_boundary_triplets,
)
from cad.geometry.cad_planar_geometry import (
    bulge_segment_length,
    bulge_segment_signed_area,
    closed_outline_area,
    ellipse_axis_lengths,
    ellipse_perimeter,
    normalized_ellipse_sweep,
    point,
    polygon_signed_area,
    polyline_triplets,
    segment_chain_length,
)

__all__ = [
    "HATCH_FLATTEN_SAGITTA",
    "bulge_segment_length",
    "bulge_segment_signed_area",
    "closed_outline_area",
    "ellipse_axis_lengths",
    "ellipse_perimeter",
    "entity_area",
    "entity_bounds",
    "entity_geometry",
    "entity_length",
    "entity_text",
    "hatch_arc_edge_points",
    "hatch_boundary_area",
    "hatch_boundary_triplets",
    "hatch_outer_boundary_triplets",
    "lwpolyline_geometry",
    "normalized_ellipse_sweep",
    "plain_text",
    "point",
    "polygon_signed_area",
    "polyline_geometry",
    "polyline_triplets",
    "segment_chain_length",
    "spline_flatten_distance",
    "spline_flattened_length",
]
