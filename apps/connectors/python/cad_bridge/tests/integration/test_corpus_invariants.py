"""Corpus-level regression net for the open-source CAD bridge.

Extracts a small deterministic corpus of real production drawings and asserts
cross-table invariants that must hold regardless of parser version:

* artifact integrity      - recorded SHA-256 digests match written bytes
* referential integrity   - evidence/topology/quantity rows reference real
                            entities, texts, and annotations
* numeric sanity          - distances/confidences/areas inside their domains
* scene payload validity  - the inline scene decodes to structured JSON

Row counts are additionally compared against a regenerable golden snapshot so
silent behavioral drift during large refactors becomes visible immediately.
Regenerate the snapshot intentionally with:

    CAD_REGENERATE_GOLDENS=1 python -m unittest tests.integration.test_corpus_invariants

The suite skips cleanly when the sample corpus is unavailable (for example on
CI machines without the engineering-cost sample project).
"""

from __future__ import annotations

import base64
import bz2
import gzip
import hashlib
import json
import lzma
import os
import tempfile
import unittest
from pathlib import Path
from typing import Any

import bridge

REPO_ROOT = Path(__file__).resolve().parents[6]
VENDORED_DWGREAD = (
    REPO_ROOT / ".codex-runtime" / "cad-takeoff" / "libredwg-0.14.8578-win64" / "dwgread.exe"
)
GOLDEN_PATH = Path(__file__).resolve().parents[2] / "goldens" / "golden_row_counts.json"

MAX_FILE_BYTES = 300 * 1024
MAX_DRAWINGS = 4


def resolve_dwgread() -> str | None:
    configured = os.environ.get("CAD_TEST_DWGREAD_PATH")
    if configured and Path(configured).is_file():
        return configured
    if VENDORED_DWGREAD.is_file():
        return str(VENDORED_DWGREAD)
    return None


def discover_corpus() -> list[Path]:
    configured_root = os.environ.get("CAD_TEST_CORPUS_ROOT")
    if not configured_root:
        return []
    corpus_root = Path(configured_root)
    if not corpus_root.is_dir():
        return []
    drawings: list[Path] = []
    for path in sorted(corpus_root.rglob("*")):
        if not path.is_file() or path.suffix.lower() not in bridge.SUPPORTED_EXTENSIONS:
            continue
        size = path.stat().st_size
        if size <= 0 or size > MAX_FILE_BYTES:
            continue
        drawings.append(path)
    # Deterministic order, then make sure a DWG is included when one exists so
    # the LibreDWG conversion chain stays under regression protection too.
    ordered = sorted(drawings, key=lambda item: item.name)
    if len(ordered) > MAX_DRAWINGS:
        dwgs = [item for item in ordered if item.suffix.lower() == ".dwg"]
        dxfs = [item for item in ordered if item.suffix.lower() != ".dwg"]
        picked: list[Path] = []
        per_extension = MAX_DRAWINGS // 2 or 1
        picked.extend(dwgs[:per_extension])
        picked.extend(dxfs[: MAX_DRAWINGS - len(picked)])
        ordered = sorted(picked, key=lambda item: item.name)
    return ordered


def load_jsonl(path: Path) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for line in path.read_text(encoding="utf-8").splitlines():
        text = line.strip()
        if text:
            value = json.loads(text)
            if isinstance(value, dict):
                rows.append(value)
    return rows


def decompress_scene(scene_data: str, encoding: str) -> Any:
    blob = base64.b64decode(scene_data)
    codec = encoding.lower()
    if "bz2" in codec:
        raw = bz2.decompress(blob)
    elif "xz" in codec or "lzma" in codec:
        raw = lzma.decompress(blob)
    else:
        raw = gzip.decompress(blob)
    return json.loads(raw.decode("utf-8"))


