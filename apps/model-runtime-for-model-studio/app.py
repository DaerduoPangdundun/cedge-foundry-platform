from __future__ import annotations

import json
import os
import re
import time
import base64
import csv
import hashlib
import io
import pickle
import threading
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import unquote, urlparse

HOST = os.environ.get("MODEL_RUNTIME_HOST", "0.0.0.0")
PORT = int(os.environ.get("MODEL_RUNTIME_PORT", "8801"))
RUNTIME_TOKEN = os.environ.get("MODEL_RUNTIME_TOKEN", "").strip()
ARTIFACT_DIR = Path(os.environ.get("MODEL_ARTIFACT_DIR", "/model-artifacts"))
DATASET_DIR = Path(os.environ.get("PLATFORM_DATASET_DIR", "/data/ai_dataset"))

JOB_ID_PATTERN = re.compile(r"^[A-Za-z0-9_.:-]{1,128}$")
JOB_LOCK = threading.Lock()
MAX_DATASET_BYTES = 16 * 1024 * 1024
MAX_REQUEST_BYTES = 34 * 1024 * 1024
MAX_INFERENCE_ROWS = 10_000


def now_iso() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def runtime_descriptor() -> dict[str, Any]:
    frameworks = [
        item.strip()
        for item in os.environ.get("MODEL_RUNTIME_FRAMEWORKS", "sklearn,onnx").split(",")
        if item.strip()
    ]
    requested = os.environ.get("MODEL_RUNTIME_TRAINING_EXECUTION_SUPPORTED", "").strip().lower() in {"1", "true", "yes", "on"}
    adapter_available = sklearn_adapter_available()
    training_supported = requested and adapter_available and "sklearn" in frameworks
    inference_requested = os.environ.get(
        "MODEL_RUNTIME_LIVE_INFERENCE_SUPPORTED",
        "true" if requested else "false",
    ).strip().lower() in {"1", "true", "yes", "on"}
    live_inference_supported = inference_requested and adapter_available and "sklearn" in frameworks
    return {
        "name": "foundry-platform-model-runtime",
        "isolation": "external_worker",
        "executionMode": "training_worker" if training_supported else "acceptance_scaffold",
        "trainingExecutionSupported": training_supported,
        "liveInferenceSupported": live_inference_supported,
        "frameworks": ["sklearn"] if training_supported else frameworks,
        "artifactRoot": str(ARTIFACT_DIR),
        "datasetRoot": str(DATASET_DIR),
        "adapterVersion": "sklearn-tabular-v1" if adapter_available else None,
        "diagnostics": [] if training_supported else [
            "Training requires MODEL_RUNTIME_TRAINING_EXECUTION_SUPPORTED=true and the verified sklearn adapter dependency."
        ],
    }


def sklearn_adapter_available() -> bool:
    try:
        import sklearn  # noqa: F401
        return True
    except ImportError:
        return False


def response_body(kind: str, **extra: Any) -> bytes:
    body = {
        "ok": True,
        "kind": kind,
        "generatedAt": now_iso(),
        "runtime": runtime_descriptor(),
    }
    body.update(extra)
    return json.dumps(body, ensure_ascii=False, indent=2).encode("utf-8")


def error_body(code: str, message: str | None = None) -> bytes:
    return json.dumps(
        {
            "ok": False,
            "error": code,
            "message": message or code,
            "generatedAt": now_iso(),
        },
        ensure_ascii=False,
        indent=2,
    ).encode("utf-8")


def safe_job_id(value: Any) -> str:
    if isinstance(value, str) and JOB_ID_PATTERN.match(value):
        return value
    return f"runtime-job-{int(time.time())}"


def write_json(path: Path, value: Any) -> None:
    temporary = path.with_suffix(f"{path.suffix}.tmp")
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding="utf-8")
    temporary.replace(path)


