import type {
  LogicFunctionDefinition,
  LogicFunctionRuntimeConfiguration,
  LogicFunctionRuntimeCapability,
  LogicFunctionRuntimeDescriptor
} from "#shared/logic";
import { LogicServiceError } from "../models/platform_logic_errors.js";

const SEMVER_PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;
const DEFAULT_FUNCTION_TIMEOUT_MS = 60_000;
const LIVE_PREVIEW_TIMEOUT_MS = 280_000;
const TYPESCRIPT_V1_MEMORY_MB = 128;
const DEFAULT_SERVERLESS_MEMORY_MB = 1_024;
const DEPLOYED_PYTHON_MEMORY_MB = 2_048;

export interface ParsedFunctionVersion {
  major: number;
  minor: number;
  patch: number;
  prerelease?: string;
}

export const LEGACY_AIP_LOGIC_RUNTIME: LogicFunctionRuntimeDescriptor = {
  kind: "aip_logic",
  deployment: "in_process",
  language: "aip_logic",
  supportsConfiguration: true,
  configurableResources: ["timeout"],
  isolated: false,
  telemetry: {
    automaticRequestLog: true,
    automaticExecutionSpan: true,
    customLogs: false,
    customSpans: false,
    automaticOutboundRequestSpans: false,
    customMetrics: false
  }
};

export function functionRuntime(definition: LogicFunctionDefinition): LogicFunctionRuntimeDescriptor {
  const runtime = definition.runtime ?? LEGACY_AIP_LOGIC_RUNTIME;
  return {
    ...runtime,
    capabilities: {
      ...functionRuntimeCapabilities(runtime.kind),
      ...runtime.capabilities
    },
    telemetry: runtime.telemetry ?? telemetryCapabilities(runtime.kind)
  };
}

export function functionRuntimeCapabilities(
  kind: LogicFunctionRuntimeDescriptor["kind"]
): Record<LogicFunctionRuntimeCapability, boolean> {
  const common = {
    ontologyObjects: true,
    ontologyEdits: true,
    workshop: true,
    semanticSearch: true,
    serverlessExecution: true,
    apiGateway: true,
    marketplace: true
  };
  switch (kind) {
    case "ontology_sql":
      return {
        ...common,
        ontologyEdits: false,
        ontologyInterfaces: false,
        pipelineBuilder: false,
        functionsOnModels: false,
        semanticSearch: false,
        webhooks: false,
        externalApiCalls: false,
        serverlessExecution: false,
        deployedExecution: false,
        marketplace: false,
        bringYourOwnModel: false
      };
    case "aip_logic":
      return {
        ...common,
        ontologyInterfaces: false,
        pipelineBuilder: false,
        functionsOnModels: true,
        webhooks: false,
        externalApiCalls: false,
        deployedExecution: false,
        bringYourOwnModel: true
      };
    case "typescript_v1":
      return {
        ...common,
        ontologyInterfaces: false,
        pipelineBuilder: false,
        functionsOnModels: true,
        webhooks: true,
        externalApiCalls: true,
        deployedExecution: false,
        bringYourOwnModel: true
      };
    case "typescript_v2":
      return {
        ...common,
        ontologyInterfaces: true,
        pipelineBuilder: false,
        functionsOnModels: false,
        webhooks: false,
        externalApiCalls: true,
        deployedExecution: true,
        bringYourOwnModel: false
      };
    case "python":
      return {
        ...common,
        ontologyInterfaces: false,
        pipelineBuilder: true,
        functionsOnModels: false,
        webhooks: false,
        externalApiCalls: true,
        deployedExecution: true,
        bringYourOwnModel: false
      };
  }
}

