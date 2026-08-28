from __future__ import annotations

import json
import unittest

from cad.semantics.cad_symbol_candidates import SYMBOL_CANDIDATE_METHOD_VERSION, symbol_candidate_rows


class CadSymbolCandidatesTest(unittest.TestCase):
    def test_groups_only_placed_symbols_by_container_size_and_rotation(self) -> None:
        rows = [
            self.row("definition-circle", "block", "VALVE", "0", "CIRCLE", {"type": "CIRCLE"}, (0, 0, 10, 10)),
            self.row("insert-a", "layout", "Model", "DEVICE", "INSERT", {"type": "INSERT", "name": "VALVE", "rotation": 0}, (0, 0, 10, 10)),
            self.row("insert-b", "layout", "Model", "DEVICE", "INSERT", {"type": "INSERT", "name": "VALVE", "rotation": 0}, (20, 0, 30, 10)),
            self.row("insert-rotated", "layout", "Model", "DEVICE", "INSERT", {"type": "INSERT", "name": "VALVE", "rotation": 90}, (40, 0, 50, 10)),
            self.row("circle-a", "layout", "Model", "MARKER", "CIRCLE", {"type": "CIRCLE"}, (0, 20, 10, 30)),
            self.row("circle-b", "layout", "Model", "MARKER", "CIRCLE", {"type": "CIRCLE"}, (20, 20, 30, 30)),
            self.row("circle-paper", "layout", "Layout1", "MARKER", "CIRCLE", {"type": "CIRCLE"}, (0, 20, 10, 30)),
        ]

        candidates = list(symbol_candidate_rows(
            drawing_id="drawing-one",
            source_sha256="a" * 64,
            entity_rows=rows,
            text_grid={},
            text_radius=1.0,
            entity_anchor=lambda row: row["_anchor"],
            nearest_text_evidence=lambda _row, _grid, _radius: None,
        ))

        self.assertEqual(len(candidates), 4)
        self.assertNotIn("definition-circle", {row["entityId"] for row in candidates})
        grouped = next(row for row in candidates if row["candidateKind"] == "block_instance" and row["rotation"] == 0)
        rotated = next(row for row in candidates if row["candidateKind"] == "block_instance" and row["rotation"] == 90)
        self.assertEqual(grouped["instanceCount"], 2)
        self.assertEqual(rotated["instanceCount"], 1)
        circles = [row for row in candidates if row["candidateKind"] == "circle_marker"]
        self.assertEqual(sorted(row["instanceCount"] for row in circles), [1, 2])
        self.assertEqual({row["containerName"] for row in circles}, {"Model", "Layout1"})
        evidence = json.loads(grouped["evidenceJson"])
        self.assertEqual(evidence["methodVersion"], SYMBOL_CANDIDATE_METHOD_VERSION)
        self.assertEqual(evidence["memberEntityIds"], ["insert-a", "insert-b"])

    @staticmethod
    def row(
        entity_id: str,
        container_type: str,
        container_name: str,
        layer: str,
        entity_type: str,
        geometry: dict[str, object],
        bounds: tuple[float, float, float, float],
    ) -> dict[str, object]:
        min_x, min_y, max_x, max_y = bounds
        return {
            "entityId": entity_id,
            "handle": entity_id,
            "containerType": container_type,
            "containerName": container_name,
            "layer": layer,
            "entityType": entity_type,
            "geometryJson": json.dumps(geometry),
            "bboxMinX": min_x,
            "bboxMinY": min_y,
            "bboxMaxX": max_x,
            "bboxMaxY": max_y,
            "_anchor": ((min_x + max_x) / 2.0, (min_y + max_y) / 2.0, 0.0),
        }


if __name__ == "__main__":
    unittest.main()
