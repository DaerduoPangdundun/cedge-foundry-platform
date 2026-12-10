import { randomUUID } from "node:crypto";
import type {
  LogicDraftRecord,
  LogicDraftUpsertRequest,
  LogicEvalSuiteDefinition,
  LogicFunctionDefinition,
  LogicFunctionMonitorRecord,
  LogicFunctionPreviewRequest,
  LogicFunctionRuntimeConfiguration,
  LogicPublication,
  LogicPublicationSurface
} from "#shared/logic";
import { isLogicPublicationSurface } from "#shared/logic";
import {
  logicProjectBindingFromDraft,
  normalizeLogicProjectBinding,
  withLogicProjectBinding
} from "../access/platform_logic_project_binding_model.js";
import { defaultLogicText, type LogicLocalizedText } from "../models/platform_logic_text_model.js";
import {
  logicDefinitionProblems,
  logicInputFromDrafts
} from "../models/platform_logic_validation_model.js";
import { isRecord, LogicServiceError } from "../models/platform_logic_errors.js";
import {
  assertImmutableFunctionArtifact,
  assertFunctionRuntimeDescriptor,
  assertPublishedFunctionVersion,
  compareFunctionVersions,
  functionRuntime,
  functionSignatureCompatibilityProblems
} from "./platform_logic_function_management.js";
import { normalizeFunctionBranchContext } from "./platform_logic_function_branching.js";

export function groupDueMonitorsByFunction(
  monitors: readonly LogicFunctionMonitorRecord[]
): Map<string, LogicFunctionMonitorRecord[]> {
  const grouped = new Map<string, LogicFunctionMonitorRecord[]>();
  for (const monitor of monitors) {
    const existing = grouped.get(monitor.functionId);
    if (existing) existing.push(monitor);
    else grouped.set(monitor.functionId, [monitor]);
  }
  return grouped;
}

export function assertLogicPublicationSurfaces(surfaces: LogicPublicationSurface[]): void {
  if (!Array.isArray(surfaces)) {
    throw new LogicServiceError("logic function publication surfaces must be an array", 400);
  }
  if (!surfaces.length) {
    throw new LogicServiceError("logic function publication surfaces cannot be empty", 400);
  }
  for (const surface of surfaces) {
    if (typeof surface !== "string" || !isLogicPublicationSurface(surface)) {
      throw new LogicServiceError(`unsupported logic function publication surface: ${String(surface)}`, 400);
    }
  }
}

export function assertOntologyQueryDefinition(definition: LogicFunctionDefinition): void {
  if (!definition.apiName || !definition.publication?.surfaces.includes("api")) return;
  if (!/^[a-z][A-Za-z0-9]{0,98}$/.test(definition.apiName)) {
    throw new LogicServiceError(
      "Ontology query apiName must be lowerCamelCase and under 100 characters",
      400
    );
  }
  if (
    definition.source?.kind === "code_repository"
    && !(definition.source.ontologyImports ?? []).some((ontologySpaceId) => ontologySpaceId.trim())
  ) {
    throw new LogicServiceError(
      "Repository containing API-named queries must import at least one Ontology",
      409
    );
  }
  const hasWriteSurface = definition.actionBindings.length > 0
    || definition.toolBindings.some((binding) => binding.permission === "write")
    || definition.blocks.some((block) => block.kind === "apply_action");
  if (
    hasWriteSurface
    || !definition.execution.allowedModes.includes("read_only")
    || definition.execution.reviewPolicy !== "none"
  ) {
    throw new LogicServiceError(
      "API Gateway queries must be read-only and cannot contain Actions or write tools",
      409
    );
  }
  if (definition.streaming) {
    if (
      definition.runtime?.kind !== "typescript_v2"
      && definition.runtime?.kind !== "python"
    ) {
      throw new LogicServiceError(
        "Streaming queries are supported only for TypeScript v2 and Python Functions",
        409
      );
    }
    if (definition.outputs.length !== 1) {
      throw new LogicServiceError("Streaming queries must declare exactly one chunk output", 409);
    }
  }
  if (definition.platformSdk) {
    if (definition.runtime?.kind !== "typescript_v2" && definition.runtime?.kind !== "python") {
      throw new LogicServiceError(
        "first-class Platform SDK authentication is supported only for TypeScript v2 and Python Functions",
        409
      );
    }
    if (definition.runtime.deployment !== "deployed") {
      throw new LogicServiceError(
        "first-class Platform SDK authentication currently requires a deployed Function repository",
        409
      );
    }
  }
}