export function assertFunctionRuntimeDescriptor(definition: LogicFunctionDefinition): void {
  const runtime = functionRuntime(definition);
  if (definition.source?.kind === "code_repository") {
    const typescript = runtime.kind === "typescript_v1" || runtime.kind === "typescript_v2";
    const python = runtime.kind === "python";
    if ((!typescript && !python) || (runtime.deployment !== "serverless" && runtime.deployment !== "deployed")) {
      throw new LogicServiceError("Code Repository Functions require an explicit isolated TypeScript or Python runtime", 409);
    }
    const language = python ? "python" : "typescript";
    if ((runtime.language && runtime.language !== language) || (definition.source.language && definition.source.language !== language)) {
      throw new LogicServiceError("Code Repository Function runtime language does not match the source", 409);
    }
  }
  const capabilities = runtime.capabilities!;
  if (runtime.deployment === "serverless" && !capabilities.serverlessExecution) {
    throw new LogicServiceError(`Function runtime ${runtime.kind} does not support serverless execution`, 409);
  }
  if (runtime.deployment === "deployed" && !capabilities.deployedExecution) {
    throw new LogicServiceError(`Function runtime ${runtime.kind} does not support deployed execution`, 409);
  }
  if (runtime.deployment !== "in_process" && runtime.isolated !== true) {
    throw new LogicServiceError(
      `Function runtime ${runtime.kind} cannot claim ${runtime.deployment} execution without an isolated executor`,
      409
    );
  }
}

export function functionUsesIsolatedExecutor(definition: LogicFunctionDefinition): boolean {
  return definition.source?.kind === "code_repository";
}

export function assertImmutableFunctionArtifact(definition: LogicFunctionDefinition): void {
  const source = definition.source;
  const artifact = source?.artifact;
  if (
    source?.kind !== "code_repository"
    || !source.repositoryId?.trim()
    || !artifact?.buildId?.trim()
    || !/^[a-f0-9]{64}$/i.test(artifact.artifactSha256)
    || !artifact.entrypoint?.trim()
  ) {
    throw new LogicServiceError(
      `Function runtime ${functionRuntime(definition).kind} requires an immutable Code Repository build, digest, and entrypoint`,
      409
    );
  }
}

export function parseFunctionVersion(version: string): ParsedFunctionVersion | null {
  const match = version.trim().match(SEMVER_PATTERN);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    ...(match[4] ? { prerelease: match[4] } : {})
  };
}

export function compareFunctionVersions(left: string, right: string): number {
  const parsedLeft = parseFunctionVersion(left);
  const parsedRight = parseFunctionVersion(right);
  if (!parsedLeft || !parsedRight) {
    throw new LogicServiceError("published Function versions must use semantic versioning", 400);
  }
  for (const field of ["major", "minor", "patch"] as const) {
    if (parsedLeft[field] !== parsedRight[field]) return parsedLeft[field] - parsedRight[field];
  }
  if (parsedLeft.prerelease === parsedRight.prerelease) return 0;
  if (!parsedLeft.prerelease) return 1;
  if (!parsedRight.prerelease) return -1;
  return comparePrereleaseIdentifiers(parsedLeft.prerelease, parsedRight.prerelease);
}

export function assertPublishedFunctionVersion(version: string): void {
  if (!parseFunctionVersion(version)) {
    throw new LogicServiceError(`published Function version is not valid SemVer: ${version}`, 400);
  }
}

export function assertRequestedFunctionVersion(
  definition: LogicFunctionDefinition,
  requestedVersion: string | undefined
): void {
  if (!requestedVersion) return;
  if (definition.version !== requestedVersion) {
    throw new LogicServiceError(
      `Function ${definition.familyId ?? definition.id} version ${requestedVersion} is not available; resolved version is ${definition.version}`,
      409
    );
  }
}

export function functionVersionSatisfiesRange(version: string, range: string): boolean {
  const parsed = parseFunctionVersion(version);
  const normalized = range.trim();
  if (!parsed || !normalized) {
    throw new LogicServiceError("Function version range requires valid SemVer and a non-empty range", 400);
  }
  if (parsed.prerelease && !normalized.includes("-")) return false;
  const comparators = normalized.startsWith("^")
    ? caretComparators(normalized.slice(1))
    : normalized.split(/\s+/).map(parseVersionComparator);
  return comparators.every((comparator) => {
    const compared = compareFunctionVersions(version, comparator.version);
    switch (comparator.operator) {
      case ">": return compared > 0;
      case ">=": return compared >= 0;
      case "<": return compared < 0;
      case "<=": return compared <= 0;
      case "=": return compared === 0;
    }
  });
}

