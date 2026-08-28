# Foundry Platform Model Runtime

`apps/model-runtime-for-model-studio` is the independent Python execution worker for Model Studio.
It is intentionally separate from `foundry-platform-app`: the Node API owns Model Studio
metadata, project/resource scope, and UI-facing job records, while this runtime
owns model training/inference execution and artifact writes.

The current implementation is a small standard-library HTTP service. It exposes
runtime health/status, accepts training requests, writes request/status
snapshots under the configured artifact root, and lets `apps/api` refresh active
training jobs through the runtime boundary.

## Why this exists

Model Studio needs an execution boundary that can grow independently from the
main application server:

| Concern | Owner |
| --- | --- |
| Model Studio workspace, project filtering, job records, model versions | `apps/api` |
| Model Studio UI, experiments, runtime panel, publish/handoff controls | `apps/foundry-web/src/features/model-studio` |
| Python model execution, framework dependencies, artifact writes | `apps/model-runtime-for-model-studio` |
| Shared typed contract for models, jobs, runtime descriptor, bindings | `packages/shared/src/models.ts` |

Keep sklearn, PyTorch, CUDA, ONNX Runtime, XGBoost, and similar execution
dependencies out of `foundry-platform-app`. Add them to this worker or to specialized worker
images/profiles instead.

## Current status

Implemented in this runtime:

- `GET /health`
- `GET /v1/runtime`
- fail-closed `POST /v1/train` boundary
- `GET /v1/jobs/{jobId}`
- explicit runtime attestation; execution remains an acceptance scaffold unless the verified adapter and capability flag are both present
- digest-verified Project Dataset release ingestion supplied by the API
- request Project binding verification in both the API and worker; cross-project Dataset releases fail closed
- deterministic sklearn tabular classification/regression training in the external worker
- independent evaluation metrics and versioned model artifacts (`model.pkl`, `predict.py`, schema, metrics, training evidence)
- immutable artifact manifest digest plus input/evaluation Dataset release evidence returned to Model Studio
- framework capability declaration through `MODEL_RUNTIME_FRAMEWORKS`
- Docker image with a non-root runtime user

Implemented in the Model Studio API:

- `GET /api/model-studio`
- `GET /api/model-studio/runtime`
- `POST /api/model-studio/training-jobs`
- runtime descriptor from `MODEL_RUNTIME_URL` or `PLATFORM_MODEL_RUNTIME_URL`
- persisted training job records with `projectBinding`
- project-resource sync for `model-training-job`
- submission to `POST {MODEL_RUNTIME_URL}/v1/train` when a runtime is configured
- workspace refresh from `GET {MODEL_RUNTIME_URL}/v1/jobs/{runtimeJobRef}` for active jobs
- model/version publication when a refreshed job reaches `succeeded`
- rejection of runtime success when Artifact or Dataset evidence does not match the original training task
- explicit human promotion gate requiring independent training/evaluation releases and finite metrics
- failed-job diagnostics when a configured runtime rejects or cannot accept a handoff

Not implemented yet:

- terminal job callbacks from runtime back to the API
- inference endpoint for published model versions

## Runtime contract

The runtime listens on `MODEL_RUNTIME_HOST:MODEL_RUNTIME_PORT`.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Container and service health probe. |
| `GET` | `/v1/runtime` | Runtime descriptor for diagnostics and API/UI display. |
| `POST` | `/v1/train` | Reject training until a verified training adapter exists. |
| `GET` | `/v1/jobs/{jobId}` | Return the current status snapshot for an accepted training job. |

Unknown routes return `404`. Invalid JSON submitted to `/v1/train` returns
`400`.

### `GET /health` and `GET /v1/runtime`

Both endpoints return the same runtime status shape. The default remains fail-closed:

```json
{
  "ok": true,
  "kind": "model_runtime_status",
  "generatedAt": "2026-06-02T00:00:00Z",
  "runtime": {
    "name": "foundry-platform-model-runtime",
    "isolation": "external_worker",
    "executionMode": "acceptance_scaffold",
    "trainingExecutionSupported": false,
    "frameworks": ["sklearn", "onnx"],
    "artifactRoot": "/model-artifacts",
    "datasetRoot": "/data/ai_dataset"
  }
}
```

### `POST /v1/train`

