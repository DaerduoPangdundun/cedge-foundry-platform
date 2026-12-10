import { createHash } from "node:crypto";
import type {
  PlatformApplicationDetail,
  PlatformApplicationResponse,
  PlatformOperationalApplicationAwarenessFocus,
  PlatformOperationalApplicationAwarenessRunRequest,
  PlatformOperationalApplicationAwarenessRunResponse,
  PlatformOperationalApplicationSituationScopeRunEnvelope,
  PlatformOperationalApplicationSituationScopePreviewResponse,
  PlatformOperationalApplicationSituationResponse
} from "#shared/applications";
import type { PlatformAgentSituationScopeAuditEvidence } from "#shared/agents";
import {
  PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME,
  type PlatformAgentConversationTurn,
  type PlatformAgentRunRequest
} from "#shared/agents";
import type { ActionTypeDefinition } from "#shared/actions";
import type {
  PlatformActionService,
  PlatformApplicationRegistryService,
  PlatformFoundryConfigService,
  PlatformLogicService,
  PlatformObjectService,
  PlatformOntologyService,
  PlatformToolService
} from "../../../core/runtime/platform_runtime_services.js";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type {
  PlatformAgentProjectResourceFilters,
  PlatformAgentStudioService
} from "../../agents/platform_agent_contract.js";
import type { PlatformAgentRuntimeHooks } from "../../agents/runtime/platform_agent_runtime_types.js";
import type { PlatformProjectContextFilters } from "../../projects/access/project_context_filtering.js";
import { propagatedProjectAccessElevation } from "../../projects/access/platform_project_access_elevation.js";
import type { PlatformProjectAccessOptions } from "../../projects/platform_project_contract.js";
import type { PlatformObjectSetAccessRequest } from "#shared/objects";
import type { PlatformObjectRecord } from "#shared/objects";
import { buildOperationalApplicationSituation } from "./platform_operational_application_situation.js";
import { operationalApplicationProjectObjectAccess } from "./platform_operational_application_access.js";
import { operationalApplicationActionRegistry } from "./platform_operational_application_action_registry.js";
import {
  operationalSituationScopeExecutionEvidence,
  parseOperationalApplicationSituationScope,
  previewOperationalApplicationSituationScope
} from "./platform_operational_application_situation_scope.js";

const MAX_OPERATOR_INPUT_CHARS = 4_000;
const MAX_CONTEXT_SOURCES = 12;
const MAX_CONTEXT_ITEMS_PER_SOURCE = 12;
const MAX_CONTEXT_PROPERTIES_PER_ITEM = 20;
const MAX_SCOPE_CONTEXT_BYTES = 512 * 1_024;
const MAX_AUDIT_MEMBERSHIPS = 100;

export class OperationalApplicationAwarenessError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "OperationalApplicationAwarenessError";
    this.statusCode = statusCode;
  }
}

export interface OperationalApplicationAwarenessOptions {
  applicationId: string;
  applications: PlatformApplicationRegistryService;
  agents: PlatformAgentStudioService;
  filters: PlatformAgentProjectResourceFilters & PlatformProjectAccessOptions & { projectId: string };
  request: PlatformOperationalApplicationAwarenessRunRequest & {
    actor?: string;
    credentialActor?: PlatformAgentRunRequest["credentialActor"];
    organizationId?: string;
    spaceId?: string;
  };
  ontology?: PlatformOntologyService;
  objects?: PlatformObjectService;
  actions?: PlatformActionService;
  foundryConfig?: PlatformFoundryConfigService;
  tools?: PlatformToolService;
  logic?: PlatformLogicService;
  persistence?: PlatformPersistenceService;
  objectSetAccess?: PlatformObjectSetAccessRequest;
  persistenceNamespace?: string;
  runtimeHooks?: PlatformAgentRuntimeHooks;
  situationScopePreview?: typeof previewOperationalApplicationSituationScope;
}

