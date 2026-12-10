import type {AipModelAccessContext} from "../../../aip_control/aip_control.js";
import { randomUUID } from "node:crypto";
import {readNativePureCodeExecution} from "../../../code/build/code_build_capabilities.js";
import {withLogicNativePureOutput} from "./platform_logic_native_output_proof.js";
import {
  isPlatformCollectionValueType,
  isPlatformNumericValueType,
  matchesPlatformNumericValueType,
  normalizeCalculationTemporal,
  normalizePlatformCollectionValue
} from "#shared";
import type {
  LogicExecutionMode,
  LogicFunctionDefinition,
  LogicFunctionRunRecord,
  LogicFunctionRunRequest,
  LogicFunctionStreamChunk,
  LogicParameterDefinition,
  LogicRunProblem
} from "#shared/logic";
import { FUNCTIONS_INFRASTRUCTURE_ERROR_NAMES } from "#shared/logic";
import type {
  CodeBuildExecutionResponse,
  CodeBuildRecord
} from "#shared/code";
import type { CodeBuildFunctionRuntimeOptions } from "../../../code/runtime/code_build_container_runtime.js";
import { isRecord, LogicServiceError } from "../models/platform_logic_errors.js";
import type { PlatformObjectSetPrincipal } from "#shared/objects";
import { logicFunctionExecutionScope } from "../access/platform_logic_execution_scope.js";
import { requireLogicFunctionExecutionAccessForRun, type LogicProjectExecutionCredential } from "../functions/platform_logic_function_execution_access.js";
import {
  assertImmutableFunctionArtifact,
  assertFunctionRuntimeDescriptor,
  functionExecutionMemoryMb,
  functionExecutionTimeoutMs
} from "../functions/platform_logic_function_management.js";

export interface LogicIsolatedArtifactExecutor {
  getBuild(buildId: string): Promise<CodeBuildRecord>;
  executeBuild(
    buildId: string,
    request: {
      entrypoint: string;
      functionName?: string;
      input: unknown;
      arguments?: unknown[];
      timeoutMs: number;
      streaming?: boolean;
    },
    actor?: string,
    options?: {
      capabilityMode?: "pure";
      modelAccess?: AipModelAccessContext;
      expectedArtifactSha256?: string;
      functionRuntime?: CodeBuildFunctionRuntimeOptions;
      signal?: AbortSignal;
      onStreamChunk?: (value: unknown, index: number) => void | Promise<void>;
    }
  ): Promise<CodeBuildExecutionResponse>;
}

export interface LogicDeployedArtifactExecutionRequest {
  buildId: string;
  artifactSha256: string;
  entrypoint: string;
  functionName?: string;
  input: unknown;
  timeoutMs: number;
  actor?: string;
  signal?: AbortSignal;
  streaming?: boolean;
  onStreamChunk?: (value: unknown, index: number) => void | Promise<void>;
  arguments?: unknown[];
  platformClient?: LogicFunctionPlatformClientContext;
  brokerClient?: LogicFunctionBrokerClientContext;
}

export interface LogicFunctionPlatformClientContext {
  baseUrl: string;
  accessToken: string;
  scopes: string[];
}

export interface LogicFunctionBrokerClientContext {
  baseUrl: string;
  accessToken: string;
  functionId: string;
  buildId: string;
  artifactSha256: string;
}

