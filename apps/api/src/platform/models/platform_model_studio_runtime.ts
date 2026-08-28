import type { ModelStudioFramework, ModelStudioRuntimeDescriptor } from "#shared";

const DEFAULT_MODEL_RUNTIME_FRAMEWORKS: ModelStudioFramework[] = ["sklearn", "onnx"];
const KNOWN_MODEL_RUNTIME_FRAMEWORKS = new Set<ModelStudioFramework>([
  "sklearn",
  "pytorch",
  "onnx",
  "xgboost",
  "custom"
]);

export function modelRuntimeDescriptor(env: NodeJS.ProcessEnv = process.env): ModelStudioRuntimeDescriptor {
  const endpoint = (env.MODEL_RUNTIME_URL || env.PLATFORM_MODEL_RUNTIME_URL || "").trim();
  const trainingExecutionSupported = Boolean(endpoint) && booleanEnv(
    env.MODEL_RUNTIME_TRAINING_EXECUTION_SUPPORTED || env.PLATFORM_MODEL_RUNTIME_TRAINING_EXECUTION_SUPPORTED
  );
  const liveInferenceSupported = Boolean(endpoint) && (
    env.MODEL_RUNTIME_LIVE_INFERENCE_SUPPORTED || env.PLATFORM_MODEL_RUNTIME_LIVE_INFERENCE_SUPPORTED
      ? booleanEnv(env.MODEL_RUNTIME_LIVE_INFERENCE_SUPPORTED || env.PLATFORM_MODEL_RUNTIME_LIVE_INFERENCE_SUPPORTED)
      : trainingExecutionSupported
  );
  return {
    status: endpoint ? "configured" : "not_configured",
    ...(endpoint ? { endpoint } : {}),
    isolation: "external_worker",
    executionMode: trainingExecutionSupported ? "training_worker" : "acceptance_scaffold",
    trainingExecutionSupported,
    liveInferenceSupported,
    defaultFrameworks: modelRuntimeFrameworks(env),
    artifactRoot: env.MODEL_ARTIFACT_DIR || "/model-artifacts",
    diagnostics: endpoint && trainingExecutionSupported
      ? [
          "Model Studio can hand training work to the explicitly enabled external training worker.",
          ...(liveInferenceSupported ? ["The digest-verified live inference adapter is enabled."] : [])
        ]
      : endpoint
        ? ["The external endpoint is an acceptance scaffold; training execution is not enabled."]
      : ["Set MODEL_RUNTIME_URL to enable execution against the independent model-runtime service."]
  };
}

export function modelRuntimeFrameworks(env: NodeJS.ProcessEnv = process.env): ModelStudioFramework[] {
  const raw = (env.MODEL_RUNTIME_FRAMEWORKS || env.PLATFORM_MODEL_RUNTIME_FRAMEWORKS || "").trim();
  if (!raw) return [...DEFAULT_MODEL_RUNTIME_FRAMEWORKS];
  const frameworks: ModelStudioFramework[] = [];
  for (const item of raw.split(",")) {
    const framework = item.trim().toLowerCase();
    if (isModelRuntimeFramework(framework) && !frameworks.includes(framework)) {
      frameworks.push(framework);
    }
  }
  return frameworks.length ? frameworks : [...DEFAULT_MODEL_RUNTIME_FRAMEWORKS];
}

function isModelRuntimeFramework(value: string): value is ModelStudioFramework {
  return KNOWN_MODEL_RUNTIME_FRAMEWORKS.has(value as ModelStudioFramework);
}

function booleanEnv(value: string | undefined): boolean {
  return value?.trim().toLowerCase() === "true";
}