def canonical_digest(value: Any) -> str:
    encoded = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def persisted_request(payload: dict[str, Any], request_digest: str) -> dict[str, Any]:
    sanitized = json.loads(json.dumps(payload))
    for key in ("inputDataset", "evaluationDataset"):
        reference = sanitized.get(key)
        artifact = reference.get("artifact") if isinstance(reference, dict) else None
        if isinstance(artifact, dict):
            artifact.pop("contentBase64", None)
            artifact["contentPersistedInRequest"] = False
    return {"requestDigest": request_digest, "request": sanitized}


def dataset_rows(reference: Any, required_columns: list[str], label: str, project_id: str) -> list[dict[str, str]]:
    if not isinstance(reference, dict):
        raise ValueError(f"{label} is required")
    artifact = reference.get("artifact")
    if not isinstance(artifact, dict) or artifact.get("kind") != "project_dataset_release":
        raise ValueError(f"{label} must contain a verified project Dataset release artifact")
    if artifact.get("projectId") != project_id or reference.get("projectId") != project_id:
        raise ValueError(f"{label} must belong to the request project binding")
    if artifact.get("resourceId") != reference.get("resourceId"):
        raise ValueError(f"{label} release resource does not match its Dataset reference")
    encoded = artifact.get("contentBase64")
    expected_digest = artifact.get("sha256")
    if not isinstance(encoded, str) or not isinstance(expected_digest, str):
        raise ValueError(f"{label} artifact content and digest are required")
    try:
        content = base64.b64decode(encoded, validate=True)
    except (ValueError, TypeError) as error:
        raise ValueError(f"{label} artifact content is not valid base64") from error
    if len(content) > MAX_DATASET_BYTES or len(content) != artifact.get("sizeBytes"):
        raise ValueError(f"{label} artifact size verification failed")
    if hashlib.sha256(content).hexdigest() != expected_digest:
        raise ValueError(f"{label} artifact digest verification failed")
    try:
        text = content.decode("utf-8-sig")
    except UnicodeDecodeError as error:
        raise ValueError(f"{label} must be UTF-8 CSV") from error
    reader = csv.DictReader(io.StringIO(text, newline=""))
    fields = reader.fieldnames or []
    if len(fields) != len(set(fields)) or any(not field for field in fields):
        raise ValueError(f"{label} CSV header is invalid or duplicated")
    missing = [column for column in required_columns if column not in fields]
    if missing:
        raise ValueError(f"{label} is missing required columns: {', '.join(missing)}")
    rows = list(reader)
    if not rows:
        raise ValueError(f"{label} contains no records")
    return rows


def feature_value(value: str | None, field_type: str | None) -> Any:
    if value is None or value == "":
        return "__missing__"
    if field_type in {"integer", "double"}:
        try:
            return float(value)
        except ValueError as error:
            raise ValueError(f"numeric feature contains a non-numeric value: {value}") from error
    if field_type == "boolean":
        normalized = value.strip().lower()
        if normalized in {"true", "1", "yes"}:
            return 1.0
        if normalized in {"false", "0", "no"}:
            return 0.0
        raise ValueError(f"boolean feature contains an invalid value: {value}")
    return value


def json_scalar(value: Any) -> Any:
    return value.item() if hasattr(value, "item") else value