export async function executeIsolatedLogicFunction(
  definition: LogicFunctionDefinition,
  request: LogicFunctionRunRequest,
  mode: LogicExecutionMode,
  executor: LogicIsolatedArtifactExecutor,
  options: {
    capabilityMode?: "pure";
    preview: boolean;
    principal?: PlatformObjectSetPrincipal;
    modelAccess?: AipModelAccessContext;
    projectCredential?: LogicProjectExecutionCredential;
    signal?: AbortSignal;
    executeDeployed?: (
      request: LogicDeployedArtifactExecutionRequest
    ) => Promise<CodeBuildExecutionResponse>;
    onStreamChunk?: (chunk: LogicFunctionStreamChunk) => void | Promise<void>;
    platformClient?: LogicFunctionPlatformClientContext;
    brokerClient?: LogicFunctionBrokerClientContext;
  } = { preview: false }
): Promise<LogicFunctionRunRecord> {
  assertFunctionRuntimeDescriptor(definition);
  assertImmutableFunctionArtifact(definition);
  if (logicFunctionExecutionScope(definition) === "project_scoped") {
    await requireLogicFunctionExecutionAccessForRun(definition, request, options);
  }
  if (!isRecord(request.input)) {
    throw new LogicServiceError("logic run input must be an object", 400);
  }
  const source = definition.source!;
  const artifact = source.artifact!;
  const build = await executor.getBuild(artifact.buildId);
  assertFunctionBuildReference(definition, build);
  if (definition.platformSdk && definition.runtime!.deployment !== "deployed") {
    throw new LogicServiceError(
      "first-class Platform SDK authentication currently requires a deployed Function repository",
      503
    );
  }

  if(options.capabilityMode==="pure"&&definition.runtime!.deployment==="deployed")throw new LogicServiceError("Deployed Function host has no verified pure execution protocol",503);
  const timeoutMs = functionExecutionTimeoutMs(definition, options.preview);
  const execution = definition.runtime!.deployment === "deployed"
    ? await requireDeployedExecution(options.executeDeployed)({
        buildId: artifact.buildId,
        artifactSha256: artifact.artifactSha256,
        entrypoint: artifact.entrypoint,
        ...(artifact.functionName ? { functionName: artifact.functionName } : {}),
        input: request.input,
        arguments: definition.inputs.map((input) => request.input[input.id]),
        timeoutMs,
        ...(definition.streaming ? { streaming: true } : {}),
        ...(definition.platformSdk ? {
          platformClient: requiredPlatformClient(options.platformClient)
        } : {}),
        ...(options.brokerClient ? {
          brokerClient: requiredBrokerClient(options.brokerClient, definition.id, artifact.buildId, artifact.artifactSha256)
        } : {}),
        ...(definition.streaming && options.onStreamChunk ? {
          onStreamChunk: validatedStreamConsumer(definition, options.onStreamChunk)
        } : {}),
        ...(request.actor ? { actor: request.actor } : {}),
        ...(options.signal ? { signal: options.signal } : {})
      })
    : await executor.executeBuild(
        artifact.buildId,
        {
          entrypoint: artifact.entrypoint,
          ...(artifact.functionName ? { functionName: artifact.functionName } : {}),
          input: request.input,
          arguments: definition.inputs.map((input) => request.input[input.id]),
          timeoutMs,
          ...(definition.streaming ? { streaming: true } : {})
        },
        request.actor,
        {
          ...(options.capabilityMode ? {capabilityMode:options.capabilityMode} : {}),
          ...(options.modelAccess ? { modelAccess: options.modelAccess } : {}),
          expectedArtifactSha256: artifact.artifactSha256,
          functionRuntime: functionContainerRuntime(definition),
          signal: options.signal,
          ...(definition.streaming && options.onStreamChunk ? {
            onStreamChunk: validatedStreamConsumer(definition, options.onStreamChunk)
          } : {})
        }
      );
  assertExecutionIdentity(definition, execution);
  const run=isolatedFunctionRun(definition, request, mode, execution, options);
  if(options.capabilityMode==="pure") {
    const proof=readNativePureCodeExecution(execution);if(!proof)throw new LogicServiceError("Function execution lacks native broker-free authority",403);
    return withLogicNativePureOutput(run,request,definition,proof);
  }
  return run;
}

function requiredBrokerClient(
  context: LogicFunctionBrokerClientContext,
  functionId: string,
  buildId: string,
  artifactSha256: string
): LogicFunctionBrokerClientContext {
  const baseUrl = new URL(context.baseUrl);
  if (!["http:", "https:"].includes(baseUrl.protocol) || baseUrl.username || baseUrl.password) {
    throw new LogicServiceError("Function broker base URL is invalid", 500);
  }
  if (
    !context.accessToken.trim()
    || context.functionId !== functionId
    || context.buildId !== buildId
    || context.artifactSha256 !== artifactSha256
  ) {
    throw new LogicServiceError("Function broker credential is invalid", 500);
  }
  return context;
}

