from __future__ import annotations

import math
from typing import Any

from cad.native.cad_native_dxf_proxy_contract import PROXY_INTEGER_FIELDS, validate_proxy_invariants

METHOD_VERSION = "native-ascii-dxf-structural-scan.v3"

BOOLEAN_FIELDS = (
    "evenLineCount", "groupCodesValid", "sectionNestingValid", "utf8Valid", "hasNonAscii",
    "distributionTruncated", "binaryDxf", "headerValuesValid", "structureOk",
)
INTEGER_FIELDS = (
    "inputBytes", "lineCount", "tagCount", "zeroCodeTagCount", "entityRecordCount",
    "entitiesSectionRecordCount", "blocksSectionRecordCount", "handleCount",
    "layerReferenceCount", "sectionCount", "headerSectionCount",
    "entitiesSectionCount", "endSectionCount", "eofCount", "tagsAfterEof",
    "invalidGroupCodeLine", "invalidSectionNameCount", "invalidHeaderValueCount",
    "maximumLineBytes", "maximumValueBytes", *PROXY_INTEGER_FIELDS,
    "uniqueEntityTypeCount", "uniqueLayerCount",
)


def validated_dxf_scan_report(value: Any) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise RuntimeError("CAD native DXF scan response must be an object.")
    if value.get("methodVersion") != METHOD_VERSION:
        raise RuntimeError("CAD native DXF scan response has an unsupported methodVersion.")
    if value.get("format") != "ascii_dxf" or value.get("binaryDxf") is not False:
        raise RuntimeError("CAD native DXF scan response is not governed ASCII DXF v3.")
    acad_version = value.get("acadVersion")
    if not isinstance(acad_version, str) or len(acad_version) > 64:
        raise RuntimeError("CAD native DXF scan response has invalid acadVersion.")
    report: dict[str, Any] = {
        "methodVersion": METHOD_VERSION,
        "format": "ascii_dxf",
        "acadVersion": acad_version,
    }
    report["insUnits"] = _optional_integer(value, "insUnits", minimum=0, maximum=24)
    report["measurement"] = _optional_integer(value, "measurement", minimum=0, maximum=1)
    report["extMin"] = _optional_vector(value, "extMin")
    report["extMax"] = _optional_vector(value, "extMax")
    for field in INTEGER_FIELDS:
        item = value.get(field)
        if isinstance(item, bool) or not isinstance(item, int) or item < 0:
            raise RuntimeError(f"CAD native DXF scan response has invalid {field}.")
        report[field] = item
    for field in BOOLEAN_FIELDS:
        item = value.get(field)
        if not isinstance(item, bool):
            raise RuntimeError(f"CAD native DXF scan response has invalid {field}.")
        report[field] = item
    report["entityTypeCounts"] = _distribution(value, "entityTypeCounts")
    report["layerCounts"] = _distribution(value, "layerCounts")
    report["proxyClassIdCounts"] = _distribution(value, "proxyClassIdCounts")
    _validate_invariants(report)
    return report


def _optional_integer(
    value: dict[str, Any],
    field: str,
    *,
    minimum: int,
    maximum: int,
) -> int | None:
    item = value.get(field)
    if item is None:
        return None
    if isinstance(item, bool) or not isinstance(item, int) or not minimum <= item <= maximum:
        raise RuntimeError(f"CAD native DXF scan response has invalid {field}.")
    return item


def _optional_vector(value: dict[str, Any], field: str) -> list[float] | None:
    item = value.get(field)
    if item is None:
        return None
    if not isinstance(item, list) or len(item) != 3:
        raise RuntimeError(f"CAD native DXF scan response has invalid {field}.")
    result: list[float] = []
    for coordinate in item:
        if isinstance(coordinate, bool) or not isinstance(coordinate, (int, float)):
            raise RuntimeError(f"CAD native DXF scan response has invalid {field}.")
        parsed = float(coordinate)
        if not math.isfinite(parsed):
            raise RuntimeError(f"CAD native DXF scan response has invalid {field}.")
        result.append(parsed)
    return result


def _distribution(value: dict[str, Any], field: str) -> dict[str, int]:
    source = value.get(field)
    if not isinstance(source, dict) or len(source) > 256:
        raise RuntimeError(f"CAD native DXF scan response has invalid {field}.")
    result: dict[str, int] = {}
    for key, count in source.items():
        if not isinstance(key, str) or not key or len(key.encode("utf-8")) > 4096:
            raise RuntimeError(f"CAD native DXF scan response has invalid {field} key.")
        if isinstance(count, bool) or not isinstance(count, int) or count <= 0:
            raise RuntimeError(f"CAD native DXF scan response has invalid {field} count.")
        result[key] = count
    return result


def _validate_invariants(report: dict[str, Any]) -> None:
    if not report["structureOk"]:
        raise RuntimeError("CAD native DXF scan reported invalid structure with exit code zero.")
    if report["lineCount"] != report["tagCount"] * 2:
        raise RuntimeError("CAD native DXF scan line/tag counts are inconsistent.")
    if report["sectionCount"] != report["endSectionCount"] or report["eofCount"] != 1:
        raise RuntimeError("CAD native DXF scan section/EOF counts are inconsistent.")
    if report["entitiesSectionCount"] != 1:
        raise RuntimeError("CAD native DXF scan requires exactly one ENTITIES section.")
    if not report["headerValuesValid"] or report["invalidHeaderValueCount"] != 0:
        raise RuntimeError("CAD native DXF scan header values are invalid.")
    counted = report["entitiesSectionRecordCount"] + report["blocksSectionRecordCount"]
    if report["entityRecordCount"] != counted:
        raise RuntimeError("CAD native DXF scan entity section counts are inconsistent.")
    if len(report["entityTypeCounts"]) > report["uniqueEntityTypeCount"]:
        raise RuntimeError("CAD native DXF scan entity distribution is inconsistent.")
    if len(report["layerCounts"]) > report["uniqueLayerCount"]:
        raise RuntimeError("CAD native DXF scan layer distribution is inconsistent.")
    validate_proxy_invariants(report)
