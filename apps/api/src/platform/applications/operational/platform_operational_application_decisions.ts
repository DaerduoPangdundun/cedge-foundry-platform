import type {
  PlatformApplicationAssetReference,
  PlatformApplicationDetail,
  PlatformOperationalApplicationApprovalQueue,
  PlatformOperationalApplicationDecisionAction,
  PlatformOperationalApplicationDecisionHistory,
  PlatformOperationalApplicationDecisionTransition,
  PlatformOperationalApplicationHistoricalProposal,
  PlatformOperationalApplicationDecisionsResponse,
  PlatformOperationalApplicationAwarenessFocus
} from "#shared/applications";
import {
  writeProposalTargetsObjectFocus,
  type WriteProposalObjectFocus,
  type WriteProposalRecord,
  type WriteProposalStatus
} from "#shared/actions";
import type {
  PlatformActionService,
  PlatformApplicationRegistryService,
  PlatformFoundryConfigService,
  PlatformObjectSetAccessRequest,
  PlatformWriteProposalService
} from "../../../core/runtime/platform_runtime_services.js";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type { PlatformPersistenceStoredEvent } from "../../../core/persistence/platform_persistence_primitives.js";
import { encodePersistenceEventCursor, persistenceNamespace } from "../../../core/persistence/platform_persistence_helpers.js";
import {
  actionRegistryForScopeAt,
  actionTypeForScope
} from "../../../actions/registry/service.js";
import type { PlatformProjectContextFilters } from "../../projects/access/project_context_filtering.js";
import type { PlatformProjectAccessOptions } from "../../projects/platform_project_contract.js";
import { governedProposalApprovalQueue } from "../../../actions/proposals/write_proposal_approval_readiness.js";
import { operationalApplicationActionRegistry } from "./platform_operational_application_action_registry.js";

export interface PlatformOperationalApplicationDecisionOptions {
  actions?: PlatformActionService;
  foundryConfig?: PlatformFoundryConfigService;
  persistence?: PlatformPersistenceService;
  proposals?: PlatformWriteProposalService;
  objectSetAccess?: PlatformObjectSetAccessRequest;
  projectAccess?: PlatformProjectAccessOptions;
  proposalLimit?: number;
  persistenceNamespace?: string;
  historyEventLimit?: number;
  historyPageSize?: number;
  focus?: PlatformOperationalApplicationAwarenessFocus;
  at?: string;
}

class DecisionQueryError extends Error {
  readonly status = 400;
}

function nowIso(): string {
  return new Date().toISOString();
}

function boundedLimit(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Math.max(1, Math.min(Number.isFinite(parsed) ? Math.floor(parsed) : 50, 100));
}

function normalizedIso(value: string | undefined, name: string): string | undefined {
  if (!value) return undefined;
  const timestamp = new Date(value);
  if (Number.isNaN(timestamp.getTime())) throw new DecisionQueryError(`${name} must be an ISO-8601 timestamp`);
  return timestamp.toISOString();
}

function currentApprovalQueue(
  proposals: WriteProposalRecord[],
  principal: PlatformObjectSetAccessRequest["principal"]
): PlatformOperationalApplicationApprovalQueue {
  const queue = governedProposalApprovalQueue(proposals, principal ?? {});
  return {
    mode: "current",
    principal: queue.principal,
    summary: queue.summary,
    tasks: queue.tasks,
    diagnostics: []
  };
}

function applicationActionReferences(application: PlatformApplicationDetail): PlatformApplicationAssetReference[] {
  const references = application.assetReferences.filter((reference) => reference.kind === "action_type");
  const seen = new Set(references.map((reference) => `${reference.id}:${reference.bindingId ?? ""}`));
  for (const actionTypeId of application.references.actionTypes) {
    const key = `${actionTypeId}:`;
    if (seen.has(key) || references.some((reference) => reference.id === actionTypeId)) continue;
    references.push({
      kind: "action_type",
      id: actionTypeId,
      source: application.assetReferences[0]?.source ?? "workbench.published",
      sourceId: application.producerAppId
    });
    seen.add(key);
  }
  return references.filter((reference, index) => {
    const key = `${reference.id}:${reference.bindingId ?? ""}`;
    return references.findIndex((candidate) => `${candidate.id}:${candidate.bindingId ?? ""}` === key) === index;
  });
}