The checked-in worker returns `501 training_execution_not_supported` and writes no artifact by default.
It attests `training_worker` only when `MODEL_RUNTIME_TRAINING_EXECUTION_SUPPORTED=true`,
the configured framework list includes `sklearn`, and the sklearn dependency imports successfully.
The API independently requires the same capability flag and then replaces client paths with a
same-project, single-file Project Dataset release whose bytes, SHA-256, size and required CSV columns
have been verified. The worker verifies that evidence again before asynchronous training.

The payload below illustrates the active training contract when the verified sklearn adapter and capability flag are enabled.

Recommended Model Studio payload shape:

```json
{
  "jobId": "train-crop-yield-v1",
  "name": "Crop yield regression",
  "taskType": "regression",
  "framework": "sklearn",
  "inputDataset": {
    "datasetId": "dataset-crop-yield",
    "name": "Crop Yield Training Data",
    "path": "/data/ai_dataset/crop_yield.csv"
  },
  "targetColumn": "yield_bu_per_acre",
  "featureColumns": ["rainfall_mm", "temperature_c", "soil_nitrogen"],
  "trainSplit": 0.8,
  "validationSplit": 0.2,
  "projectBinding": {
    "projectId": "demo-manufacturing-ops",
    "resourceId": "model-training-crop-yield",
    "resourceType": "model-training-job",
    "resourceName": "Crop yield training"
  },
  "actor": "local-dev"
}
```

Verified-adapter response:

```json
{
  "ok": true,
  "kind": "model_runtime_training_job",
  "generatedAt": "2026-06-02T00:00:00Z",
  "runtime": {
    "name": "foundry-platform-model-runtime",
    "isolation": "external_worker",
    "frameworks": ["sklearn", "onnx"],
    "artifactRoot": "/model-artifacts",
    "datasetRoot": "/data/ai_dataset"
  },
  "job": {
    "jobId": "train-crop-yield-v1",
    "status": "accepted",
    "artifactUri": "model-artifacts://train-crop-yield-v1"
  }
}
```

Verified-adapter side effect:

```text
{MODEL_ARTIFACT_DIR}/train-crop-yield-v1/request.json
{MODEL_ARTIFACT_DIR}/train-crop-yield-v1/status.json
{MODEL_ARTIFACT_DIR}/train-crop-yield-v1/artifact-manifest.json
{MODEL_ARTIFACT_DIR}/train-crop-yield-v1/model/model.pkl
```

The request file is intentionally a snapshot of the submitted request. The
status file lets the API refresh active jobs before real framework execution is
added.

### `GET /v1/jobs/{jobId}`

The worker returns the current status snapshot for a known job:

```json
{
  "ok": true,
  "kind": "model_runtime_training_job_status",
  "generatedAt": "2026-06-02T00:00:00Z",
  "job": {
    "jobId": "train-crop-yield-v1",
    "status": "accepted",
    "artifactUri": "model-artifacts://train-crop-yield-v1"
  }
}
```

Unknown jobs return `404`. Invalid job ids return `400`.

## Environment variables

Runtime-side variables:

| Variable | Default | Meaning |
| --- | --- | --- |
| `MODEL_RUNTIME_HOST` | `0.0.0.0` | Bind host for the Python HTTP server. Use `127.0.0.1` for local-only development. |
| `MODEL_RUNTIME_PORT` | `8801` | HTTP port exposed by the worker. |
| `MODEL_RUNTIME_FRAMEWORKS` | `sklearn,onnx` | Comma-separated framework capability list advertised by this runtime profile. The checked-in training adapter executes sklearn only. |
| `MODEL_RUNTIME_TRAINING_EXECUTION_SUPPORTED` | `false` | Explicitly enable the verified sklearn worker. The worker still fails closed if its dependency is unavailable. Set the same value for the API. |
| `MODEL_ARTIFACT_DIR` | `/model-artifacts` | Writable artifact root. Training requests create one subdirectory per `jobId`. |
| `PLATFORM_DATASET_DIR` | `/data/ai_dataset` | Dataset root visible to the worker. Docker compose mounts this read-only. |

API-side variables:

| Variable | Used by | Meaning |
| --- | --- | --- |
| `MODEL_RUNTIME_URL` | `apps/api` | Preferred URL for the external runtime. In Docker this is usually `http://model-runtime:8801`. |
| `PLATFORM_MODEL_RUNTIME_URL` | `apps/api` | Fallback runtime URL for environments that use the PLATFORM-prefixed name. |
| `MODEL_RUNTIME_FRAMEWORKS` | `apps/api` | Runtime capability display used by Model Studio. Keep this aligned with the worker profile. |
| `MODEL_ARTIFACT_DIR` | `apps/api` | Artifact root displayed in the Model Studio runtime descriptor. |

