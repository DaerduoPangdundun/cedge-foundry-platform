import type {
  ModelStudioMetric,
  ModelStudioSchemaField,
  ModelStudioRuntimeDescriptor,
  ModelStudioTrainingDatasetEvidence,
  ModelStudioTrainingJobRecord
} from "#shared";
import { envValue } from "../../core/runtime/runtime_env.js";
import type { ModelStudioRuntimeResolvedDatasets } from "./platform_model_studio_dataset_handoff.js";

export interface ModelStudioRuntimeTrainingPayload {
  jobId: string;
  name: string;
  taskType: ModelStudioTrainingJobRecord["taskType"];
  framework: ModelStudioTrainingJobRecord["framework"];
  inputDataset: ModelStudioRuntimeResolvedDatasets["inputDataset"];
  evaluationDataset?: ModelStudioRuntimeResolvedDatasets["evaluationDataset"];
  targetColumn: string;
  featureColumns: string[];
  trainSplit: number;
  validationSplit: number;
  projectBinding?: ModelStudioTrainingJobRecord["projectBinding"];
  actor: string;
}

export interface ModelStudioRuntimeTrainingSubmission {
  runtimeJobId: string;
  artifactUri?: string;
  artifactDigest?: string;
  datasetEvidence?: ModelStudioTrainingDatasetEvidence;
  diagnostics?: string[];
}

export interface ModelStudioRuntimeTrainingStatus {
  runtimeJobId: string;
  status: "accepted" | "queued" | "running" | "succeeded" | "failed" | "canceled" | "unknown";
  artifactUri?: string;
  artifactDigest?: string;
  datasetEvidence?: ModelStudioTrainingDatasetEvidence;
  metrics?: ModelStudioMetric[];
  diagnostics?: string[];
}

export interface ModelStudioRuntimeAttestation {
  executionMode: ModelStudioRuntimeDescriptor["executionMode"];
  trainingExecutionSupported: boolean;
  liveInferenceSupported?: boolean;
  frameworks: ModelStudioTrainingJobRecord["framework"][];
}

export interface ModelStudioRuntimeClient {
  getRuntime(endpoint: string): Promise<ModelStudioRuntimeAttestation>;
  submitTrainingJob(
    endpoint: string,
    payload: ModelStudioRuntimeTrainingPayload
  ): Promise<ModelStudioRuntimeTrainingSubmission>;
  getTrainingJob(
    endpoint: string,
    runtimeJobId: string
  ): Promise<ModelStudioRuntimeTrainingStatus>;
  infer?(
    endpoint: string,
    payload: ModelStudioRuntimeInferencePayload
  ): Promise<Record<string, unknown>[]>;
}

export interface ModelStudioRuntimeInferencePayload {
  artifactUri: string;
  artifactDigest: string;
  inputSchema: ModelStudioSchemaField[];
  outputSchema: ModelStudioSchemaField[];
  records: Record<string, unknown>[];
}

interface RuntimeTrainingResponse {
  ok?: boolean;
  runtime?: {
    executionMode?: unknown;
    trainingExecutionSupported?: unknown;
    liveInferenceSupported?: unknown;
    frameworks?: unknown;
  };
  job?: {
    jobId?: unknown;
    status?: unknown;
    artifactUri?: unknown;
    artifactDigest?: unknown;
    metrics?: unknown;
    diagnostics?: unknown;
    datasetEvidence?: unknown;
  };
  output?: unknown;
}

const ACTIVE_JOB_STATUSES = new Set<ModelStudioTrainingJobRecord["status"]>(["queued", "running"]);
export const MODEL_STUDIO_RUNTIME_TIMEOUT_MS = 15_000;
export const MODEL_STUDIO_RUNTIME_MAX_RESPONSE_BYTES = 1024 * 1024;