function caretComparators(version: string): Array<{ operator: ">=" | "<"; version: string }> {
  const parsed = parseFunctionVersion(version);
  if (!parsed) throw new LogicServiceError(`invalid Function caret version range: ^${version}`, 400);
  const upper = parsed.major > 0
    ? `${parsed.major + 1}.0.0`
    : parsed.minor > 0
      ? `0.${parsed.minor + 1}.0`
      : `0.0.${parsed.patch + 1}`;
  return [
    { operator: ">=", version },
    { operator: "<", version: upper }
  ];
}

function parseVersionComparator(value: string): {
  operator: ">" | ">=" | "<" | "<=" | "=";
  version: string;
} {
  const match = value.match(/^(>=|<=|>|<|=)?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/);
  if (!match || !parseFunctionVersion(match[2]!)) {
    throw new LogicServiceError(`unsupported Function version range comparator: ${value}`, 400);
  }
  return {
    operator: (match[1] || "=") as ">" | ">=" | "<" | "<=" | "=",
    version: match[2]!
  };
}

export function assertRuntimeConfigurationSupported(
  definition: LogicFunctionDefinition,
  configuration: LogicFunctionRuntimeConfiguration
): void {
  const runtime = functionRuntime(definition);
  if (!runtime.supportsConfiguration) {
    throw new LogicServiceError(`Function runtime ${runtime.kind} does not support configuration overrides`, 409);
  }
  const configured = new Set(runtime.configurableResources);
  if (configuration.timeoutMs !== undefined && !configured.has("timeout")) unsupported(runtime, "timeout");
  if (configuration.memoryMb !== undefined && !configured.has("memory")) unsupported(runtime, "memory");
  if (configuration.snapshotMode !== undefined && !configured.has("snapshot")) unsupported(runtime, "snapshot");
  if (
    runtime.kind === "python"
    && runtime.deployment === "deployed"
    && configuration.memoryMb !== undefined
    && configuration.memoryMb !== DEPLOYED_PYTHON_MEMORY_MB
  ) {
    throw new LogicServiceError(
      `deployed Python Functions use a fixed ${DEPLOYED_PYTHON_MEMORY_MB} MiB runtime`,
      409
    );
  }
  if (configuration.concurrency !== undefined || configuration.retryCount !== undefined) {
    throw new LogicServiceError(
      "concurrency and retryCount are orchestration policies, not supported Foundry Function runtime overrides",
      409
    );
  }
}

export function functionExecutionTimeoutMs(definition: LogicFunctionDefinition, preview: boolean): number {
  if (preview) return LIVE_PREVIEW_TIMEOUT_MS;
  return definition.runtimeConfiguration?.timeoutMs ?? DEFAULT_FUNCTION_TIMEOUT_MS;
}

export function functionExecutionMemoryMb(definition: LogicFunctionDefinition): number {
  const runtime = functionRuntime(definition);
  if (runtime.kind === "typescript_v1") return TYPESCRIPT_V1_MEMORY_MB;
  if (runtime.kind === "python" && runtime.deployment === "deployed") {
    return DEPLOYED_PYTHON_MEMORY_MB;
  }
  return definition.runtimeConfiguration?.memoryMb ?? DEFAULT_SERVERLESS_MEMORY_MB;
}

