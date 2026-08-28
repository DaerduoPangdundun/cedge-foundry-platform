from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

import ezdxf
import bridge
from ezdxf.entities import DXFClass, factory
from ezdxf.lldxf.tags import Tags
from ezdxf.lldxf.types import DXFBinaryTag, DXFTag

from cad.backend.cad_ezdxf_proxy_rows import ezdxf_proxy_entity_rows
from cad.document.cad_document import open_document


class CadEzdxfProxyRowsTest(unittest.TestCase):
    def test_emits_class_binary_and_virtualization_evidence(self) -> None:
        with tempfile.TemporaryDirectory(prefix="foundry-cad-proxy-test-") as temporary:
            root = Path(temporary)
            source_root = root / "source"
            source_root.mkdir()
            source = source_root / "proxy.dxf"
            document = ezdxf.new("R2018")
            document.classes.register(DXFClass.new(
                doc=document,
                dxfattribs={
                    "name": "TEST_PROXY",
                    "cpp_class_name": "AcDbTestProxy",
                    "app_name": "TESTAPP",
                    "flags": 1023,
                    "was_a_proxy": 1,
                    "is_an_entity": 1,
                },
            ))
            entity = factory.new(
                "ACAD_PROXY_ENTITY", dxfattribs={"layer": "ProxyLayer"}, doc=document
            )
            entity.acdb_proxy_entity = Tags([
                DXFTag(100, "AcDbProxyEntity"), DXFTag(90, 498), DXFTag(91, 500),
                DXFTag(160, 4), DXFBinaryTag(310, b"abcd"),
                DXFTag(162, 3), DXFBinaryTag(311, b"xyz"),
                DXFTag(330, "ABC"), DXFTag(94, 0), DXFTag(95, 1032), DXFTag(70, 1),
            ])
            entity.load_proxy_graphic()
            document.modelspace().add_entity(entity)
            document.saveas(source)

            context = open_document(
                source_root_value=str(source_root), source_value=source.name,
                artifact_root_value=str(root / "artifacts"), dwgread_value=None,
                timeout_seconds=30,
            )
            rows = list(ezdxf_proxy_entity_rows(context))
            self.assertEqual(len(rows), 1)
            row = rows[0]
            self.assertEqual(row["proxyKind"], "acad_proxy_entity")
            self.assertEqual(row["proxyBaseClassId"], 498)
            self.assertEqual(row["proxyApplicationClassId"], 500)
            self.assertTrue(row["classResolved"])
            self.assertEqual(row["proxyClassName"], "TEST_PROXY")
            self.assertEqual(row["proxyCppClassName"], "AcDbTestProxy")
            self.assertEqual(row["proxyApplicationName"], "TESTAPP")
            self.assertEqual(row["graphicsBytes"], 4)
            self.assertEqual(row["entityDataBytes"], 3)
            self.assertEqual(row["objectIdCount"], 1)
            self.assertEqual(row["virtualizationStatus"], "decoded")
            self.assertEqual(row["virtualEntityCount"], 0)
            self.assertEqual(len(row["rawTagsSha256"]), 64)
            self.assertTrue(row["evidenceComplete"])
            if context.native_dxf_scan is not None:
                self.assertEqual(context.native_dxf_scan["proxyEntityCount"], 1)
                self.assertEqual(context.native_dxf_scan["invalidProxyEvidenceCount"], 0)
            extraction = bridge.dispatch({
                "operation": "extract",
                "sourceRoot": str(source_root),
                "file": source.name,
                "artifactRoot": str(root / "artifacts"),
                "tables": ["drawings", "proxy_entities"],
            })
            self.assertTrue(extraction["ok"])
            proxy_artifact = next(
                item for item in extraction["artifacts"]
                if item["table"] == "proxy_entities"
            )
            self.assertEqual(proxy_artifact["rowCount"], 1)
            self.assertGreater(proxy_artifact["byteSize"], 0)


if __name__ == "__main__":
    unittest.main()