export function createFetchModelStudioRuntimeClient(fetchImpl: typeof fetch = fetch): ModelStudioRuntimeClient {
  const token = envValue("MODEL_RUNTIME_TOKEN")?.trim();
  const headers = {
    "Content-Type": "application/json",
    ...(token ? { "X-Runtime-Token": token } : {})
  };

  return {
    getRuntime: async (endpoint) => {
      const response = await fetchImpl(modelRuntimeUrl(endpoint, "v1/runtime"), {
        signal: AbortSignal.timeout(MODEL_STUDIO_RUNTIME_TIMEOUT_MS),
        headers,
        redirect: "error"
      });
      if (!response.ok) throw new Error(`model runtime attestation failed with ${response.status}`);
      const body = await readRuntimeTrainingResponse(response);
      return {
        executionMode: body.runtime?.executionMode === "training_worker" ? "training_worker" : "acceptance_scaffold",
        trainingExecutionSupported: body.runtime?.trainingExecutionSupported === true,
        liveInferenceSupported: body.runtime?.liveInferenceSupported === true,
        frameworks: Array.isArray(body.runtime?.frameworks)
          ? body.runtime.frameworks.filter(isModelStudioFramework)
          : []
      };
    },
    submitTrainingJob: async (endpoint, payload) => {
      const response = await fetchImpl(modelRuntimeUrl(endpoint, "v1/train"), {
        method: "POST",
        signal: AbortSignal.timeout(MODEL_STUDIO_RUNTIME_TIMEOUT_MS),
        headers: {
          ...headers,
          "Idempotency-Key": `model-studio-training:${payload.jobId}`
        },
        body: JSON.stringify(payload),
        redirect: "error"
      });
      if (!response.ok) {
        throw new Error(`model runtime training submission failed with ${response.status}`);
      }
      const body = await readRuntimeTrainingResponse(response);
      const runtimeJobId = cleanString(body.job?.jobId) ?? payload.jobId;
      const datasetEvidence = runtimeDatasetEvidence(body.job?.datasetEvidence);
      return {
        runtimeJobId,
        ...(cleanString(body.job?.artifactUri) ? { artifactUri: cleanString(body.job?.artifactUri) } : {}),
        ...(sha256(body.job?.artifactDigest) ? { artifactDigest: sha256(body.job?.artifactDigest) } : {}),
        ...(datasetEvidence ? { datasetEvidence } : {}),
        diagnostics: [
          `Model runtime accepted the training job as ${runtimeJobId}.`,
          ...(cleanString(body.job?.status) ? [`Runtime status: ${cleanString(body.job?.status)}.`] : [])
        ]
      };
    },
    getTrainingJob: async (endpoint, runtimeJobId) => {
      const response = await fetchImpl(modelRuntimeUrl(endpoint, `v1/jobs/${encodeURIComponent(runtimeJobId)}`), {
        signal: AbortSignal.timeout(MODEL_STUDIO_RUNTIME_TIMEOUT_MS),
        headers,
        redirect: "error"
      });
      if (!response.ok) {
        throw new Error(`model runtime job status lookup failed with ${response.status}`);
      }
      const body = await readRuntimeTrainingResponse(response);
      const datasetEvidence = runtimeDatasetEvidence(body.job?.datasetEvidence);
      return {
        runtimeJobId: cleanString(body.job?.jobId) ?? runtimeJobId,
        status: runtimeStatusValue(body.job?.status),
        ...(cleanString(body.job?.artifactUri) ? { artifactUri: cleanString(body.job?.artifactUri) } : {}),
        ...(sha256(body.job?.artifactDigest) ? { artifactDigest: sha256(body.job?.artifactDigest) } : {}),
        ...(datasetEvidence ? { datasetEvidence } : {}),
        ...(runtimeMetrics(body.job?.metrics).length ? { metrics: runtimeMetrics(body.job?.metrics) } : {}),
        diagnostics: [
          ...(cleanString(body.job?.status) ? [`Runtime status: ${cleanString(body.job?.status)}.`] : []),
          ...stringList(body.job?.diagnostics)
        ]
      };
    },
    infer: async (endpoint, payload) => {
      const response = await fetchImpl(modelRuntimeUrl(endpoint, "v1/infer"), {
        method: "POST",
        signal: AbortSignal.timeout(MODEL_STUDIO_RUNTIME_TIMEOUT_MS),
        headers,
        body: JSON.stringify(payload),
        redirect: "error"
      });
      if (!response.ok) {
        throw new Error(`model runtime inference failed with ${response.status}`);
      }
      const body = await readRuntimeTrainingResponse(response);
      if (!Array.isArray(body.output) || !body.output.every(isRecord)) {
        throw new Error("model runtime returned an invalid inference output");
      }
      return body.output.map((row) => ({ ...row }));
    }
  };
}

function modelRuntimeUrl(endpoint: string, path: string): URL {
  const base = new URL(endpoint);
  const privateHttpHost = ["127.0.0.1", "localhost", "::1", "model-runtime"].includes(base.hostname);
  if (base.protocol !== "https:" && !(base.protocol === "http:" && privateHttpHost)) {
    throw new Error("model runtime endpoint requires HTTPS outside loopback or the private Compose service name");
  }
  if (base.username || base.password || base.search || base.hash) {
    throw new Error("model runtime endpoint must not embed credentials, query, or fragment");
  }
  return new URL(path, `${base.href.replace(/\/+$/, "")}/`);
}