## Local development

From the repository root:

```powershell
$env:MODEL_RUNTIME_HOST = "127.0.0.1"
$env:MODEL_RUNTIME_PORT = "8801"
$env:MODEL_RUNTIME_FRAMEWORKS = "sklearn,onnx"
$env:MODEL_ARTIFACT_DIR = "D:\windchill\foundry_platform\.platform\model-artifacts"
$env:PLATFORM_DATASET_DIR = "D:\windchill\foundry_seed\ai_dataset"

New-Item -ItemType Directory -Force -Path $env:MODEL_ARTIFACT_DIR | Out-Null
python apps\model-runtime-for-model-studio\app.py
```

Health check:

```powershell
Invoke-RestMethod http://127.0.0.1:8801/health
```

Training request smoke:

```powershell
$body = @{
  jobId = "local-runtime-smoke"
  name = "Local runtime smoke"
  taskType = "regression"
  framework = "sklearn"
  inputDataset = @{
    datasetId = "local-dataset"
    name = "Local dataset"
    path = "$env:PLATFORM_DATASET_DIR\sample.csv"
  }
  targetColumn = "target"
  featureColumns = @("feature_a", "feature_b")
  trainSplit = 0.8
  validationSplit = 0.2
  projectBinding = @{
    projectId = "demo-manufacturing-ops"
    resourceId = "model-training-local-runtime-smoke"
    resourceType = "model-training-job"
    resourceName = "Local runtime smoke"
  }
  actor = "local-dev"
}

Invoke-RestMethod `
  -Method Post `
  -Uri http://127.0.0.1:8801/v1/train `
  -ContentType "application/json" `
  -Body ($body | ConvertTo-Json -Depth 10)

Get-Content "$env:MODEL_ARTIFACT_DIR\local-runtime-smoke\request.json"
```

To let the API report this local runtime as configured:

```powershell
$env:MODEL_RUNTIME_URL = "http://127.0.0.1:8801"
```

Start or restart `apps/api` after setting that variable so the descriptor picks
it up.

## Docker and compose

Build only the runtime image:

```powershell
docker build -f apps/model-runtime-for-model-studio/Dockerfile -t foundry-platform-model-runtime:local .
```

Start the runtime through compose:

```powershell
docker compose --env-file compose.env up -d model-runtime
```

When `foundry-platform-app` and `model-runtime` run together in compose, the API should use:

```text
MODEL_RUNTIME_URL=http://model-runtime:8801
```

The compose setup uses:

- `foundry_platform_model_artifacts:/model-artifacts` as the writable model artifact volume.
- `${PLATFORM_HOST_DATASET_DIR:-D:/windchill/foundry_seed/ai_dataset}:/data/ai_dataset:ro`
  as the read-only dataset mount.
- `${PLATFORM_MODEL_RUNTIME_HOST_PORT:-8801}:8801` for host access.

The default image intentionally has no PyTorch dependency. Build CPU/GPU
framework images separately, for example `foundry-platform-model-runtime:pytorch-cpu` and
`foundry-platform-model-runtime:pytorch-gpu`, and wire them through separate compose
profiles. A PyTorch profile should set:

```text
PLATFORM_MODEL_RUNTIME_IMAGE=foundry-platform-model-runtime:pytorch-cpu
MODEL_RUNTIME_FRAMEWORKS=sklearn,onnx,pytorch
```

The API container should receive the same `MODEL_RUNTIME_FRAMEWORKS` value so
Model Studio displays the runtime capability accurately.

## Artifact layout

Current worker artifact layout after a successful sklearn job:

```text
{MODEL_ARTIFACT_DIR}/
  {jobId}/
    request.json
    status.json
    schema.json
    training.json
    metrics.json
    requirements.txt
    model/
      model.pkl
      predict.py
```

The request snapshot retains the Project Dataset resource/file identity and digest, but redacts the
inline base64 bytes after request validation. `training.json` records training/evaluation release
digests and record counts.

`model-artifacts://{jobId}` is the URI exposed by the runtime today. The API can
later resolve that URI to a mounted artifact path, publish a Model Studio model
version, and hand the published model to Pipeline Builder.

For published models, prefer stable versioned URIs:

