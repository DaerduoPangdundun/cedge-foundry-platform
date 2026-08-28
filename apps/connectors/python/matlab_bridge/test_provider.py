from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

from .provider import BridgeConfig, MatlabBridgeProvider, MatlabEngineAdapter, _engine_install_guidance


class FakeEngine:
    def __init__(self) -> None:
        self.connected_name: str | None = None
        self.executed: list[str] = []

    def eval(self, expression: str, nargout: int = 0) -> str:
        self.executed.append(expression)
        if expression == "assignin('base','controllerGain',[1.25 0.80 0.05])":
            return ""
        if expression == "jsonencode(evalin('base','whos'))":
            if nargout != 1:
                raise AssertionError(f"unexpected nargout: {nargout}")
            return json.dumps([
                {
                    "name": "plantModel",
                    "class": "double",
                    "size": [4, 2],
                    "bytes": 64,
                    "global": False,
                },
                {
                    "name": "controllerState",
                    "class": "struct",
                    "size": [1, 1],
                    "bytes": 512,
                    "global": True,
                },
            ])
        if "evalin('base','plantModel')" in expression:
            if nargout != 1:
                raise AssertionError(f"unexpected nargout: {nargout}")
            return json.dumps({
                "class": "double",
                "size": [2, 2],
                "value": [[1.0, 2.0], [3.0, 4.0]],
            })
        else:
            raise AssertionError(f"unexpected MATLAB expression: {expression}")


class FakeEngineModule:
    def __init__(self) -> None:
        self.engine = FakeEngine()
        self.connected_names: list[str] = []

    def find_matlab(self) -> tuple[str, ...]:
        return ("desktop", "batch")

    def connect_matlab(self, name: str) -> FakeEngine:
        self.connected_names.append(name)
        self.engine.connected_name = name
        return self.engine

    def start_matlab(self) -> FakeEngine:
        self.connected_names.append("started")
        return self.engine


class FakeEngineClient:
    def __init__(self) -> None:
        self.writes: list[tuple[str, object]] = []
        self.computations: list[tuple[str, str, object, str]] = []

    def status(self) -> dict:
        return {
            "available": True,
            "connected": True,
            "mode": "attach",
            "session": "desktop",
            "message": "fake engine connected",
        }

    def workspace_rows(self) -> list[dict]:
        return [
            {"name": "measuredSignal", "class": "timeseries", "size": "120x1", "bytes": "960", "scope": "base"},
        ]

    def variable_preview_rows(self, variable_name: str, limit: int) -> list[dict]:
        return [
            {"index": "1", "value": f"{variable_name}:0.12", "class": "timeseries", "size": "120x1"},
        ][:limit]

    def write_workspace_variable(self, variable_name: str, value: object, limit: int) -> list[dict]:
        self.writes.append((variable_name, value))
        return [
            {"index": "1", "value": f"{variable_name}:{value}", "class": "double", "size": "1x1"},
        ][:limit]

    def compute_workspace_result(
        self,
        input_variable_name: str,
        result_variable_name: str,
        value: object,
        calculation: str,
        limit: int,
    ) -> list[dict]:
        self.computations.append((input_variable_name, result_variable_name, value, calculation))
        if calculation == "linear_system_solve":
            return [
                {
                    "index": "1",
                    "value": '{"conditionNumber": 4.96, "rank": 3, "residualNorm": 0, "solution": [1, 2, 3]}',
                    "class": "struct",
                    "size": "1x1",
                },
            ][:limit]
        return [
            {
                "index": "1",
                "value": '{"rank": 3, "trace": 9, "singularValues": [4.732, 3, 1.268]}',
                "class": "struct",
                "size": "1x1",
            },
        ][:limit]


class EmptyEngineClient:
    def status(self) -> dict:
        return {
            "available": True,
            "connected": True,
            "mode": "start",
            "session": None,
            "message": "fake empty engine connected",
        }

    def workspace_rows(self) -> list[dict]:
        return []

    def variable_preview_rows(self, variable_name: str, limit: int) -> list[dict]:
        return []

    def write_workspace_variable(self, variable_name: str, value: object, limit: int) -> list[dict]:
        return []

    def compute_workspace_result(
        self,
        input_variable_name: str,
        result_variable_name: str,
        value: object,
        calculation: str,
        limit: int,
    ) -> list[dict]:
        return []


