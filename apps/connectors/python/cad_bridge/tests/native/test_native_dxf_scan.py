from __future__ import annotations

import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from cad.native.cad_native_dxf_scan import _validated_report, native_dxf_scan


def valid_report() -> dict[str, object]:
    return {
        "methodVersion": "native-ascii-dxf-structural-scan.v3",
        "format": "ascii_dxf",
        "acadVersion": "AC1032",
        "insUnits": 4,
        "measurement": 1,
        "extMin": [-10.0, -5.0, 0.0],
        "extMax": [100.0, 80.0, 3.0],
        "inputBytes": 1024,
        "lineCount": 100,
        "tagCount": 50,
        "zeroCodeTagCount": 10,
        "entityRecordCount": 4,
        "entitiesSectionRecordCount": 3,
        "blocksSectionRecordCount": 1,
        "handleCount": 4,
        "layerReferenceCount": 4,
        "sectionCount": 5,
        "headerSectionCount": 1,
        "entitiesSectionCount": 1,
        "endSectionCount": 5,
        "eofCount": 1,
        "tagsAfterEof": 0,
        "invalidGroupCodeLine": 0,
        "invalidSectionNameCount": 0,
        "invalidHeaderValueCount": 0,
        "maximumLineBytes": 20,
        "maximumValueBytes": 18,
        "proxyEntityCount": 0,
        "proxyGraphicsDeclaredBytes": 0,
        "proxyGraphicsChunkBytes": 0,
        "proxyEntityDataDeclaredBytes": 0,
        "proxyEntityDataChunkBytes": 0,
        "proxyObjectIdCount": 0,
        "invalidProxyEvidenceCount": 0,
        "uniqueEntityTypeCount": 2,
        "uniqueLayerCount": 2,
        "entityTypeCounts": {"LINE": 3, "INSERT": 1},
        "layerCounts": {"WALL": 3, "DOOR": 1},
        "proxyClassIdCounts": {},
        "evenLineCount": True,
        "groupCodesValid": True,
        "sectionNestingValid": True,
        "headerValuesValid": True,
        "utf8Valid": True,
        "hasNonAscii": False,
        "distributionTruncated": False,
        "binaryDxf": False,
        "structureOk": True,
    }


class NativeDxfScanValidationTest(unittest.TestCase):
    def test_rejects_source_mutation_during_native_process(self) -> None:
        with tempfile.TemporaryDirectory(prefix="foundry-cad-scan-test-") as temporary:
            source = Path(temporary) / "drawing.dxf"
            source.write_bytes(b"0\nEOF\n")
            report = valid_report()
            report["inputBytes"] = source.stat().st_size

            def mutate_source(_command: object, _timeout: object) -> tuple[int, str, str]:
                source.write_bytes(b"0\nSECTION\n")
                return 0, json.dumps(report), ""

            with (
                patch.dict(os.environ, {"CAD_NATIVE_GEOMETRY_KERNEL_PATH": "kernel.exe"}),
                patch(
                    "cad.native.cad_native_dxf_scan.resolved_command",
                    return_value=Path("kernel.exe"),
                ),
                patch(
                    "cad.native.cad_native_dxf_scan.subprocess_summary",
                    side_effect=mutate_source,
                ),
            ):
                with self.assertRaisesRegex(RuntimeError, "changed during native DXF scan"):
                    native_dxf_scan(source)

    def test_accepts_versioned_bounded_ascii_report(self) -> None:
        report = _validated_report(valid_report())
        self.assertEqual(report["entityTypeCounts"], {"LINE": 3, "INSERT": 1})
        self.assertEqual(report["acadVersion"], "AC1032")
        self.assertEqual(report["insUnits"], 4)
        self.assertEqual(report["extMax"], [100.0, 80.0, 3.0])

    def test_rejects_binary_or_structurally_invalid_report(self) -> None:
        binary = valid_report()
        binary.update({"format": "binary_dxf", "binaryDxf": True, "structureOk": False})
        with self.assertRaisesRegex(RuntimeError, "not governed ASCII DXF v3"):
            _validated_report(binary)

    def test_rejects_unbounded_or_invalid_distribution(self) -> None:
        invalid = valid_report()
        invalid["layerCounts"] = {"WALL": -1}
        with self.assertRaisesRegex(RuntimeError, "invalid layerCounts count"):
            _validated_report(invalid)

    def test_rejects_old_or_unknown_native_scan_protocol(self) -> None:
        old = valid_report()
        old["methodVersion"] = "native-ascii-dxf-structural-scan.v1"
        with self.assertRaisesRegex(RuntimeError, "unsupported methodVersion"):
            _validated_report(old)

    def test_rejects_cross_field_count_mismatch(self) -> None:
        inconsistent = valid_report()
        inconsistent["tagCount"] = 49
        with self.assertRaisesRegex(RuntimeError, "line/tag counts"):
            _validated_report(inconsistent)

    def test_rejects_missing_entities_or_invalid_header_evidence(self) -> None:
        missing_entities = valid_report()
        missing_entities["entitiesSectionCount"] = 0
        with self.assertRaisesRegex(RuntimeError, "exactly one ENTITIES"):
            _validated_report(missing_entities)

        invalid_header = valid_report()
        invalid_header["headerValuesValid"] = False
        invalid_header["invalidHeaderValueCount"] = 1
        with self.assertRaisesRegex(RuntimeError, "header values"):
            _validated_report(invalid_header)


if __name__ == "__main__":
    unittest.main()
