from __future__ import annotations

import json
import math
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import ezdxf

from cad.core.cad_common import sha256_file as _sha256_file
from cad.semantics.cad_grid_axes import GRID_AXIS_METHOD_VERSION
from cad.semantics.cad_dimension_audit import DIMENSION_AUDIT_METHOD_VERSION

import bridge


class CadBridgeTest(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory(prefix="foundry-cad-bridge-test-")
        self.root = Path(self.temporary.name)
        self.source_root = self.root / "source"
        self.artifact_root = self.root / "artifacts"
        self.source_root.mkdir()
        drawing = ezdxf.new("R2018")
        drawing.units = 4
        drawing.layers.add("AI_DN65", color=1)
        modelspace = drawing.modelspace()
        modelspace.add_line((0, 0), (3, 4), dxfattribs={"layer": "AI_DN65"})
        modelspace.add_text("DN65", dxfattribs={"layer": "AI_DN65", "height": 250}).set_placement((3, 4))
        modelspace.add_text("\u706d\u706b\u5668", dxfattribs={"layer": "AI_DN65", "height": 250}).set_placement((6, 8))
        block = drawing.blocks.new("消防栓")
        block.add_circle((0, 0), 10)
        modelspace.add_blockref("消防栓", (100, 200), dxfattribs={"layer": "AI_DN65"})
        self.dxf_path = self.source_root / "一层消防.dxf"
        drawing.saveas(self.dxf_path)
        self.base = {
            "sourceRoot": str(self.source_root),
            "artifactRoot": str(self.artifact_root),
            "file": self.dxf_path.name,
        }

    def tearDown(self) -> None:
        self.temporary.cleanup()

    def test_preview_preserves_unicode_text_and_entity_identity(self) -> None:
        text_preview = bridge.dispatch({**self.base, "operation": "preview", "table": "texts", "limit": 10})
        entity_preview = bridge.dispatch({**self.base, "operation": "preview", "table": "entities", "limit": 10})
        self.assertTrue(text_preview["ok"])
        text_fields = [item["name"] for item in text_preview["schema"]]
        text_row = dict(zip(text_fields, text_preview["rows"][0]))
        self.assertEqual(text_row["plainText"], "DN65")
        entity_fields = [item["name"] for item in entity_preview["schema"]]
        entity_rows = [dict(zip(entity_fields, row)) for row in entity_preview["rows"]]
        matching_entity = next(row for row in entity_rows if row["handle"] == text_row["handle"])
        self.assertEqual(matching_entity["entityId"], text_row["entityId"])

    def test_utf8_dxf_with_stale_codepage_header_preserves_chinese(self) -> None:
        raw = self.dxf_path.read_bytes()
        self.assertIn(b"ANSI_1252", raw)
        self.assertEqual(bridge.detected_utf8_dxf_encoding(self.dxf_path), "utf-8")
        text_preview = bridge.dispatch({**self.base, "operation": "preview", "table": "texts", "limit": 10})
        fields = [item["name"] for item in text_preview["schema"]]
        texts = [dict(zip(fields, row))["plainText"] for row in text_preview["rows"]]
        self.assertIn("\u706d\u706b\u5668", texts)
        drawing_scene = bridge.dispatch({**self.base, "operation": "preview", "table": "drawings", "limit": 1})
        drawing_fields = [item["name"] for item in drawing_scene["schema"]]
        drawing = dict(zip(drawing_fields, drawing_scene["rows"][0]))
        self.assertEqual(drawing["encoding"], "utf-8")
        self.assertEqual(drawing["sceneKind"], "cad_scene")
        self.assertEqual(drawing["sceneEncoding"], "gzip+base64")
        self.assertTrue(drawing["sceneData"])
        self.assertTrue(drawing["sceneComplete"])
        self.assertGreater(int(drawing["sceneReachableEntityCount"]), 0)
        self.assertEqual(drawing["sceneError"], "")

    def test_extract_writes_reference_backed_jsonl_with_digests(self) -> None:
        result = bridge.dispatch({**self.base, "operation": "extract"})
        self.assertTrue(result["ok"])
        self.assertEqual(len(result["artifacts"]), len(bridge.TABLE_NAMES))
        manifest_path = Path(result["manifestPath"])
        self.assertTrue(manifest_path.is_file())
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        self.assertEqual(manifest["source"]["sha256"], result["sourceSha256"])
        entities = next(item for item in result["artifacts"] if item["table"] == "entities")
        self.assertGreaterEqual(entities["rowCount"], 4)
        self.assertEqual(_sha256_file(Path(entities["path"])), entities["sha256"])
        self.assertNotIn(str(self.source_root), manifest["source"]["relativePath"])

    def test_heavy_connector_derives_spatial_evidence_symbols_and_quantities(self) -> None:
        profile = bridge.dispatch({**self.base, "operation": "preview", "table": "semantic_profile", "limit": 1})
        profile_fields = [item["name"] for item in profile["schema"]]
        semantic_profile = dict(zip(profile_fields, profile["rows"][0]))
        self.assertEqual(semantic_profile["entitiesScanned"], "5")
        self.assertEqual(semantic_profile["drawableEntityCount"], "5")
        self.assertEqual(semantic_profile["structuralRecordCount"], "0")
        self.assertEqual(semantic_profile["textEntityCount"], "2")
        self.assertEqual(semantic_profile["nonEmptyAnnotationEntityCount"], "2")
        self.assertEqual(semantic_profile["insertEntityCount"], "1")
        self.assertEqual(semantic_profile["namedInsertEntityCount"], "1")
        entity_types = json.loads(semantic_profile["entityTypeCountsJson"])
        self.assertTrue(any(item == {"entityType": "TEXT", "count": 2} for item in entity_types))
        annotations = json.loads(semantic_profile["annotationVocabularyJson"])
        self.assertTrue(any(item["text"] == "DN65" and item["count"] == 1 for item in annotations))
        coverage = json.loads(semantic_profile["coverageJson"])
        self.assertEqual(coverage["scope"], "all_parsed_entities")
        self.assertTrue(coverage["entitiesComplete"])
        self.assertTrue(coverage["professionalClassificationApplied"])
        self.assertGreaterEqual(int(semantic_profile["spatialRelationshipCount"]), 1)
        self.assertGreaterEqual(int(semantic_profile["linkedAnnotationEntityCount"]), 1)
        relation_coverage = json.loads(semantic_profile["relationCoverageJson"])
        self.assertEqual(relation_coverage["methodVersion"], bridge.SPATIAL_EVIDENCE_METHOD_VERSION)
        self.assertEqual(relation_coverage["maxRelationsPerAnnotation"], bridge.MAX_RELATIONS_PER_ANNOTATION)
        self.assertFalse(relation_coverage["exhaustiveAllPossibleAssociations"])

        evidence = bridge.dispatch({**self.base, "operation": "preview", "table": "spatial_evidence", "limit": 20})
        evidence_fields = [item["name"] for item in evidence["schema"]]
        evidence_rows = [dict(zip(evidence_fields, row)) for row in evidence["rows"]]
        self.assertTrue(any(row["annotationText"] == "DN65" for row in evidence_rows))
        line_relation = next(
            row for row in evidence_rows
            if row["subjectEntityType"] == "LINE" and row["annotationText"] == "DN65"
        )
        self.assertAlmostEqual(float(line_relation["distance"]), 0.0)
        self.assertEqual(line_relation["relationship"], "nearest_geometry_text_same_layer")
        self.assertEqual(line_relation["annotationPattern"], "diameter_literal")
        self.assertEqual(line_relation["methodVersion"], bridge.SPATIAL_EVIDENCE_METHOD_VERSION)

        symbols = bridge.dispatch({**self.base, "operation": "preview", "table": "symbol_candidates", "limit": 20})
        symbol_fields = [item["name"] for item in symbols["schema"]]
        symbol_rows = [dict(zip(symbol_fields, row)) for row in symbols["rows"]]
        self.assertTrue(any(row["candidateKind"] == "block_instance" for row in symbol_rows))

        quantities = bridge.dispatch({**self.base, "operation": "preview", "table": "quantity_primitives", "limit": 50})
        quantity_fields = [item["name"] for item in quantities["schema"]]
        quantity_rows = [dict(zip(quantity_fields, row)) for row in quantities["rows"]]
        line_length = next(
            row for row in quantity_rows
            if row["entityType"] == "LINE" and row["quantityKind"] == "length"
        )
        self.assertEqual(line_length["sourceUnitCode"], "4")
        self.assertAlmostEqual(float(line_length["normalizedValue"]), 0.005)
        self.assertEqual(line_length["normalizedUnit"], "m")
        self.assertEqual(line_length["geometrySource"], "placed_cad_entity_geometry")
        self.assertEqual(line_length["methodVersion"], bridge.QUANTITY_PRIMITIVE_METHOD_VERSION)
        expanded_rows = [
            row for row in quantity_rows
            if row["quantityScope"] == "inserted_block_definition_geometry"
        ]
        self.assertEqual(len(expanded_rows), 2)
        self.assertTrue(all(row["containerName"] == "Model" for row in expanded_rows))
        self.assertEqual(len({row["definitionName"] for row in expanded_rows}), 1)
        self.assertTrue(all(row["definitionName"] for row in expanded_rows))
        quantity_coverage = bridge.dispatch({**self.base, "operation": "preview", "table": "quantity_coverage", "limit": 1})
        coverage_fields = [item["name"] for item in quantity_coverage["schema"]]
        quantity_coverage_row = dict(zip(coverage_fields, quantity_coverage["rows"][0]))
        self.assertEqual(quantity_coverage_row["methodVersion"], bridge.QUANTITY_PRIMITIVE_METHOD_VERSION)
        self.assertEqual(quantity_coverage_row["matchedDefinitionInstanceCount"], "1")
        self.assertEqual(quantity_coverage_row["expandedQuantityPrimitiveCount"], "2")
        self.assertEqual(quantity_coverage_row["expandedSourceQuantityPrimitiveCount"], "2")
        self.assertEqual(quantity_coverage_row["nestedInsertExpandedReferenceCount"], "0")
        self.assertEqual(quantity_coverage_row["nestedQuantityRollupRowCount"], "0")
        self.assertEqual(quantity_coverage_row["nestedInsertExpansionApplied"], "true")
        self.assertEqual(quantity_coverage_row["sourcePrimitiveBudgetExhausted"], "false")
        self.assertEqual(quantity_coverage_row["blockDefinitionTemplatesDirectlyCounted"], "false")
        self.assertEqual(quantity_coverage_row["primitiveBudgetExhausted"], "false")

        summary = bridge.dispatch({**self.base, "operation": "preview", "table": "takeoff_summary", "limit": 50})
        summary_fields = [item["name"] for item in summary["schema"]]
        summary_rows = [dict(zip(summary_fields, row)) for row in summary["rows"]]
        summarized_line = next(
            row for row in summary_rows
            if row["entityType"] == "LINE" and row["metricKind"] == "length"
        )
        self.assertEqual(summarized_line["itemCount"], "1")
        self.assertAlmostEqual(float(summarized_line["normalizedValue"]), 0.005)
        self.assertEqual(summarized_line["evidenceCount"], "1")
        self.assertEqual(summarized_line["methodVersion"], bridge.TAKEOFF_SUMMARY_METHOD_VERSION)
        self.assertTrue(any(row["quantityScope"] == "inserted_block_definition_geometry" for row in summary_rows))

    def test_endpoint_topology_reports_components_junctions_and_layer_boundaries(self) -> None:
        drawing = ezdxf.new("R2018")
        drawing.units = 4
        drawing.layers.add("PIPE_A", color=1)
        drawing.layers.add("PIPE_B", color=2)
        drawing.layers.add("DEVICE", color=3)
        modelspace = drawing.modelspace()
        modelspace.add_line((0, 0), (10, 0), dxfattribs={"layer": "PIPE_A"})
        modelspace.add_line((10, 0), (20, 0), dxfattribs={"layer": "PIPE_A"})
        modelspace.add_line((10, 0), (10, 10), dxfattribs={"layer": "PIPE_B"})
        modelspace.add_line((5, -10), (5, 0), dxfattribs={"layer": "PIPE_A"})
        modelspace.add_line((15, -10), (15, 0), dxfattribs={"layer": "PIPE_B"})
        modelspace.add_line((100, 100), (110, 100), dxfattribs={"layer": "PIPE_A"})
        modelspace.add_circle((200, 200), 5, dxfattribs={"layer": "PIPE_B"})
        modelspace.add_line((190, 200), (210, 200), dxfattribs={"layer": "PIPE_A"})
        modelspace.add_circle((205, 200), 5, dxfattribs={"layer": "PIPE_B"})
        modelspace.add_arc((400, 0), 5, 0, 180, dxfattribs={"layer": "PIPE_A"})
        modelspace.add_line((400, -10), (400, 10), dxfattribs={"layer": "PIPE_A"})
        modelspace.add_line((300, 0), (310, 0), dxfattribs={"layer": "PIPE_A"})
        modelspace.add_line((305, 0), (315, 0), dxfattribs={"layer": "PIPE_B"})
        modelspace.add_line((2, -5), (2, 5), dxfattribs={"layer": "PIPE_A"})
        modelspace.add_line((8, -5), (8, 5), dxfattribs={"layer": "PIPE_B"})
        modelspace.add_lwpolyline(
            [(500, 0, 0, 0, math.tan(math.pi / 8.0)), (510, 10, 0, 0, 0)],
            format="xyseb",
            dxfattribs={"layer": "PIPE_A"},
        )
        modelspace.add_line((498, 5), (512, 5), dxfattribs={"layer": "PIPE_B"})
        valve = drawing.blocks.new("VALVE")
        valve.add_lwpolyline([(-1, -1), (1, -1), (1, 1), (-1, 1)], close=True)
        modelspace.add_blockref("VALVE", (5, 0), dxfattribs={"layer": "DEVICE"})
        modelspace.add_blockref("VALVE", (10, 0), dxfattribs={"layer": "PIPE_A"})
        topology_path = self.source_root / "topology.dxf"
        drawing.saveas(topology_path)
        request = {**self.base, "file": topology_path.name}

        blocks = bridge.dispatch({**request, "operation": "preview", "table": "blocks", "limit": 20})
        block_fields = [item["name"] for item in blocks["schema"]]
        block_rows = [dict(zip(block_fields, row)) for row in blocks["rows"]]
        valve_definition = next(row for row in block_rows if row["name"] == "VALVE")
        self.assertEqual(json.loads(valve_definition["basePointJson"]), [0.0, 0.0, 0.0])

        topology = bridge.dispatch({**request, "operation": "preview", "table": "topology_evidence", "limit": 20})
        fields = [item["name"] for item in topology["schema"]]
        rows = [dict(zip(fields, row)) for row in topology["rows"]]
        self.assertEqual(len(rows), 15)
        largest = rows[0]
        self.assertEqual(largest["entityCount"], "4")
        self.assertEqual(largest["endpointNodeCount"], "6")
        self.assertEqual(largest["openEndpointCount"], "4")
        self.assertEqual(largest["junctionNodeCount"], "2")
        self.assertEqual(largest["endpointToSegmentContactCount"], "1")
        self.assertEqual(largest["connectedBlockInstanceCount"], "2")
        self.assertEqual(largest["blockAnchorContactCount"], "5")
        self.assertEqual(largest["sameLayerBlockAnchorContactCount"], "2")
        self.assertEqual(largest["crossLayerBlockAnchorContactCount"], "3")
        self.assertEqual(largest["footprintConnectedBlockInstanceCount"], "2")
        self.assertEqual(largest["blockFootprintContactCandidateCount"], "5")
        self.assertEqual(largest["sameLayerBlockFootprintContactCandidateCount"], "2")
        self.assertEqual(largest["crossLayerBlockFootprintContactCandidateCount"], "3")
        self.assertEqual(json.loads(largest["blockNameCountsJson"]), [{"blockName": "VALVE", "count": 2}])
        self.assertEqual(json.loads(largest["blockFamilyCountsJson"]), [{"blockFamily": "VALVE", "count": 2}])
        self.assertEqual(largest["interiorIntersectionCandidateCount"], "2")
        self.assertEqual(largest["sameLayerInteriorIntersectionCandidateCount"], "1")
        self.assertEqual(largest["crossLayerInteriorIntersectionCandidateCount"], "1")
        self.assertEqual(largest["crossComponentInteriorIntersectionCandidateCount"], "2")
        self.assertEqual(largest["curveIntersectionCandidateCount"], "0")
        self.assertEqual(largest["collinearOverlapCandidateCount"], "0")
        self.assertEqual(largest["sameLayerConnectionCount"], "2")
        self.assertEqual(largest["crossLayerConnectionCount"], "2")
        self.assertEqual(largest["isIsolated"], "false")
        self.assertAlmostEqual(float(largest["normalizedLength"]), 0.04)
        self.assertEqual(largest["methodVersion"], bridge.TOPOLOGY_EVIDENCE_METHOD_VERSION)
        self.assertEqual(json.loads(largest["entityTypeCountsJson"]), [{"count": 4, "entityType": "LINE"}])

        profile = bridge.dispatch({**request, "operation": "preview", "table": "semantic_profile", "limit": 1})
        profile_fields = [item["name"] for item in profile["schema"]]
        semantic_profile = dict(zip(profile_fields, profile["rows"][0]))
        self.assertEqual(semantic_profile["topologyEntityCount"], "18")
        self.assertEqual(semantic_profile["topologyComponentCount"], "15")
        self.assertEqual(semantic_profile["connectedTopologyComponentCount"], "1")
        self.assertEqual(semantic_profile["isolatedTopologyComponentCount"], "14")
        self.assertEqual(semantic_profile["largestTopologyComponentEntityCount"], "4")
        self.assertEqual(semantic_profile["topologyEndpointNodeCount"], "28")
        self.assertEqual(semantic_profile["topologyOpenEndpointCount"], "26")
        self.assertEqual(semantic_profile["topologyJunctionNodeCount"], "2")
        self.assertEqual(semantic_profile["endpointToSegmentTopologyContactCount"], "1")
        self.assertEqual(semantic_profile["connectedBlockInstanceCount"], "2")
        self.assertEqual(semantic_profile["blockAnchorTopologyContactCount"], "5")
        self.assertEqual(semantic_profile["footprintConnectedBlockInstanceCount"], "2")
        self.assertEqual(semantic_profile["blockFootprintContactCandidateCount"], "5")
        self.assertEqual(semantic_profile["sameLayerBlockFootprintContactCandidateCount"], "2")
        self.assertEqual(semantic_profile["crossLayerBlockFootprintContactCandidateCount"], "3")
        self.assertEqual(semantic_profile["interiorSegmentIntersectionCandidateCount"], "2")
        self.assertEqual(semantic_profile["sameLayerInteriorSegmentIntersectionCandidateCount"], "1")
        self.assertEqual(semantic_profile["crossLayerInteriorSegmentIntersectionCandidateCount"], "1")
        self.assertEqual(semantic_profile["crossComponentInteriorSegmentIntersectionCandidateCount"], "2")
        self.assertEqual(semantic_profile["curveIntersectionCandidateCount"], "7")
        self.assertEqual(semantic_profile["straightCurveIntersectionCandidateCount"], "5")
        self.assertEqual(semantic_profile["curveCurveIntersectionCandidateCount"], "2")
        self.assertEqual(semantic_profile["sameLayerCurveIntersectionCandidateCount"], "3")
        self.assertEqual(semantic_profile["crossLayerCurveIntersectionCandidateCount"], "4")
        self.assertEqual(semantic_profile["crossComponentCurveIntersectionCandidateCount"], "7")
        self.assertEqual(semantic_profile["collinearOverlapCandidateCount"], "1")
        self.assertEqual(semantic_profile["sameLayerCollinearOverlapCandidateCount"], "0")
        self.assertEqual(semantic_profile["crossLayerCollinearOverlapCandidateCount"], "1")
        self.assertEqual(semantic_profile["crossComponentCollinearOverlapCandidateCount"], "1")
        topology_coverage = json.loads(semantic_profile["topologyCoverageJson"])
        self.assertEqual(topology_coverage["methodVersion"], bridge.TOPOLOGY_EVIDENCE_METHOD_VERSION)
        self.assertFalse(topology_coverage["endpointCoincidenceOnly"])
        self.assertEqual(topology_coverage["endpointCoincidenceLayerPolicy"], "cross_layer_allowed")
        self.assertTrue(topology_coverage["endpointToSegmentContactsDetected"])
        self.assertEqual(topology_coverage["endpointToSegmentLayerPolicy"], "same_layer_only")
        self.assertEqual(topology_coverage["crossLayerEndpointToSegmentCandidateCountExcluded"], 2)
        self.assertEqual(topology_coverage["endpointToSegmentSearchPolicy"], "adaptive_sampled_segment_grid")
        self.assertEqual(
            topology_coverage["segmentGridMaximumSamplesPerSegment"],
            bridge.TOPOLOGY_SEGMENT_GRID_MAX_SAMPLES,
        )
        self.assertFalse(topology_coverage["endpointToSegmentCandidateSearchExhaustive"])
        self.assertTrue(topology_coverage["interiorIntersectionsDetected"])
        self.assertEqual(topology_coverage["interiorIntersectionSemantics"], "visual_candidate_only")
        self.assertFalse(topology_coverage["interiorIntersectionsMergePathComponents"])
        self.assertTrue(topology_coverage["crossComponentInteriorIntersectionCandidatesReported"])
        self.assertTrue(topology_coverage["curveIntersectionsDetected"])
        self.assertEqual(topology_coverage["curveIntersectionSemantics"], "visual_candidate_only")
        self.assertTrue(topology_coverage["curveCurveIntersectionsDetected"])
        self.assertFalse(topology_coverage["curveCoincidentOverlapsDetected"])
        self.assertFalse(topology_coverage["curveIntersectionsMergePathComponents"])
        self.assertTrue(topology_coverage["polylineBulgeArcsDetected"])
        self.assertEqual(topology_coverage["polylineBulgeArcCount"], 1)
        self.assertEqual(topology_coverage["polylineBulgePathEntityCount"], 1)
        self.assertEqual(
            topology_coverage["polylineSegmentGeometry"],
            "straight_segments_and_exact_circular_bulge_arcs",
        )
        self.assertFalse(topology_coverage["curveIntersectionCandidateSearchExhaustive"])
        self.assertEqual(topology_coverage["curvePairBudgetExhaustedContainers"], 0)
        self.assertEqual(topology_coverage["curveSegmentPairBudgetExhaustedContainers"], 0)
        self.assertEqual(topology_coverage["curveCurvePairBudgetExhaustedContainers"], 0)
        self.assertTrue(topology_coverage["collinearOverlapsDetected"])
        self.assertEqual(topology_coverage["collinearOverlapSemantics"], "visual_candidate_only")
        self.assertFalse(topology_coverage["collinearOverlapsMergePathComponents"])
        self.assertFalse(topology_coverage["interiorIntersectionCandidateSearchExhaustive"])
        self.assertEqual(topology_coverage["interiorIntersectionPairBudgetExhaustedContainers"], 0)
        self.assertTrue(topology_coverage["blockContactsDetected"])
        self.assertEqual(topology_coverage["blockContactGeometry"], "insert_anchor_only")
        self.assertEqual(topology_coverage["blockAnchorLayerPolicy"], "cross_layer_allowed")
        self.assertEqual(
            topology_coverage["blockAnchorMaximumContactsPerInstance"],
            bridge.TOPOLOGY_BLOCK_MAX_CONTACTS_PER_INSTANCE,
        )
        self.assertFalse(topology_coverage["blockContactsMergePathComponents"])
        self.assertTrue(topology_coverage["blockFootprintIntersectionsDetected"])
        self.assertEqual(
            topology_coverage["blockFootprintContactSemantics"],
            "transformed_definition_envelope_visual_candidate_only",
        )
        self.assertFalse(topology_coverage["blockFootprintCurvedPathContactsDetected"])
        self.assertFalse(topology_coverage["blockFootprintNestedInsertExpansion"])
        self.assertFalse(topology_coverage["blockFootprintContactsMergePathComponents"])
        self.assertEqual(topology_coverage["blockFootprintInstancesEvaluated"], 2)
        self.assertEqual(topology_coverage["blockFootprintInstancesMissingSupportedDefinition"], 0)
        self.assertEqual(topology_coverage["blockFootprintPairBudgetExhaustedContainers"], 0)
        self.assertFalse(topology_coverage["professionalClassificationApplied"])

    def test_source_path_cannot_escape_root(self) -> None:
        with self.assertRaisesRegex(ValueError, "escapes"):
            bridge.dispatch({**self.base, "file": "../outside.dxf", "operation": "inspect", "table": "drawings"})

    def test_noncanonical_document_backend_is_rejected(self) -> None:
        context = SimpleNamespace(backend="libredwg_json")
        with self.assertRaisesRegex(ValueError, "Unsupported canonical CAD backend"):
            list(bridge.iter_rows(context, "entities"))

    def test_entity_quantities_cover_closed_outlines_ellipses_hatches_and_splines(self) -> None:
        drawing = ezdxf.new("R2018")
        drawing.units = 4
        modelspace = drawing.modelspace()
        modelspace.add_lwpolyline([(0, 0), (30, 0), (30, 40), (0, 40)], format="xy", close=True)
        modelspace.add_lwpolyline(
            [(0, 0, 1.0), (10, 0, 0.0), (10, 10, 0.0), (0, 10, 0.0)],
            format="xyb",
            close=True,
        )
        modelspace.add_ellipse((100, 100), major_axis=(5, 0), ratio=0.4)
        hatch = modelspace.add_hatch(dxfattribs={"layer": "AREAS"})
        hatch.paths.add_polyline_path([(200, 200), (240, 200), (240, 250), (200, 250)], is_closed=True)
        modelspace.add_open_spline([(300, 0), (310, 20), (320, 0)], degree=2)
        path = self.source_root / "quantities.dxf"
        drawing.saveas(path)
        preview = bridge.dispatch({**self.base, "file": path.name, "operation": "preview", "table": "entities", "limit": 20})
        fields = [item["name"] for item in preview["schema"]]
        rows = [dict(zip(fields, row)) for row in preview["rows"]]

        rectangle = next(row for row in rows if row["entityType"] == "LWPOLYLINE" and float(row["length"]) > 100)
        self.assertAlmostEqual(float(rectangle["length"]), 140.0)
        self.assertAlmostEqual(float(rectangle["area"]), 1200.0)

        semicircle_length = 30.0 + 5.0 * math.pi
        semicircle_area = 100.0 + 12.5 * math.pi
        bulged = next(row for row in rows if row["entityType"] == "LWPOLYLINE" and float(row["length"]) < 100)
        self.assertAlmostEqual(float(bulged["length"]), semicircle_length, places=6)
        self.assertAlmostEqual(float(bulged["area"]), semicircle_area, places=6)

        a, b = 5.0, 2.0
        ramanujan = math.pi * (3.0 * (a + b) - math.sqrt((3.0 * a + b) * (a + 3.0 * b)))
        ellipse = next(row for row in rows if row["entityType"] == "ELLIPSE")
        self.assertAlmostEqual(float(ellipse["area"]), math.pi * a * b, places=6)
        self.assertAlmostEqual(float(ellipse["length"]), ramanujan, places=4)

        hatch_row = next(row for row in rows if row["entityType"] == "HATCH")
        self.assertAlmostEqual(float(hatch_row["area"]), 2000.0)

        spline = next(row for row in rows if row["entityType"] == "SPLINE")
        spline_length = float(spline["length"])
        self.assertGreater(spline_length, 20.0)
        self.assertLess(spline_length, 20.0 * math.sqrt(5.0))

    def test_symbol_candidates_aggregate_repeated_instances(self) -> None:
        drawing = ezdxf.new("R2018")
        drawing.units = 4
        drawing.layers.add("SYMBOLS", color=3)
        block = drawing.blocks.new("VALVE")
        block.add_circle((0, 0), 5)
        modelspace = drawing.modelspace()
        for location in [(0, 0), (50, 0), (100, 0)]:
            modelspace.add_blockref("VALVE", location, dxfattribs={"layer": "SYMBOLS"})
        modelspace.add_blockref("VALVE", (200, 0), dxfattribs={"layer": "SYMBOLS", "xscale": 2, "yscale": 2})
        modelspace.add_circle((300, 300), 5, dxfattribs={"layer": "MARKERS"})
        modelspace.add_circle((400, 400), 5, dxfattribs={"layer": "MARKERS"})
        path = self.source_root / "symbols.dxf"
        drawing.saveas(path)
        preview = bridge.dispatch({**self.base, "file": path.name, "operation": "preview", "table": "symbol_candidates", "limit": 20})
        fields = [item["name"] for item in preview["schema"]]
        rows = [dict(zip(fields, row)) for row in preview["rows"]]

        valve_rows = [
            row for row in rows
            if row["candidateKind"] == "block_instance" and row["definitionName"] == "VALVE"
        ]
        self.assertEqual(len(valve_rows), 2)
        instance_counts = sorted(int(row["instanceCount"]) for row in valve_rows)
        self.assertEqual(instance_counts, [1, 3])
        marker_rows = [row for row in rows if row["candidateKind"] == "circle_marker"]
        self.assertEqual(len(marker_rows), 1)
        self.assertEqual(int(marker_rows[0]["instanceCount"]), 2)
        grouped_valve = next(row for row in valve_rows if int(row["instanceCount"]) == 3)
        evidence = json.loads(grouped_valve["evidenceJson"])
        self.assertEqual(evidence["methodVersion"], bridge.SYMBOL_CANDIDATE_METHOD_VERSION)
        self.assertEqual(evidence["instanceCount"], 3)
        self.assertFalse(evidence["memberEntityIdsTruncated"])

    def test_dimension_text_inference_resolves_unitless_metres(self) -> None:
        drawing = ezdxf.new("R2018")
        drawing.units = 0
        modelspace = drawing.modelspace()
        spans = [((0, 0), (10, 0), "10000"), ((0, 5), (25, 5), "25000"), ((0, 10), (6, 10), "6000")]
        for index, (start, end, label) in enumerate(spans):
            modelspace.add_line(start, end, dxfattribs={"layer": f"WALL_{index}"})
            dimension = modelspace.add_linear_dim(
                base=(start[0], start[1] - 3),
                p1=start,
                p2=end,
                text=label,
                dimstyle="EZDXF",
            )
            dimension.render()
        path = self.source_root / "unitless.dxf"
        drawing.saveas(path)
        request = {**self.base, "file": path.name}

        drawing_scene = bridge.dispatch({**request, "operation": "preview", "table": "drawings", "limit": 1})
        drawing_fields = [item["name"] for item in drawing_scene["schema"]]
        drawing_row = dict(zip(drawing_fields, drawing_scene["rows"][0]))
        self.assertEqual(drawing_row["unitSource"], "dimension_text_inference_metres")
        self.assertAlmostEqual(float(drawing_row["inferredScaleToMeters"]), 1.0)
        self.assertAlmostEqual(float(drawing_row["dimensionTextScaleRatio"]), 1000.0)
        self.assertEqual(float(drawing_row["scaleInferenceSampleCount"]), 3.0)

        quantities = bridge.dispatch({**request, "operation": "preview", "table": "quantity_primitives", "limit": 50})
        quantity_fields = [item["name"] for item in quantities["schema"]]
        quantity_rows = [dict(zip(quantity_fields, row)) for row in quantities["rows"]]
        line_length = next(
            row for row in quantity_rows
            if row["entityType"] == "LINE" and row["quantityKind"] == "length" and abs(float(row["sourceValue"]) - 25.0) < 1e-9
        )
        self.assertAlmostEqual(float(line_length["normalizedValue"]), 25.0)
        self.assertEqual(line_length["normalizedUnit"], "m")

    def test_arc_sweep_distance_links_text_inside_sweep_only(self) -> None:
        drawing = ezdxf.new("R2018")
        drawing.units = 4
        modelspace = drawing.modelspace()
        modelspace.add_arc((0, 0), 100, 0, 90, dxfattribs={"layer": "ARC_L"})
        modelspace.add_text("\u5185\u4fa7", dxfattribs={"layer": "ARC_L", "height": 10}).set_placement((70, 70))
        modelspace.add_text("\u5916\u4fa7", dxfattribs={"layer": "ARC_L", "height": 10}).set_placement((-100, 0))
        path = self.source_root / "arc.dxf"
        drawing.saveas(path)
        request = {**self.base, "file": path.name}

        evidence = bridge.dispatch({**request, "operation": "preview", "table": "spatial_evidence", "limit": 20})
        fields = [item["name"] for item in evidence["schema"]]
        rows = [dict(zip(fields, row)) for row in evidence["rows"]]
        linked_texts = {row["annotationText"]: row for row in rows}
        self.assertIn("\u5185\u4fa7", linked_texts)
        self.assertNotIn("\u5916\u4fa7", linked_texts)
        inner = linked_texts["\u5185\u4fa7"]
        self.assertEqual(inner["subjectEntityType"], "ARC")
        self.assertLess(float(inner["distance"]), 5.0)

        profile = bridge.dispatch({**request, "operation": "preview", "table": "semantic_profile", "limit": 1})
        profile_fields = [item["name"] for item in profile["schema"]]
        semantic_profile = dict(zip(profile_fields, profile["rows"][0]))
        relation_coverage = json.loads(semantic_profile["relationCoverageJson"])
        self.assertEqual(relation_coverage["methodVersion"], bridge.SPATIAL_EVIDENCE_METHOD_VERSION)
        self.assertEqual(
            relation_coverage["arcDistanceApproximation"],
            "arc_sweep_distance_with_endpoint_fallback",
        )

    def test_spaces_title_blocks_and_layer_roles_derived_from_drawing(self) -> None:
        drawing = ezdxf.new("R2018")
        drawing.units = 4
        drawing.layers.add("A-WALL", color=1)
        drawing.layers.add("轴线", color=2)
        drawing.layers.add("P-给排水", color=3)
        modelspace = drawing.modelspace()
        modelspace.add_lwpolyline(
            [(0, 0), (5000, 0), (5000, 4000), (0, 4000)], format="xy", close=True, dxfattribs={"layer": "ROOM"}
        )
        modelspace.add_text("\u5367\u5ba4", height=250).set_placement((1000, 2000))
        modelspace.add_lwpolyline([(6000, 0), (9000, 0), (9000, 2000), (6000, 2000)], format="xy", close=True)
        modelspace.add_text("\u8fc7\u9053", height=250).set_placement((6500, 800))
        modelspace.add_lwpolyline([(20000, 0), (26000, 0), (26000, 6000), (20000, 6000)], format="xy", close=True)
        modelspace.add_lwpolyline(
            [(0, 0), (42000, 0), (42000, 29700), (0, 29700)], format="xy", close=True, dxfattribs={"layer": "图框"}
        )
        modelspace.add_text("\u4e09\u5c42\u5e73\u9762\u56fe", height=350).set_placement((33000, 7000))
        modelspace.add_text("1:100", height=250).set_placement((34000, 5000))
        modelspace.add_text("JS-SAN-001", height=250).set_placement((33000, 3000))
        modelspace.add_text("2026.08.23", height=180).set_placement((32000, 1500))
        path = self.source_root / "floor.dxf"
        drawing.saveas(path)
        request = {**self.base, "file": path.name}

        layers_preview = bridge.dispatch({**request, "operation": "preview", "table": "layers", "limit": 20})
        layer_fields = [item["name"] for item in layers_preview["schema"]]
        layer_rows = [dict(zip(layer_fields, row)) for row in layers_preview["rows"]]
        roles_by_name = {row["name"]: row["role"] for row in layer_rows}
        self.assertEqual(roles_by_name["A-WALL"], "wall")
        self.assertEqual(roles_by_name["\u8f74\u7ebf"], "axis_grid")
        self.assertEqual(roles_by_name["P-\u7ed9\u6392\u6c34"], "plumbing")

        spaces_preview = bridge.dispatch({**request, "operation": "preview", "table": "spaces", "limit": 10})
        space_fields = [item["name"] for item in spaces_preview["schema"]]
        space_rows = [dict(zip(space_fields, row)) for row in spaces_preview["rows"]]
        self.assertEqual(len(space_rows), 2, space_rows)
        labels = sorted(row["primaryLabel"] for row in space_rows)
        self.assertEqual(labels, ["\u5367\u5ba4", "\u8fc7\u9053"])
        bedroom = next(row for row in space_rows if row["primaryLabel"] == "\u5367\u5ba4")
        self.assertAlmostEqual(float(bedroom["areaNormalizedM2"]), 20.0, places=3)
        self.assertEqual(bedroom["unitSource"], "insunits")
        self.assertEqual(bedroom["methodVersion"], bridge.SPACE_METHOD_VERSION)

        titles_preview = bridge.dispatch({**request, "operation": "preview", "table": "title_blocks", "limit": 5})
        title_fields = [item["name"] for item in titles_preview["schema"]]
        title_rows = [dict(zip(title_fields, row)) for row in titles_preview["rows"]]
        self.assertEqual(len(title_rows), 1)
        title = title_rows[0]
        self.assertEqual(title["drawingName"], "\u4e09\u5c42\u5e73\u9762\u56fe")
        self.assertEqual(title["drawingNumber"], "JS-SAN-001")
        self.assertEqual(title["scaleText"], "1:100")
        self.assertAlmostEqual(float(title["scaleDenominator"]), 100.0)
        self.assertEqual(title["dateText"], "2026.08.23")
        self.assertGreaterEqual(int(float(title["classifiedFieldCount"])), 3)

    def test_annotation_specs_and_leader_associations(self) -> None:
        drawing = ezdxf.new("R2018")
        drawing.units = 4
        drawing.layers.add("\u7ed9\u6392\u6c34-\u7ba1\u7ebf", color=3)
        modelspace = drawing.modelspace()
        modelspace.add_line((0, 0), (5000, 0), dxfattribs={"layer": "\u7ed9\u6392\u6c34-\u7ba1\u7ebf"})
        modelspace.add_leader([(5000, 0), (8000, 3000)])
        spec_text = "\u954d\u950c\u94a2\u7ba1DN100 \u03a6200 L=1500 PN16 600\u00d7400 M-0921 Q=2.5m3/h"
        modelspace.add_text(spec_text, height=250).set_placement((10500, 4600))
        modelspace.add_text("DN100", height=250).set_placement((8500, 3200))
        path = self.source_root / "specs.dxf"
        drawing.saveas(path)
        request = {**self.base, "file": path.name}

        specs_preview = bridge.dispatch({**request, "operation": "preview", "table": "annotation_specs", "limit": 20})
        spec_fields = [item["name"] for item in specs_preview["schema"]]
        spec_rows = [dict(zip(spec_fields, row)) for row in specs_preview["rows"]]
        by_kind = {row["specKind"]: row for row in spec_rows}
        self.assertEqual(
            sorted(by_kind.keys()),
            [
                "diameter_nominal",
                "diameter_symbol",
                "door_window_tag",
                "flow_rate",
                "length_tag",
                "pressure_rating",
                "section_size",
            ],
        )
        self.assertEqual(float(by_kind["diameter_nominal"]["valuePrimary"]), 100.0)
        self.assertEqual(by_kind["diameter_nominal"]["unit"], "mm")
        self.assertEqual(float(by_kind["pressure_rating"]["valuePrimary"]), 16.0)
        section = by_kind["section_size"]
        self.assertEqual(float(section["valuePrimary"]), 600.0)
        self.assertEqual(float(section["valueSecondary"]), 400.0)
        self.assertEqual(float(by_kind["door_window_tag"]["valuePrimary"]), 921.0)
        flow = by_kind["flow_rate"]
        self.assertEqual(float(flow["valuePrimary"]), 2.5)
        self.assertEqual(flow["unit"], "m3/h")
        dn_row = next(row for row in spec_rows if row["rawText"] == "DN100")
        self.assertEqual(dn_row["specKind"], "diameter_nominal")
        self.assertEqual(dn_row["methodVersion"], bridge.ANNOTATION_SPEC_METHOD_VERSION)

        leaders_preview = bridge.dispatch({**request, "operation": "preview", "table": "leader_associations", "limit": 10})
        leader_fields = [item["name"] for item in leaders_preview["schema"]]
        leader_rows = [dict(zip(leader_fields, row)) for row in leaders_preview["rows"]]
        self.assertEqual(len(leader_rows), 1)
        association = leader_rows[0]
        self.assertEqual(association["annotationText"], "DN100")
        self.assertTrue(association["annotationEntityId"])
        self.assertEqual(association["targetEntityType"], "LINE")
        self.assertLess(float(association["targetDistance"]), 1.0)
        self.assertGreaterEqual(float(association["confidence"]), 0.85)
        self.assertEqual(association["methodVersion"], bridge.LEADER_ASSOCIATION_METHOD_VERSION)

    def test_multileader_and_wall_detection(self) -> None:
        from ezdxf.math import Vec2

        drawing = ezdxf.new("R2018")
        drawing.units = 4
        drawing.layers.add("WALL", color=1)
        modelspace = drawing.modelspace()
        modelspace.add_line((0, 0), (5000, 0), dxfattribs={"layer": "\u7ed9\u6392\u6c34-\u7ba1\u7ebf"})
        builder = modelspace.add_multileader_mtext("Standard")
        builder.quick_leader(content="DN100", target=Vec2(5000, 0), segment1=Vec2(8000, 3000))
        builder.build(insert=Vec2(8000, 3000))
        path = self.source_root / "mleader.dxf"
        drawing.saveas(path)

        leaders_preview = bridge.dispatch({**self.base, "file": path.name, "operation": "preview", "table": "leader_associations", "limit": 10})
        leader_fields = [item["name"] for item in leaders_preview["schema"]]
        leader_rows = [dict(zip(leader_fields, row)) for row in leaders_preview["rows"]]
        self.assertEqual(len(leader_rows), 1)
        association = leader_rows[0]
        self.assertEqual(association["annotationText"], "DN100")
        self.assertEqual(association["targetEntityType"], "LINE")
        evidence = json.loads(association["evidenceJson"])
        self.assertEqual(evidence["leaderSource"], "MULTILEADER")

        wall_drawing = ezdxf.new("R2018")
        wall_drawing.units = 4
        wall_drawing.layers.add("WALL", color=1)
        wall_space = wall_drawing.modelspace()
        wall_space.add_line((1000, 1000), (6000, 1000), dxfattribs={"layer": "WALL"})
        wall_space.add_line((1000, 1200), (6000, 1200), dxfattribs={"layer": "WALL"})
        wall_space.add_line((2000, 3000), (2000, 8000), dxfattribs={"layer": "WALL"})
        wall_space.add_line((2500, 3000), (2500, 8000), dxfattribs={"layer": "WALL"})
        wall_space.add_line((10000, 10000), (16000, 10000), dxfattribs={"layer": "WALL"})
        wall_space.add_line((10000, 10300), (16000, 10300), dxfattribs={"layer": "\u8f74\u7ebf"})
        wall_path = self.source_root / "walls.dxf"
        wall_drawing.saveas(wall_path)
        request = {**self.base, "file": wall_path.name}

        walls_preview = bridge.dispatch({**request, "operation": "preview", "table": "walls", "limit": 20})
        wall_fields = [item["name"] for item in walls_preview["schema"]]
        wall_rows = [dict(zip(wall_fields, row)) for row in walls_preview["rows"]]
        self.assertEqual(len(wall_rows), 2)
        horizontal = next(row for row in wall_rows if float(row["angleDeg"]) < 1.0)
        vertical = next(row for row in wall_rows if float(row["angleDeg"]) > 89.0)
        self.assertAlmostEqual(float(horizontal["thicknessNormalizedM"]), 0.2, places=3)
        self.assertGreaterEqual(float(horizontal["lengthNormalizedM"]), 2.4)
        self.assertAlmostEqual(float(vertical["thicknessNormalizedM"]), 0.5, places=3)
        self.assertEqual(vertical["methodVersion"], bridge.WALL_METHOD_VERSION)

    def test_spec_takeoff_links_specs_to_quantities_and_raster_references(self) -> None:
        from ezdxf.math import Vec2

        drawing = ezdxf.new("R2018")
        drawing.units = 4
        drawing.layers.add("\u7ed9\u6392\u6c34-\u7ba1\u7ebf", color=3)
        modelspace = drawing.modelspace()
        modelspace.add_line((0, 0), (5000, 0), dxfattribs={"layer": "\u7ed9\u6392\u6c34-\u7ba1\u7ebf"})
        builder = modelspace.add_multileader_mtext("Standard")
        builder.quick_leader(content="DN100", target=Vec2(5000, 0), segment1=Vec2(8000, 3000))
        builder.build(insert=Vec2(8000, 3000))
        image_def = drawing.add_image_def(r"C:\scans\floor-01.png", size_in_pixel=(800, 600))
        modelspace.add_image(image_def, insert=(20000, 20000), size_in_units=(4000, 3000))
        path = self.source_root / "spec-takeoff.dxf"
        drawing.saveas(path)
        request = {**self.base, "file": path.name}

        takeoff_preview = bridge.dispatch({**request, "operation": "preview", "table": "spec_takeoff", "limit": 10})
        takeoff_fields = [item["name"] for item in takeoff_preview["schema"]]
        takeoff_rows = [dict(zip(takeoff_fields, row)) for row in takeoff_preview["rows"]]
        self.assertEqual(len(takeoff_rows), 1)
        rollup = takeoff_rows[0]
        self.assertEqual(rollup["specKind"], "diameter_nominal")
        self.assertEqual(float(rollup["valuePrimary"]), 100.0)
        self.assertEqual(int(float(rollup["itemCount"])), 1)
        self.assertAlmostEqual(float(rollup["lengthSumNormalizedM"]), 5.0, places=3)
        self.assertEqual(rollup["methodVersion"], bridge.SPEC_TAKEOFF_METHOD_VERSION)

        raster_preview = bridge.dispatch({**request, "operation": "preview", "table": "raster_references", "limit": 10})
        raster_fields = [item["name"] for item in raster_preview["schema"]]
        raster_rows = [dict(zip(raster_fields, row)) for row in raster_preview["rows"]]
        self.assertEqual(len(raster_rows), 1)
        reference = raster_rows[0]
        self.assertEqual(reference["fileName"], "floor-01.png")
        self.assertEqual(float(reference["pixelWidth"]), 800.0)
        self.assertEqual(float(reference["widthUnits"]), 4000.0)
        self.assertNotIn("scans", reference["evidenceJson"])
        self.assertEqual(reference["methodVersion"], bridge.RASTER_METHOD_VERSION)

        with patch("cad.raster.cad_ezdxf_raster_rows.resolve_rapidocr_engine", return_value=None):
            ocr_preview = bridge.dispatch({
                **request,
                "operation": "preview",
                "table": "raster_texts",
                "limit": 10,
            })
        self.assertTrue(ocr_preview["ok"])
        self.assertEqual(ocr_preview["rowCount"], 0)
        self.assertTrue(any(
            "raster_ocr_runtime_unavailable" in diagnostic
            for diagnostic in ocr_preview["diagnostics"]
        ))

    def test_text_roles_classify_annotations(self) -> None:
        drawing = ezdxf.new("R2018")
        drawing.units = 4
        modelspace = drawing.modelspace()
        samples = [
            ("\u5367\u5ba4", "room_label"),
            ("\u00b10.000", "elevation_mark"),
            ("3.900", "elevation_mark"),
            ("\u6807\u9ad8\u672a\u77e5", "cjk_label"),
            ("A", "axis_label"),
            ("\u2461", "axis_label"),
            ("FCU-12", "equipment_tag"),
            ("M-0921", "door_window_tag"),
            ("600\u00d7400", "size_label"),
            ("\u672c\u5c42\u7ed9\u6392\u6c34\u7ba1\u9053\u6cbf\u8d70\u5eca\u9876\u655f\u8bbe\uff0c\u6807\u9ad8\u53c2\u7167\u56fe\u7eb8\u8bf4\u660e\u3002", "note_text"),
        ]
        for index, (text, _expected) in enumerate(samples):
            modelspace.add_text(text, height=250).set_placement((index * 3000, 0))
        path = self.source_root / "roles.dxf"
        drawing.saveas(path)
        preview = bridge.dispatch({**self.base, "file": path.name, "operation": "preview", "table": "texts", "limit": 30})
        fields = [item["name"] for item in preview["schema"]]
        rows = [dict(zip(fields, row)) for row in preview["rows"]]
        role_by_text = {row["plainText"]: row["textRole"] for row in rows}
        for text, expected in samples:
            self.assertEqual(role_by_text.get(text), expected, f"text={text!r}")
        elevations = [
            float(row["elevationMeters"]) for row in rows
            if row["textRole"] == "elevation_mark" and row["elevationMeters"]
        ]
        self.assertIn(0.0, elevations)
        self.assertIn(3.9, elevations)

    def test_raster_ocr_maps_pixel_boxes_into_unit_space(self) -> None:
        from cad.raster.cad_raster_ocr import (
            RASTER_TEXT_METHOD_VERSION,
            pixel_point_to_units,
            raster_text_rows as build_raster_text_rows,
        )

        drawing = ezdxf.new("R2018")
        drawing.units = 4
        modelspace = drawing.modelspace()
        image_def = drawing.add_image_def(r"C:\scans\level-2.png", size_in_pixel=(1000, 500))
        image = modelspace.add_image(image_def, insert=(10000, 20000), size_in_units=(5000, 2500))
        path = self.source_root / "raster-ocr.dxf"
        drawing.saveas(path)

        anchor = pixel_point_to_units(
            px=500.0, py=250.0, pixel_width=1000.0, pixel_height=500.0,
            insert_x=10000.0, insert_y=20000.0,
            u_x=5.0, u_y=0.0, v_x=0.0, v_y=5.0,
        )
        self.assertAlmostEqual(anchor[0], 12500.0)
        self.assertAlmostEqual(anchor[1], 21250.0)

        def fake_engine(image_path: str, pixel_width: int, pixel_height: int):
            self.assertTrue(image_path.endswith("level-2.png"))
            return [{
                "text": "\u6d88\u706b\u6813 DN100",
                "confidence": 0.93,
                "bboxPx": [[400.0, 200.0], [600.0, 200.0], [600.0, 240.0], [400.0, 240.0]],
            }]

        rows = build_raster_text_rows(
            entities=image_entity_only(drawing),
            engine=fake_engine,
            resolve_image_path=lambda filename: filename,
            source_sha256="c" * 64,
            drawing_id="cad-drawing:raster",
        )
        self.assertEqual(len(rows), 1)
        row = rows[0]
        self.assertEqual(row["imageHandle"], str(image.dxf.handle))
        self.assertEqual(row["fileName"], "level-2.png")
        self.assertGreater(float(row["confidence"]), 0.9)
        self.assertAlmostEqual(float(row["minUnitX"]), 12000.0)
        self.assertAlmostEqual(float(row["maxUnitX"]), 13000.0)
        self.assertAlmostEqual(float(row["anchorUnitY"]), 21400.0)
        self.assertEqual(row["methodVersion"], RASTER_TEXT_METHOD_VERSION)

        unavailable = None
        empty = build_raster_text_rows(
            entities=image_entity_only(drawing),
            engine=lambda _path, _w, _h: [],
            resolve_image_path=lambda filename: filename,
            source_sha256="c" * 64,
            drawing_id="cad-drawing:raster",
        )
        self.assertEqual(empty, [])

    def test_structural_grid_axes_detected_with_bubble_labels(self) -> None:
        drawing = ezdxf.new("R2018")
        drawing.units = 4
        drawing.layers.add("AXIS", color=1)
        modelspace = drawing.modelspace()
        modelspace.add_line((0, -1000), (0, 7000), dxfattribs={"layer": "AXIS"})
        modelspace.add_line((6000, -1000), (6000, 7000), dxfattribs={"layer": "AXIS"})
        modelspace.add_line((-1000, 0), (7000, 0), dxfattribs={"layer": "AXIS"})
        modelspace.add_text("1", height=500).set_placement((-250, 7600))
        modelspace.add_text("2", height=500).set_placement((5750, 7600))
        modelspace.add_text("A", height=500).set_placement((-1600, 100))
        path = self.source_root / "grid.dxf"
        drawing.saveas(path)
        request = {**self.base, "file": path.name}

        preview = bridge.dispatch({**request, "operation": "preview", "table": "grid_axes", "limit": 10})
        fields = [item["name"] for item in preview["schema"]]
        rows = [dict(zip(fields, row)) for row in preview["rows"]]
        self.assertEqual(len(rows), 3)
        verticals = [row for row in rows if row["orientation"] == "vertical"]
        horizontals = [row for row in rows if row["orientation"] == "horizontal"]
        self.assertEqual(len(verticals), 2)
        self.assertEqual(len(horizontals), 1)
        labels_by_position = {float(row["positionRaw"]): row["label"] for row in verticals}
        self.assertEqual(labels_by_position[0.0], "1")
        self.assertEqual(labels_by_position[6000.0], "2")
        self.assertEqual(horizontals[0]["label"], "A")
        self.assertAlmostEqual(float(verticals[0]["spanRaw"]), 8000.0, places=3)
        self.assertEqual(rows[0]["methodVersion"], GRID_AXIS_METHOD_VERSION)

    def test_material_regions_text_grids_and_dimension_audit(self) -> None:
        drawing = ezdxf.new("R2018")
        drawing.units = 4
        drawing.layers.add("CONC", color=1)
        modelspace = drawing.modelspace()
        hatch = modelspace.add_hatch(dxfattribs={"layer": "CONC"})
        hatch.set_pattern_fill("AR-CONC", color=7)
        hatch.paths.add_polyline_path([(0, 0), (3000, 0), (3000, 2000), (0, 2000)], is_closed=True)

        grid_texts = [
            ("\u95e8\u7a97\u8868", 0, 9000, 400),
            ("M-0921", 0, 8500, 250),
            ("6", 6000, 8500, 250),
            ("C-1518", 0, 8000, 250),
            ("3", 6000, 8000, 250),
            ("MC-2427", 0, 7500, 250),
            ("2", 6000, 7500, 250),
        ]
        for text, x, y, height in grid_texts:
            modelspace.add_text(text, height=height).set_placement((x, y))

        dim = modelspace.add_linear_dim(base=(0, -1500), p1=(0, 0), p2=(5000, 0), text="6500", dimstyle="EZDXF")
        dim.render()
        path = self.source_root / "materials.dxf"
        drawing.saveas(path)
        request = {**self.base, "file": path.name}

        materials = bridge.dispatch({**request, "operation": "preview", "table": "material_regions", "limit": 10})
        material_fields = [item["name"] for item in materials["schema"]]
        material_rows = [dict(zip(material_fields, row)) for row in materials["rows"]]
        self.assertEqual(len(material_rows), 1)
        self.assertEqual(material_rows[0]["materialClass"], "concrete")
        self.assertAlmostEqual(float(material_rows[0]["areaNormalizedM2"]), 6.0, places=3)

        grids = bridge.dispatch({**request, "operation": "preview", "table": "text_grids", "limit": 10})
        grid_fields = [item["name"] for item in grids["schema"]]
        grid_rows = [dict(zip(grid_fields, row)) for row in grids["rows"]]
        schedules = [row for row in grid_rows if row["gridKind"] == "door_window_schedule"]
        self.assertEqual(len(schedules), 1)
        self.assertGreaterEqual(int(float(schedules[0]["rowCount"])), 3)

        audit = bridge.dispatch({**request, "operation": "preview", "table": "dimension_audit", "limit": 10})
        audit_fields = [item["name"] for item in audit["schema"]]
        audit_rows = [dict(zip(audit_fields, row)) for row in audit["rows"]]
        self.assertEqual(len(audit_rows), 1)
        discrepancy = audit_rows[0]
        self.assertAlmostEqual(float(discrepancy["annotatedValue"]), 6500.0, places=3)
        self.assertAlmostEqual(float(discrepancy["measuredValue"]), 5000.0, places=3)
        self.assertEqual(discrepancy["severity"], "major")
        self.assertEqual(discrepancy["methodVersion"], DIMENSION_AUDIT_METHOD_VERSION)


def image_entity_only(drawing):
    from cad.document.cad_ezdxf_document import entity_containers

    return [
        (container_type, container_name, entity)
        for container_type, container_name, entity in entity_containers(drawing)
        if entity.dxftype() == "IMAGE"
    ]


if __name__ == "__main__":
    unittest.main()