export function assertUniqueOntologyQueryApiName(
  definition: LogicFunctionDefinition,
  functions: Iterable<LogicFunctionDefinition>,
  excludedFunctionId?: string
): void {
  if (!definition.apiName || !definition.publication?.surfaces.includes("api")) return;
  const definitionScopes = ontologyQueryScopes(definition);
  const duplicate = Array.from(functions).find((candidate) =>
    candidate.id !== excludedFunctionId
    && candidate.apiName === definition.apiName
    && candidate.publication?.surfaces.includes("api") === true
    && ontologyQueryScopes(candidate).some((scope) => definitionScopes.includes(scope))
  );
  if (duplicate) {
    throw new LogicServiceError(
      `Ontology query apiName '${definition.apiName}' is already published in an imported Ontology scope`,
      409
    );
  }
}

function ontologyQueryScopes(definition: LogicFunctionDefinition): string[] {
  return uniqueStrings([
    definition.publication?.ontologySpaceId ?? "",
    ...(definition.source?.ontologyImports ?? [])
  ]);
}

export function withPublicationSurfaces(
  definition: LogicFunctionDefinition,
  surfaces: LogicPublicationSurface[]
): LogicFunctionDefinition {
  return {
    ...definition,
    publication: publicationForDefinition(definition, surfaces),
    updatedAt: nowIso()
  };
}

export function withRuntimeConfiguration(
  definition: LogicFunctionDefinition,
  runtimeConfiguration: LogicFunctionRuntimeConfiguration
): LogicFunctionDefinition {
  return {
    ...definition,
    runtimeConfiguration,
    updatedAt: nowIso()
  };
}

export function normalizedRuntimeConfiguration(
  configuration: LogicFunctionRuntimeConfiguration,
  definition: LogicFunctionDefinition,
  actor: string
): LogicFunctionRuntimeConfiguration {
  const timeoutMs = optionalPositiveInteger(configuration.timeoutMs, "timeoutMs", 1_000, 86_400_000);
  const memoryMb = optionalPositiveInteger(configuration.memoryMb, "memoryMb", 512, 5_120);
  const concurrency = optionalPositiveInteger(configuration.concurrency, "concurrency", 1, 1_000);
  const retryCount = optionalPositiveInteger(configuration.retryCount, "retryCount", 0, 10);
  const snapshotMode = configuration.snapshotMode;
  const hasOverride = timeoutMs !== undefined
    || memoryMb !== undefined
    || concurrency !== undefined
    || retryCount !== undefined
    || snapshotMode !== undefined;
  const source = configuration.source === "inherited" ? "inherited" : "version_override";
  if (!hasOverride && source !== "inherited") {
    throw new LogicServiceError("logic function runtime configuration requires at least one override", 400);
  }
  return {
    ...(timeoutMs !== undefined ? { timeoutMs } : {}),
    ...(memoryMb !== undefined ? { memoryMb } : {}),
    ...(concurrency !== undefined ? { concurrency } : {}),
    ...(retryCount !== undefined ? { retryCount } : {}),
    ...(snapshotMode !== undefined ? { snapshotMode } : {}),
    source,
    ...(source === "inherited"
      ? { inheritedFromVersion: configuration.inheritedFromVersion ?? definition.runtimeConfiguration?.inheritedFromVersion ?? definition.version }
      : {}),
    updatedAt: nowIso(),
    updatedBy: actor
  };
}