export function parseOperationalApplicationAwarenessRunRequest(
  value: unknown
): PlatformOperationalApplicationAwarenessRunRequest {
  const request = strictAwarenessRecord(value, "request", [
    "focus", "situationScope", "mapContext", "input", "conversationId", "conversationHistory"
  ]);
  const hasFocus = request.focus !== undefined;
  const hasScope = request.situationScope !== undefined;
  if (hasFocus === hasScope) {
    throw new OperationalApplicationAwarenessError("Exactly one of focus or situationScope is required.", 400);
  }
  const input = optionalBoundedAwarenessString(request.input, "input", MAX_OPERATOR_INPUT_CHARS);
  const mapContext = request.mapContext as PlatformOperationalApplicationAwarenessRunRequest["mapContext"];
  if (hasScope) {
    if (request.conversationId !== undefined || (Array.isArray(request.conversationHistory) && request.conversationHistory.length)) {
      throw new OperationalApplicationAwarenessError(
        "Situation-scope awareness runs do not accept conversationId or conversationHistory.",
        400
      );
    }
    return {
      situationScope: awarenessSituationScopeEnvelope(request.situationScope),
      ...(mapContext ? { mapContext } : {}),
      ...(input ? { input } : {})
    };
  }
  const focus = strictAwarenessRecord(request.focus, "focus", ["objectTypeId", "objectId", "objectSetId"]);
  const parsedFocus = awarenessFocus(focus as unknown as PlatformOperationalApplicationAwarenessFocus);
  const conversationId = optionalBoundedAwarenessString(request.conversationId, "conversationId", 1_000);
  if (request.conversationHistory !== undefined && !Array.isArray(request.conversationHistory)) {
    throw new OperationalApplicationAwarenessError("conversationHistory must be an array.", 400);
  }
  return {
    focus: parsedFocus,
    ...(mapContext ? { mapContext } : {}),
    ...(input ? { input } : {}),
    ...(conversationId ? { conversationId } : {}),
    ...(Array.isArray(request.conversationHistory)
      ? { conversationHistory: request.conversationHistory as PlatformAgentConversationTurn[] }
      : {})
  } as PlatformOperationalApplicationAwarenessRunRequest;
}

function awarenessSituationScopeEnvelope(value: unknown): PlatformOperationalApplicationSituationScopeRunEnvelope {
  const envelope = strictAwarenessRecord(value, "situationScope", [
    "scope", "expectedApplicationVersion", "expectedOntologyVersion", "expectedScopeHash", "expectedEvidenceDigest"
  ]);
  const expectedApplicationVersion = envelope.expectedApplicationVersion;
  if (typeof expectedApplicationVersion !== "number" || !Number.isInteger(expectedApplicationVersion) || expectedApplicationVersion < 1) {
    throw new OperationalApplicationAwarenessError("situationScope.expectedApplicationVersion must be a positive integer.", 400);
  }
  const expectedOntologyVersion = requiredBoundedAwarenessString(
    envelope.expectedOntologyVersion,
    "situationScope.expectedOntologyVersion",
    1_000
  );
  const expectedScopeHash = requiredBoundedAwarenessString(
    envelope.expectedScopeHash,
    "situationScope.expectedScopeHash",
    64
  ).toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(expectedScopeHash)) {
    throw new OperationalApplicationAwarenessError("situationScope.expectedScopeHash must be a SHA-256 hex digest.", 400);
  }
  const expectedEvidenceDigest = requiredBoundedAwarenessString(
    envelope.expectedEvidenceDigest,
    "situationScope.expectedEvidenceDigest",
    64
  ).toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(expectedEvidenceDigest)) {
    throw new OperationalApplicationAwarenessError("situationScope.expectedEvidenceDigest must be a SHA-256 hex digest.", 400);
  }
  return {
    scope: parseOperationalApplicationSituationScope(envelope.scope),
    expectedApplicationVersion,
    expectedOntologyVersion,
    expectedScopeHash,
    expectedEvidenceDigest
  };
}

function strictAwarenessRecord(value: unknown, name: string, allowedKeys: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new OperationalApplicationAwarenessError(`${name} must be an object.`, 400);
  }
  const record = value as Record<string, unknown>;
  const unexpected = Object.keys(record).filter((key) => !allowedKeys.includes(key));
  if (unexpected.length) {
    throw new OperationalApplicationAwarenessError(`${name} contains unsupported field '${unexpected[0]}'.`, 400);
  }
  return record;
}

function requiredBoundedAwarenessString(value: unknown, name: string, maxLength: number): string {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maxLength) {
    throw new OperationalApplicationAwarenessError(`${name} must be a non-empty string of at most ${maxLength} characters.`, 400);
  }
  return value.trim();
}

