from __future__ import annotations

import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

import ezdxf

from cad.backend.cad_ezdxf_entity_rows import ezdxf_entity_identity
from cad.backend.cad_ezdxf_rows import iter_ezdxf_rows


class EzdxfRowsTest(unittest.TestCase):
    def test_drawing_row_compiles_scene_once_and_entities_share_identity(self) -> None:
        with tempfile.TemporaryDirectory(prefix="foundry-ezdxf-rows-") as temporary:
            source_path = Path(temporary) / "drawing.dxf"
            drawing = ezdxf.new("R2018")
            drawing.units = 4
            line = drawing.modelspace().add_line((0, 0), (3, 4))
            drawing.saveas(source_path)
            context = SimpleNamespace(
                backend="ezdxf",
                doc=drawing,
                drawing_id="cad-drawing:test",
                source_path=source_path,
                relative_path="drawing.dxf",
                source_sha256="b" * 64,
                recovered=False,
                dim_scale_ratio=None,
                dim_scale_sample_count=0,
                audit_fix_count=0,
                audit_removed_entity_count=0,
                audit_error_count=0,
                native_dxf_scan={
                    "methodVersion": "native-ascii-dxf-structural-scan.v3",
                    "acadVersion": "AC1032",
                    "insUnits": 4,
                    "measurement": 1,
                    "extMin": [0.0, 0.0, 0.0],
                    "extMax": [3.0, 4.0, 0.0],
                    "tagCount": 100,
                    "entityRecordCount": 1,
                    "sectionCount": 5,
                    "entitiesSectionCount": 1,
                    "uniqueLayerCount": 1,
                    "handleCount": 1,
                    "maximumValueBytes": 12,
                },
            )
            calls = 0

            def scene_builder(_context):
                nonlocal calls
                calls += 1
                return {"sceneVersion": "cad-scene.v1", "sceneComplete": True}

            drawing_rows = list(iter_ezdxf_rows(
                context,
                "drawings",
                parser_version="bridge-test",
                scene_builder=scene_builder,
            ))
            entity_rows = list(iter_ezdxf_rows(
                context,
                "entities",
                parser_version="bridge-test",
                scene_builder=scene_builder,
            ))

        self.assertEqual(calls, 1)
        self.assertEqual(drawing_rows[0]["entityCount"], 1)
        self.assertEqual(drawing_rows[0]["parserVersion"], "bridge-test")
        self.assertEqual(drawing_rows[0]["nativeScanStatus"], "validated")
        self.assertEqual(drawing_rows[0]["nativeEntityRecordCount"], 1)
        self.assertEqual(drawing_rows[0]["nativeInsUnits"], 4)
        self.assertEqual(drawing_rows[0]["nativeExtMaxJson"], "[3.0,4.0,0.0]")
        expected_id = ezdxf_entity_identity(context, "layout", "Model", line)
        self.assertEqual(entity_rows[0]["entityId"], expected_id)


if __name__ == "__main__":
    unittest.main()