export function publishedFunctionIdForDraft(
  draft: Pick<LogicDraftRecord, "draftId"> & Partial<Pick<LogicDraftRecord, "branch" | "definition" | "publishedFunctionId">>
): string {
  if (isPublishedFunctionRid(draft.publishedFunctionId)) return draft.publishedFunctionId!.trim();
  if (
    draft.branch
    && draft.definition?.familyId
    && isPublishedFunctionRid(draft.definition.familyId)
  ) {
    return draft.definition.familyId;
  }
  throw new LogicServiceError(
    `published Function requires a canonical RID: ${draft.draftId}`,
    409
  );
}

export function logicDraftPublishesFunction(
  draft: Pick<LogicDraftRecord, "status" | "validationProblems" | "archivedAt">
): boolean {
  return !draft.archivedAt
    && draft.status === "publish_ready"
    && !draft.validationProblems.some((problem) => problem.severity === "error");
}

export function isPublishedFunctionRid(value: string | null | undefined): boolean {
  return /^ri\.cedgeco\.main\.logic-function\.[a-zA-Z0-9_.-]+$/.test(value?.trim() ?? "");
}

export function newPublishedFunctionRid(): string {
  return `ri.cedgeco.main.logic-function.${randomUUID()}`;
}

export function publishedFunctionDefinitionFromDraft(
  draft: LogicDraftRecord
): LogicFunctionDefinition {
  const functionId = publishedFunctionIdForDraft(draft);
  const evalSuiteId = publishedEvalSuiteIdForFunction(functionId);
  const projectBinding = logicProjectBindingFromDraft(draft);
  return withFunctionManagementMetadata({
    ...draft.definition,
    id: functionId,
    visibility: draft.definition.visibility ?? "visible",
    source: draft.definition.source ?? {
      kind: "aip_logic",
      language: "aip_logic",
      ...(projectBinding ? {
        projectId: projectBinding.projectId,
        resourceId: projectBinding.resourceId
      } : {})
    },
    status: draft.branch
      ? "preview"
      : draft.definition.status === "stable" ? "stable" : "beta",
    evalSuiteIds: uniqueStrings([evalSuiteId, ...draft.definition.evalSuiteIds]),
    tags: uniqueStrings([...draft.definition.tags, "published-draft", "source-neutral"]),
    resourceScope: projectBinding ? "project" : "tenant",
    ...(projectBinding ? { projectBinding } : {}),
    updatedAt: draft.updatedAt
  });
}

export function withFunctionManagementMetadata(
  definition: LogicFunctionDefinition,
  trustedDefaultScope?: "system" | "tenant"
): LogicFunctionDefinition {
  return {
    ...definition,
    familyId: definition.familyId ?? definition.id,
    rid: definition.rid ?? definition.projectBinding?.resourceId ?? definition.id,
    resourceScope: definition.resourceScope
      ?? (definition.projectBinding ? "project" : trustedDefaultScope),
    visibility: definition.visibility ?? "visible",
    runtime: functionRuntime(definition)
  };
}

export function publishedEvalSuiteFromDraft(
  draft: LogicDraftRecord,
  definition: LogicFunctionDefinition
): LogicEvalSuiteDefinition {
  const suiteId = publishedEvalSuiteIdForFunction(definition.id);
  const metrics = uniqueStrings([
    "completes_read_only",
    "does_not_require_source_connector",
    ...(definition.toolBindings.length ? ["all_bound_tools_completed"] : [])
  ]);
  return {
    id: suiteId,
    functionId: definition.id,
    title: `${defaultLogicText(definition.title, definition.id)} smoke eval`,
    status: "active",
    cases: 1,
    metrics,
    caseDefinitions: [{
      id: `${suiteId}.case-1`,
      title: "Published draft smoke case",
      input: logicInputFromDrafts(definition, draft.inputDrafts),
      expectedStatus: "completed",
      requiredOutputKeys: definition.outputs.map((output) => output.id),
      expectedAudit: {
        llmBlocks: definition.blocks.filter((block) => block.kind === "use_llm").length,
        toolCalls: definition.blocks.filter((block) => block.kind === "execute_function" && block.toolName).length
      }
    }]
  };
}

