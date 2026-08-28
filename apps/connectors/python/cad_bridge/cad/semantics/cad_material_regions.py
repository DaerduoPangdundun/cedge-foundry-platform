from __future__ import annotations

import hashlib
from typing import Any, Iterable

from cad.core.cad_common import canonical_json, normalize_string
from cad.geometry.cad_hatch_geometry import hatch_boundary_area

MATERIAL_REGION_METHOD_VERSION = "hatch-pattern-dictionary-v1"

HATCH_PATTERN_MATERIALS: dict[str, str] = {
    "SOLID": "solid_fill",
    "AR-CONC": "concrete",
    "AR-CONCF": "concrete",
    "AR-B816": "masonry_brick",
    "AR-B816C": "masonry_brick",
    "AR-BRELM": "masonry_brick",
    "AR-HBONE": "masonry_herringbone",
    "AR-PARQ1": "wood_parquet",
    "AR-RROOF": "roofing_shingles",
    "AR-RSHKE": "wood_shingle",
    "AR-SAND": "sand",
    "ANSI31": "metal_generic",
    "ANSI32": "metal_steel",
    "ANSI33": "metal_copper_alloy",
    "ANSI34": "insulation_soft",
    "ANSI35": "insulation_thermal",
    "ANSI36": "metal_lead_zinc",
    "ANSI37": "metal_lead_zinc",
    "ANSI38": "metal_aluminium",
    "EARTH": "earth_soil",
    "GRAVEL": "gravel",
    "CLAY": "earth_clay",
    "GRASS": "vegetation_grass",
}


def material_class_for_pattern(pattern_name: str) -> str | None:
    return HATCH_PATTERN_MATERIALS.get(normalize_string(str(pattern_name or "")).upper())


def material_region_rows(
    entities: Iterable[tuple[str, str, Any]],
    scale_to_meters: float | None,
    source_sha256: str,
    drawing_id: str,
) -> list[dict[str, Any]]:
    """Classify HATCH regions into material classes via pattern-name dictionary.

    Only patterns with a dictionary hit are emitted; unknown patterns stay out
    so downstream consumers can treat material areas as trustworthy sums.
    """
    rows: list[dict[str, Any]] = []
    for _container_type, container_name, entity in entities:
        try:
            if entity.dxftype() != "HATCH":
                continue
            pattern_name = normalize_string(str(getattr(entity.dxf, "pattern_name", "") or ""))
            material_class = material_class_for_pattern(pattern_name)
            if material_class is None:
                continue
            area_raw = hatch_boundary_area(entity)
        except Exception:
            continue
        if area_raw is None or area_raw <= 0.0:
            continue
        handle = str(getattr(entity.dxf, "handle", "") or "")
        region_id = "cad-material:" + hashlib.sha256(
            f"{source_sha256}:{container_name}:{handle}:HATCH".encode("utf-8")
        ).hexdigest()[:32]
        scale = scale_to_meters if scale_to_meters is not None and scale_to_meters > 0.0 else None
        evidence = {
            "sourceDrawingSha256": source_sha256,
            "patternName": pattern_name,
            "containerName": container_name,
            "areaRaw": round(area_raw, 6),
            "scaleToMeters": scale,
            "methodVersion": MATERIAL_REGION_METHOD_VERSION,
        }
        rows.append({
            "regionId": region_id,
            "drawingId": drawing_id,
            "handle": handle,
            "layer": normalize_string(str(getattr(entity.dxf, "layer", "0") or "0")),
            "containerName": container_name,
            "patternName": pattern_name,
            "materialClass": material_class,
            "areaRaw": round(area_raw, 6),
            "areaNormalizedM2": round(area_raw * scale * scale, 6) if scale else None,
            "methodVersion": MATERIAL_REGION_METHOD_VERSION,
            "evidenceJson": canonical_json(evidence),
        })
    rows.sort(key=lambda row: (row["materialClass"], -(row["areaRaw"]), row["regionId"]))
    return rows