async function readRuntimeTrainingResponse(response: Response): Promise<RuntimeTrainingResponse> {
  const contentLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > MODEL_STUDIO_RUNTIME_MAX_RESPONSE_BYTES) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error(`model runtime response exceeded ${MODEL_STUDIO_RUNTIME_MAX_RESPONSE_BYTES} bytes`);
  }
  if (!response.body) throw new Error("model runtime returned an empty response");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > MODEL_STUDIO_RUNTIME_MAX_RESPONSE_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw new Error(`model runtime response exceeded ${MODEL_STUDIO_RUNTIME_MAX_RESPONSE_BYTES} bytes`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as RuntimeTrainingResponse;
  } catch {
    throw new Error("model runtime returned invalid JSON");
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function modelStudioRuntimeTrainingPayload(
  job: ModelStudioTrainingJobRecord,
  datasets?: ModelStudioRuntimeResolvedDatasets
): ModelStudioRuntimeTrainingPayload {
  return {
    jobId: job.jobId,
    name: job.name,
    taskType: job.taskType,
    framework: job.framework,
    inputDataset: datasets?.inputDataset ?? job.inputDataset,
    ...((datasets?.evaluationDataset ?? job.evaluationDataset)
      ? { evaluationDataset: datasets?.evaluationDataset ?? job.evaluationDataset }
      : {}),
    targetColumn: job.targetColumn,
    featureColumns: [...job.featureColumns],
    trainSplit: job.trainSplit,
    validationSplit: job.validationSplit,
    ...(job.projectBinding ? { projectBinding: job.projectBinding } : {}),
    actor: job.createdBy
  };
}

export async function submitTrainingJobToRuntime(
  job: ModelStudioTrainingJobRecord,
  runtime: ModelStudioRuntimeDescriptor,
  client: ModelStudioRuntimeClient,
  submittedAt: string,
  datasets?: ModelStudioRuntimeResolvedDatasets
): Promise<ModelStudioTrainingJobRecord> {
  if (!runtime.trainingExecutionSupported || runtime.executionMode !== "training_worker") {
    return withDiagnostics(job, [
      "The configured model runtime is an acceptance scaffold; training execution remains blocked until an explicit training worker capability is enabled."
    ]);
  }
  if (!runtime.endpoint) {
    return withDiagnostics(job, [
      "No MODEL_RUNTIME_URL is configured; the training job remains queued."
    ]);
  }
  const expectedDatasetEvidence = resolvedDatasetEvidence(datasets);
  const evidenceBoundJob = expectedDatasetEvidence
    ? { ...job, runtimeDatasetEvidence: expectedDatasetEvidence }
    : job;

  try {
    const attestation = await client.getRuntime(runtime.endpoint);
    if (!attestation.trainingExecutionSupported || attestation.executionMode !== "training_worker") {
      return withDiagnostics(job, [
        "The external runtime attests that it is an acceptance scaffold; training remains blocked."
      ]);
    }
    if (!attestation.frameworks.includes(job.framework)) {
      return withDiagnostics(job, [
        `The external runtime does not attest support for the requested ${job.framework} framework.`
      ]);
    }
    const submission = await client.submitTrainingJob(runtime.endpoint, modelStudioRuntimeTrainingPayload(job, datasets));
    return withDiagnostics({
      ...evidenceBoundJob,
      status: "running",
      runtimeJobRef: submission.runtimeJobId,
      runtimeArtifactUri: submission.artifactUri ?? job.runtimeArtifactUri,
      runtimeArtifactDigest: submission.artifactDigest ?? job.runtimeArtifactDigest,
      runtimeDatasetEvidence: expectedDatasetEvidence ?? submission.datasetEvidence ?? job.runtimeDatasetEvidence,
      updatedAt: submittedAt
    }, [
      ...(submission.diagnostics ?? []),
      ...(submission.artifactUri ? [`Runtime artifact URI: ${submission.artifactUri}.`] : [])
    ]);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    try {
      const recovered = await client.getTrainingJob(runtime.endpoint, job.jobId);
      const recoveredStatusCandidate = modelStudioStatusFromRuntime(recovered.status, "running");
      const recoveredEvidenceError = recoveredStatusCandidate === "succeeded"
        ? succeededRuntimeEvidenceError(evidenceBoundJob, recovered)
        : undefined;
      const recoveredStatus = recoveredEvidenceError ? "failed" : recoveredStatusCandidate;
      return withDiagnostics({
        ...evidenceBoundJob,
        status: recoveredStatus,
        runtimeJobRef: recovered.runtimeJobId,
        runtimeArtifactUri: recovered.artifactUri ?? job.runtimeArtifactUri,
        runtimeArtifactDigest: recovered.artifactDigest ?? job.runtimeArtifactDigest,
        runtimeDatasetEvidence: expectedDatasetEvidence ?? recovered.datasetEvidence ?? job.runtimeDatasetEvidence,
        updatedAt: submittedAt
      }, [
        `Model runtime submission acknowledgement was lost: ${detail}.`,
        `Recovered the training job through stable job id ${job.jobId}.`,
        ...(recovered.diagnostics ?? []),
        ...(recoveredEvidenceError ? [recoveredEvidenceError] : []),
        ...(recovered.artifactUri ? [`Runtime artifact URI: ${recovered.artifactUri}.`] : [])
      ]);
    } catch (recoveryError) {
      const recoveryDetail = recoveryError instanceof Error ? recoveryError.message : String(recoveryError);
      return withDiagnostics({
        ...job,
        status: "failed",
        updatedAt: submittedAt
      }, [
        `Model runtime submission failed: ${detail}.`,
        `Model runtime submission recovery failed: ${recoveryDetail}.`
      ]);
    }
  }
}

export async function refreshTrainingJobFromRuntime(
  job: ModelStudioTrainingJobRecord,
  runtime: ModelStudioRuntimeDescriptor,
  client: ModelStudioRuntimeClient,
  refreshedAt: string
): Promise<ModelStudioTrainingJobRecord> {
  if (!runtime.trainingExecutionSupported || runtime.executionMode !== "training_worker" || !runtime.endpoint || !job.runtimeJobRef || !ACTIVE_JOB_STATUSES.has(job.status)) {
    return job;
  }

  try {
    const status = await client.getTrainingJob(runtime.endpoint, job.runtimeJobRef);
    const nextStatusCandidate = modelStudioStatusFromRuntime(status.status, job.status);
    const evidenceError = nextStatusCandidate === "succeeded"
      ? succeededRuntimeEvidenceError(job, status)
      : undefined;
    const nextStatus = evidenceError ? "failed" : nextStatusCandidate;
    return withDiagnostics({
      ...job,
      status: nextStatus,
      runtimeJobRef: status.runtimeJobId,
      runtimeArtifactUri: status.artifactUri ?? job.runtimeArtifactUri,
      runtimeArtifactDigest: status.artifactDigest ?? job.runtimeArtifactDigest,
      runtimeDatasetEvidence: status.datasetEvidence ?? job.runtimeDatasetEvidence,
      metrics: status.metrics ?? job.metrics,
      updatedAt: nextStatus === job.status && status.runtimeJobId === job.runtimeJobRef ? job.updatedAt : refreshedAt
    }, [
      ...(status.diagnostics ?? []),
      ...(evidenceError ? [evidenceError] : []),
      ...(status.artifactUri ? [`Runtime artifact URI: ${status.artifactUri}.`] : [])
    ]);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return withDiagnostics({
      ...job,
      updatedAt: refreshedAt
    }, [
      `Model runtime status refresh failed: ${detail}.`
    ]);
  }
}

function runtimeMetrics(value: unknown): ModelStudioMetric[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const record = item as Record<string, unknown>;
    const id = cleanString(record.id);
    const label = cleanString(record.label);
    if (!id || !label || typeof record.value !== "number" || !Number.isFinite(record.value)) return [];
    const direction = record.direction === "higher_is_better" || record.direction === "lower_is_better"
      ? record.direction
      : undefined;
    return [{ id, label, value: record.value, ...(direction ? { direction } : {}) }];
  });
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && Boolean(item.trim())) : [];
}