export function previewDefinition(
  request: LogicFunctionPreviewRequest,
  functionsById: Map<string, LogicFunctionDefinition>
): LogicFunctionDefinition {
  if (request.function) {
    validatePreviewDefinition(request.function);
    return request.function;
  }
  if (request.functionId) {
    const definition = functionsById.get(request.functionId);
    if (!definition) {
      throw new LogicServiceError(`logic function not installed: ${request.functionId}`, 404);
    }
    return definition;
  }
  throw new LogicServiceError("logic preview requires functionId or function", 400);
}

export function buildLogicDraftRecord(
  request: LogicDraftUpsertRequest,
  existing: LogicDraftRecord | null,
  actor: string
): LogicDraftRecord {
  validatePreviewDefinition(request.definition);
  const now = new Date(Math.max(Date.now(), existing ? Date.parse(existing.updatedAt) + 1 : 0)).toISOString();
  const projectBinding = normalizeLogicProjectBinding(request, existing);
  const definition = withLogicProjectBinding(request.definition, projectBinding);
  const previousServerProblemIds = new Set(
    existing ? logicDefinitionProblems(existing.definition).map((problem) => problem.id) : []
  );
  const reportedProblems = (request.validationProblems ?? existing?.validationProblems ?? [])
    .filter((problem) => !previousServerProblemIds.has(problem.id));
  const validationProblemsById = new Map(reportedProblems.map((problem) => [problem.id, problem]));
  for (const problem of logicDefinitionProblems(definition)) {
    validationProblemsById.set(problem.id, problem);
  }
  const validationProblems = [...validationProblemsById.values()];
  const hasValidationErrors = validationProblems.some((problem) => problem.severity === "error");
  const requestedStatus = request.status ?? (hasValidationErrors ? "draft" : "validated");
  const status = hasValidationErrors ? "draft" : requestedStatus;
  const draftId = request.draftId ?? existing?.draftId ?? `logic-draft-${randomUUID()}`;
  const branch = normalizeFunctionBranchContext(request.branch ?? existing?.branch, definition);
  if (branch && !isPublishedFunctionRid(definition.familyId)) {
    throw new LogicServiceError(
      "branched Function draft must retain the published main Function familyId",
      409
    );
  }
  const publishReady = status === "publish_ready";
  const priorPublishedFunctionId = existing?.publishedFunctionId
    ? requiredPublishedFunctionRid(existing.publishedFunctionId, existing.draftId)
    : undefined;
  if (publishReady) {
    if (definition.runtime?.deployment !== "in_process" && definition.source?.kind === "code_repository") {
      assertImmutableFunctionArtifact(definition);
    }
    assertPublishedFunctionVersion(definition.version);
    assertOntologyQueryDefinition(definition);
    if (existing?.status === "publish_ready") {
      assertNextPublishedFunctionVersion(existing.definition, definition);
    }
  }
  return {
    draftId,
    ...(projectBinding ? {
      projectId: projectBinding.projectId,
      resourceId: projectBinding.resourceId
    } : {}),
    ...(branch ? { branch } : {}),
    status,
    title: request.title ?? existing?.title ?? definition.title,
    definition,
    config: request.config ?? existing?.config,
    inputDrafts: request.inputDrafts ?? existing?.inputDrafts,
    validationProblems,
    createdBy: existing?.createdBy ?? actor,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    lastPreviewRunId: request.lastPreviewRunId ?? existing?.lastPreviewRunId,
    ...(publishReady ? {
      publishedFunctionId: branch
        ? definition.familyId!
        : priorPublishedFunctionId ?? newPublishedFunctionRid(),
      publishedAt: existing?.definition.version === definition.version
        ? existing.publishedAt ?? now
        : now,
      publishedBy: actor
    } : priorPublishedFunctionId ? {
      publishedFunctionId: priorPublishedFunctionId,
      ...(existing?.publishedAt ? { publishedAt: existing.publishedAt } : {}),
      ...(existing?.publishedBy ? { publishedBy: existing.publishedBy } : {})
    } : {})
  };
}