function actionRequired(application: PlatformApplicationDetail, actionTypeId: string): boolean {
  return application.dependencies.find((dependency) =>
    dependency.kind === "action_type" && dependency.id === actionTypeId
  )?.required !== false;
}

function unavailableAction(
  application: PlatformApplicationDetail,
  reference: PlatformApplicationAssetReference,
  diagnostic: string,
  temporal?: PlatformOperationalApplicationDecisionAction["temporal"]
): PlatformOperationalApplicationDecisionAction {
  return {
    actionTypeId: reference.id,
    ...(reference.bindingId ? { bindingId: reference.bindingId } : {}),
    label: reference.label ?? reference.id,
    ...(reference.operationalRole ? { operationalRole: reference.operationalRole } : {}),
    required: actionRequired(application, reference.id),
    status: "unavailable",
    ...(temporal ? { temporal } : {}),
    diagnostic
  };
}

export function operationalApplicationActionScope(filters: PlatformProjectContextFilters & { projectId: string }) {
  return {
    projectId: filters.projectId,
    scope: "project" as const
  };
}

function sourceRoleCount(application: PlatformApplicationDetail, role: "evidence" | "decision"): number {
  const seen = new Set<string>();
  for (const reference of application.assetReferences) {
    if (reference.kind !== "saved_object_set" || reference.operationalRole !== role) continue;
    seen.add(`${reference.id}:${reference.bindingId ?? ""}`);
  }
  return seen.size;
}

async function resolveActions(
  application: PlatformApplicationDetail,
  filters: PlatformProjectContextFilters & { projectId: string },
  options: PlatformOperationalApplicationDecisionOptions,
  diagnostics: string[]
): Promise<PlatformOperationalApplicationDecisionAction[]> {
  const references = applicationActionReferences(application);
  if (!references.length) return [];
  if (!options.actions) {
    diagnostics.push("The governed Action registry is unavailable.");
    return references.map((reference) => unavailableAction(application, reference, "core.actions is not installed."));
  }
  try {
    const scope = operationalApplicationActionScope(filters);
    const registry = await operationalApplicationActionRegistry({
      actions: options.actions,
      projectId: filters.projectId,
      foundryConfig: options.foundryConfig,
      persistence: options.persistence,
      objectSetAccess: options.objectSetAccess
    });
    return references.map((reference) => {
      const definition = actionTypeForScope(registry, reference.id, scope, options.objectSetAccess);
      return definition
        ? {
            actionTypeId: reference.id,
            ...(reference.bindingId ? { bindingId: reference.bindingId } : {}),
            label: reference.label ?? definition.title,
            ...(reference.operationalRole ? { operationalRole: reference.operationalRole } : {}),
            required: actionRequired(application, reference.id),
            status: "available" as const,
            definition
          }
        : unavailableAction(
            application,
            reference,
            `Action type '${reference.id}' is not available to the current principal in project '${filters.projectId}'.`
          );
    });
  } catch (error) {
    const diagnostic = `The project-scoped Action registry failed to load: ${error instanceof Error ? error.message : String(error)}`;
    diagnostics.push(diagnostic);
    return references.map((reference) => unavailableAction(application, reference, diagnostic));
  }
}

interface HistoricalActionResolution {
  actions: PlatformOperationalApplicationDecisionAction[];
  coverage: "available" | "partial" | "unavailable";
  diagnostics: string[];
}

