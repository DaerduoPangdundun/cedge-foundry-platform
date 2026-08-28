from __future__ import annotations

import json
import math
import unittest

from cad.semantics.cad_annotation_index import text_spatial_index
from cad.semantics.cad_annotation_scoring import annotation_literal_pattern, nearest_text_evidence
from cad.semantics.cad_spatial_evidence import spatial_evidence_analysis
from cad.semantics.cad_spatial_evidence_contract import MAX_RELATIONS_PER_ANNOTATION, SPATIAL_EVIDENCE_METHOD_VERSION
from cad.semantics.cad_spatial_distance import geometry_distance_to_annotation
from cad.semantics.cad_spatial_geometry_core import arc_sweep_distance


class CadSpatialEvidenceTest(unittest.TestCase):
    def test_annotation_patterns_use_encoding_stable_engineering_symbols(self) -> None:
        for value in ("DN100", "D50", "\u03a650", "\u00d825", "\u220520"):
            with self.subTest(value=value):
                self.assertEqual(annotation_literal_pattern(value), "diameter_literal")
        self.assertEqual(annotation_literal_pattern("500\u00d7300"), "size_literal")
        self.assertEqual(annotation_literal_pattern("500x300"), "size_literal")

    def test_arc_gap_uses_swept_endpoints_instead_of_the_full_circle(self) -> None:
        inside_x = 10.0 / math.sqrt(2.0)
        inside_distance = arc_sweep_distance(inside_x, inside_x, 0, 0, 10, 0, 90)
        self.assertIsNotNone(inside_distance)
        self.assertAlmostEqual(inside_distance, 0.0, places=9)
        gap_distance = arc_sweep_distance(-10, 0, 0, 0, 10, 0, 90)
        self.assertAlmostEqual(gap_distance or -1, math.sqrt(200), places=9)

        arc = self.entity(
            "arc-one",
            "ARC",
            "PIPE",
            "Model",
            {"center": [0, 0, 0], "radius": 10, "startAngle": 0, "endAngle": 90},
        )
        self.assertAlmostEqual(geometry_distance_to_annotation(arc, -10, 0) or -1, math.sqrt(200), places=9)

    def test_cross_layer_policy_and_container_isolation_are_explicit(self) -> None:
        text = self.text("text-one", "DN100", "LABEL", "Model", 0, 0, height=1)
        grid, radius = text_spatial_index([text])
        close_cross_layer = self.entity(
            "line-close", "LINE", "PIPE", "Model", {"start": [-2, 1, 0], "end": [2, 1, 0]},
        )
        association = nearest_text_evidence(close_cross_layer, grid, radius)
        self.assertIsNotNone(association)
        self.assertEqual(association["relationship"], "nearest_geometry_text_same_container")
        self.assertLessEqual(association["confidence"], 0.78)

        far_cross_layer = self.entity(
            "line-far", "LINE", "PIPE", "Model", {"start": [-2, 4, 0], "end": [2, 4, 0]},
        )
        self.assertIsNone(nearest_text_evidence(far_cross_layer, grid, radius))
        other_container = self.entity(
            "line-paper", "LINE", "LABEL", "Paper-A", {"start": [-2, 0, 0], "end": [2, 0, 0]},
        )
        self.assertIsNone(nearest_text_evidence(other_container, grid, radius))

    def test_analysis_limits_each_annotation_to_eight_ranked_subjects(self) -> None:
        text = self.text("text-dn80", "DN80", "PIPE", "Model", 0, 0, height=1)
        entities = [
            self.entity(
                f"line-{index}",
                "LINE",
                "PIPE",
                "Model",
                {"start": [-2, index / 20, 0], "end": [2, index / 20, 0]},
            )
            for index in range(12)
        ]
        rows, summary = spatial_evidence_analysis(
            drawing_id="drawing-one",
            source_sha256="a" * 64,
            entity_rows=entities,
            text_rows=[text],
        )

        self.assertEqual(len(rows), MAX_RELATIONS_PER_ANNOTATION)
        self.assertEqual([row["rankForAnnotation"] for row in rows], list(range(1, 9)))
        self.assertTrue(all(row["annotationPattern"] == "diameter_literal" for row in rows))
        self.assertTrue(all(row["methodVersion"] == SPATIAL_EVIDENCE_METHOD_VERSION for row in rows))
        self.assertEqual(summary["relationshipCount"], 8)
        self.assertEqual(summary["linkedAnnotationEntityCount"], 1)
        self.assertEqual(summary["coverage"]["maxRelationsPerAnnotation"], 8)
        self.assertEqual(summary["coverage"]["candidateRelationshipCountBeforeAnnotationLimit"], 12)
        self.assertEqual(summary["coverage"]["selectedRelationshipCount"], 8)
        self.assertEqual(summary["coverage"]["annotationsTruncatedAtRelationLimit"], 1)
        self.assertEqual(summary["coverage"]["relationshipsDroppedByAnnotationLimit"], 4)
        self.assertEqual(summary["coverage"]["maximumCandidateRelationshipsForAnnotation"], 12)
        self.assertTrue(summary["coverage"]["candidateSelectionTruncated"])
        self.assertEqual(summary["coverage"]["arcDistanceApproximation"], "arc_sweep_distance_with_endpoint_fallback")

    @staticmethod
    def entity(
        entity_id: str,
        entity_type: str,
        layer: str,
        container_name: str,
        geometry: dict[str, object],
    ) -> dict[str, object]:
        return {
            "entityId": entity_id,
            "handle": entity_id,
            "containerName": container_name,
            "entityType": entity_type,
            "layer": layer,
            "geometryJson": json.dumps({"type": entity_type, **geometry}),
        }

    @staticmethod
    def text(
        entity_id: str,
        value: str,
        layer: str,
        container_name: str,
        x: float,
        y: float,
        *,
        height: float,
    ) -> dict[str, object]:
        return {
            "entityId": entity_id,
            "handle": entity_id,
            "containerName": container_name,
            "entityType": "TEXT",
            "layer": layer,
            "plainText": value,
            "insertX": x,
            "insertY": y,
            "height": height,
        }


if __name__ == "__main__":
    unittest.main()