function requiredPlatformClient(
  context: LogicFunctionPlatformClientContext | undefined
): LogicFunctionPlatformClientContext {
  if (!context) {
    throw new LogicServiceError(
      "Function requires first-class Platform SDK authentication, but no runtime credential was issued",
      503
    );
  }
  const baseUrl = new URL(context.baseUrl);
  if (!["http:", "https:"].includes(baseUrl.protocol) || baseUrl.username || baseUrl.password) {
    throw new LogicServiceError("Function Platform SDK base URL is invalid", 500);
  }
  if (!context.accessToken.trim() || !context.scopes.length) {
    throw new LogicServiceError("Function Platform SDK credential is invalid", 500);
  }
  return context;
}

function requireDeployedExecution(
  execute: ((
    request: LogicDeployedArtifactExecutionRequest
  ) => Promise<CodeBuildExecutionResponse>) | undefined
): (request: LogicDeployedArtifactExecutionRequest) => Promise<CodeBuildExecutionResponse> {
  if (!execute) {
    throw new LogicServiceError(
      "deployed Function execution requires a running repository deployment",
      503
    );
  }
  return execute;
}

function assertExecutionIdentity(
  definition: LogicFunctionDefinition,
  execution: CodeBuildExecutionResponse
): void {
  const artifact = definition.source!.artifact!;
  if (
    execution.buildId !== artifact.buildId
    || execution.artifactSha256 !== artifact.artifactSha256
    || execution.entrypoint !== artifact.entrypoint
    || execution.functionName !== artifact.functionName
    || Boolean(execution.streamed) !== Boolean(definition.streaming)
  ) {
    throw new LogicServiceError(
      "Function runtime response does not match the immutable deployed artifact",
      502
    );
  }
}

function functionContainerRuntime(
  definition: LogicFunctionDefinition
): CodeBuildFunctionRuntimeOptions {
  const runtime = definition.runtime!;
  if (
    runtime.kind !== "typescript_v1"
    && runtime.kind !== "typescript_v2"
    && runtime.kind !== "python"
  ) {
    throw new LogicServiceError(`Function runtime ${runtime.kind} cannot use the code artifact executor`, 409);
  }
  if (runtime.deployment !== "serverless" && runtime.deployment !== "deployed") {
    throw new LogicServiceError(`Function deployment ${runtime.deployment} cannot use the container executor`, 409);
  }
  return {
    isolation: "container",
    runtimeKind: runtime.kind,
    deployment: runtime.deployment,
    memoryMb: functionExecutionMemoryMb(definition),
    snapshotMode: definition.runtimeConfiguration?.snapshotMode ?? "default"
  };
}

export function assertFunctionBuildReference(
  definition: LogicFunctionDefinition,
  build: CodeBuildRecord
): void {
  assertImmutableFunctionArtifact(definition);
  const source = definition.source!;
  const artifact = source.artifact!;
  if (build.repoId !== source.repositoryId) {
    throw new LogicServiceError("Function build belongs to a different Code Repository", 409);
  }
  if (
    build.status !== "succeeded"
    || !build.artifact
    || build.artifact.sha256 !== artifact.artifactSha256
  ) {
    throw new LogicServiceError("Function version immutable build is unavailable or has a different digest", 409);
  }
  if (!build.artifact.entrypoints.includes(artifact.entrypoint)) {
    throw new LogicServiceError("Function version entrypoint is absent from its immutable build", 409);
  }
}

