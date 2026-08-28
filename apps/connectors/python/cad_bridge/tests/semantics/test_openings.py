from __future__ import annotations

import json
import unittest

from cad.core.cad_common import canonical_json
from cad.semantics.cad_openings import (
    OPENINGS_METHOD_VERSION,
    linked_door_window_tags,
    opening_instance_rows,
    opening_type_summary,
)


def insert_row(
    entity_id: str,
    *,
    layer: str = "DOOR",
    name: str = "DOOR_SINGLE",
    container_type: str = "layout",
) -> dict:
    return {
        "entityId": entity_id,
        "handle": entity_id,
        "containerType": container_type,
        "containerName": "Model",
        "entityType": "INSERT",
        "layer": layer,
        "geometryJson": canonical_json({
            "type": "INSERT",
            "name": name,
            "insert": [100.0, 200.0, 0.0],
            "rotation": 90.0,
        }),
        "bboxMinX": 100.0,
        "bboxMinY": 200.0,
        "bboxMaxX": 1000.0,
        "bboxMaxY": 400.0,
    }


class OpeningScheduleTest(unittest.TestCase):
    def test_links_tags_from_spec_evidence_and_prefers_leaders(self) -> None:
        specs = [
            {
                "specKind": "door_window_tag",
                "sourceEntityId": "text-near",
                "rawText": "M-0921",
                "evidenceJson": canonical_json({"matchedText": "M-0921"}),
            },
            {
                "specKind": "door_window_tag",
                "sourceEntityId": "text-leader",
                "rawText": "FM-1021",
                "evidenceJson": canonical_json({"matchedText": "FM-1021"}),
            },
        ]
        linked = linked_door_window_tags(
            specs,
            [{"annotationEntityId": "text-leader", "targetEntityId": "door-1", "targetDistance": 5.0}],
            [{"annotationEntityId": "text-near", "subjectEntityId": "door-1", "distance": 1.0}],
        )
        self.assertEqual(linked["door-1"]["tag"], "FM-1021")

    def test_extracts_placed_openings_and_uses_tag_dimensions(self) -> None:
        entities = [
            insert_row("door-1"),
            insert_row("template", container_type="block"),
            insert_row("valve", layer="PIPE", name="VALVE"),
        ]
        rows = opening_instance_rows(
            entities,
            {"door-1": {"tag": "M-0921", "textEntityId": "text-1"}},
            0.001,
            "source-sha",
            "drawing-1",
        )
        self.assertEqual(len(rows), 1)
        opening = rows[0]
        self.assertEqual(opening["entityId"], "door-1")
        self.assertEqual(opening["typeKey"], "DOOR_SINGLE|M-0921")
        self.assertEqual(opening["rotationDeg"], 90.0)
        self.assertEqual(opening["widthRaw"], 900.0)
        self.assertEqual(opening["widthNormalizedM"], 0.9)
        self.assertEqual(opening["heightNormalizedM"], 0.2)
        self.assertEqual(opening["methodVersion"], OPENINGS_METHOD_VERSION)
        self.assertEqual(json.loads(opening["evidenceJson"])["dimensionSemantics"], "axis_aligned_insert_extents")

    def test_groups_type_counts_with_bounded_evidence(self) -> None:
        instances = opening_instance_rows(
            [insert_row("door-1"), insert_row("door-2")],
            {},
            0.001,
            "source-sha",
            "drawing-1",
        )
        summary = opening_type_summary(instances, "source-sha", "drawing-1")
        self.assertEqual(len(summary), 1)
        self.assertEqual(summary[0]["instanceCount"], 2)
        self.assertEqual(json.loads(summary[0]["evidenceJson"])["layerCounts"], {"DOOR": 2})


if __name__ == "__main__":
    unittest.main()