class MatlabBridgeProviderTest(unittest.TestCase):
    def test_bridge_config_reads_matlab_engine_paths_from_env(self) -> None:
        config = BridgeConfig.from_env({
            "MATLAB_BRIDGE_MATLAB_ROOT": "D:/Program Files/MATLAB/R2025b",
            "MATLAB_BRIDGE_ENGINE_PYTHONPATH": "D:/Program Files/MATLAB/R2025b/extern/engines/python/dist",
            "MATLAB_BRIDGE_STARTUP_SCRIPT": "assignin('base','controllerGain',[1.25 0.80 0.05])",
            "MATLAB_BRIDGE_ENGINE_MODE": "attach",
        })

        self.assertEqual(config.matlab_root, Path("D:/Program Files/MATLAB/R2025b"))
        self.assertEqual(
            config.engine_python_path,
            Path("D:/Program Files/MATLAB/R2025b/extern/engines/python/dist"),
        )
        self.assertEqual(config.startup_script, "assignin('base','controllerGain',[1.25 0.80 0.05])")
        self.assertEqual(config.engine_mode, "attach")

    def test_engine_install_guidance_reports_python_and_install_command(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            matlab_root = Path(temp_dir) / "R2025b"
            engine_setup = matlab_root / "extern" / "engines" / "python"
            engine_setup.mkdir(parents=True)

            guidance = _engine_install_guidance(
                BridgeConfig(matlab_root=matlab_root),
                ModuleNotFoundError("No module named 'matlab.engine'"),
            )

        self.assertEqual(guidance["python"]["executable"], sys.executable)
        self.assertEqual(guidance["matlabRoot"], str(matlab_root))
        self.assertEqual(guidance["engineSetup"], str(engine_setup))
        self.assertIn("-m pip install", guidance["installCommand"])
        self.assertIn("matlab.engine import failed", guidance["message"])

    def test_engine_adapter_converts_whos_rows(self) -> None:
        adapter = MatlabEngineAdapter(BridgeConfig(engine_mode="attach"), engine=FakeEngine())

        rows = adapter.workspace_rows()

        self.assertEqual(rows[0], {
            "name": "plantModel",
            "class": "double",
            "size": "4x2",
            "bytes": "64",
            "scope": "base",
        })
        self.assertEqual(rows[1]["scope"], "global")

    def test_engine_adapter_reports_shared_sessions_and_selected_session(self) -> None:
        engine_module = FakeEngineModule()
        adapter = MatlabEngineAdapter(
            BridgeConfig(session_name="batch", engine_mode="attach"),
            engine_module=engine_module,
        )

        status = adapter.status()

        self.assertEqual(status["available"], True)
        self.assertEqual(status["connected"], True)
        self.assertEqual(status["sessions"], ["desktop", "batch"])
        self.assertEqual(status["session"], "batch")
        self.assertEqual(engine_module.connected_names, ["batch"])

    def test_engine_adapter_previews_variable_values(self) -> None:
        adapter = MatlabEngineAdapter(BridgeConfig(engine_mode="attach"), engine=FakeEngine())

        rows = adapter.variable_preview_rows("plantModel", limit=3)

        self.assertEqual(rows, [
            {"index": "1", "value": "1.0", "class": "double", "size": "2x2"},
            {"index": "2", "value": "2.0", "class": "double", "size": "2x2"},
            {"index": "3", "value": "3.0", "class": "double", "size": "2x2"},
        ])

    def test_engine_adapter_runs_explicit_startup_script(self) -> None:
        engine = FakeEngine()
        adapter = MatlabEngineAdapter(
            BridgeConfig(
                engine_mode="start",
                startup_script="assignin('base','controllerGain',[1.25 0.80 0.05])",
            ),
            engine=engine,
        )

        status = adapter.status()

        self.assertEqual(status["connected"], True)
        self.assertIn("assignin('base','controllerGain',[1.25 0.80 0.05])", engine.executed)

    def test_provider_uses_connected_engine_workspace_rows(self) -> None:
        provider = MatlabBridgeProvider(
            BridgeConfig(session_name="desktop", engine_mode="attach"),
            engine_client=FakeEngineClient(),
        )

        health = provider.health()
        fields, rows, row_count = provider.preview("workspace:", field_names=["Name", "Class"], limit=5)

        self.assertEqual(health["status"], "ready")
        self.assertEqual(health["diagnostics"][0]["code"], "matlab.engine.connected")
        self.assertEqual([field.name for field in fields], ["Name", "Class"])
        self.assertEqual(rows, [["measuredSignal", "timeseries"]])
        self.assertEqual(row_count, 1)

    def test_provider_discovers_and_previews_workspace_variable_refs(self) -> None:
        provider = MatlabBridgeProvider(
            BridgeConfig(session_name="desktop", engine_mode="attach"),
            engine_client=FakeEngineClient(),
        )

        sources = provider.discover_sources()
        fields, rows, row_count = provider.preview("workspace:measuredSignal", field_names=["Index", "Value"], limit=5)

        self.assertIn("workspace:measuredSignal", [source["objectRef"] for source in sources])
        self.assertEqual([field.name for field in fields], ["Index", "Value"])
        self.assertEqual(rows, [["1", "measuredSignal:0.12"]])
        self.assertEqual(row_count, 1)

    def test_provider_does_not_emit_scaffold_samples_when_engine_is_connected(self) -> None:
        provider = MatlabBridgeProvider(
            BridgeConfig(engine_mode="start"),
            engine_client=EmptyEngineClient(),
        )

        fields, workspace_rows, workspace_row_count = provider.preview("workspace:", field_names=["Name", "Class"], limit=5)
        _, variable_rows, variable_row_count = provider.preview("workspace:controllerGain", field_names=["Index", "Value"], limit=5)

        self.assertEqual([field.name for field in fields], ["Name", "Class"])
        self.assertEqual(workspace_rows, [])
        self.assertEqual(workspace_row_count, 0)
        self.assertEqual(variable_rows, [])
        self.assertEqual(variable_row_count, 0)

    def test_provider_lists_exported_result_artifacts(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            provider = MatlabBridgeProvider(
                BridgeConfig(artifact_root=Path(temp_dir)),
                engine_client=EmptyEngineClient(),
            )

            exported = provider.export_result("controller summary", [
                {"index": "1", "value": "1.25"},
                {"index": "2", "value": "0.80"},
            ])
            fields, rows, row_count = provider.preview(
                "results:",
                field_names=["Name", "Rows", "URI"],
                limit=5,
            )

        self.assertEqual(exported["rowCount"], 2)
        self.assertEqual([field.name for field in fields], ["Name", "Rows", "URI"])
        self.assertEqual(row_count, 1)
        self.assertEqual(rows[0][0], "controller summary")
        self.assertEqual(rows[0][1], "2")
        self.assertEqual(rows[0][2], exported["uri"])

    def test_dry_run_sync_persists_an_artifact_uri(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            provider = MatlabBridgeProvider(
                BridgeConfig(artifact_root=Path(temp_dir)),
                engine_client=FakeEngineClient(),
            )

            ok, runs, diagnostics = provider.run_sync(["sync-matlab-workspace-snapshot"], dry_run=True)
            fields, rows, row_count = provider.preview("results:", field_names=["Name", "Rows", "URI"], limit=5)

        self.assertEqual(ok, True)
        self.assertEqual(diagnostics[0]["code"], "matlab.engine.connected")
        self.assertEqual(runs[0]["artifacts"][0]["uri"], rows[0][2])
        self.assertEqual([field.name for field in fields], ["Name", "Rows", "URI"])
        self.assertEqual(row_count, 1)
        self.assertEqual(rows[0][0], "MATLAB workspace variable sample")

    def test_run_sync_ignores_unknown_sync_ids(self) -> None:
        provider = MatlabBridgeProvider(
            BridgeConfig(),
            engine_client=FakeEngineClient(),
        )

        ok, runs, diagnostics = provider.run_sync(["sync-matlab-not-real"], dry_run=True)

        self.assertFalse(ok)
        self.assertEqual(runs, [])
        self.assertEqual(diagnostics[-1]["code"], "matlab.sync.unknown_sync_id")
        self.assertEqual(diagnostics[-1]["target"], "sync-matlab-not-real")

    def test_writeback_dry_run_plans_workspace_variable_write(self) -> None:
        provider = MatlabBridgeProvider(
            BridgeConfig(),
            engine_client=FakeEngineClient(),
        )

        ok, writes, diagnostics = provider.write_back_records("workspace:", "update", [{
            "fields": {"variableName": "controllerGain", "value": [1.25, 0.8, 0.05]},
        }], dry_run=True)

        self.assertTrue(ok)
        self.assertEqual(writes[0]["objectRef"], "workspace:controllerGain")
        self.assertEqual(writes[0]["status"], "completed")
        self.assertEqual(writes[0]["dryRun"], True)
        self.assertEqual(diagnostics[0]["code"], "matlab.engine.connected")

    def test_writeback_live_writes_workspace_variable_and_exports_result(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            engine = FakeEngineClient()
            provider = MatlabBridgeProvider(
                BridgeConfig(artifact_root=Path(temp_dir), live_execution_enabled=True),
                engine_client=engine,
            )

            ok, writes, diagnostics = provider.write_back_records("workspace:", "update", [{
                "fields": {"variableName": "controllerGain", "value": 1.25},
            }], dry_run=False)
            fields, rows, row_count = provider.preview("results:", field_names=["Name", "Rows", "URI"], limit=5)

        self.assertTrue(ok)
        self.assertEqual(engine.writes, [("controllerGain", 1.25)])
        self.assertEqual(writes[0]["status"], "completed")
        self.assertEqual(writes[0]["dryRun"], False)
        self.assertIn("result artifact exported", writes[0]["detail"])
        self.assertEqual(diagnostics[0]["code"], "matlab.engine.connected")
        self.assertEqual([field.name for field in fields], ["Name", "Rows", "URI"])
        self.assertEqual(row_count, 1)
        self.assertEqual(rows[0][0], "MATLAB writeback controllerGain")

    def test_writeback_live_computes_workspace_result_and_exports_artifact(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            engine = FakeEngineClient()
            provider = MatlabBridgeProvider(
                BridgeConfig(artifact_root=Path(temp_dir), live_execution_enabled=True),
                engine_client=engine,
            )

            ok, writes, diagnostics = provider.write_back_records("workspace:", "update", [{
                "fields": {
                    "variableName": "foundryInputMatrix",
                    "resultVariableName": "foundryMatrixSummary",
                    "calculation": "matrix_svd_summary",
                    "value": [[4, 1, 0], [1, 3, 1], [0, 1, 2]],
                },
            }, {
                "fields": {
                    "variableName": "foundryLinearSystem",
                    "resultVariableName": "foundryLinearSolution",
                    "calculation": "linear_system_solve",
                    "value": {
                        "A": [[3, 1, 0], [1, 4, 1], [0, 1, 2]],
                        "b": [5, 12, 8],
                    },
                },
            }], dry_run=False)
            fields, rows, row_count = provider.preview("results:", field_names=["Name", "Rows", "URI"], limit=5)

        self.assertTrue(ok)
        self.assertEqual(engine.computations[0], (
            "foundryInputMatrix",
            "foundryMatrixSummary",
            [[4, 1, 0], [1, 3, 1], [0, 1, 2]],
            "matrix_svd_summary",
        ))
        self.assertEqual(engine.computations[1], (
            "foundryLinearSystem",
            "foundryLinearSolution",
            {"A": [[3, 1, 0], [1, 4, 1], [0, 1, 2]], "b": [5, 12, 8]},
            "linear_system_solve",
        ))
        self.assertEqual(writes[0]["objectRef"], "workspace:foundryMatrixSummary")
        self.assertEqual(writes[1]["objectRef"], "workspace:foundryLinearSolution")
        self.assertEqual(writes[0]["status"], "completed")
        self.assertEqual(writes[0]["dryRun"], False)
        self.assertIn("matrix_svd_summary", writes[0]["detail"])
        self.assertIn("linear_system_solve", writes[1]["detail"])
        self.assertEqual(diagnostics[0]["code"], "matlab.engine.connected")
        self.assertEqual([field.name for field in fields], ["Name", "Rows", "URI"])
        self.assertEqual(row_count, 2)
        self.assertEqual(rows[0][0], "MATLAB computation foundryLinearSolution")
        self.assertEqual(rows[1][0], "MATLAB computation foundryMatrixSummary")

    def test_writeback_live_requires_explicit_enablement(self) -> None:
        provider = MatlabBridgeProvider(
            BridgeConfig(),
            engine_client=FakeEngineClient(),
        )

        ok, writes, _diagnostics = provider.write_back_records("workspace:", "update", [{
            "fields": {"variableName": "controllerGain", "value": 1.25},
        }], dry_run=False)

        self.assertFalse(ok)
        self.assertEqual(writes[0]["status"], "blocked")
        self.assertIn("MATLAB_BRIDGE_ENABLE_LIVE_EXECUTION", writes[0]["blockers"][0])


if __name__ == "__main__":
    unittest.main()