export function withFunctionBuildQueryMetadata(
  definition: LogicFunctionDefinition,
  build: CodeBuildRecord
): LogicFunctionDefinition {
  assertFunctionBuildReference(definition, build);
  const artifactReference = definition.source!.artifact!;
  const interfaceCandidates = (build.artifact!.functions ?? []).filter((candidate) =>
    candidate.entrypoint === artifactReference.entrypoint
    && Boolean(candidate.functionInterface)
    && (!artifactReference.functionName || candidate.functionName === artifactReference.functionName)
  );
  if (interfaceCandidates.length > 1) {
    throw new LogicServiceError(
      "Function artifact entrypoint implements multiple interfaces; select an immutable functionName",
      409
    );
  }
  const interfaceImplementation = interfaceCandidates[0];
  if (interfaceImplementation?.functionInterface) {
    if (definition.runtime?.kind !== interfaceImplementation.runtime) {
      throw new LogicServiceError(
        `Function interface runtime ${interfaceImplementation.runtime} does not match configured runtime ${definition.runtime?.kind ?? "unknown"}`,
        409
      );
    }
    return {
      ...definition,
      functionInterface: { ...interfaceImplementation.functionInterface },
      source: {
        ...definition.source!,
        artifact: {
          ...artifactReference,
          functionName: interfaceImplementation.functionName
        }
      }
    };
  }
  const candidates = (build.artifact!.queries ?? []).filter((query) =>
    query.entrypoint === artifactReference.entrypoint
    && (!artifactReference.functionName || query.functionName === artifactReference.functionName)
  );
  if (candidates.length > 1) {
    throw new LogicServiceError(
      "Function artifact entrypoint declares multiple queries; select an immutable functionName",
      409
    );
  }
  const query = candidates[0];
  if (!query) {
    if (definition.apiName && definition.publication?.surfaces.includes("api")) {
      throw new LogicServiceError(
        "API-named repository Function must declare its query API name in source code",
        409
      );
    }
    return definition;
  }
  if (definition.runtime?.kind !== query.runtime) {
    throw new LogicServiceError(
      `Function query runtime ${query.runtime} does not match configured runtime ${definition.runtime?.kind ?? "unknown"}`,
      409
    );
  }
  if (query.platformSdk && definition.runtime?.deployment !== "deployed") {
    throw new LogicServiceError(
      "first-class Platform SDK authentication currently requires a deployed Function repository",
      409
    );
  }
  if (definition.streaming && !query.streaming) {
    throw new LogicServiceError(
      "Function is configured as streaming but the immutable source export is not a generator",
      409
    );
  }
  if (definition.apiName && definition.apiName !== query.apiName) {
    throw new LogicServiceError(
      `Function query apiName '${definition.apiName}' does not match immutable source declaration '${query.apiName}'`,
      409
    );
  }
  return {
    ...definition,
    apiName: query.apiName,
    ...(query.streaming ? { streaming: true } : {}),
    ...(query.platformSdk ? { platformSdk: true } : {}),
    ...(query.returnsResult ? {
      returnsResult: true,
      errorTypes: query.errorTypes ?? []
    } : {}),
    source: {
      ...definition.source!,
      artifact: {
        ...artifactReference,
        functionName: query.functionName
      }
    }
  };
}

function isolatedFunctionRun(
  definition: LogicFunctionDefinition,
  request: LogicFunctionRunRequest,
  mode: LogicExecutionMode,
  execution: CodeBuildExecutionResponse,
  authority: {principal?: PlatformObjectSetPrincipal; projectCredential?: LogicProjectExecutionCredential}
): LogicFunctionRunRecord {
  const runId = randomUUID();
  const output = execution.status === "succeeded"
    ? normalizeIsolatedOutputs(definition, execution.output)
    : definition.returnsResult
      ? normalizeIsolatedOutputs(definition, infrastructureFunctionsResult(execution.failureType))
      : {
        outputs: {},
        problems: [executionProblem(
          "logic_isolated_execution_failed",
          execution.error || "The isolated Function worker failed."
        )]
      };
  const status = output.problems.length ? "failed" : "completed";
  const attributes: Record<string, string | number | boolean> = {
    "foundry.function.id": definition.id,
    "foundry.function.version": definition.version,
    "foundry.function.runtime": definition.runtime!.kind,
    "foundry.function.deployment": definition.runtime!.deployment,
    "foundry.function.run_id": runId,
    "foundry.function.artifact_sha256": execution.artifactSha256,
    "foundry.function.build_id": execution.buildId,
    "foundry.function.status": status,
    "foundry.function.duration_ms": execution.durationMs
  };
  return {
    runId,
    functionId: definition.id,
    functionVersion: definition.version,
    ...(definition.projectBinding ? {
      projectId: definition.projectBinding.projectId,
      resourceId: definition.projectBinding.resourceId
    } : {}),
    status,
    mode,
    executionScope: logicFunctionExecutionScope(definition),
    ...(logicFunctionExecutionScope(definition) === "project_scoped" && authority.projectCredential ? {
      executionPrincipal: {kind: "project" as const, principalId: authority.projectCredential.principalId,
        projectId: authority.projectCredential.projectId}
    } : authority.principal?.id ? {
      executionPrincipal: {kind: "user" as const, principalId: authority.principal.id}
    } : {}),
    actor: request.actor,
    startedAt: execution.startedAt,
    completedAt: execution.completedAt,
    input: request.input,
    outputs: {
      ...output.outputs,
      ...(execution.stagedEdits ? {
        ontologyEditPlan: { version: "1", edits: execution.stagedEdits }
      } : {})
    },
    blocks: [],
    trace: [{
      id: `${runId}:isolated`,
      kind: "run",
      label: `${definition.runtime!.kind} ${definition.runtime!.deployment} execution`,
      status,
      startedAt: execution.startedAt,
      completedAt: execution.completedAt,
      durationMs: execution.durationMs,
      lane: "isolated-worker",
      detail: `${execution.runtime}:${execution.entrypoint}`
    }],
    telemetry: {
      logs: [{
        timestamp: execution.completedAt,
        severity: status === "failed" ? "error" : "info",
        body: status === "failed"
          ? execution.error || "Isolated Function request failed"
          : "Isolated Function request completed",
        attributes
      }, ...execution.logs.map((body) => ({
        timestamp: execution.completedAt,
        severity: "info" as const,
        body,
        attributes: {
          ...attributes,
          "foundry.telemetry.source": "function_console"
        }
      }))],
      spans: [{
        spanId: `${runId}:root`,
        name: "foundry.function.execute",
        startedAt: execution.startedAt,
        completedAt: execution.completedAt,
        durationMs: execution.durationMs,
        status: status === "failed" ? "error" : "ok",
        attributes
      }, {
        spanId: `${runId}:worker`,
        parentSpanId: `${runId}:root`,
        name: "foundry.function.worker.execute",
        startedAt: execution.startedAt,
        completedAt: execution.completedAt,
        durationMs: execution.durationMs,
        status: status === "failed" ? "error" : "ok",
        attributes: {
          ...attributes,
          "foundry.function.entrypoint": execution.entrypoint,
          ...(execution.functionName ? { "foundry.function.export": execution.functionName } : {})
        }
      }],
      metrics: {
        executionDurationMs: execution.durationMs
      }
    },
    problems: output.problems,
    proposalRequired: false,
    audit: {
      toolCalls: 0,
      actionProposals: 0,
      llmBlocks: 0
    }
  };
}

