from __future__ import annotations

import json
import unittest

from cad.semantics.cad_annotation_specs import (
    ANNOTATION_SPEC_METHOD_VERSION,
    MAX_SPECS_PER_TEXT,
    annotation_spec_rows,
    extract_spec_literals,
)


class AnnotationSpecTest(unittest.TestCase):
    def test_extracts_common_pipe_diameter_notations(self) -> None:
        self.assertEqual(extract_spec_literals("DN80"), [("diameter_nominal", 80.0, None, "mm")])
        self.assertEqual(extract_spec_literals("De110"), [("diameter_external", 110.0, None, "mm")])
        self.assertEqual(extract_spec_literals("DE:75mm"), [("diameter_external", 75.0, None, "mm")])
        for literal in ("Φ50", "φ40", "Ø32", "ø20", "⌀25", "Ф15"):
            with self.subTest(literal=literal):
                self.assertEqual(extract_spec_literals(literal)[0][0], "diameter_symbol")

    def test_extracts_structured_specs_and_normalizes_flow_units(self) -> None:
        specs = extract_spec_literals("PN16 600×400 Q=12.5m³/h L:1200 M-0921")
        self.assertEqual(
            specs,
            [
                ("pressure_rating", 16.0, None, "bar"),
                ("section_size", 600.0, 400.0, "mm"),
                ("flow_rate", 12.5, None, "m3/h"),
                ("length_tag", 1200.0, None, "mm"),
                ("door_window_tag", 921.0, None, ""),
            ],
        )
        self.assertEqual(extract_spec_literals("Q：2.5L/s"), [("flow_rate", 2.5, None, "L/s")])
        self.assertEqual(extract_spec_literals("长度＝850"), [("length_tag", 850.0, None, "mm")])

    def test_returns_multiple_same_kind_literals_in_source_order_with_cap(self) -> None:
        specs = extract_spec_literals("DN20 / DN25 / De32 / DN40")
        self.assertEqual([item[0] for item in specs], [
            "diameter_nominal",
            "diameter_nominal",
            "diameter_external",
            "diameter_nominal",
        ])
        many = extract_spec_literals(" ".join(f"DN{index + 1}" for index in range(20)))
        self.assertEqual(len(many), MAX_SPECS_PER_TEXT)

    def test_rejects_false_positive_boundaries_scientific_and_nonpositive_values(self) -> None:
        for literal in ("ADN80", "DEMO110", "DN1e12", "De1e12", "Φ1e12", "PN0", "Q=12.5", "L=-20"):
            with self.subTest(literal=literal):
                self.assertEqual(extract_spec_literals(literal), [])

    def test_rows_include_precise_match_evidence_and_version(self) -> None:
        rows = annotation_spec_rows(
            [{
                "entityId": "entity-1",
                "handle": "A1",
                "layer": "TEXT_给水",
                "containerName": "Model",
                "plainText": "管径 De110",
            }],
            "source-sha",
            "drawing-1",
        )
        self.assertEqual(len(rows), 1)
        row = rows[0]
        self.assertEqual(row["specKind"], "diameter_external")
        self.assertEqual(row["methodVersion"], ANNOTATION_SPEC_METHOD_VERSION)
        evidence = json.loads(row["evidenceJson"])
        self.assertEqual(evidence["matchedText"], "De110")
        self.assertEqual(evidence["rawText"][evidence["matchStart"]:evidence["matchEnd"]], "De110")


if __name__ == "__main__":
    unittest.main()
