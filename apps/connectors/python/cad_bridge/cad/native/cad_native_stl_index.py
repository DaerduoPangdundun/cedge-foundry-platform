from __future__ import annotations

import json
import math
import os
import struct
from collections.abc import Iterator
from pathlib import Path
from typing import Any, BinaryIO
from uuid import uuid4

from cad.core.cad_common import replace_with_retry, sha256_file
from cad.document.cad_process import resolved_command, subprocess_summary


SCAN_METHOD_VERSION = "native-stl-structural-scan.v1"
INDEX_METHOD_VERSION = "native-stl-facet-index.v1"
INDEX_MAGIC = b"CADSTL01"
HEADER = struct.Struct("<8sIIQQQQQII")
RECORD = struct.Struct("<QQQ13dHHI")
DIRECTORY = struct.Struct("<Q")
MAX_FACETS = 50_000_000


def native_stl_index(path: Path, index_path: Path) -> dict[str, Any]:
    configured = os.environ.get("CAD_NATIVE_GEOMETRY_KERNEL_PATH", "").strip()
    executable = resolved_command(configured or None)
    if executable is None:
        raise RuntimeError("CAD native STL indexing requires the geometry kernel.")
    before = sha256_file(path)
    index_path.parent.mkdir(parents=True, exist_ok=True)
    temporary = index_path.parent / f".{index_path.name}.{os.getpid()}.{uuid4().hex}.tmp"
    try:
        code, stdout, stderr = subprocess_summary(
            [str(executable), "--index-stl", str(path), str(temporary)],
            _bounded_timeout(os.environ.get("CAD_NATIVE_GEOMETRY_TIMEOUT_SECONDS")),
        )
        after = sha256_file(path)
        if before != after:
            raise RuntimeError("CAD source changed during native STL indexing.")
        if code != 0:
            raise RuntimeError(
                "CAD native STL indexing failed: "
                + (stderr.strip() or stdout.strip() or f"exit {code}")
            )
        try:
            report = _validated_report(json.loads(stdout))
        except (TypeError, ValueError) as exc:
            raise RuntimeError("CAD native STL index returned invalid JSON metrics.") from exc
        if report["inputBytes"] != path.stat().st_size:
            raise RuntimeError("CAD STL source size changed during indexing.")
        summary = validate_stl_index(temporary, report)
        replace_with_retry(temporary, index_path)
        report.update({
            "sourceSha256": after,
            "facetIndexSha256": sha256_file(index_path),
            "facetIndexSummary": summary,
        })
        return report
    finally:
        temporary.unlink(missing_ok=True)


def _validated_report(value: Any) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise RuntimeError("CAD native STL response must be an object.")
    if value.get("methodVersion") != SCAN_METHOD_VERSION or value.get("indexMethodVersion") != INDEX_METHOD_VERSION:
        raise RuntimeError("CAD native STL method version is unsupported.")
    if value.get("structureOk") is not True or value.get("scanComplete") is not True or value.get("facetIndexComplete") is not True:
        raise RuntimeError("CAD native STL structural or index evidence is incomplete.")
    result = dict(value)
    for field in (
        "inputBytes", "facetCount", "degenerateFacetCount", "inconsistentNormalCount",
        "invalidRecordCount", "maximumLineBytes", "facetIndexRecordCount",
        "facetIndexBytes", "facetIndexPayloadBytes", "facetIndexDirectoryBytes",
    ):
        item = value.get(field)
        if isinstance(item, bool) or not isinstance(item, int) or item < 0:
            raise RuntimeError(f"CAD native STL response has invalid {field}.")
    if value["facetCount"] != value["facetIndexRecordCount"] or value["invalidRecordCount"] != 0:
        raise RuntimeError("CAD native STL facet counts are inconsistent.")
    if value.get("format") not in {"ascii", "binary"} or value.get("boundsPresent") is not True:
        raise RuntimeError("CAD native STL format or bounds evidence is invalid.")
    for field in ("surfaceArea",):
        if isinstance(value.get(field), bool) or not isinstance(value.get(field), (int, float)) or not math.isfinite(value[field]) or value[field] < 0:
            raise RuntimeError(f"CAD native STL response has invalid {field}.")
    for field in ("boundsMin", "boundsMax"):
        point = value.get(field)
        if not isinstance(point, list) or len(point) != 3 or any(isinstance(item, bool) or not isinstance(item, (int, float)) or not math.isfinite(item) for item in point):
            raise RuntimeError(f"CAD native STL response has invalid {field}.")
    return result