function normalizeIsolatedOutputs(
  definition: LogicFunctionDefinition,
  value: unknown
): { outputs: Record<string, unknown>; problems: LogicRunProblem[] } {
  if (definition.returnsResult) {
    const output = definition.outputs[0];
    if (!output || definition.outputs.length !== 1 || !isFunctionsResult(value)) {
      return {
        outputs: {},
        problems: [executionProblem(
          "logic_isolated_result_shape_mismatch",
          "A FunctionsResult query must declare one success output and return FunctionsResult.ok(...) or FunctionsResult.err(...)."
        )]
      };
    }
    if (value.type === "ok" && !matchesOutput(output, value.value)) {
      return {
        outputs: {},
        problems: [executionProblem(
          "logic_isolated_result_value_type_mismatch",
          `FunctionsResult.ok value does not match declared type ${output.type}.`,
          { outputId: output.id, expectedType: output.type }
        )]
      };
    }
    if (value.type === "err") {
      const allowedNames = new Set([
        ...FUNCTIONS_INFRASTRUCTURE_ERROR_NAMES,
        ...(definition.errorTypes ?? []).map((errorType) => errorType.name)
      ]);
      if (!allowedNames.has(value.error.name)) {
        return {
          outputs: {},
          problems: [executionProblem(
            "logic_isolated_result_error_undeclared",
            `FunctionsResult.err name '${value.error.name}' is not declared by the immutable Function artifact.`
          )]
        };
      }
    }
    return { outputs: { [output.id]: value }, problems: [] };
  }
  if (definition.streaming) {
    const output = definition.outputs[0];
    const chunks = Array.isArray(value) ? value : null;
    if (!output || definition.outputs.length !== 1 || !chunks) {
      return {
        outputs: {},
        problems: [executionProblem(
          "logic_isolated_stream_shape_mismatch",
          "A streaming Function must declare one output and return a stream of chunks."
        )]
      };
    }
    const invalidIndex = chunks.findIndex((chunk) => !matchesOutput(output, chunk));
    if (invalidIndex >= 0) {
      return {
        outputs: {},
        problems: [executionProblem(
          "logic_isolated_stream_chunk_type_mismatch",
          `Streaming Function chunk ${invalidIndex} does not match declared type ${output.type}.`,
          { outputId: output.id, expectedType: output.type, chunkIndex: invalidIndex }
        )]
      };
    }
    return { outputs: { [output.id]: chunks }, problems: [] };
  }
  const normalizedValue = (
    definition.outputs.length === 1
    && definition.outputs[0]?.type === "action_proposal"
    && Array.isArray(value)
  )
    ? { version: "1", edits: value }
    : value;
  const candidate = isRecord(normalizedValue) && definition.outputs.every((output) => output.id in normalizedValue)
    ? normalizedValue
    : definition.outputs.length === 1
      ? { [definition.outputs[0]!.id]: normalizedValue }
      : null;
  if (!candidate) {
    return {
      outputs: {},
      problems: [executionProblem(
        "logic_isolated_output_shape_mismatch",
        "An isolated Function with multiple outputs must return an object containing every declared output."
      )]
    };
  }
  const problems = definition.outputs.flatMap((output) => {
    const outputValue = candidate[output.id];
    if (outputValue === undefined && !output.required) return [];
    return matchesOutput(output, outputValue)
      ? []
      : [executionProblem(
          "logic_isolated_output_type_mismatch",
          `Isolated Function output ${output.id} does not match declared type ${output.type}.`,
          { outputId: output.id, expectedType: output.type }
        )];
  });
  return {
    outputs: problems.length
      ? {}
      : Object.fromEntries(definition.outputs.map((output) => [output.id, candidate[output.id]])),
    problems
  };
}