function optionalBoundedAwarenessString(value: unknown, name: string, maxLength: number): string | undefined {
  if (value === undefined) return undefined;
  return requiredBoundedAwarenessString(value, name, maxLength);
}

export async function runOperationalApplicationAwareness(
  options: OperationalApplicationAwarenessOptions
): Promise<PlatformOperationalApplicationAwarenessRunResponse> {
  const scopeEnvelope = "situationScope" in options.request
    ? awarenessSituationScopeEnvelope(options.request.situationScope)
    : undefined;
  if (scopeEnvelope && (options.request.conversationId !== undefined || options.request.conversationHistory?.length)) {
    throw new OperationalApplicationAwarenessError(
      "Situation-scope awareness runs do not accept conversationId or conversationHistory.",
      400
    );
  }
  const focus = !scopeEnvelope && "focus" in options.request
    ? awarenessFocus(options.request.focus)
    : undefined;
  if (!scopeEnvelope && !focus) {
    throw new OperationalApplicationAwarenessError("Exactly one of focus or situationScope is required.", 400);
  }
  const applicationResponse = await awarenessAgentApplicationResponse(
    options.applicationId,
    options.applications,
    options.filters,
    focus
  );
  const application = applicationResponse.app!;
  const projectObjectAccess = operationalApplicationProjectObjectAccess(
    options.objectSetAccess,
    options.filters.projectId
  );
  const situationScope = scopeEnvelope
    ? await (options.situationScopePreview ?? previewOperationalApplicationSituationScope)(
        options.applications,
        application.applicationId,
        options.filters,
        scopeEnvelope.scope,
        {
          ontology: options.ontology,
          objects: options.objects,
          foundryConfig: options.foundryConfig,
          persistence: options.persistence,
          objectSetAccess: projectObjectAccess
        }
      )
    : undefined;
  if (scopeEnvelope && situationScope) {
    assertExecutableSituationScope(scopeEnvelope, situationScope);
    if (application.version !== scopeEnvelope.expectedApplicationVersion) {
      throw new OperationalApplicationAwarenessError(
        "Published application changed while the situation scope was being resolved.",
        409
      );
    }
  }
  const [situation, focusRecord] = focus
    ? await Promise.all([
        buildOperationalApplicationSituation(
          options.applications,
          application.applicationId,
          options.filters,
          {
            currentApplicationResponse: applicationResponse,
            ontology: options.ontology,
            foundryConfig: options.foundryConfig,
            persistence: options.persistence,
            objects: options.objects,
            objectSetAccess: projectObjectAccess,
            limitPerSource: 25,
            focus
          }
        ),
        governedAwarenessFocusRecord(options.objects, focus, projectObjectAccess)
      ])
    : [undefined, undefined];
  const applicableActions = focus
    ? await operationalAwarenessActions({
        actions: options.actions,
        foundryConfig: options.foundryConfig,
        persistence: options.persistence,
        filters: options.filters,
        access: projectObjectAccess,
        application,
        focus
      })
    : [];
  const agentBinding = application.projectBinding;
  if (
    !agentBinding
    || agentBinding.resourceType !== "runtime-agent"
    || agentBinding.projectId !== options.filters.projectId
  ) {
    throw new OperationalApplicationAwarenessError(
      "The selected Gotham agent does not have a valid runtime-agent project binding.",
      409
    );
  }
  const configuredAgent = await options.agents.get(application.producerAppId, {
    projectId: agentBinding.projectId,
    resourceId: agentBinding.resourceId,
    resourceType: "runtime-agent",
    ...(options.filters.organizationId
      ? { organizationId: options.filters.organizationId }
      : {}),
    ...(options.filters.spaceId ? { spaceId: options.filters.spaceId } : {}),
    ...(options.filters.actor ? { actor: options.filters.actor } : {}),
    ...(options.filters.actorGroups?.length
      ? { actorGroups: options.filters.actorGroups }
      : {}),
    ...propagatedProjectAccessElevation(options.filters)
  });
  if (!configuredAgent || configuredAgent.status !== "published") {
    throw new OperationalApplicationAwarenessError(
      "Gotham awareness requires the published Agent Studio configuration.",
      409
    );
  }
  if (scopeEnvelope && configuredAgent.version !== application.version) {
    throw new OperationalApplicationAwarenessError(
      "Published Agent configuration does not match the locked application version.",
      409
    );
  }
  const input = awarenessInput(
    options.request.input,
    configuredAgent.publishSettings?.conversation?.suggestedPrompts
  );
  const configuredToolNames = [...new Set([
    ...(configuredAgent.toolNames ?? []),
    ...(configuredAgent.toolBindings ?? []).map((binding) => binding.toolName)
  ].map((name) => name.trim()).filter(Boolean))].sort();
  const scopeRuntimeContext = situationScope
    ? operationalSituationScopeContext(application, situationScope)
    : undefined;
  const scopeAudit = situationScope && scopeRuntimeContext
    ? situationScopeAuditEvidence(
        situationScope,
        options.filters.projectId,
        options.request,
        configuredToolNames.length,
        scopeRuntimeContext
      )
    : undefined;
  const runtimeHooks = scopeAudit
    ? {
        ...options.runtimeHooks,
        auditEvidence: {
          ...options.runtimeHooks?.auditEvidence,
          situationScope: scopeAudit
        }
      }
    : options.runtimeHooks;
  const run = await options.agents.run(
    application.producerAppId,
    {
      projectId: agentBinding.projectId,
      resourceId: agentBinding.resourceId,
      resourceType: "runtime-agent",
      projectBinding: {
        projectId: agentBinding.projectId,
        resourceId: agentBinding.resourceId,
        resourceType: "runtime-agent"
      },
      input,
      ...(!scopeEnvelope && options.request.conversationId
        ? { conversationId: options.request.conversationId.trim() }
        : {}),
      ...(!scopeEnvelope && options.request.conversationHistory?.length
        ? { conversationHistory: options.request.conversationHistory.slice(-8) }
        : {}),
      ...(options.request.actor ? { actor: options.request.actor } : {}),
      ...(options.request.credentialActor
        ? { credentialActor: options.request.credentialActor }
        : {}),
      ...(options.request.organizationId
        ? { organizationId: options.request.organizationId }
        : {}),
      ...(options.request.spaceId ? { spaceId: options.request.spaceId } : {}),
      ...(scopeEnvelope
        ? {
            ignorePublishedKnowledgeSources: true,
            ignorePublishedVariables: true,
            runtimeRetrievalMode: "replace" as const,
            runtimeRetrievalContexts: [],
            disabledRuntimeToolNames: configuredToolNames,
            runtimeSessionContext: scopeRuntimeContext!.serialized
          }
        : {
            runtimeSessionContext: operationalAwarenessContext({
              application,
              situation: situation!,
              focus: focus!,
              focusRecord: focusRecord!,
              mapContext: options.request.mapContext,
              actions: applicableActions
            })
          })
    },
    {
      objects: options.objects,
      actions: options.actions,
      tools: options.tools,
      logic: options.logic,
      ...(options.objectSetAccess?.principal
        ? { principal: options.objectSetAccess.principal }
        : {}),
      ...(options.objectSetAccess ? { objectAccess: options.objectSetAccess } : {}),
      projectAccess: options.filters
    },
    runtimeHooks
      ? { runtime: runtimeHooks }
      : undefined
  );
  const base = {
    ok: true as const,
    kind: "platform_operational_application_awareness_run" as const,
    generatedAt: new Date().toISOString(),
    applicationId: application.applicationId,
    applicationVersion: application.version,
    agentId: application.producerAppId,
    run
  };
  return situationScope
    ? { ...base, situationScope, applicableActionTypeIds: [] }
    : {
        ...base,
        focus: focus!,
        situation: situation!,
        applicableActionTypeIds: applicableActions.map((action) => action.id)
      };
}

