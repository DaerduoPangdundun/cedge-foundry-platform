from __future__ import annotations

import json
import base64
import hashlib
import os
import sys
import shutil
import threading
import time
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

CURRENT_DIR = Path(__file__).resolve().parent
if str(CURRENT_DIR) not in sys.path:
    sys.path.insert(0, str(CURRENT_DIR))

import app


class ModelRuntimeHttpTest(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = CURRENT_DIR / ".test-artifacts" / self._testMethodName
        shutil.rmtree(self.temp_dir, ignore_errors=True)
        self.temp_dir.mkdir(parents=True, exist_ok=True)
        self.previous_artifact_dir = app.ARTIFACT_DIR
        self.previous_frameworks = os.environ.get("MODEL_RUNTIME_FRAMEWORKS")
        self.previous_training_supported = os.environ.get("MODEL_RUNTIME_TRAINING_EXECUTION_SUPPORTED")
        os.environ.pop("MODEL_RUNTIME_FRAMEWORKS", None)
        os.environ.pop("MODEL_RUNTIME_TRAINING_EXECUTION_SUPPORTED", None)
        app.ARTIFACT_DIR = self.temp_dir
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), app.ModelRuntimeHandler)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.base_url = f"http://127.0.0.1:{self.server.server_port}"

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=5)
        app.ARTIFACT_DIR = self.previous_artifact_dir
        if self.previous_frameworks is None:
            os.environ.pop("MODEL_RUNTIME_FRAMEWORKS", None)
        else:
            os.environ["MODEL_RUNTIME_FRAMEWORKS"] = self.previous_frameworks
        if self.previous_training_supported is None:
            os.environ.pop("MODEL_RUNTIME_TRAINING_EXECUTION_SUPPORTED", None)
        else:
            os.environ["MODEL_RUNTIME_TRAINING_EXECUTION_SUPPORTED"] = self.previous_training_supported
        shutil.rmtree(self.temp_dir, ignore_errors=True)

    def test_runtime_attests_that_the_scaffold_cannot_execute_training(self) -> None:
        response = self.get_json("/v1/runtime")

        self.assertEqual(response["runtime"]["executionMode"], "acceptance_scaffold")
        self.assertFalse(response["runtime"]["trainingExecutionSupported"])

    def test_training_request_is_rejected_until_a_verified_adapter_exists(self) -> None:
        with self.assertRaises(urllib.error.HTTPError) as context:
            self.post_json("/v1/train", {
                "jobId": "train-http-test",
                "name": "HTTP runtime test",
                "taskType": "regression",
                "framework": "sklearn",
            })

        self.assertEqual(context.exception.code, 501)
        self.assertFalse((app.ARTIFACT_DIR / "train-http-test").exists())

    def test_pytorch_requires_an_enabled_runtime_profile(self) -> None:
        with self.assertRaises(urllib.error.HTTPError) as context:
            self.post_json("/v1/train", {
                "jobId": "train-pytorch-disabled",
                "name": "Disabled PyTorch runtime test",
                "taskType": "regression",
                "framework": "pytorch",
            })

        self.assertEqual(context.exception.code, 501)

    def test_advertising_pytorch_does_not_turn_the_scaffold_into_a_training_worker(self) -> None:
        os.environ["MODEL_RUNTIME_FRAMEWORKS"] = "sklearn,onnx,pytorch"

        response = self.get_json("/v1/runtime")
        self.assertEqual(response["runtime"]["frameworks"], ["sklearn", "onnx", "pytorch"])
        self.assertFalse(response["runtime"]["trainingExecutionSupported"])

        with self.assertRaises(urllib.error.HTTPError) as context:
            self.post_json("/v1/train", {
                "jobId": "train-pytorch-test",
                "name": "PyTorch runtime test",
                "taskType": "regression",
                "framework": "pytorch",
            })
        self.assertEqual(context.exception.code, 501)

    def test_unknown_job_returns_not_found(self) -> None:
        with self.assertRaises(urllib.error.HTTPError) as context:
            self.get_json("/v1/jobs/missing-job")
        self.assertEqual(context.exception.code, 404)

    def test_verified_sklearn_worker_trains_from_digest_bound_project_dataset_releases(self) -> None:
        os.environ["MODEL_RUNTIME_TRAINING_EXECUTION_SUPPORTED"] = "true"
        training = "feature,target\r\n1,ready\r\n2,ready\r\n8,not_ready\r\n9,not_ready\r\n"
        evaluation = "feature,target\r\n3,ready\r\n7,not_ready\r\n"
        payload = {
            "jobId": "train-classification-v1",
            "name": "Classification runtime test",
            "taskType": "classification",
            "framework": "sklearn",
            "inputDataset": self.dataset_reference("training-v1", training),
            "evaluationDataset": self.dataset_reference("evaluation-v1", evaluation),
            "targetColumn": "target",
            "featureColumns": ["feature"],
            "trainSplit": 0.8,
            "validationSplit": 0.2,
            "projectBinding": {
                "projectId": "project-one",
                "resourceId": "training-job-one",
                "resourceType": "model-training-job",
                "resourceName": "Classification runtime test",
            },
            "actor": "operator-one",
        }

        runtime = self.get_json("/v1/runtime")
        self.assertEqual(runtime["runtime"]["executionMode"], "training_worker")
        self.assertTrue(runtime["runtime"]["trainingExecutionSupported"])
        self.assertEqual(runtime["runtime"]["frameworks"], ["sklearn"])
        self.post_json("/v1/train", payload)
        status = self.wait_for_terminal_job("train-classification-v1")
        self.assertEqual(status["job"]["status"], "succeeded")
        self.assertRegex(status["job"]["artifactDigest"], r"^[a-f0-9]{64}$")
        self.assertEqual(status["job"]["datasetEvidence"]["input"]["resourceId"], "training-v1")
        self.assertEqual(status["job"]["datasetEvidence"]["evaluation"]["resourceId"], "evaluation-v1")
        self.assertEqual({metric["id"] for metric in status["job"]["metrics"]}, {"accuracy", "f1_macro"})
        job_dir = app.ARTIFACT_DIR / "train-classification-v1"
        self.assertTrue((job_dir / "model" / "model.pkl").is_file())
        self.assertTrue((job_dir / "metrics.json").is_file())
        self.assertTrue((job_dir / "artifact-manifest.json").is_file())
        persisted_request = json.loads((job_dir / "request.json").read_text(encoding="utf-8"))
        self.assertNotIn("contentBase64", persisted_request["request"]["inputDataset"]["artifact"])
        self.assertEqual(self.post_json("/v1/train", payload)["job"]["status"], "succeeded")
        inference = self.post_json("/v1/infer", {
            "artifactUri": status["job"]["artifactUri"],
            "artifactDigest": status["job"]["artifactDigest"],
            "inputSchema": [
                {"id": "feature", "label": "Feature", "type": "double", "required": True},
            ],
            "outputSchema": [
                {"id": "feature", "label": "Feature", "type": "double", "required": True},
                {"id": "target", "label": "Target", "type": "string", "required": True},
            ],
            "records": [{"feature": 2}, {"feature": 8}],
        })
        self.assertEqual(inference["kind"], "model_runtime_inference")
        self.assertEqual(len(inference["output"]), 2)
        self.assertEqual(set(inference["output"][0]), {"feature", "target"})

    def test_sklearn_worker_rejects_dataset_outside_request_project_binding(self) -> None:
        os.environ["MODEL_RUNTIME_TRAINING_EXECUTION_SUPPORTED"] = "true"
        payload = {
            "jobId": "train-cross-project",
            "name": "Cross-project runtime test",
            "taskType": "classification",
            "framework": "sklearn",
            "inputDataset": self.dataset_reference("training-v1", "feature,target\r\n1,ready\r\n2,not_ready\r\n"),
            "targetColumn": "target",
            "featureColumns": ["feature"],
            "projectBinding": {"projectId": "different-project"},
        }

        with self.assertRaises(urllib.error.HTTPError) as context:
            self.post_json("/v1/train", payload)

        self.assertEqual(context.exception.code, 422)

    def dataset_reference(self, dataset_id: str, content: str) -> dict[str, object]:
        encoded = content.encode("utf-8")
        return {
            "datasetId": dataset_id,
            "projectId": "project-one",
            "resourceId": dataset_id,
            "resourceType": "dataset",
            "name": dataset_id,
            "path": f"project-dataset://project-one/{dataset_id}/file-one",
            "schema": [
                {"id": "feature", "label": "Feature", "type": "double", "required": True},
                {"id": "target", "label": "Target", "type": "string", "required": True},
            ],
            "artifact": {
                "kind": "project_dataset_release",
                "projectId": "project-one",
                "resourceId": dataset_id,
                "fileId": "file-one",
                "fileName": f"{dataset_id}.csv",
                "sha256": hashlib.sha256(encoded).hexdigest(),
                "sizeBytes": len(encoded),
                "contentBase64": base64.b64encode(encoded).decode("ascii"),
            },
        }

    def wait_for_terminal_job(self, job_id: str) -> dict[str, object]:
        deadline = time.time() + 10
        while time.time() < deadline:
            response = self.get_json(f"/v1/jobs/{job_id}")
            if response["job"]["status"] in {"succeeded", "failed"}:
                return response
            time.sleep(0.05)
        self.fail(f"job {job_id} did not finish")

    def post_json(self, path: str, body: dict[str, object]) -> dict[str, object]:
        request = urllib.request.Request(
            f"{self.base_url}{path}",
            data=json.dumps(body).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(request, timeout=5) as response:
            self.assertEqual(response.status, 202 if path == "/v1/train" else 200)
            return json.loads(response.read().decode("utf-8"))

    def get_json(self, path: str) -> dict[str, object]:
        with urllib.request.urlopen(f"{self.base_url}{path}", timeout=5) as response:
            self.assertEqual(response.status, 200)
            return json.loads(response.read().decode("utf-8"))


if __name__ == "__main__":
    unittest.main()