type RuntimeFunctionsResult =
  | { type: "ok"; value: unknown }
  | { type: "err"; error: { name: string; value: unknown } };

function isFunctionsResult(value: unknown): value is RuntimeFunctionsResult {
  if (!isRecord(value)) return false;
  if (value.type === "ok") return "value" in value;
  return value.type === "err"
    && isRecord(value.error)
    && typeof value.error.name === "string"
    && "value" in value.error;
}

function infrastructureFunctionsResult(
  failureType: CodeBuildExecutionResponse["failureType"]
): RuntimeFunctionsResult {
  const name = failureType === "cpu_timeout"
    ? "FunctionsTypeScriptExecutorService:CpuTimeoutError"
    : failureType === "wall_timeout"
      ? "FunctionsTypeScriptExecutorService:WallTimeoutError"
      : failureType === "out_of_memory"
        ? "FunctionsTypeScriptExecutorService:OutOfMemoryError"
        : "FunctionsTypeScriptExecutorService:RuntimeError";
  return { type: "err", error: { name, value: {} } };
}

function validatedStreamConsumer(
  definition: LogicFunctionDefinition,
  consumer: (chunk: LogicFunctionStreamChunk) => void | Promise<void>
): (value: unknown, index: number) => Promise<void> {
  const output = definition.outputs[0];
  if (!output || definition.outputs.length !== 1) {
    throw new LogicServiceError("streaming Function must declare exactly one output", 409);
  }
  return async (value, index) => {
    if (!matchesOutput(output, value)) {
      throw new LogicServiceError(
        `Streaming Function chunk ${index} does not match declared type ${output.type}`,
        422
      );
    }
    await consumer({ index, value });
  };
}

function matchesOutput(output: LogicParameterDefinition, value: unknown): boolean {
  if (value === undefined) return !output.required;
  if (output.type === "void") return value === null || value === undefined;
  if (isPlatformNumericValueType(output.type)) {
    return matchesPlatformNumericValueType(value, output.type);
  }
  if (output.type === "string" || output.type === "boolean") {
    return typeof value === output.type;
  }
  if (output.type === "date" || output.type === "timestamp") {
    return normalizeCalculationTemporal(output.type, value).ok;
  }
  if (output.type === "object" || output.type === "action_proposal" || output.type === "media") {
    return isRecord(value);
  }
  if (output.type === "object_set") return Array.isArray(value);
  if (isPlatformCollectionValueType(output.type)) {
    return normalizePlatformCollectionValue(output.type, value, output).ok;
  }
  return false;
}

function executionProblem(
  code: string,
  message: string,
  details?: unknown
): LogicRunProblem {
  return {
    id: `${code}-${randomUUID()}`,
    code,
    severity: "error",
    audience: "operator",
    message,
    ...(details === undefined ? {} : { details })
  };
}