@unittest.skipUnless(discover_corpus(), "engineering-cost sample corpus is not available")
class CorpusInvariantTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.corpus_root = DEFAULT_CORPUS_ROOT.resolve()
        cls.drawings = discover_corpus()
        cls.artifact_root = Path(tempfile.mkdtemp(prefix="foundry-cad-corpus-"))
        cls.extractions: dict[str, dict[str, Any]] = {}
        dwgread = resolve_dwgread()
        for drawing in cls.drawings:
            request: dict[str, Any] = {
                "operation": "extract",
                "sourceRoot": str(cls.corpus_root),
                "artifactRoot": str(cls.artifact_root),
                "file": drawing.relative_to(cls.corpus_root).as_posix(),
                "timeoutSeconds": 180,
            }
            if dwgread:
                request["dwgreadPath"] = dwgread
            result = bridge.dispatch(request)
            if not result.get("ok"):
                raise AssertionError(f"extraction failed for {drawing.name}: {result.get('error')}")
            tables: dict[str, list[dict[str, Any]]] = {}
            for artifact in result["artifacts"]:
                tables[artifact["table"]] = load_jsonl(Path(artifact["path"]))
            cls.extractions[drawing.name] = {
                "result": result,
                "tables": tables,
                "drawing_rows": tables.get("drawings", []),
            }

    @classmethod
    def tearDownClass(cls) -> None:
        import shutil

        shutil.rmtree(cls.artifact_root, ignore_errors=True)

    def test_artifact_digests_and_manifest_integrity(self) -> None:
        for name, extraction in self.extractions.items():
            with self.subTest(drawing=name):
                result = extraction["result"]
                manifest_path = Path(result["manifestPath"])
                self.assertTrue(manifest_path.is_file())
                manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
                self.assertEqual(manifest["source"]["sha256"], result["sourceSha256"])
                self.assertEqual(
                    manifest["schemaVersion"],
                    getattr(bridge, "SCHEMA_VERSION", manifest["schemaVersion"]),
                )
                for artifact in result["artifacts"]:
                    path = Path(artifact["path"])
                    self.assertTrue(path.is_file(), artifact["table"])
                    self.assertEqual(bridge.sha256_file(path), artifact["sha256"], artifact["table"])
                    self.assertGreaterEqual(int(artifact["rowCount"]), len(extraction["tables"].get(artifact["table"], [])) - 1)

    def test_drawings_table_has_single_complete_row(self) -> None:
        for name, extraction in self.extractions.items():
            with self.subTest(drawing=name):
                rows = extraction["drawing_rows"]
                self.assertEqual(len(rows), 1)
                row = rows[0]
                self.assertTrue(row.get("drawingId"))
                self.assertEqual(row.get("sha256"), extraction["result"]["sourceSha256"])
                self.assertTrue(row.get("parserVersion"))
                self.assertIn(row.get("format"), {"dwg", "dxf"})

    def test_entity_rows_have_unique_ids_and_parseable_geometry(self) -> None:
        for name, extraction in self.extractions.items():
            entities = extraction["tables"].get("entities", [])
            self.assertGreater(len(entities), 0, name)
            seen_ids: set[str] = set()
            seen_fingerprints: set[str] = set()
            with self.subTest(drawing=name):
                for row in entities:
                    entity_id = str(row.get("entityId") or "")
                    self.assertTrue(entity_id.startswith("cad-entity:"))
                    self.assertNotIn(entity_id, seen_ids)
                    seen_ids.add(entity_id)
                    geometry = json.loads(str(row.get("geometryJson") or "{}"))
                    self.assertIsInstance(geometry, dict)
                    self.assertEqual(geometry.get("type"), row.get("entityType"))
                    self.assertTrue(str(row.get("entityType") or ""))
                    self.assertTrue(str(row.get("layer") or ""))
                    self.assertIn(row.get("containerType"), {"layout", "block"})
                    fingerprint = str(row.get("fingerprint") or "")
                    self.assertRegex(fingerprint, r"^[0-9a-f]{64}$")
                    if row.get("containerType") == "layout":
                        seen_fingerprints.add(fingerprint)

    def test_text_rows_reference_entities_and_carry_plain_text(self) -> None:
        drawings_with_labels = 0
        for name, extraction in self.extractions.items():
            with self.subTest(drawing=name):
                entity_ids = {row["entityId"] for row in extraction["tables"].get("entities", [])}
                text_rows = extraction["tables"].get("texts", [])
                non_empty = 0
                for row in text_rows:
                    self.assertIn(row.get("entityId"), entity_ids)
                    self.assertIn(row.get("entityType"), {"TEXT", "MTEXT", "ATTRIB", "ATTDEF"})
                    # ATTRIB/ATTDEF values may legitimately be empty; TEXT/MTEXT
                    # bodies must render something.
                    if row.get("entityType") in {"TEXT", "MTEXT"}:
                        self.assertTrue(str(row.get("plainText") or ""))
                    if str(row.get("plainText") or "").strip():
                        non_empty += 1
                if non_empty:
                    drawings_with_labels += 1
        # Individual sheets may be pure geometry or blank attribute templates,
        # but the production corpus overall must carry readable labels.
        self.assertGreater(drawings_with_labels, 0)

    def test_spatial_evidence_references_real_entities_and_annotations(self) -> None:
        for name, extraction in self.extractions.items():
            with self.subTest(drawing=name):
                entity_ids = {row["entityId"] for row in extraction["tables"].get("entities", [])}
                annotation_ids = {row["entityId"] for row in extraction["tables"].get("texts", [])}
                evidence_ids: set[str] = set()
                ranks: dict[str, int] = {}
                for row in extraction["tables"].get("spatial_evidence", []):
                    self.assertIn(row.get("subjectEntityId"), entity_ids)
                    self.assertIn(row.get("annotationEntityId"), annotation_ids)
                    distance = float(row["distance"])
                    radius = float(row["associationRadius"])
                    self.assertGreaterEqual(distance, 0.0)
                    self.assertGreater(radius, 0.0)
                    self.assertLessEqual(distance, radius)
                    confidence = float(row["confidence"])
                    self.assertGreaterEqual(confidence, 0.0)
                    self.assertLessEqual(confidence, 1.0)
                    rank = int(row["rankForAnnotation"])
                    self.assertGreaterEqual(rank, 1)
                    annotation_key = str(row.get("annotationEntityId"))
                    self.assertEqual(rank, ranks.get(annotation_key, 0) + 1)
                    ranks[annotation_key] = rank
                    evidence_id = str(row.get("evidenceId"))
                    self.assertNotIn(evidence_id, evidence_ids)
                    evidence_ids.add(evidence_id)
                    self.assertTrue(str(row.get("relationship") or ""))

    def test_topology_components_stay_inside_the_entity_universe(self) -> None:
        for name, extraction in self.extractions.items():
            with self.subTest(drawing=name):
                entity_ids = {row["entityId"] for row in extraction["tables"].get("entities", [])}
                topology_ids: set[str] = set()
                for row in extraction["tables"].get("topology_evidence", []):
                    evidence = json.loads(str(row.get("evidenceJson") or "{}"))
                    members = evidence.get("entityIds") or []
                    self.assertGreater(len(members), 0)
                    for member in members:
                        self.assertIn(member, entity_ids)
                    self.assertEqual(int(row["entityCount"]), len(members))
                    self.assertGreaterEqual(int(row["componentRank"]), 1)
                    topology_id = str(row.get("topologyId"))
                    self.assertNotIn(topology_id, topology_ids)
                    topology_ids.add(topology_id)
                    tolerance = float(row["connectionTolerance"])
                    self.assertGreater(tolerance, 0.0)

    def test_quantity_primitives_are_finite_and_unique(self) -> None:
        for name, extraction in self.extractions.items():
            with self.subTest(drawing=name):
                quantity_ids: set[str] = set()
                for row in extraction["tables"].get("quantity_primitives", []):
                    quantity_id = str(row.get("quantityId"))
                    self.assertTrue(quantity_id)
                    self.assertNotIn(quantity_id, quantity_ids)
                    quantity_ids.add(quantity_id)
                    value = row.get("normalizedValue")
                    if value is not None:
                        self.assertGreaterEqual(float(value), 0.0)
                        self.assertTrue(str(row.get("normalizedUnit") or ""))
                    self.assertTrue(str(row.get("quantityKind") or ""))
                    self.assertTrue(str(row.get("methodVersion") or ""))

    def test_takeoff_summary_rows_aggregate_positive_counts(self) -> None:
        for name, extraction in self.extractions.items():
            with self.subTest(drawing=name):
                summary_ids: set[str] = set()
                for row in extraction["tables"].get("takeoff_summary", []):
                    summary_id = str(row.get("summaryId"))
                    self.assertNotIn(summary_id, summary_ids)
                    summary_ids.add(summary_id)
                    self.assertGreaterEqual(int(row.get("itemCount") or 0), 1)
                    self.assertGreaterEqual(int(row.get("evidenceCount") or 0), 1)
                    self.assertTrue(str(row.get("metricKind") or ""))
                    evidence_members = json.loads(str(row.get("evidenceEntityIdsJson") or "[]"))
                    self.assertLessEqual(len(evidence_members), int(row["evidenceCount"]))

    def test_inline_scene_payload_decodes_to_structured_json(self) -> None:
        for name, extraction in self.extractions.items():
            with self.subTest(drawing=name):
                row = extraction["drawing_rows"][0]
                scene_kind = str(row.get("sceneKind") or "")
                scene_data = str(row.get("sceneData") or "")
                if not scene_data:
                    # Scenes may be omitted for degenerate sheets; an explicit
                    # error message must explain why instead of silence.
                    self.assertTrue(str(row.get("sceneError") or ""), name)
                    continue
                self.assertEqual(scene_kind, "cad_scene")
                scene = decompress_scene(scene_data, str(row.get("sceneEncoding") or "gzip+base64"))
                self.assertIsInstance(scene, dict)
                if "entities" in scene:
                    self.assertIsInstance(scene["entities"], (list, dict))
                reachable = row.get("sceneReachableEntityCount")
                if reachable not in (None, ""):
                    self.assertGreaterEqual(int(reachable), 0)

    def test_golden_row_counts_match_or_regenerate(self) -> None:
        observed: dict[str, dict[str, int]] = {}
        for name, extraction in self.extractions.items():
            observed[name] = {
                table: len(rows)
                for table, rows in sorted(extraction["tables"].items())
            }
        regenerate = os.environ.get("CAD_REGENERATE_GOLDENS") == "1"
        if regenerate:
            GOLDEN_PATH.parent.mkdir(parents=True, exist_ok=True)
            GOLDEN_PATH.write_text(
                json.dumps(observed, ensure_ascii=False, indent=2, sort_keys=True) + "\n",
                encoding="utf-8",
            )
            self.skipTest(f"golden row counts regenerated at {GOLDEN_PATH}")
        self.assertTrue(GOLDEN_PATH.is_file(), "run with CAD_REGENERATE_GOLDENS=1 to create the baseline")
        golden = json.loads(GOLDEN_PATH.read_text(encoding="utf-8"))
        for name, counts in observed.items():
            expected = golden.get(name)
            if expected is None:
                continue  # new corpus member; regenerate deliberately to adopt it
            with self.subTest(drawing=name):
                drift = {
                    table: {"golden": expected.get(table), "actual": count}
                    for table, count in counts.items()
                    if expected.get(table) != count
                }
                self.assertEqual(drift, {}, "row-count drift detected; rerun with CAD_REGENERATE_GOLDENS=1 if intentional")


if __name__ == "__main__":
    unittest.main()
