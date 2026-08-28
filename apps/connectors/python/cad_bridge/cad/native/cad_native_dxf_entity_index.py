from __future__ import annotations

from collections import Counter
from collections.abc import Iterator
from pathlib import Path
from typing import Any

from cad.core.cad_common import sha256_file
from cad.native.cad_native_dxf_entity_index_format import (
    DIRECTORY_ENTRY,
    HEADER,
    INDEX_MAGIC,
    INDEX_METHOD_VERSION,
    INDEX_VERSION,
    MAX_ENTITY_SLICE_BYTES,
    RECORD,
    SECTION_NAMES,
    bind_index_to_scan,
    read_directory,
    read_header,
    read_record,
    read_records,
)


def validated_native_dxf_entity_index_fields(value: Any) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise RuntimeError("CAD native DXF entity index response must be an object.")
    if value.get("entityIndexMethodVersion") != INDEX_METHOD_VERSION:
        raise RuntimeError("CAD native DXF entity index methodVersion is unsupported.")
    if value.get("entityIndexComplete") is not True:
        raise RuntimeError("CAD native DXF entity index is incomplete.")
    result: dict[str, Any] = {
        "entityIndexMethodVersion": INDEX_METHOD_VERSION,
        "entityIndexComplete": True,
    }
    for field in (
        "entityIndexRecordCount", "entityIndexBytes",
        "entityIndexPayloadBytes", "entityIndexDirectoryBytes",
    ):
        item = value.get(field)
        if isinstance(item, bool) or not isinstance(item, int) or item < 0:
            raise RuntimeError(f"CAD native DXF entity index response has invalid {field}.")
        result[field] = item
    if result["entityIndexRecordCount"] != value.get("entityRecordCount"):
        raise RuntimeError("CAD native DXF entity index record count is inconsistent.")
    return result


def validate_native_dxf_entity_index(
    path: Path,
    scan_report: dict[str, Any],
) -> dict[str, int]:
    """Validate the complete C++ index and bind it to its scan evidence."""
    type_counts: Counter[str] = Counter()
    layer_counts: Counter[str] = Counter()
    section_counts: Counter[int] = Counter()
    tag_count = 0
    handle_count = 0
    with path.open("rb") as stream:
        header = read_header(stream, path)
        directory = read_directory(stream, header)
        for record in read_records(stream, header, directory, bool(scan_report["utf8Valid"])):
            type_counts[record["entityType"]] += 1
            layer_counts[record["layer"]] += 1
            section_counts[record["sectionCode"]] += 1
            tag_count += record["tagCount"]
            handle_count += bool(record["handle"])
    bind_index_to_scan(path, header, section_counts, type_counts, layer_counts, scan_report)
    return {
        "recordCount": header[3],
        "indexBytes": path.stat().st_size,
        "payloadBytes": header[5],
        "directoryBytes": header[7],
        "tagCount": tag_count,
        "handleCount": handle_count,
        "entitiesSectionRecordCount": section_counts[1],
        "blocksSectionRecordCount": section_counts[2],
    }


def iter_native_dxf_entity_index(
    path: Path,
    *,
    drawing_id: str,
    utf8_valid: bool,
) -> Iterator[dict[str, Any]]:
    with path.open("rb") as stream:
        header = read_header(stream, path)
        directory = read_directory(stream, header)
        for record in read_records(stream, header, directory, utf8_valid):
            yield {
                "drawingId": drawing_id,
                "ordinal": record["ordinal"],
                "startByte": record["startByte"],
                "endByte": record["endByte"],
                "byteLength": record["byteLength"],
                "section": SECTION_NAMES[record["sectionCode"]],
                "containerName": record["containerName"],
                "entityType": record["entityType"],
                "handle": record["handle"],
                "ownerHandle": record["ownerHandle"],
                "layer": record["layer"],
                "tagCount": record["tagCount"],
            }


def read_native_dxf_entity_index_record(
    path: Path,
    ordinal: int,
    *,
    utf8_valid: bool,
) -> dict[str, Any]:
    """Read one entity record through the v2 O(1) directory."""
    if isinstance(ordinal, bool) or not isinstance(ordinal, int) or ordinal < 0:
        raise ValueError("CAD native DXF entity index ordinal must be a non-negative integer.")
    with path.open("rb") as stream:
        header = read_header(stream, path)
        if ordinal >= header[3]:
            raise IndexError("CAD native DXF entity index ordinal is out of range.")
        directory = read_directory(stream, header)
        stream.seek(directory[ordinal])
        record = read_record(stream, ordinal, header[4], utf8_valid)
        expected_end = directory[ordinal + 1] if ordinal + 1 < len(directory) else header[6]
        if stream.tell() != expected_end:
            raise RuntimeError("CAD native DXF entity index directory boundary is inconsistent.")
        return record


def read_native_dxf_entity_slice(
    dxf_path: Path,
    record: dict[str, Any],
    *,
    expected_source_sha256: str,
    max_bytes: int = MAX_ENTITY_SLICE_BYTES,
) -> bytes:
    """Read exact source bytes governed by a validated v2 record and source hash."""
    start = record.get("startByte")
    end = record.get("endByte")
    if (
        isinstance(start, bool) or isinstance(end, bool)
        or not isinstance(start, int) or not isinstance(end, int)
        or start < 0 or end <= start or end - start > max_bytes
    ):
        raise RuntimeError("CAD native DXF entity byte range is invalid or exceeds the safety limit.")
    if len(expected_source_sha256) != 64 or sha256_file(dxf_path) != expected_source_sha256:
        raise RuntimeError("CAD native DXF entity source identity is inconsistent.")
    if dxf_path.stat().st_size < end:
        raise RuntimeError("CAD native DXF entity byte range exceeds its source file.")
    with dxf_path.open("rb") as stream:
        stream.seek(start)
        value = stream.read(end - start)
    if len(value) != end - start:
        raise RuntimeError("CAD native DXF entity slice is truncated.")
    if sha256_file(dxf_path) != expected_source_sha256:
        raise RuntimeError("CAD native DXF entity source changed during random access.")
    return value