async function resolveHistoricalActions(
  application: PlatformApplicationDetail,
  requestedAt: string,
  filters: PlatformProjectContextFilters & { projectId: string },
  options: PlatformOperationalApplicationDecisionOptions
): Promise<HistoricalActionResolution> {
  const references = applicationActionReferences(application);
  if (!references.length) return { actions: [], coverage: "available", diagnostics: [] };
  if (!options.actions) {
    const diagnostic = "The governed Action registry is unavailable; current Action definitions were not used for replay.";
    return {
      actions: references.map((reference) => unavailableAction(application, reference, diagnostic, {
        mode: "historical",
        requestedAt,
        coverage: "unavailable",
        source: "unavailable"
      })),
      coverage: "unavailable",
      diagnostics: [diagnostic]
    };
  }
  const scope = operationalApplicationActionScope(filters);
  const historical = await actionRegistryForScopeAt(
    { actions: options.actions, foundryConfig: options.foundryConfig },
    scope,
    requestedAt,
    options.objectSetAccess
  );
  const registry = historical.registry;
  const actions = references.map((reference): PlatformOperationalApplicationDecisionAction => {
    const definition = actionTypeForScope(registry, reference.id, scope, options.objectSetAccess);
    const source = definition
      ? historical.sources.find((candidate) => candidate.definition === definition)
      : undefined;
    if (!definition || !source) {
      return unavailableAction(
        application,
        reference,
        `No visible immutable publication snapshot for Action type '${reference.id}' exists at or before ${requestedAt}; current definitions were not used.`,
        { mode: "historical", requestedAt, coverage: "unavailable", source: "unavailable" }
      );
    }
    return {
      actionTypeId: reference.id,
      ...(reference.bindingId ? { bindingId: reference.bindingId } : {}),
      label: reference.label ?? definition.title,
      ...(reference.operationalRole ? { operationalRole: reference.operationalRole } : {}),
      required: actionRequired(application, reference.id),
      status: "available",
      definition,
      temporal: {
        mode: "historical",
        requestedAt,
        coverage: "available",
        source: "foundry_config_published_draft",
        draftId: source.draftId,
        ...(source.recordId ? { recordId: source.recordId } : {}),
        publishedAt: source.publishedAt,
        ...(source.publishedVersion ? { publishedVersion: source.publishedVersion } : {})
      }
    };
  });
  const unavailable = actions.filter((action) => action.status === "unavailable").length;
  const diagnostics = [
    ...historical.diagnostics,
    ...(unavailable && historical.coverage === "available"
      ? [`${unavailable} declared Action type(s) have no visible immutable publication snapshot at the replay time.`]
      : [])
  ];
  return {
    actions,
    coverage: historical.coverage === "unavailable" ? "unavailable" : unavailable ? "partial" : "available",
    diagnostics
  };
}

export function operationalDecisionActionSupportsFocus(
  action: PlatformOperationalApplicationDecisionAction,
  focus: PlatformOperationalApplicationAwarenessFocus
): boolean {
  const ontology = action.definition?.ontology;
  return Boolean(
    ontology
    && (
      ontology.primaryObjectType === focus.objectTypeId
      || ontology.affectedObjectTypes.includes(focus.objectTypeId)
    )
  );
}

function proposalObjectFocus(
  actions: readonly PlatformOperationalApplicationDecisionAction[],
  focus: PlatformOperationalApplicationAwarenessFocus
): WriteProposalObjectFocus {
  const objectReferenceParameterIdsByActionType: Record<string, string[]> = {};
  for (const action of actions) {
    if (!operationalDecisionActionSupportsFocus(action, focus) || !action.definition) continue;
    const parameterIds = action.definition.parameters
      .filter((parameter) => (
        parameter.type === "object_ref"
        && parameter.objectType === focus.objectTypeId
      ))
      .map((parameter) => parameter.id);
    if (!parameterIds.length) continue;
    objectReferenceParameterIdsByActionType[action.actionTypeId] = [
      ...new Set([
        ...(objectReferenceParameterIdsByActionType[action.actionTypeId] ?? []),
        ...parameterIds
      ])
    ];
  }
  return {
    objectTypeId: focus.objectTypeId,
    objectId: focus.objectId,
    objectReferenceParameterIdsByActionType
  };
}

async function loadProposals(
  application: PlatformApplicationDetail,
  actions: readonly PlatformOperationalApplicationDecisionAction[],
  filters: PlatformProjectContextFilters & { projectId: string },
  options: PlatformOperationalApplicationDecisionOptions,
  diagnostics: string[]
): Promise<WriteProposalRecord[]> {
  const declaredActionTypeIds = new Set(applicationActionReferences(application).map((reference) => reference.id));
  if (!declaredActionTypeIds.size) return [];
  if (!options.proposals) {
    diagnostics.push("The governed proposal service is unavailable.");
    return [];
  }
  try {
    const objectFocus = options.focus ? proposalObjectFocus(actions, options.focus) : undefined;
    const proposals = await options.proposals.list(boundedLimit(options.proposalLimit), {
      projectId: filters.projectId,
      ...(filters.resourceId ? { resourceId: filters.resourceId } : {}),
      ...(filters.resourceType ? { resourceType: filters.resourceType } : {}),
      ...(options.projectAccess ?? {}),
      actionTypeIds: [...declaredActionTypeIds],
      ...(objectFocus ? { objectFocus } : {})
    });
    return proposals
      .filter((proposal) => proposal.projectId === filters.projectId)
      .filter((proposal) => Boolean(proposal.actionTypeId && declaredActionTypeIds.has(proposal.actionTypeId)))
      .filter((proposal) => !objectFocus || writeProposalTargetsObjectFocus(proposal, objectFocus))
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  } catch (error) {
    diagnostics.push(`The governed proposal queue failed to load: ${error instanceof Error ? error.message : String(error)}`);
    return [];
  }
}