def inference_rows(payload: dict[str, Any]) -> tuple[list[dict[str, Any]], list[dict[str, Any]], str]:
    artifact_uri = payload.get("artifactUri")
    artifact_digest = payload.get("artifactDigest")
    if not isinstance(artifact_uri, str) or not artifact_uri.startswith("model-artifacts://"):
        raise ValueError("artifactUri must reference a model runtime artifact")
    job_id = artifact_uri.removeprefix("model-artifacts://").strip("/")
    if not JOB_ID_PATTERN.match(job_id):
        raise ValueError("artifactUri contains an invalid model artifact id")
    if not isinstance(artifact_digest, str) or not re.fullmatch(r"[a-f0-9]{64}", artifact_digest):
        raise ValueError("artifactDigest must be a SHA-256 digest")
    job_dir = ARTIFACT_DIR / job_id
    manifest_path = job_dir / "artifact-manifest.json"
    model_path = job_dir / "model" / "model.pkl"
    if not manifest_path.is_file() or not model_path.is_file():
        raise FileNotFoundError("model artifact is not available")
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    if manifest.get("artifactDigest") != artifact_digest:
        raise ValueError("model artifact digest does not match the deployed version")
    expected_model_digest = manifest.get("files", {}).get("model/model.pkl")
    if not isinstance(expected_model_digest, str) or hashlib.sha256(model_path.read_bytes()).hexdigest() != expected_model_digest:
        raise ValueError("model artifact file verification failed")
    input_schema = payload.get("inputSchema")
    output_schema = payload.get("outputSchema")
    records = payload.get("records")
    if not isinstance(input_schema, list) or not isinstance(output_schema, list):
        raise ValueError("inputSchema and outputSchema are required")
    if not isinstance(records, list) or not records or len(records) > MAX_INFERENCE_ROWS:
        raise ValueError(f"records must contain between 1 and {MAX_INFERENCE_ROWS} rows")
    fields = {
        field.get("id"): field
        for field in input_schema
        if isinstance(field, dict) and isinstance(field.get("id"), str)
    }
    if len(fields) != len(input_schema):
        raise ValueError("inputSchema contains invalid or duplicate fields")
    normalized: list[dict[str, Any]] = []
    for row in records:
        if not isinstance(row, dict):
            raise ValueError("every inference record must be an object")
        unknown = sorted(set(row) - set(fields))
        if unknown:
            raise ValueError(f"inference record contains unknown fields: {', '.join(unknown)}")
        normalized_row: dict[str, Any] = {}
        for field_id, field in fields.items():
            value = row.get(field_id)
            if value is None and field.get("required") is True:
                raise ValueError(f"inference record is missing required field: {field_id}")
            normalized_row[field_id] = feature_value(
                None if value is None else str(value),
                field.get("type") if isinstance(field.get("type"), str) else None,
            )
        normalized.append(normalized_row)
    prediction_fields = [
        field.get("id")
        for field in output_schema
        if isinstance(field, dict)
        and isinstance(field.get("id"), str)
        and field.get("id") not in fields
    ]
    if len(prediction_fields) != 1:
        raise ValueError("the deployed sklearn model must expose exactly one prediction output field")
    with model_path.open("rb") as stream:
        model = pickle.load(stream)
    predictions = model.predict(normalized)
    output_rows = [
        {**records[index], prediction_fields[0]: json_scalar(prediction)}
        for index, prediction in enumerate(predictions)
    ]
    return records, output_rows, job_id


def dataset_evidence(reference: dict[str, Any]) -> dict[str, str]:
    artifact = reference["artifact"]
    return {
        "projectId": artifact["projectId"],
        "resourceId": artifact["resourceId"],
        "fileId": artifact["fileId"],
        "sha256": artifact["sha256"],
    }