function requiredPublishedFunctionRid(value: string, draftId: string): string {
  if (isPublishedFunctionRid(value)) return value.trim();
  throw new LogicServiceError(
    `published Function requires a canonical RID: ${draftId}`,
    409
  );
}

function publicationForDefinition(
  definition: LogicFunctionDefinition,
  surfaces: LogicPublicationSurface[]
): LogicPublication {
  const ontologySpaceId = definition.publication?.ontologySpaceId?.trim()
    || definition.projectBinding?.projectId?.trim();
  if (!ontologySpaceId) {
    throw new LogicServiceError(
      "logic function publication requires an ontology space or project binding",
      400
    );
  }
  return {
    ontologySpaceId,
    objectTypeIds: definition.publication?.objectTypeIds ?? definition.ontologyBinding.objectTypeIds,
    surfaces: uniqueStrings(surfaces) as LogicPublicationSurface[]
  };
}

function validatePreviewDefinition(definition: unknown): asserts definition is LogicFunctionDefinition {
  if (!isRecord(definition)) {
    throw new LogicServiceError("logic preview function definition must be an object", 400);
  }
  if (!definition.id || !defaultLogicText(definition.title as LogicLocalizedText) || !isRecord(definition.execution)) {
    throw new LogicServiceError("logic preview function is missing id, title, or execution policy", 400);
  }
  if (!Array.isArray(definition.inputs) || !Array.isArray(definition.outputs) || !Array.isArray(definition.blocks)) {
    throw new LogicServiceError("logic preview function must include inputs, outputs, and blocks arrays", 400);
  }
  const execution = definition.execution as { allowedModes?: unknown };
  if (!Array.isArray(execution.allowedModes) || !execution.allowedModes.length) {
    throw new LogicServiceError("logic preview function must declare at least one allowed execution mode", 400);
  }
  assertFunctionRuntimeDescriptor(definition as unknown as LogicFunctionDefinition);
}

function assertNextPublishedFunctionVersion(
  previous: LogicFunctionDefinition,
  next: LogicFunctionDefinition
): void {
  if (compareFunctionVersions(next.version, previous.version) <= 0) {
    throw new LogicServiceError(
      `published Function versions are immutable; next version must be greater than ${previous.version}`,
      409
    );
  }
  const previousVersion = parsePublishedVersion(previous.version);
  const nextVersion = parsePublishedVersion(next.version);
  const breakingChanges = functionSignatureCompatibilityProblems(previous, next);
  if (previousVersion.major === nextVersion.major && breakingChanges.length) {
    throw new LogicServiceError(
      `Function ${previous.familyId ?? previous.id} requires a major version for breaking changes: ${breakingChanges.join("; ")}`,
      409
    );
  }
}

function parsePublishedVersion(version: string): { major: number } {
  assertPublishedFunctionVersion(version);
  return { major: Number(version.split(".", 1)[0]) };
}

export function publishedEvalSuiteIdForFunction(functionId: string): string {
  return `${functionId}.eval.basic`;
}

function optionalPositiveInteger(
  value: number | undefined,
  field: string,
  min: number,
  max: number
): number | undefined {
  if (value === undefined) return undefined;
  if (!Number.isFinite(value) || value < min || value > max || !Number.isInteger(value)) {
    throw new LogicServiceError(
      `logic function runtime configuration ${field} must be an integer between ${min} and ${max}`,
      400
    );
  }
  return value;
}

export function uniqueStrings(values: string[]): string[] {
  return Array.from(new Set(values.filter(Boolean)));
}

function nowIso(): string {
  return new Date().toISOString();
}
