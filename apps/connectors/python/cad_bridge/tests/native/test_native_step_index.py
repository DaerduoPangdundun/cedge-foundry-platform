from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path

import bridge
from cad.native.cad_native_step_index import iter_step_entities


STEP_FIXTURE = """ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [ReferenceView_V1.2]'),'2;1');
FILE_NAME('sample.ifc','2026-08-24T00:00:00',('Foundry'),('Foundry'),'','','');
FILE_SCHEMA(('IFC4X3_ADD2'));
ENDSEC;
DATA;
#1=IFCPERSON($,$,'O''Brien',$,$,$,$,$);
#2=IFCWALL('wall',#1,$,(#1,#1));
ENDSEC;
END-ISO-10303-21;
"""


class NativeStepIndexTest(unittest.TestCase):
    def test_ifc_routes_to_native_step_backend_and_extracts_entities(self) -> None:
        if not os.environ.get("CAD_NATIVE_GEOMETRY_KERNEL_PATH"):
            self.skipTest("native CAD geometry kernel is not configured")
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            source_root = root / "sources"
            artifacts = root / "artifacts"
            source_root.mkdir()
            source = source_root / "sample.ifc"
            source.write_text(STEP_FIXTURE, encoding="ascii", newline="")
            request = {
                "sourceRoot": str(source_root),
                "artifactRoot": str(artifacts),
                "file": source.name,
            }
            context = bridge.load_document(request)
            self.assertEqual(context.backend, "step_spf")
            self.assertEqual(context.native_step_scan["schemaNames"], ["IFC4X3_ADD2"])
            rows = list(bridge.iter_rows(context, "exchange_entities"))
            self.assertEqual([row["entityType"] for row in rows], ["IFCPERSON", "IFCWALL"])
            self.assertEqual(rows[1]["referenceCount"], 3)
            self.assertEqual(len(rows[1]["statementSha256"]), 64)
            self.assertEqual(list(bridge.iter_rows(context, "layers")), [])
            references = list(bridge.iter_rows(context, "exchange_entity_references"))
            self.assertEqual(len(references), 3)
            self.assertEqual({row["targetInstanceId"] for row in references}, {1})
            self.assertTrue(all(row["targetResolved"] for row in references))
            drawings = list(bridge.iter_rows(context, "drawings"))
            self.assertEqual(drawings[0]["entityCount"], 2)
            self.assertFalse(drawings[0]["sceneComplete"])
            extraction = bridge.dispatch({
                **request,
                "operation": "extract",
                "tables": ["drawings", "exchange_entities", "exchange_entity_references", "layers"],
            })
            counts = {item["table"]: item["rowCount"] for item in extraction["artifacts"]}
            self.assertEqual(counts, {"drawings": 1, "exchange_entities": 2, "exchange_entity_references": 3, "layers": 0})
            index_rows = list(iter_step_entities(
                context.native_step_index_path, source, context.drawing_id,
            ))
            self.assertEqual(index_rows, rows)

    def test_invalid_step_fails_closed(self) -> None:
        if not os.environ.get("CAD_NATIVE_GEOMETRY_KERNEL_PATH"):
            self.skipTest("native CAD geometry kernel is not configured")
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            source = root / "broken.step"
            source.write_text(
                "ISO-10303-21;HEADER;FILE_SCHEMA(('AP242'));ENDSEC;DATA;"
                "#1=PRODUCT('broken);ENDSEC;END-ISO-10303-21;",
                encoding="ascii",
            )
            with self.assertRaisesRegex(RuntimeError, "STEP-SPF"):
                bridge.load_document({
                    "sourceRoot": str(root), "artifactRoot": str(root / "artifacts"),
                    "file": source.name,
                })


if __name__ == "__main__":
    unittest.main()