const PROPOSAL_STATUSES = new Set<WriteProposalStatus>(["draft", "approved", "rejected", "withdrawn", "executed", "failed"]);

function proposalStatus(value: unknown): WriteProposalStatus | undefined {
  return typeof value === "string" && PROPOSAL_STATUSES.has(value as WriteProposalStatus)
    ? value as WriteProposalStatus
    : undefined;
}

function eventPayloadString(event: PlatformPersistenceStoredEvent, key: string): string | undefined {
  const value = event.payload[key];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function statusFromGovernedWriteEvent(
  event: PlatformPersistenceStoredEvent,
  previous: WriteProposalStatus | undefined
): WriteProposalStatus | undefined {
  const outboxStatus = eventPayloadString(event, "outboxStatus");
  if (outboxStatus === "executed") return "executed";
  if (outboxStatus === "failed") return "failed";
  const recorded = proposalStatus(event.payload.status);
  if (recorded) return recorded;
  if (event.eventType === "governed_write.proposal.created") return "draft";
  if (event.eventType === "governed_write.proposal.approved") return "approved";
  if (event.eventType === "governed_write.proposal.rejected") return "rejected";
  if (event.eventType === "governed_write.proposal.withdrawn") return "withdrawn";
  return previous;
}

async function listHistoricalEventsForAction(
  actionTypeId: string,
  requestedAt: string,
  filters: PlatformProjectContextFilters & { projectId: string },
  options: PlatformOperationalApplicationDecisionOptions,
  remaining: number
): Promise<{ events: PlatformPersistenceStoredEvent[]; truncated: boolean }> {
  if (!options.persistence?.listEvents || remaining <= 0) return { events: [], truncated: remaining <= 0 };
  const pageSize = Math.max(1, Math.min(Math.floor(options.historyPageSize ?? 250), 500));
  const events: PlatformPersistenceStoredEvent[] = [];
  let cursor: string | undefined;
  for (;;) {
    const capacity = remaining - events.length;
    const requested = Math.min(500, capacity <= pageSize ? capacity + 1 : pageSize);
    const page = await options.persistence.listEvents({
      namespace: persistenceNamespace(options.persistenceNamespace),
      area: "governed-write",
      ...(options.projectAccess?.organizationId ? { organizationId: options.projectAccess.organizationId } : {}),
      ...(options.projectAccess?.spaceId ? { spaceId: options.projectAccess.spaceId } : {}),
      createdAtTo: requestedAt,
      cursor,
      payloadTextFilters: [
        { path: ["projectId"], equals: filters.projectId },
        { path: ["actionTypeId"], equals: actionTypeId },
        ...(filters.resourceId ? [{ path: ["resourceId"], equals: filters.resourceId }] : []),
        ...(filters.resourceType ? [{ path: ["resourceType"], equals: filters.resourceType }] : [])
      ],
      limit: requested
    });
    events.push(...page.slice(0, capacity));
    if (page.length > capacity) return { events, truncated: true };
    if (page.length < requested || events.length >= remaining) {
      return { events, truncated: events.length >= remaining && page.length === requested };
    }
    cursor = encodePersistenceEventCursor(page[page.length - 1]!);
  }
}

async function historicalDecisionHistory(
  application: PlatformApplicationDetail,
  requestedAt: string,
  filters: PlatformProjectContextFilters & { projectId: string },
  options: PlatformOperationalApplicationDecisionOptions
): Promise<PlatformOperationalApplicationDecisionHistory> {
  const actionTypeIds = [...new Set(applicationActionReferences(application).map((reference) => reference.id))];
  if (!actionTypeIds.length) {
    return { requestedAt, coverage: "available", scannedEvents: 0, truncated: false, proposals: [], transitions: [], diagnostics: [] };
  }
  if (!options.persistence?.listEvents) {
    const diagnostic = "The immutable governed-write event ledger is unavailable.";
    return { requestedAt, coverage: "unavailable", scannedEvents: 0, truncated: false, proposals: [], transitions: [], diagnostics: [diagnostic] };
  }
  const limit = Math.max(1, Math.min(Math.floor(options.historyEventLimit ?? 5_000), 20_000));
  const byEventId = new Map<string, PlatformPersistenceStoredEvent>();
  let truncated = false;
  for (const actionTypeId of actionTypeIds) {
    const result = await listHistoricalEventsForAction(actionTypeId, requestedAt, filters, options, limit - byEventId.size);
    result.events.forEach((event) => byEventId.set(event.eventId, event));
    if (result.truncated || byEventId.size >= limit) {
      truncated = true;
      break;
    }
  }
  const events = [...byEventId.values()]
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.eventId.localeCompare(right.eventId));
  const proposals = new Map<string, PlatformOperationalApplicationHistoricalProposal>();
  const transitions: PlatformOperationalApplicationDecisionTransition[] = [];
  for (const event of events) {
    const proposalId = eventPayloadString(event, "proposalId");
    const actionTypeId = eventPayloadString(event, "actionTypeId");
    if (!proposalId || !actionTypeId) continue;
    const previous = proposals.get(proposalId);
    const status = statusFromGovernedWriteEvent(event, previous?.status);
    if (!status) continue;
    const actor = eventPayloadString(event, "reviewedBy")
      ?? eventPayloadString(event, "recordedBy")
      ?? eventPayloadString(event, "approvedBy")
      ?? eventPayloadString(event, "rejectedBy")
      ?? eventPayloadString(event, "withdrawnBy")
      ?? eventPayloadString(event, "requestedBy")
      ?? previous?.actor;
    const outboxId = eventPayloadString(event, "outboxId") ?? previous?.outboxId;
    const outboxStatus = eventPayloadString(event, "outboxStatus") ?? previous?.outboxStatus;
    const shadowExecutionId = eventPayloadString(event, "shadowExecutionId") ?? previous?.shadowExecutionId;
    const shadowInputDigest = eventPayloadString(event, "inputDigest") ?? previous?.shadowInputDigest;
    const recordedOutcomeStatus = eventPayloadString(event, "actualOutcomeStatus");
    const actualOutcomeStatus = recordedOutcomeStatus === "not_observed" || recordedOutcomeStatus === "observed" || recordedOutcomeStatus === "reviewed"
      ? recordedOutcomeStatus
      : previous?.actualOutcomeStatus;
    const outcomeObservationId = eventPayloadString(event, "observationId") ?? previous?.outcomeObservationId;
    const outcomeObservationCount = event.eventType === "governed_write.proposal.outcome_observed"
      ? (previous?.outcomeObservationCount ?? 0) + 1
      : previous?.outcomeObservationCount;
    const decisionReviewId = eventPayloadString(event, "reviewId") ?? previous?.decisionReviewId;
    const decisionReviewCount = event.eventType === "governed_write.proposal.decision_reviewed"
      ? (previous?.decisionReviewCount ?? 0) + 1
      : previous?.decisionReviewCount;
    const recordedAssessment = eventPayloadString(event, "assessment");
    const decisionReviewAssessment = recordedAssessment === "confirmed"
      || recordedAssessment === "partially_confirmed"
      || recordedAssessment === "not_confirmed"
      || recordedAssessment === "inconclusive"
      ? recordedAssessment
      : previous?.decisionReviewAssessment;
    const externalWriteSubmitted = typeof event.payload.externalWriteSubmitted === "boolean"
      ? event.payload.externalWriteSubmitted
      : previous?.externalWriteSubmitted;
    const transition: PlatformOperationalApplicationDecisionTransition = {
      eventId: event.eventId,
      eventType: event.eventType,
      at: event.createdAt,
      proposalId,
      actionTypeId,
      status,
      ...(actor ? { actor } : {}),
      ...(outboxId ? { outboxId } : {}),
      ...(outboxStatus ? { outboxStatus } : {}),
      ...(shadowExecutionId ? { shadowExecutionId } : {}),
      ...(shadowInputDigest ? { shadowInputDigest } : {}),
      ...(externalWriteSubmitted !== undefined ? { externalWriteSubmitted } : {}),
      ...(actualOutcomeStatus ? { actualOutcomeStatus } : {}),
      ...(outcomeObservationId ? { outcomeObservationId } : {}),
      ...(outcomeObservationCount !== undefined ? { outcomeObservationCount } : {}),
      ...(decisionReviewId ? { decisionReviewId } : {}),
      ...(decisionReviewCount !== undefined ? { decisionReviewCount } : {}),
      ...(decisionReviewAssessment ? { decisionReviewAssessment } : {}),
      ...(eventPayloadString(event, "resourceId") ? { resourceId: eventPayloadString(event, "resourceId") } : {}),
      ...(eventPayloadString(event, "resourceType") ? { resourceType: eventPayloadString(event, "resourceType") } : {})
    };
    transitions.push(transition);
    proposals.set(proposalId, {
      proposalId,
      actionTypeId,
      status,
      firstAt: previous?.firstAt ?? event.createdAt,
      lastAt: event.createdAt,
      lastEventType: event.eventType,
      ...(actor ? { actor } : {}),
      ...(outboxId ? { outboxId } : {}),
      ...(outboxStatus ? { outboxStatus } : {}),
      ...(shadowExecutionId ? { shadowExecutionId } : {}),
      ...(shadowInputDigest ? { shadowInputDigest } : {}),
      ...(externalWriteSubmitted !== undefined ? { externalWriteSubmitted } : {}),
      ...(actualOutcomeStatus ? { actualOutcomeStatus } : {}),
      ...(outcomeObservationId ? { outcomeObservationId } : {}),
      ...(outcomeObservationCount !== undefined ? { outcomeObservationCount } : {}),
      ...(decisionReviewId ? { decisionReviewId } : {}),
      ...(decisionReviewCount !== undefined ? { decisionReviewCount } : {}),
      ...(decisionReviewAssessment ? { decisionReviewAssessment } : {})
    });
  }
  const diagnostics = truncated
    ? [`The governed-write history reached its ${limit}-event safety bound; narrow the project/resource scope before treating the projection as complete.`]
    : [];
  return {
    requestedAt,
    coverage: truncated ? "partial" : "available",
    scannedEvents: events.length,
    truncated,
    proposals: [...proposals.values()].sort((left, right) => right.lastAt.localeCompare(left.lastAt) || right.proposalId.localeCompare(left.proposalId)),
    transitions: transitions.sort((left, right) => right.at.localeCompare(left.at) || right.eventId.localeCompare(left.eventId)),
    diagnostics
  };
}