function sha256(value: unknown): string | undefined {
  const candidate = cleanString(value)?.toLowerCase();
  return candidate && /^[a-f0-9]{64}$/.test(candidate) ? candidate : undefined;
}

function runtimeDatasetEvidence(value: unknown): ModelStudioTrainingDatasetEvidence | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  const input = datasetReleaseEvidence(record.input);
  if (!input) return undefined;
  const evaluation = datasetReleaseEvidence(record.evaluation);
  return { input, ...(evaluation ? { evaluation } : {}) };
}

function succeededRuntimeEvidenceError(
  job: ModelStudioTrainingJobRecord,
  result: Pick<ModelStudioRuntimeTrainingStatus, "artifactDigest" | "datasetEvidence">
): string | undefined {
  if (!result.artifactDigest) {
    return "Runtime reported success without an immutable artifact digest; publication was rejected.";
  }
  const input = result.datasetEvidence?.input;
  const expectedEvidence = job.runtimeDatasetEvidence;
  if (expectedEvidence) {
    if (!input || !sameDatasetReleaseEvidence(input, expectedEvidence.input)) {
      return "Runtime reported success without Dataset evidence matching the API-verified training release file and digest; publication was rejected.";
    }
    const evaluation = result.datasetEvidence?.evaluation;
    if (expectedEvidence.evaluation
      ? !evaluation || !sameDatasetReleaseEvidence(evaluation, expectedEvidence.evaluation)
      : Boolean(evaluation)) {
      return "Runtime reported success without Dataset evidence matching the API-verified evaluation release file and digest; publication was rejected.";
    }
    return undefined;
  }
  if (!input || input.projectId !== job.inputDataset.projectId || input.resourceId !== job.inputDataset.resourceId) {
    return "Runtime reported success without Dataset evidence matching the training task input release; publication was rejected.";
  }
  const expectedEvaluation = job.evaluationDataset;
  const evaluation = result.datasetEvidence?.evaluation;
  if (expectedEvaluation) {
    if (!evaluation || evaluation.projectId !== expectedEvaluation.projectId || evaluation.resourceId !== expectedEvaluation.resourceId) {
      return "Runtime reported success without Dataset evidence matching the training task evaluation release; publication was rejected.";
    }
  } else if (evaluation) {
    return "Runtime reported evaluation Dataset evidence that was not bound to the training task; publication was rejected.";
  }
  return undefined;
}

