from __future__ import annotations

import struct
import hashlib
import tempfile
import unittest
from pathlib import Path

from cad.native.cad_native_dxf_entity_index import (
    DIRECTORY_ENTRY,
    HEADER,
    INDEX_MAGIC,
    INDEX_VERSION,
    RECORD,
    iter_native_dxf_entity_index,
    read_native_dxf_entity_index_record,
    read_native_dxf_entity_slice,
    validate_native_dxf_entity_index,
)


class NativeDxfEntityIndexTest(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory(prefix="foundry-cad-index-test-")
        self.path = Path(self.temporary.name) / "fixture.cdxi"
        self.source_path = Path(self.temporary.name) / "fixture.dxf"
        first_source = b"0\nLINE\n8\nPipes\n".ljust(50, b" ")
        second_source = b"0\nINSERT\n8\nFixtures\n".ljust(60, b" ")
        self.source_path.write_bytes(b"x" * 10 + first_source + second_source + b"z" * 80)
        records = [
            self._record(0, 10, 60, 2, 4, "LINE", "1", "A", "Pipes", "VALVE"),
            self._record(1, 60, 120, 1, 5, "INSERT", "2", "B", "Fixtures", ""),
        ]
        payload = b"".join(records)
        offsets = [HEADER.size, HEADER.size + len(records[0])]
        directory = b"".join(DIRECTORY_ENTRY.pack(value) for value in offsets)
        directory_offset = HEADER.size + len(payload)
        self.path.write_bytes(HEADER.pack(
            INDEX_MAGIC,
            INDEX_VERSION,
            HEADER.size,
            2,
            self.source_path.stat().st_size,
            len(payload),
            directory_offset,
            len(directory),
            3,
            0,
        ) + payload + directory)
        self.report = {
            "utf8Valid": True,
            "inputBytes": self.source_path.stat().st_size,
            "entityRecordCount": 2,
            "entityIndexRecordCount": 2,
            "entityIndexBytes": self.path.stat().st_size,
            "entityIndexPayloadBytes": len(payload),
            "entityIndexDirectoryBytes": len(directory),
            "entitiesSectionRecordCount": 1,
            "blocksSectionRecordCount": 1,
            "entityTypeCounts": {"LINE": 1, "INSERT": 1},
            "layerCounts": {"Pipes": 1, "Fixtures": 1},
            "distributionTruncated": False,
        }

    def tearDown(self) -> None:
        self.temporary.cleanup()

    def test_validates_streams_and_randomly_reads_governed_rows(self) -> None:
        summary = validate_native_dxf_entity_index(self.path, self.report)
        rows = list(iter_native_dxf_entity_index(
            self.path, drawing_id="drawing:test", utf8_valid=True,
        ))
        second = read_native_dxf_entity_index_record(self.path, 1, utf8_valid=True)
        first_bytes = read_native_dxf_entity_slice(
            self.source_path,
            rows[0],
            expected_source_sha256=hashlib.sha256(self.source_path.read_bytes()).hexdigest(),
        )
        self.assertEqual(summary["recordCount"], 2)
        self.assertEqual(summary["directoryBytes"], 16)
        self.assertEqual(summary["tagCount"], 9)
        self.assertEqual(rows[0]["section"], "blocks")
        self.assertEqual(rows[0]["startByte"], 10)
        self.assertEqual(rows[0]["endByte"], 60)
        self.assertEqual(rows[0]["byteLength"], 50)
        self.assertEqual(second["entityType"], "INSERT")
        self.assertEqual(rows[1]["drawingId"], "drawing:test")
        self.assertTrue(first_bytes.startswith(b"0\nLINE\n"))

    def test_rejects_random_access_against_an_unbound_source(self) -> None:
        row = next(iter_native_dxf_entity_index(
            self.path, drawing_id="drawing:test", utf8_valid=True,
        ))
        with self.assertRaisesRegex(RuntimeError, "source identity"):
            read_native_dxf_entity_slice(
                self.source_path,
                row,
                expected_source_sha256="0" * 64,
            )

    def test_rejects_tampered_ordinal(self) -> None:
        value = bytearray(self.path.read_bytes())
        value[HEADER.size] = 7
        self.path.write_bytes(value)
        with self.assertRaisesRegex(RuntimeError, "record is invalid"):
            validate_native_dxf_entity_index(self.path, self.report)

    def test_rejects_corrupt_directory(self) -> None:
        value = bytearray(self.path.read_bytes())
        header = HEADER.unpack(value[:HEADER.size])
        struct.pack_into("<Q", value, header[6] + 8, HEADER.size)
        self.path.write_bytes(value)
        with self.assertRaisesRegex(RuntimeError, "directory is invalid"):
            validate_native_dxf_entity_index(self.path, self.report)

    def test_rejects_overlapping_source_ranges(self) -> None:
        value = bytearray(self.path.read_bytes())
        header = HEADER.unpack(value[:HEADER.size])
        second_offset = DIRECTORY_ENTRY.unpack_from(value, header[6] + 8)[0]
        struct.pack_into("<Q", value, second_offset + 8, 40)
        self.path.write_bytes(value)
        with self.assertRaisesRegex(RuntimeError, "source ranges overlap"):
            validate_native_dxf_entity_index(self.path, self.report)

    def test_rejects_trailing_or_truncated_bytes(self) -> None:
        self.path.write_bytes(self.path.read_bytes() + b"x")
        with self.assertRaisesRegex(RuntimeError, "size is inconsistent"):
            validate_native_dxf_entity_index(self.path, self.report)

    @staticmethod
    def _record(
        ordinal: int,
        start_byte: int,
        end_byte: int,
        section: int,
        tag_count: int,
        entity_type: str,
        handle: str,
        owner: str,
        layer: str,
        container: str,
    ) -> bytes:
        values = [item.encode("utf-8") for item in (
            entity_type, handle, owner, layer, container,
        )]
        return RECORD.pack(
            ordinal, start_byte, end_byte, section, 0, 0, tag_count,
            *(len(item) for item in values), 0,
        ) + b"".join(values)


if __name__ == "__main__":
    unittest.main()