def train_job(payload: dict[str, Any], job_dir: Path, job: dict[str, Any]) -> None:
    status_path = job_dir / "status.json"
    try:
        import sklearn
        from sklearn.feature_extraction import DictVectorizer
        from sklearn.linear_model import LogisticRegression, Ridge
        from sklearn.metrics import accuracy_score, f1_score, mean_absolute_error, r2_score
        from sklearn.model_selection import train_test_split
        from sklearn.pipeline import Pipeline

        running_job = {**job, "status": "running"}
        write_json(status_path, {
            "ok": True,
            "kind": "model_runtime_training_job_status",
            "generatedAt": now_iso(),
            "job": running_job,
        })
        target = payload.get("targetColumn")
        features = payload.get("featureColumns")
        if not isinstance(target, str) or not isinstance(features, list) or not features or not all(isinstance(item, str) for item in features):
            raise ValueError("targetColumn and non-empty featureColumns are required")
        required = [*features, target]
        project_binding = payload.get("projectBinding")
        project_id = project_binding.get("projectId") if isinstance(project_binding, dict) else None
        if not isinstance(project_id, str) or not project_id:
            raise ValueError("projectBinding.projectId is required")
        training_rows = dataset_rows(payload.get("inputDataset"), required, "inputDataset", project_id)
        evaluation_reference = payload.get("evaluationDataset")
        evaluation_rows = dataset_rows(evaluation_reference, required, "evaluationDataset", project_id) if evaluation_reference else None
        schema = payload.get("inputDataset", {}).get("schema", [])
        field_types = {
            field.get("id"): field.get("type")
            for field in schema
            if isinstance(field, dict) and isinstance(field.get("id"), str)
        }

        def matrix(rows: list[dict[str, str]]) -> tuple[list[dict[str, Any]], list[str]]:
            return (
                [{feature: feature_value(row.get(feature), field_types.get(feature)) for feature in features} for row in rows],
                [row[target] for row in rows],
            )

        x_train, y_train = matrix(training_rows)
        if evaluation_rows:
            x_evaluation, y_evaluation = matrix(evaluation_rows)
        else:
            validation_split = float(payload.get("validationSplit") or 0.2)
            stratify = y_train if payload.get("taskType") == "classification" else None
            x_train, x_evaluation, y_train, y_evaluation = train_test_split(
                x_train, y_train, test_size=validation_split, random_state=0, stratify=stratify
            )
        task_type = payload.get("taskType")
        if task_type == "classification":
            if len(set(y_train)) < 2:
                raise ValueError("classification training requires at least two target classes")
            estimator: Any = LogisticRegression(max_iter=1000, random_state=0)
        elif task_type == "regression":
            estimator = Ridge()
            y_train = [float(value) for value in y_train]
            y_evaluation = [float(value) for value in y_evaluation]
        else:
            raise ValueError(f"unsupported taskType: {task_type}")
        pipeline = Pipeline([("vectorizer", DictVectorizer(sparse=True)), ("estimator", estimator)])
        pipeline.fit(x_train, y_train)
        predictions = pipeline.predict(x_evaluation)
        if task_type == "classification":
            metrics = [
                {"id": "accuracy", "label": "Accuracy", "value": float(accuracy_score(y_evaluation, predictions)), "direction": "higher_is_better"},
                {"id": "f1_macro", "label": "Macro F1", "value": float(f1_score(y_evaluation, predictions, average="macro", zero_division=0)), "direction": "higher_is_better"},
            ]
        else:
            metrics = [
                {"id": "mae", "label": "Mean absolute error", "value": float(mean_absolute_error(y_evaluation, predictions)), "direction": "lower_is_better"},
                {"id": "r2", "label": "R squared", "value": float(r2_score(y_evaluation, predictions)), "direction": "higher_is_better"},
            ]
        model_dir = job_dir / "model"
        model_dir.mkdir(parents=True, exist_ok=True)
        with (model_dir / "model.pkl").open("wb") as stream:
            pickle.dump(pipeline, stream)
        (model_dir / "predict.py").write_text(
            "import pickle\n"
            "from pathlib import Path\n\n"
            "class SklearnModelAdapter:\n"
            "    def __init__(self):\n"
            "        with (Path(__file__).parent / 'model.pkl').open('rb') as stream:\n"
            "            self.model = pickle.load(stream)\n\n"
            "    def transform(self, input_data):\n"
            "        records = input_data.to_dict(orient='records') if hasattr(input_data, 'to_dict') else input_data\n"
            "        return self.model.predict(records)\n",
            encoding="utf-8",
        )
        write_json(job_dir / "metrics.json", {"metrics": metrics, "evaluationRecords": len(y_evaluation)})
        write_json(job_dir / "training.json", {
            "adapter": "sklearn-tabular-v1",
            "trainingRecords": len(y_train),
            "evaluationRecords": len(y_evaluation),
            "inputDatasetSha256": payload["inputDataset"]["artifact"]["sha256"],
            "evaluationDatasetSha256": evaluation_reference["artifact"]["sha256"] if evaluation_reference else None,
        })
        (job_dir / "requirements.txt").write_text(f"scikit-learn=={sklearn.__version__}\n", encoding="utf-8")
        artifact_files = {}
        for relative in ["request.json", "schema.json", "training.json", "metrics.json", "requirements.txt", "model/model.pkl", "model/predict.py"]:
            artifact_files[relative] = hashlib.sha256((job_dir / relative).read_bytes()).hexdigest()
        artifact_digest = canonical_digest(artifact_files)
        write_json(job_dir / "artifact-manifest.json", {
            "kind": "model_runtime_artifact_manifest",
            "version": "1.0.0",
            "files": artifact_files,
            "artifactDigest": artifact_digest,
        })
        dataset_evidence_value = {
            "input": dataset_evidence(payload["inputDataset"]),
            **({"evaluation": dataset_evidence(evaluation_reference)} if evaluation_reference else {}),
        }
        succeeded = {
            **job,
            "status": "succeeded",
            "metrics": metrics,
            "artifactDigest": artifact_digest,
            "datasetEvidence": dataset_evidence_value,
        }
        write_json(status_path, {
            "ok": True,
            "kind": "model_runtime_training_job_status",
            "generatedAt": now_iso(),
            "job": succeeded,
        })
    except Exception as error:  # runtime failures must become terminal job evidence
        failed = {
            **job,
            "status": "failed",
            "diagnostics": [str(error), traceback.format_exc(limit=5)],
        }
        write_json(status_path, {
            "ok": True,
            "kind": "model_runtime_training_job_status",
            "generatedAt": now_iso(),
            "job": failed,
        })


