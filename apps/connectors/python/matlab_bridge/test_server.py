from __future__ import annotations

import json
import tempfile
import threading
import unittest
from pathlib import Path
from urllib.request import Request, urlopen

from .provider import BridgeConfig, MatlabBridgeProvider
from .server import MatlabBridgeApp, create_server
from .smoke import run_smoke


class MatlabBridgeServerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.artifact_root = tempfile.TemporaryDirectory()
        provider = MatlabBridgeProvider(BridgeConfig(
            assume_running=True,
            preview_limit=10,
            artifact_root=Path(cls.artifact_root.name),
        ))
        cls.server = create_server("127.0.0.1", 0, MatlabBridgeApp(provider))
        cls.url = f"http://127.0.0.1:{cls.server.server_port}"
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=2)
        cls.artifact_root.cleanup()

    def test_health_and_manifest(self) -> None:
        health = self.get_json("/health")
        manifest_response = self.get_json("/manifest")
        manifest = manifest_response["manifest"]

        self.assertTrue(health["ok"])
        self.assertEqual(health["connectorId"], "platform.matlab")
        self.assertEqual(health["sourceTypeId"], "matlab-engine")
        self.assertEqual(manifest["id"], "platform.matlab")
        self.assertEqual(manifest["sourceTypeId"], "matlab-engine")
        self.assertEqual(manifest["runtime"]["adapterId"], "platform.matlab")
        self.assertEqual(manifest["runtime"]["placement"], "external_runtime")
        self.assertIn("controlled_computation", manifest["capabilities"])
        self.assertIn("controlled computations", manifest["governance"]["writebackPolicy"])
        self.assertEqual(manifest["operations"], [
            "testConnection",
            "discoverSources",
            "inspectSchema",
            "previewRecords",
            "planSync",
            "runSync",
            "writeBackRecords",
        ])

    def test_preview_workspace_records(self) -> None:
        preview = self.post_json("/dispatch", {
            "operation": "previewRecords",
            "connectorId": "platform.matlab",
            "sourceTypeId": "matlab-engine",
            "objectRef": "workspace:",
            "fieldNames": ["Name", "Class"],
            "limit": 2,
        })

        self.assertTrue(preview["ok"])
        self.assertEqual([field["name"] for field in preview["fields"]], ["Name", "Class"])
        self.assertEqual(preview["rows"][0], ["simInput", "Simulink.SimulationInput"])

    def test_preview_workspace_variable_records(self) -> None:
        preview = self.post_json("/dispatch", {
            "operation": "previewRecords",
            "connectorId": "platform.matlab",
            "sourceTypeId": "matlab-engine",
            "objectRef": "workspace:controllerGain",
            "fieldNames": ["Index", "Value"],
            "limit": 2,
        })

        self.assertTrue(preview["ok"])
        self.assertEqual([field["name"] for field in preview["fields"]], ["Index", "Value"])
        self.assertEqual(preview["rows"], [["1", "1.25"], ["2", "0.80"]])

    def test_preview_controlled_computations(self) -> None:
        preview = self.post_json("/dispatch", {
            "operation": "previewRecords",
            "connectorId": "platform.matlab",
            "sourceTypeId": "matlab-engine",
            "objectRef": "computations:",
            "fieldNames": ["Calculation", "Input Contract"],
            "limit": 5,
        })

        self.assertTrue(preview["ok"])
        self.assertEqual([field["name"] for field in preview["fields"]], ["Calculation", "Input Contract"])
        self.assertEqual([row[0] for row in preview["rows"]], ["matrix_svd_summary", "linear_system_solve"])
        self.assertEqual(preview["rowCount"], 2)

    def test_smoke_cli_flow(self) -> None:
        result = run_smoke(self.url, variable_name="controllerGain", limit=2)

        self.assertTrue(result["ok"])
        self.assertEqual(result["baseUrl"], self.url)
        self.assertEqual(result["workspace"]["sampleRows"][0], ["simInput", "Simulink.SimulationInput"])
        self.assertEqual(result["variable"]["sampleRows"], [["1", "1.25"], ["2", "0.80"]])
        self.assertEqual(result["dryRunSync"]["ok"], True)
        self.assertEqual(result["dryRunSync"]["firstRunStatus"], "completed")
        self.assertEqual(result["dryRunSync"]["firstArtifact"]["kind"], "sample_table")
        self.assertEqual(result["results"]["ok"], True)
        self.assertEqual(result["results"]["fields"], ["Name", "Rows", "URI"])
        self.assertGreaterEqual(result["results"]["rowCount"], 1)
        self.assertEqual(result["results"]["sampleRows"][0][0], "MATLAB workspace variable sample")
        self.assertEqual(result["results"]["sampleRows"][0][2], result["dryRunSync"]["firstArtifact"]["uri"])

    def test_run_sync_blocks_live_execution(self) -> None:
        dry_run = self.post_json("/dispatch", {
            "operation": "runSync",
            "connectorId": "platform.matlab",
            "sourceTypeId": "matlab-engine",
            "syncIds": ["sync-matlab-workspace-snapshot"],
            "dryRun": True,
        })
        live = self.post_json("/dispatch", {
            "operation": "runSync",
            "connectorId": "platform.matlab",
            "sourceTypeId": "matlab-engine",
            "syncIds": ["sync-matlab-workspace-snapshot"],
            "dryRun": False,
        })

        self.assertTrue(dry_run["ok"])
        self.assertEqual(dry_run["runs"][0]["sourceId"], "source-matlab-engine")
        self.assertEqual(dry_run["runs"][0]["syncId"], "sync-matlab-workspace-snapshot")
        self.assertEqual(dry_run["runs"][0]["artifacts"][0]["kind"], "sample_table")
        self.assertFalse(live["ok"])
        self.assertEqual(live["runs"][0]["status"], "blocked")

    def test_run_sync_rejects_unknown_sync_ids(self) -> None:
        response = self.post_json("/dispatch", {
            "operation": "runSync",
            "connectorId": "platform.matlab",
            "sourceTypeId": "matlab-engine",
            "syncIds": ["sync-matlab-not-real"],
            "dryRun": True,
        })

        self.assertFalse(response["ok"])
        self.assertEqual(response["runs"], [])
        self.assertEqual(response["diagnostics"][-1]["code"], "matlab.sync.unknown_sync_id")

    def test_writeback_dry_run_plans_workspace_variable_write(self) -> None:
        response = self.post_json("/dispatch", {
            "operation": "writeBackRecords",
            "connectorId": "platform.matlab",
            "sourceTypeId": "matlab-engine",
            "objectRef": "workspace:",
            "action": "update",
            "dryRun": True,
            "records": [{
                "fields": {
                    "variableName": "controllerGain",
                    "value": [1.25, 0.8, 0.05],
                },
            }],
        })

        self.assertTrue(response["ok"])
        self.assertEqual(response["operation"], "writeBackRecords")
        self.assertEqual(response["writes"][0]["objectRef"], "workspace:controllerGain")
        self.assertEqual(response["writes"][0]["status"], "completed")

    def test_writeback_dry_run_plans_controlled_computation(self) -> None:
        response = self.post_json("/dispatch", {
            "operation": "writeBackRecords",
            "connectorId": "platform.matlab",
            "sourceTypeId": "matlab-engine",
            "objectRef": "workspace:",
            "action": "compute",
            "dryRun": True,
            "records": [{
                "fields": {
                    "variableName": "foundryInputMatrix",
                    "resultVariableName": "foundryMatrixSummary",
                    "calculation": "matrix_svd_summary",
                    "value": [[4, 1, 0], [1, 3, 1], [0, 1, 2]],
                },
            }],
        })
        blocked = self.post_json("/dispatch", {
            "operation": "writeBackRecords",
            "connectorId": "platform.matlab",
            "sourceTypeId": "matlab-engine",
            "objectRef": "workspace:",
            "action": "compute",
            "dryRun": True,
            "records": [{
                "fields": {
                    "variableName": "foundryInputMatrix",
                    "resultVariableName": "foundryMatrixSummary",
                    "calculation": "eval_untrusted_script",
                    "value": [[4, 1, 0], [1, 3, 1], [0, 1, 2]],
                },
            }],
        })

        self.assertTrue(response["ok"])
        self.assertEqual(response["operation"], "writeBackRecords")
        self.assertEqual(response["action"], "compute")
        self.assertEqual(response["writes"][0]["objectRef"], "workspace:foundryMatrixSummary")
        self.assertEqual(response["writes"][0]["status"], "completed")
        self.assertIn("matrix_svd_summary", response["writes"][0]["detail"])
        self.assertFalse(blocked["ok"])
        self.assertEqual(blocked["writes"][0]["status"], "blocked")
        self.assertIn("Unsupported MATLAB calculation", blocked["writes"][0]["blockers"][0])

    def get_json(self, path: str) -> dict:
        with urlopen(f"{self.url}{path}", timeout=5) as response:
            return json.loads(response.read().decode("utf-8"))

    def post_json(self, path: str, body: dict) -> dict:
        request = Request(
            f"{self.url}{path}",
            data=json.dumps(body).encode("utf-8"),
            headers={"content-type": "application/json"},
            method="POST",
        )
        with urlopen(request, timeout=5) as response:
            return json.loads(response.read().decode("utf-8"))


if __name__ == "__main__":
    unittest.main()