export async function withFunctionExecutionTimeout<T>(
  definition: LogicFunctionDefinition,
  preview: boolean,
  externalSignal: AbortSignal | undefined,
  execute: (signal: AbortSignal) => Promise<T>
): Promise<T> {
  const controller = new AbortController();
  const timeoutMs = functionExecutionTimeoutMs(definition, preview);
  const timeout = setTimeout(
    () => controller.abort(new LogicServiceError(`Function execution exceeded ${timeoutMs}ms`, 408)),
    timeoutMs
  );
  const abortFromExternal = () => controller.abort(externalSignal?.reason);
  externalSignal?.addEventListener("abort", abortFromExternal, { once: true });
  if (externalSignal?.aborted) abortFromExternal();
  const rejectOnAbort = new Promise<never>((_resolve, reject) => {
    const rejectWithReason = () => {
      reject(
        controller.signal.reason instanceof Error
          ? controller.signal.reason
          : new LogicServiceError("Function execution was cancelled", 408)
      );
    };
    controller.signal.addEventListener("abort", rejectWithReason, { once: true });
    if (controller.signal.aborted) rejectWithReason();
  });
  try {
    return await Promise.race([execute(controller.signal), rejectOnAbort]);
  } finally {
    clearTimeout(timeout);
    externalSignal?.removeEventListener("abort", abortFromExternal);
  }
}

export function functionSignatureCompatibilityProblems(
  previous: LogicFunctionDefinition,
  next: LogicFunctionDefinition
): string[] {
  const problems: string[] = [];
  const nextInputs = new Map(next.inputs.map((input, index) => [input.id, { input, index }]));
  for (const [index, input] of previous.inputs.entries()) {
    const candidate = nextInputs.get(input.id);
    if (!candidate) {
      problems.push(`input ${input.id} was removed`);
      continue;
    }
    if (candidate.index !== index) problems.push(`input ${input.id} was reordered`);
    if (candidate.input.type !== input.type) problems.push(`input ${input.id} changed type`);
    if (!input.required && candidate.input.required) problems.push(`optional input ${input.id} became required`);
  }
  for (const input of next.inputs) {
    if (input.required && !previous.inputs.some((candidate) => candidate.id === input.id)) {
      problems.push(`required input ${input.id} was added`);
    }
  }
  const nextOutputs = new Map(next.outputs.map((output) => [output.id, output]));
  for (const output of previous.outputs) {
    const candidate = nextOutputs.get(output.id);
    if (!candidate) problems.push(`output ${output.id} was removed`);
    else if (candidate.type !== output.type || candidate.required !== output.required) {
      problems.push(`output ${output.id} changed contract`);
    }
  }
  return problems;
}

function unsupported(runtime: LogicFunctionRuntimeDescriptor, resource: string): never {
  throw new LogicServiceError(`Function runtime ${runtime.kind} does not support ${resource} overrides`, 409);
}

function comparePrereleaseIdentifiers(left: string, right: string): number {
  const leftIdentifiers = left.split(".");
  const rightIdentifiers = right.split(".");
  const length = Math.max(leftIdentifiers.length, rightIdentifiers.length);
  for (let index = 0; index < length; index += 1) {
    const leftIdentifier = leftIdentifiers[index];
    const rightIdentifier = rightIdentifiers[index];
    if (leftIdentifier === undefined) return -1;
    if (rightIdentifier === undefined) return 1;
    if (leftIdentifier === rightIdentifier) continue;
    const leftNumeric = /^\d+$/.test(leftIdentifier);
    const rightNumeric = /^\d+$/.test(rightIdentifier);
    if (leftNumeric && rightNumeric) return Number(leftIdentifier) - Number(rightIdentifier);
    if (leftNumeric !== rightNumeric) return leftNumeric ? -1 : 1;
    return leftIdentifier.localeCompare(rightIdentifier);
  }
  return 0;
}

function telemetryCapabilities(
  kind: LogicFunctionRuntimeDescriptor["kind"]
): NonNullable<LogicFunctionRuntimeDescriptor["telemetry"]> {
  const modern = kind === "typescript_v2" || kind === "python";
  return {
    automaticRequestLog: true,
    automaticExecutionSpan: true,
    customLogs: kind !== "aip_logic" && kind !== "ontology_sql",
    customSpans: modern,
    automaticOutboundRequestSpans: modern,
    customMetrics: false
  };
}