class ModelRuntimeHandler(BaseHTTPRequestHandler):
    server_version = "FoundryPlatformModelRuntime/0.1"

    def is_authorized(self) -> bool:
        if not RUNTIME_TOKEN:
            return True
        header_token = self.headers.get("X-Runtime-Token", "").strip()
        return header_token == RUNTIME_TOKEN

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path in {"/health", "/v1/runtime"}:
            self.send_json(response_body("model_runtime_status"))
            return

        if not self.is_authorized():
            self.send_json(error_body("unauthorized"), status=401)
            return

        if parsed.path.startswith("/v1/jobs/"):
            job_id = unquote(parsed.path.removeprefix("/v1/jobs/")).strip()
            if not JOB_ID_PATTERN.match(job_id):
                self.send_json(error_body("invalid_job_id"), status=400)
                return
            status_path = ARTIFACT_DIR / job_id / "status.json"
            if not status_path.exists():
                self.send_json(error_body("job_not_found"), status=404)
                return
            self.send_json(status_path.read_bytes())
            return

        self.send_json(error_body("not_found"), status=404)

    def do_POST(self) -> None:
        if not self.is_authorized():
            self.send_json(error_body("unauthorized"), status=401)
            return

        if self.path == "/v1/train":
            self.handle_train()
            return
        if self.path == "/v1/infer":
            self.handle_infer()
            return

        self.send_json(error_body("not_found"), status=404)

    def handle_train(self) -> None:
        if not runtime_descriptor()["trainingExecutionSupported"]:
            self.send_json(
                error_body(
                    "training_execution_not_supported",
                    "This runtime is an acceptance scaffold and does not contain a verified training adapter.",
                ),
                status=501,
            )
            return
        try:
            content_length = int(self.headers.get("content-length", "0"))
            if content_length <= 0 or content_length > MAX_REQUEST_BYTES:
                self.send_json(error_body("request_size_invalid"), status=413)
                return
            payload = json.loads(self.rfile.read(content_length).decode("utf-8") or "{}")
        except (ValueError, json.JSONDecodeError):
            self.send_json(error_body("invalid_json"), status=400)
            return

        if not isinstance(payload, dict):
            self.send_json(error_body("invalid_payload"), status=400)
            return

        framework = str(payload.get("framework") or "sklearn")
        frameworks = runtime_descriptor()["frameworks"]
        if framework not in frameworks:
            self.send_json(error_body("unsupported_framework", f"Framework {framework} is not enabled."), status=422)
            return

        job_id = payload.get("jobId")
        if not isinstance(job_id, str) or not JOB_ID_PATTERN.match(job_id):
            self.send_json(error_body("invalid_job_id"), status=400)
            return
        if framework != "sklearn":
            self.send_json(error_body("unsupported_training_adapter", "Only the verified sklearn tabular adapter can execute training."), status=422)
            return
        job_dir = ARTIFACT_DIR / job_id
        artifact_uri = f"model-artifacts://{job_id}"
        job = {
            "jobId": job_id,
            "status": "accepted",
            "framework": framework,
            "artifactUri": artifact_uri,
            "adapterKind": "sklearn",
        }
        status = {
            "ok": True,
            "kind": "model_runtime_training_job_status",
            "generatedAt": now_iso(),
            "job": job,
        }
        request_digest = canonical_digest(payload)
        target = payload.get("targetColumn")
        features = payload.get("featureColumns")
        if not isinstance(target, str) or not isinstance(features, list) or not features or not all(isinstance(item, str) for item in features):
            self.send_json(error_body("invalid_training_contract", "targetColumn and non-empty featureColumns are required"), status=422)
            return
        try:
            required_columns = [*features, target]
            project_binding = payload.get("projectBinding")
            project_id = project_binding.get("projectId") if isinstance(project_binding, dict) else None
            if not isinstance(project_id, str) or not project_id:
                raise ValueError("projectBinding.projectId is required")
            dataset_rows(payload.get("inputDataset"), required_columns, "inputDataset", project_id)
            if payload.get("evaluationDataset"):
                dataset_rows(payload.get("evaluationDataset"), required_columns, "evaluationDataset", project_id)
        except ValueError as error:
            self.send_json(error_body("invalid_dataset_release", str(error)), status=422)
            return
        with JOB_LOCK:
            request_path = job_dir / "request.json"
            status_path = job_dir / "status.json"
            if request_path.exists():
                existing = json.loads(request_path.read_text(encoding="utf-8"))
                existing_digest = existing.get("requestDigest") if isinstance(existing, dict) else None
                if existing_digest != request_digest:
                    self.send_json(error_body("job_id_conflict", "The stable job id is already bound to a different request."), status=409)
                    return
                self.send_json(response_body("model_runtime_training_job", job=json.loads(status_path.read_text(encoding="utf-8"))["job"]), status=202)
                return
            job_dir.mkdir(parents=True, exist_ok=True)
            write_json(request_path, persisted_request(payload, request_digest))
            write_json(status_path, status)
            write_json(job_dir / "schema.json", {
                "framework": framework,
                "targetColumn": payload.get("targetColumn"),
                "featureColumns": payload.get("featureColumns") or [],
            })
            threading.Thread(target=train_job, args=(payload, job_dir, job), daemon=True).start()

        self.send_json(response_body("model_runtime_training_job", job=job), status=202)

    def handle_infer(self) -> None:
        if not runtime_descriptor()["liveInferenceSupported"]:
            self.send_json(error_body("inference_execution_not_supported"), status=501)
            return
        try:
            content_length = int(self.headers.get("content-length", "0"))
            if content_length <= 0 or content_length > MAX_REQUEST_BYTES:
                self.send_json(error_body("request_size_invalid"), status=413)
                return
            payload = json.loads(self.rfile.read(content_length).decode("utf-8") or "{}")
            if not isinstance(payload, dict):
                raise ValueError("inference payload must be an object")
            input_rows, output_rows, artifact_id = inference_rows(payload)
        except FileNotFoundError as error:
            self.send_json(error_body("model_artifact_not_found", str(error)), status=404)
            return
        except (ValueError, json.JSONDecodeError) as error:
            self.send_json(error_body("invalid_inference_request", str(error)), status=422)
            return
        except Exception:
            self.send_json(error_body("inference_failed"), status=500)
            return
        self.send_json(response_body(
            "model_runtime_inference",
            artifactId=artifact_id,
            inputRecords=len(input_rows),
            outputRecords=len(output_rows),
            output=output_rows,
        ))

    def log_message(self, format: str, *args: Any) -> None:
        return

    def send_json(self, body: bytes, status: int = 200) -> None:
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def main() -> None:
    ARTIFACT_DIR.mkdir(parents=True, exist_ok=True)
    server = ThreadingHTTPServer((HOST, PORT), ModelRuntimeHandler)
    print(f"model-runtime listening on {HOST}:{PORT}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