async function awarenessAgentApplicationResponse(
  applicationId: string,
  applications: PlatformApplicationRegistryService,
  filters: PlatformAgentProjectResourceFilters & { projectId: string },
  focus?: PlatformOperationalApplicationAwarenessFocus
): Promise<PlatformApplicationResponse> {
  const response = await applications.get(applicationId, filters);
  const application = response.app;
  if (!application) {
    throw new OperationalApplicationAwarenessError(
      `Operational application '${applicationId}' was not found in the current project.`,
      404
    );
  }
  if (application.producer !== "agent" || application.status !== "published") {
    throw new OperationalApplicationAwarenessError(
      "Gotham awareness requires a published Agent Studio application.",
      409
    );
  }
  if (!application.references.tools.includes(PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME)) {
    throw new OperationalApplicationAwarenessError(
      `Gotham awareness requires the '${PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME}' platform-awareness tool.`,
      409
    );
  }
  const declaredObjectTypes = application.references.ontologyObjectTypes;
  if (focus &&
    declaredObjectTypes.length
    && !declaredObjectTypes.includes(focus.objectTypeId)
  ) {
    throw new OperationalApplicationAwarenessError(
      `The selected Gotham agent is not published for object type '${focus.objectTypeId}'.`,
      409
    );
  }
  return response;
}

