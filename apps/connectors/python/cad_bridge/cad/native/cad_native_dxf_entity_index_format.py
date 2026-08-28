from __future__ import annotations

import struct
from collections import Counter
from collections.abc import Iterator
from pathlib import Path
from typing import Any, BinaryIO


INDEX_METHOD_VERSION = "native-dxf-entity-index.v2"
INDEX_MAGIC = b"CADDXI02"
INDEX_VERSION = 2
HEADER = struct.Struct("<8sIIQQQQQII")
RECORD = struct.Struct("<QQQBBHI6H")
DIRECTORY_ENTRY = struct.Struct("<Q")
MAX_RECORDS = 5_000_000
MAX_STRING_BYTES = 4_096
MAX_ENTITY_SLICE_BYTES = 8 * 1024 * 1024
SECTION_NAMES = {1: "entities", 2: "blocks"}


def read_header(stream: BinaryIO, path: Path) -> tuple[Any, ...]:
    raw = stream.read(HEADER.size)
    if len(raw) != HEADER.size:
        raise RuntimeError("CAD native DXF entity index header is truncated.")
    header = HEADER.unpack(raw)
    (
        magic, version, header_bytes, record_count, _input_bytes, payload_bytes,
        directory_offset, directory_bytes, flags, reserved,
    ) = header
    if magic != INDEX_MAGIC or version != INDEX_VERSION or header_bytes != HEADER.size:
        raise RuntimeError("CAD native DXF entity index has an unsupported header.")
    if record_count > MAX_RECORDS or flags != 3 or reserved != 0:
        raise RuntimeError("CAD native DXF entity index header is invalid.")
    if (
        directory_offset != HEADER.size + payload_bytes
        or directory_bytes != record_count * DIRECTORY_ENTRY.size
        or path.stat().st_size != directory_offset + directory_bytes
    ):
        raise RuntimeError("CAD native DXF entity index size is inconsistent.")
    return header


def read_directory(stream: BinaryIO, header: tuple[Any, ...]) -> list[int]:
    directory_offset = header[6]
    stream.seek(directory_offset)
    directory = []
    for _ in range(header[3]):
        raw = stream.read(DIRECTORY_ENTRY.size)
        if len(raw) != DIRECTORY_ENTRY.size:
            raise RuntimeError("CAD native DXF entity index directory is truncated.")
        directory.append(DIRECTORY_ENTRY.unpack(raw)[0])
    if stream.tell() != directory_offset + header[7]:
        raise RuntimeError("CAD native DXF entity index directory size is inconsistent.")
    if directory and directory[0] != HEADER.size:
        raise RuntimeError("CAD native DXF entity index directory start is invalid.")
    if any(
        current <= previous or current >= directory_offset
        for previous, current in zip(directory, directory[1:])
    ):
        raise RuntimeError("CAD native DXF entity index directory is invalid.")
    stream.seek(HEADER.size)
    return directory


def read_records(
    stream: BinaryIO,
    header: tuple[Any, ...],
    directory: list[int],
    utf8_valid: bool,
) -> Iterator[dict[str, Any]]:
    previous_end = 0
    for expected_ordinal in range(header[3]):
        if stream.tell() != directory[expected_ordinal]:
            raise RuntimeError("CAD native DXF entity index directory boundary is inconsistent.")
        record = read_record(stream, expected_ordinal, header[4], utf8_valid)
        if record["startByte"] < previous_end:
            raise RuntimeError("CAD native DXF entity index source ranges overlap.")
        previous_end = record["endByte"]
        yield record
    if stream.tell() != header[6]:
        raise RuntimeError("CAD native DXF entity index payload size is inconsistent.")


def read_record(
    stream: BinaryIO,
    expected_ordinal: int,
    input_bytes: int,
    utf8_valid: bool,
) -> dict[str, Any]:
    raw = stream.read(RECORD.size)
    if len(raw) != RECORD.size:
        raise RuntimeError("CAD native DXF entity index record is truncated.")
    values = RECORD.unpack(raw)
    ordinal, start_byte, end_byte, section, flags, reserved, tag_count = values[:7]
    lengths = values[7:12]
    trailing_reserved = values[12]
    if (
        ordinal != expected_ordinal or start_byte >= end_byte or end_byte > input_bytes
        or section not in SECTION_NAMES or flags != 0 or reserved != 0
        or trailing_reserved != 0 or tag_count < 1
        or any(length > MAX_STRING_BYTES for length in lengths)
    ):
        raise RuntimeError("CAD native DXF entity index record is invalid.")
    strings = [_read_text(stream, length, utf8_valid) for length in lengths]
    entity_type, handle, owner_handle, layer, container_name = strings
    if not entity_type or not layer:
        raise RuntimeError("CAD native DXF entity index record lacks type or layer.")
    return {
        "ordinal": ordinal,
        "startByte": start_byte,
        "endByte": end_byte,
        "byteLength": end_byte - start_byte,
        "sectionCode": section,
        "tagCount": tag_count,
        "entityType": entity_type,
        "handle": handle,
        "ownerHandle": owner_handle,
        "layer": layer,
        "containerName": container_name,
    }


def _read_text(stream: BinaryIO, size: int, utf8_valid: bool) -> str:
    raw = stream.read(size)
    if len(raw) != size:
        raise RuntimeError("CAD native DXF entity index string is truncated.")
    try:
        return raw.decode("utf-8" if utf8_valid else "latin-1")
    except UnicodeDecodeError as exc:
        raise RuntimeError("CAD native DXF entity index contains invalid UTF-8.") from exc


def bind_index_to_scan(
    path: Path,
    header: tuple[Any, ...],
    sections: Counter[int],
    types: Counter[str],
    layers: Counter[str],
    report: dict[str, Any],
) -> None:
    if (
        header[3] != report["entityIndexRecordCount"]
        or header[3] != report["entityRecordCount"]
        or header[4] != report["inputBytes"]
        or header[5] != report["entityIndexPayloadBytes"]
        or header[7] != report["entityIndexDirectoryBytes"]
        or path.stat().st_size != report["entityIndexBytes"]
    ):
        raise RuntimeError("CAD native DXF entity index does not match its scan report.")
    if (
        sections[1] != report["entitiesSectionRecordCount"]
        or sections[2] != report["blocksSectionRecordCount"]
    ):
        raise RuntimeError("CAD native DXF entity index section counts are inconsistent.")
    _compare_distribution(types, report["entityTypeCounts"], report["distributionTruncated"])
    _compare_distribution(layers, report["layerCounts"], report["distributionTruncated"])


def _compare_distribution(
    actual: Counter[str],
    reported: dict[str, int],
    truncated: bool,
) -> None:
    if any(actual[key] != count for key, count in reported.items()):
        raise RuntimeError("CAD native DXF entity index distribution is inconsistent.")
    if not truncated and dict(actual) != reported:
        raise RuntimeError("CAD native DXF entity index distribution is incomplete.")