function resolvedDatasetEvidence(
  datasets?: ModelStudioRuntimeResolvedDatasets
): ModelStudioTrainingDatasetEvidence | undefined {
  const input = datasets?.inputDataset.artifact;
  if (!input) return undefined;
  const evaluation = datasets?.evaluationDataset?.artifact;
  return {
    input: {
      projectId: input.projectId,
      resourceId: input.resourceId,
      fileId: input.fileId,
      sha256: input.sha256
    },
    ...(evaluation
      ? {
          evaluation: {
            projectId: evaluation.projectId,
            resourceId: evaluation.resourceId,
            fileId: evaluation.fileId,
            sha256: evaluation.sha256
          }
        }
      : {})
  };
}

function sameDatasetReleaseEvidence(
  actual: ModelStudioTrainingDatasetEvidence["input"],
  expected: ModelStudioTrainingDatasetEvidence["input"]
): boolean {
  return actual.projectId === expected.projectId
    && actual.resourceId === expected.resourceId
    && actual.fileId === expected.fileId
    && actual.sha256 === expected.sha256;
}

function datasetReleaseEvidence(value: unknown) {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  const projectId = cleanString(record.projectId);
  const resourceId = cleanString(record.resourceId);
  const fileId = cleanString(record.fileId);
  const digest = sha256(record.sha256);
  return projectId && resourceId && fileId && digest
    ? { projectId, resourceId, fileId, sha256: digest }
    : undefined;
}

export function modelStudioStatusFromRuntime(
  runtimeStatus: ModelStudioRuntimeTrainingStatus["status"],
  fallback: ModelStudioTrainingJobRecord["status"]
): ModelStudioTrainingJobRecord["status"] {
  if (runtimeStatus === "accepted") return "running";
  if (runtimeStatus === "queued") return "queued";
  if (runtimeStatus === "running") return "running";
  if (runtimeStatus === "succeeded") return "succeeded";
  if (runtimeStatus === "failed") return "failed";
  if (runtimeStatus === "canceled") return "canceled";
  return fallback;
}

function withDiagnostics(job: ModelStudioTrainingJobRecord, diagnostics: string[]): ModelStudioTrainingJobRecord {
  return {
    ...job,
    diagnostics: uniqueStrings([...job.diagnostics, ...diagnostics])
  };
}

function uniqueStrings(values: string[]): string[] {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}

function cleanString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function isModelStudioFramework(value: unknown): value is ModelStudioTrainingJobRecord["framework"] {
  return value === "sklearn" || value === "pytorch" || value === "onnx" || value === "xgboost" || value === "custom";
}

function runtimeStatusValue(value: unknown): ModelStudioRuntimeTrainingStatus["status"] {
  if (
    value === "accepted" ||
    value === "queued" ||
    value === "running" ||
    value === "succeeded" ||
    value === "failed" ||
    value === "canceled"
  ) {
    return value;
  }
  return "unknown";
}