function awarenessFocus(
  value: PlatformOperationalApplicationAwarenessRunRequest["focus"]
): PlatformOperationalApplicationAwarenessFocus {
  const objectTypeId = value?.objectTypeId?.trim();
  const objectId = value?.objectId?.trim();
  const objectSetId = value?.objectSetId?.trim();
  if (!objectTypeId || !objectId) {
    throw new OperationalApplicationAwarenessError(
      "Gotham awareness requires the selected object's type and id.",
      400
    );
  }
  if ([objectTypeId, objectId, objectSetId].some((item) => (item?.length ?? 0) > 1_000)) {
    throw new OperationalApplicationAwarenessError(
      "Gotham awareness focus values must not exceed 1000 characters.",
      400
    );
  }
  return {
    objectTypeId,
    objectId,
    ...(objectSetId ? { objectSetId } : {})
  };
}

function awarenessInput(
  value: string | undefined,
  configuredPrompts: string[] | undefined
): string {
  const input = value?.trim() || configuredPrompts?.find((prompt) => Boolean(prompt.trim()))?.trim();
  if (!input) {
    throw new OperationalApplicationAwarenessError(
      "Gotham awareness requires operator input or a suggested prompt configured in Agent Studio.",
      409
    );
  }
  if (input.length > MAX_OPERATOR_INPUT_CHARS) {
    throw new OperationalApplicationAwarenessError(
      `Gotham awareness input must not exceed ${MAX_OPERATOR_INPUT_CHARS} characters.`,
      400
    );
  }
  return input;
}

function assertExecutableSituationScope(
  expected: PlatformOperationalApplicationSituationScopeRunEnvelope,
  preview: PlatformOperationalApplicationSituationScopePreviewResponse
): void {
  const coverage = preview.resolvedScope.coverage;
  if (
    preview.applicationVersion !== expected.expectedApplicationVersion
    || preview.ontologyVersion !== expected.expectedOntologyVersion
    || preview.resolvedScope.scopeHash !== expected.expectedScopeHash
    || preview.resolvedScope.executionEvidenceDigest !== expected.expectedEvidenceDigest
    || coverage.state !== "ready"
    || coverage.rejectedAnchors !== 0
  ) {
    throw new OperationalApplicationAwarenessError(
      "Situation scope is stale or incomplete; preview it again before starting awareness.",
      409
    );
  }
}

function operationalSituationScopeContext(
  application: PlatformApplicationDetail,
  preview: PlatformOperationalApplicationSituationScopePreviewResponse
): {
  serialized: string;
  evidenceDigest: string;
  projection: PlatformAgentSituationScopeAuditEvidence["projection"];
} {
  const execution = operationalSituationScopeExecutionEvidence(preview, application.projectId);
  if (execution.evidenceDigest !== preview.resolvedScope.executionEvidenceDigest) {
    throw new OperationalApplicationAwarenessError(
      "Situation scope execution evidence changed after preview resolution.",
      409
    );
  }
  const context = {
    schemaVersion: "platform.gotham-situation-scope-context/v1",
    contract: {
      mode: "resolved_situation_scope_assessment",
      serverResolvedEvidenceOnly: true,
      observedFactsMustComeFromResolvedScope: true,
      toolsDisabled: true,
      knowledgeSourcesIgnored: true,
      retrievalContextsReplacedEmpty: true,
      publishedVariablesIgnored: true,
      governedActionsAvailable: false,
      neverClaimUnexecutedActions: true
    },
    application: {
      applicationId: application.applicationId,
      version: preview.applicationVersion,
      ontologyVersion: preview.ontologyVersion,
      projectId: application.projectId
    },
    evidenceDigest: execution.evidenceDigest,
    resolvedScope: execution.evidence,
    applicableActions: []
  };
  const serialized = JSON.stringify(context);
  const serializedBytes = Buffer.byteLength(serialized, "utf8");
  if (serializedBytes > MAX_SCOPE_CONTEXT_BYTES) {
    throw new OperationalApplicationAwarenessError(
      `Resolved situation scope context exceeds the ${MAX_SCOPE_CONTEXT_BYTES}-byte execution limit.`,
      409
    );
  }
  return {
    serialized,
    evidenceDigest: execution.evidenceDigest,
    projection: { ...execution.projection, serializedBytes }
  };
}