```text
model-artifacts://{modelResourceId}/{versionId}
```

That keeps transient training-job artifacts separate from published model
versions.

## Project and resource binding

Model Studio should pass the same project/resource scope used elsewhere in the
platform:

| Field | Meaning |
| --- | --- |
| `projectId` | Owning Foundry Platform/Foundry project. |
| `resourceId` | Current model, training job, or Model Studio workspace resource. |
| `resourceType` | `model-studio`, `model`, or `model-training-job`. |
| `resourceName` | User-facing label. |

The runtime currently stores this binding as part of `request.json`. Before real
training execution is connected, the API should validate that:

- the caller is allowed to submit work for `projectId`
- the dataset path or dataset id belongs to the same project context
- the target and feature columns are valid for the selected dataset
- the artifact URI published back to Model Studio matches the original binding

## Framework boundary

The shared model contract allows these framework values:

- `sklearn`
- `pytorch`
- `onnx`
- `xgboost`
- `custom`

This worker advertises and accepts the frameworks configured by
`MODEL_RUNTIME_FRAMEWORKS`. The default image advertises `sklearn` and `onnx`
only. Add framework support by extending runtime images and execution adapters,
not by adding ML libraries to `foundry-platform-app`.

Recommended adapter split:

| Adapter | Runtime responsibility |
| --- | --- |
| `sklearn` | Load tabular data, train estimator, persist `model.pkl`, write metrics/schema. |
| `onnx` | Load/export ONNX artifacts and validate runtime inputs. |
| `pytorch` | Use a dedicated CPU/GPU image with explicit dependency and device setup; the current scaffold writes `model/predict.py` and `requirements.txt` for that profile. |
| `xgboost` | Use a specialized image if native dependencies are required. |
| `custom` | Require a declared entrypoint and a locked dependency spec. |

## Security and isolation notes

- The Dockerfile runs the service as `modelruntime`, not root.
- Dataset mounts should be read-only.
- Artifact mounts should be writable only by the runtime worker.
- Runtime request bodies should be validated by the API before execution.
- Do not execute arbitrary user-provided Python until a sandbox policy exists.
- Treat `custom` adapters as privileged until dependency locking and execution
  controls are in place.

## Integration checklist

Use this checklist when turning the scaffold into full Model Studio execution:

1. API validates a `ModelStudioTrainingJobCreateRequest`.
2. API creates a queued job with `projectBinding`.
3. API submits the runtime payload to `POST {MODEL_RUNTIME_URL}/v1/train`.
4. Runtime accepts the job and writes request/artifact metadata.
5. Runtime runs the selected framework adapter.
6. Runtime writes metrics, schema, and model files.
7. API polls or receives a callback for job state.
8. API updates the training job to `running`, `succeeded`, or `failed`.
9. API publishes a model version with `artifactUri` and adapter metadata when the refreshed job reaches `succeeded`.
10. Pipeline Builder imports the published model version for inference nodes.

## Troubleshooting

Runtime panel says `not_configured`:

- Set `MODEL_RUNTIME_URL` for `apps/api`.
- Restart `apps/api` after changing the environment.
- In Docker, use `http://model-runtime:8801`, not `http://127.0.0.1:8801`,
  from inside the API container.

Health check fails:

- Confirm the runtime process is listening on `MODEL_RUNTIME_PORT`.
- Confirm the host port mapping if running through Docker.
- Check the container health command against `/health`.

Training request returns `400`:

- The body is not valid JSON.
- In PowerShell, use `ConvertTo-Json -Depth 10` for nested payloads.

No `request.json` appears:

- Confirm `MODEL_ARTIFACT_DIR` is writable.
- Confirm the Docker volume is mounted at `/model-artifacts`.
- Confirm the submitted `jobId` matches the directory you are checking.

Dataset path is missing:

- Set `PLATFORM_DATASET_DIR` locally.
- In compose, set `PLATFORM_HOST_DATASET_DIR` or ensure the default seed data path
  exists.
- Keep dataset mounts read-only; training outputs should go to artifacts.

## Related files

- `apps/model-runtime-for-model-studio/app.py`
- `apps/model-runtime-for-model-studio/Dockerfile`
- `apps/api/src/platform/models/platform_model_studio.ts`
- `apps/api/src/routes/model_studio.ts`
- `apps/foundry-web/src/features/model-studio/ModelStudio.tsx`
- `packages/shared/src/models.ts`
- `docs/model-studio-architecture.md`