def _read_header(stream: BinaryIO, path: Path) -> tuple[Any, ...]:
    raw = stream.read(HEADER.size)
    if len(raw) != HEADER.size:
        raise RuntimeError("CAD native STL facet index header is truncated.")
    header = HEADER.unpack(raw)
    magic, version, header_bytes, count, _input, payload, directory_offset, directory_bytes, flags, reserved = header
    if magic != INDEX_MAGIC or version != 1 or header_bytes != HEADER.size or count > MAX_FACETS or flags != 3 or reserved != 0:
        raise RuntimeError("CAD native STL facet index header is invalid.")
    if payload != count * RECORD.size or directory_offset != HEADER.size + payload or directory_bytes != count * DIRECTORY.size or path.stat().st_size != directory_offset + directory_bytes:
        raise RuntimeError("CAD native STL facet index size is inconsistent.")
    return header


def _read_offsets(stream: BinaryIO, header: tuple[Any, ...]) -> list[int]:
    stream.seek(header[6])
    offsets = []
    for _ in range(header[3]):
        raw = stream.read(DIRECTORY.size)
        if len(raw) != DIRECTORY.size:
            raise RuntimeError("CAD native STL facet index directory is truncated.")
        offsets.append(DIRECTORY.unpack(raw)[0])
    expected = [HEADER.size + ordinal * RECORD.size for ordinal in range(header[3])]
    if offsets != expected:
        raise RuntimeError("CAD native STL facet index directory is invalid.")
    return offsets


def _records(path: Path) -> Iterator[dict[str, Any]]:
    with path.open("rb") as stream:
        header = _read_header(stream, path)
        offsets = _read_offsets(stream, header)
        previous_end = 0
        for ordinal, offset in enumerate(offsets):
            stream.seek(offset)
            raw = stream.read(RECORD.size)
            if len(raw) != RECORD.size:
                raise RuntimeError("CAD native STL facet index record is truncated.")
            values = RECORD.unpack(raw)
            record_ordinal, start, end = values[:3]
            coordinates = values[3:15]
            area, attribute, flags, reserved = values[15:]
            if record_ordinal != ordinal or start >= end or start < previous_end or end > header[4] or any(not math.isfinite(item) for item in (*coordinates, area)) or area < 0 or attribute < 0 or flags & ~3 or reserved != 0:
                raise RuntimeError("CAD native STL facet index record is invalid.")
            previous_end = end
            yield {
                "ordinal": ordinal,
                "startByte": start,
                "endByte": end,
                "byteLength": end - start,
                "normalX": coordinates[0], "normalY": coordinates[1], "normalZ": coordinates[2],
                "vertex0X": coordinates[3], "vertex0Y": coordinates[4], "vertex0Z": coordinates[5],
                "vertex1X": coordinates[6], "vertex1Y": coordinates[7], "vertex1Z": coordinates[8],
                "vertex2X": coordinates[9], "vertex2Y": coordinates[10], "vertex2Z": coordinates[11],
                "area": area,
                "attribute": attribute,
                "degenerate": bool(flags & 1),
                "normalConsistent": bool(flags & 2),
            }


def validate_stl_index(path: Path, report: dict[str, Any]) -> dict[str, Any]:
    records = list(_records(path))
    with path.open("rb") as stream:
        header = _read_header(stream, path)
    area = sum(record["area"] for record in records)
    degenerate = sum(record["degenerate"] for record in records)
    inconsistent = sum(not record["normalConsistent"] for record in records)
    tolerance = max(1e-12, abs(float(report["surfaceArea"])) * 1e-12)
    if header[3] != report["facetIndexRecordCount"] or header[4] != report["inputBytes"] or header[5] != report["facetIndexPayloadBytes"] or header[7] != report["facetIndexDirectoryBytes"] or path.stat().st_size != report["facetIndexBytes"]:
        raise RuntimeError("CAD native STL facet index does not match its scan report.")
    if abs(area - float(report["surfaceArea"])) > tolerance or degenerate != report["degenerateFacetCount"] or inconsistent != report["inconsistentNormalCount"]:
        raise RuntimeError("CAD native STL facet index geometry metrics are inconsistent.")
    return {"recordCount": len(records), "surfaceArea": area, "degenerateFacetCount": degenerate}


def iter_stl_facets(path: Path, drawing_id: str) -> Iterator[dict[str, Any]]:
    for record in _records(path):
        yield {"drawingId": drawing_id, **record}


def _bounded_timeout(value: str | None) -> int:
    try:
        parsed = int(value or "120")
    except ValueError:
        parsed = 120
    return max(1, min(900, parsed))