export async function buildOperationalApplicationDecisions(
  applications: PlatformApplicationRegistryService,
  applicationId: string,
  filters: PlatformProjectContextFilters & { projectId: string },
  options: PlatformOperationalApplicationDecisionOptions = {}
): Promise<PlatformOperationalApplicationDecisionsResponse> {
  const requestedAt = normalizedIso(options.at, "at");
  if (requestedAt && options.focus) {
    throw new DecisionQueryError(
      "Focused current decisions cannot be combined with 'at'; use an unscoped historical decision projection."
    );
  }
  const response = requestedAt
    ? await applications.getAt(applicationId, requestedAt, filters)
    : await applications.get(applicationId, filters);
  const application = response.app;
  const diagnostics = [...response.provenance.diagnostics];
  if (!application) {
    diagnostics.push(`Operational application '${applicationId}' was not found in project '${filters.projectId}'.`);
  }
  const history = application && requestedAt
    ? await historicalDecisionHistory(application, requestedAt, filters, options)
    : undefined;
  const historicalActions = application && requestedAt
    ? await resolveHistoricalActions(application, requestedAt, filters, options)
    : undefined;
  const projectionDiagnostics = requestedAt
    ? [
        ...(response.temporal?.diagnostics ?? []),
        "Historical proposal lifecycle is projected only from immutable governed-write events at or before the requested time.",
        ...(historicalActions?.diagnostics ?? []),
        ...(history?.diagnostics ?? [])
      ]
    : [];
  diagnostics.push(...projectionDiagnostics);
  const resolvedActions = application && !requestedAt
    ? await resolveActions(application, filters, options, diagnostics)
    : application && requestedAt
      ? historicalActions?.actions ?? []
      : [];
  if (options.focus) {
    const unresolvedForFocus = resolvedActions.filter((action) => action.status === "unavailable").length;
    if (unresolvedForFocus) {
      diagnostics.push(
        `${unresolvedForFocus} declared Action type(s) could not be evaluated against the selected object because their governed definitions are unavailable.`
      );
    }
  }
  const actions = options.focus
    ? resolvedActions.filter((action) => operationalDecisionActionSupportsFocus(action, options.focus!))
    : resolvedActions;
  const proposals = application && !requestedAt
    ? await loadProposals(application, resolvedActions, filters, options, diagnostics)
    : [];
  const unavailableActions = actions.filter((action) => action.status === "unavailable");
  const requiredUnavailable = unavailableActions.filter((action) => action.required);
  const historicalProposals = history?.proposals ?? [];
  const approvalQueue: PlatformOperationalApplicationApprovalQueue = requestedAt
    ? {
        mode: "unavailable",
        principal: {
          ...(options.objectSetAccess?.principal?.id?.trim()
            ? { id: options.objectSetAccess.principal.id.trim() }
            : {}),
          verified: Boolean(
            options.objectSetAccess?.principal?.id?.trim()
            && options.objectSetAccess.principal.source === "verified_session"
          )
        },
        summary: {
          pending: historicalProposals.filter((proposal) => proposal.status === "draft").length,
          ready: 0,
          blocked: 0,
          requesterConflicts: 0
        },
        tasks: [],
        diagnostics: ["Actor-aware approval tasks are available only for the current projection."]
      }
    : currentApprovalQueue(proposals, options.objectSetAccess?.principal);
  const state = !application || application.status !== "published" || (!requestedAt && requiredUnavailable.length > 0)
    ? "blocked"
    : requestedAt
      ? unavailableActions.length > 0 || history?.coverage !== "available" || historicalActions?.coverage !== "available"
        ? "degraded"
        : "ready"
      : diagnostics.length > response.provenance.diagnostics.length
      ? "degraded"
      : "ready";
  return {
    ok: true,
    kind: "platform_operational_application_decisions",
    generatedAt: nowIso(),
    applicationId,
    applicationVersion: application?.version ?? null,
    scope: {
      projectId: filters.projectId,
      ...(filters.resourceId ? { resourceId: filters.resourceId } : {}),
      ...(filters.resourceType ? { resourceType: filters.resourceType } : {})
    },
    ...(options.focus ? { focus: options.focus } : {}),
    projection: {
      mode: requestedAt ? "historical" : "current",
      coverage: requestedAt
        ? !application || response.temporal?.coverage === "unavailable" || history?.coverage === "unavailable" || historicalActions?.coverage === "unavailable"
          ? "unavailable"
          : history?.coverage === "partial" || historicalActions?.coverage === "partial"
            ? "partial"
            : "available"
        : "available",
      ...(requestedAt ? { requestedAt } : {}),
      actions: requestedAt
        ? historicalActions?.coverage === "unavailable" ? "unavailable" : "historical"
        : "current",
      proposals: requestedAt ? history?.coverage === "unavailable" ? "unavailable" : "historical" : "current",
      diagnostics: projectionDiagnostics
    },
    state,
    ...(history ? { history } : {}),
    summary: {
      actions: actions.length,
      availableActions: actions.length - unavailableActions.length,
      unavailableActions: unavailableActions.length,
      proposals: requestedAt ? historicalProposals.length : proposals.length,
      draft: (requestedAt ? historicalProposals : proposals).filter((proposal) => proposal.status === "draft").length,
      approved: (requestedAt ? historicalProposals : proposals).filter((proposal) => proposal.status === "approved").length,
      rejected: (requestedAt ? historicalProposals : proposals).filter((proposal) => proposal.status === "rejected").length,
      withdrawn: (requestedAt ? historicalProposals : proposals).filter((proposal) => proposal.status === "withdrawn").length,
      executed: (requestedAt ? historicalProposals : proposals).filter((proposal) => proposal.status === "executed").length,
      failed: (requestedAt ? historicalProposals : proposals).filter((proposal) => proposal.status === "failed").length,
      evidenceSources: application ? sourceRoleCount(application, "evidence") : 0,
      decisionSources: application ? sourceRoleCount(application, "decision") : 0
    },
    actions,
    proposals,
    approvalQueue,
    diagnostics
  };
}