function situationScopeAuditEvidence(
  preview: PlatformOperationalApplicationSituationScopePreviewResponse,
  projectId: string,
  request: OperationalApplicationAwarenessOptions["request"],
  configuredToolCount: number,
  runtimeContext: ReturnType<typeof operationalSituationScopeContext>
): PlatformAgentSituationScopeAuditEvidence {
  const canonicalMemberships = preview.resolvedScope.membershipVersions
    .filter((membership): membership is typeof membership & { membershipVersion: string } => (
      membership.status === "available" && Boolean(membership.membershipVersion)
    ))
    .map((membership) => ({
      objectSetId: membership.objectSetId,
      ...(membership.bindingId ? { bindingId: membership.bindingId } : {}),
      membershipVersion: membership.membershipVersion
    }))
    .sort((left, right) => (
      left.objectSetId.localeCompare(right.objectSetId)
      || (left.bindingId ?? "").localeCompare(right.bindingId ?? "")
      || left.membershipVersion.localeCompare(right.membershipVersion)
    ));
  const membershipDigest = createHash("sha256")
    .update(canonicalJson(canonicalMemberships))
    .digest("hex");
  const memberships = canonicalMemberships.slice(0, MAX_AUDIT_MEMBERSHIPS);
  const coverage = preview.resolvedScope.coverage;
  return {
    schemaVersion: "platform.agent-situation-scope-audit/v1",
    kind: "situation_scope",
    scopeHash: preview.resolvedScope.scopeHash,
    applicationId: preview.applicationId,
    applicationVersion: preview.applicationVersion!,
    ontologyVersion: preview.ontologyVersion,
    projectId,
    actor: requiredBoundedAwarenessString(request.actor, "actor", 1_000),
    ...(request.organizationId ? { organizationId: request.organizationId } : {}),
    ...(request.spaceId ? { spaceId: request.spaceId } : {}),
    membershipDigest,
    membershipCount: canonicalMemberships.length,
    membershipsTruncated: canonicalMemberships.length > memberships.length,
    memberships,
    evidenceDigest: runtimeContext.evidenceDigest,
    projection: runtimeContext.projection,
    coverage: {
      requestedAnchors: coverage.requestedAnchors,
      acceptedAnchors: coverage.acceptedAnchors,
      rejectedAnchors: coverage.rejectedAnchors,
      objects: coverage.objects,
      edges: coverage.edges
    },
    tools: {
      mode: "all_disabled",
      configured: configuredToolCount,
      disabled: configuredToolCount
    },
    knowledgeSources: { mode: "ignored" },
    retrievalContexts: { mode: "replaced_empty" },
    variables: { mode: "ignored" }
  };
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

async function operationalAwarenessActions(options: {
  actions: PlatformActionService | undefined;
  foundryConfig: PlatformFoundryConfigService | undefined;
  persistence: PlatformPersistenceService | undefined;
  filters: PlatformProjectContextFilters & { projectId: string };
  access: PlatformObjectSetAccessRequest | undefined;
  application: PlatformApplicationDetail;
  focus: PlatformOperationalApplicationAwarenessFocus;
}): Promise<ActionTypeDefinition[]> {
  if (!options.actions) return [];
  const declaredActionIds = new Set(options.application.references.actionTypes);
  const registry = await operationalApplicationActionRegistry({
    actions: options.actions,
    projectId: options.filters.projectId,
    foundryConfig: options.foundryConfig,
    persistence: options.persistence,
    objectSetAccess: options.access
  });
  return registry.actionTypes
    .filter((action) => (
      action.executionMode === "proposal_only"
      && action.ontology.primaryObjectType === options.focus.objectTypeId
      && (!declaredActionIds.size || declaredActionIds.has(action.id))
    ))
    .sort((left, right) => left.title.localeCompare(right.title) || left.id.localeCompare(right.id));
}

function operationalAwarenessContext(options: {
  application: PlatformApplicationDetail;
  situation: PlatformOperationalApplicationSituationResponse;
  focus: PlatformOperationalApplicationAwarenessFocus;
  focusRecord: PlatformObjectRecord;
  mapContext: PlatformOperationalApplicationAwarenessRunRequest["mapContext"];
  actions: ActionTypeDefinition[];
}): string {
  const context = {
    schemaVersion: "platform.gotham-awareness-context/v1",
    contract: {
      mode: "operational_situation_assessment",
      notGeneralQuestionAnswering: true,
      observedFactsMustComeFromContextOrTools: true,
      separateObservationFromInference: true,
      writesRequireGovernedActionProposal: true,
      neverClaimUnexecutedActions: true,
      applicableActionsAreTheOnlyGovernedActionAllowlist: true,
      investigationSuggestionsAreNotGovernedActions: true
    },
    application: {
      applicationId: options.application.applicationId,
      version: options.application.version,
      title: options.application.title,
      projectId: options.application.projectId
    },
    focus: {
      ...options.focus,
      record: compactObjectRecord(options.focusRecord)
    },
    map: options.mapContext,
    situation: compactSituation(options.situation),
    applicableActions: options.actions.map((action) => ({
      id: action.id,
      title: action.title,
      description: action.description,
      riskLevel: action.riskLevel,
      approvalRequired: action.approvalRequired,
      executionMode: action.executionMode,
      parameters: (action.parameters ?? [])
        .filter((parameter) => !parameter.secret && parameter.visibility !== "hidden")
        .map((parameter) => ({
          id: parameter.id,
          label: parameter.label,
          type: parameter.type,
          required: parameter.required,
          description: parameter.description,
          enumValues: parameter.enumValues
        }))
    }))
  };
  return JSON.stringify(context);
}

async function governedAwarenessFocusRecord(
  objects: PlatformObjectService | undefined,
  focus: PlatformOperationalApplicationAwarenessFocus,
  access: PlatformObjectSetAccessRequest | undefined
): Promise<PlatformObjectRecord> {
  if (!objects) {
    throw new OperationalApplicationAwarenessError(
      "Gotham awareness requires the governed Object runtime.",
      503
    );
  }
  const record = await objects.get(
    focus.objectTypeId,
    focus.objectId,
    access,
    { scope: "project" }
  );
  if (!record) {
    throw new OperationalApplicationAwarenessError(
      "The selected Map object is not readable in the current governed project scope.",
      404
    );
  }
  return record;
}

function compactSituation(
  situation: PlatformOperationalApplicationSituationResponse
): Record<string, unknown> {
  return {
    generatedAt: situation.generatedAt,
    applicationVersion: situation.applicationVersion,
    scope: situation.scope,
    projection: situation.projection,
    state: situation.state,
    summary: situation.summary,
    diagnostics: situation.diagnostics,
    sources: situation.sources.slice(0, MAX_CONTEXT_SOURCES).map((source) => ({
      objectSetId: source.objectSetId,
      bindingId: source.bindingId,
      label: source.label,
      operationalRole: source.operationalRole,
      objectTypeId: source.objectTypeId,
      status: source.status,
      total: source.total,
      returned: source.returned,
      diagnostic: source.diagnostic,
      items: source.items.slice(0, MAX_CONTEXT_ITEMS_PER_SOURCE).map((item) => ({
        title: item.title,
        ...compactObjectRecord(item.record)
      }))
    }))
  };
}

function compactObjectRecord(
  record: PlatformObjectRecord
): Record<string, unknown> {
  return {
    objectTypeId: record.objectTypeId,
    objectId: record.objectId,
    displayName: record.displayName,
    updatedAt: record.updatedAt,
    properties: compactProperties(record.properties)
  };
}

function compactProperties(
  properties: Record<string, unknown>
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(properties)
      .filter(([, value]) => (
        value === null
        || typeof value === "string"
        || typeof value === "number"
        || typeof value === "boolean"
      ))
      .slice(0, MAX_CONTEXT_PROPERTIES_PER_ITEM)
  );
}
