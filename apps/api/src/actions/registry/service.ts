import {
  actionAuthorizationUsesPrincipalConstraints,
  actionAuthorizationUsesSecurityConstraints,
  type ActionTypeDefinition,
  type ActionTypeValidationAuditRecord,
  type ActionTypeValidationResponse,
  type ActionTypeId,
  type ActionTypeRegistryResponse,
  type ActionTypeValidationRequest
} from "#shared/actions";
import type {
  PlatformActionRegistryScope,
  PlatformActionService,
  PlatformActionValidationContext,
  PlatformFoundryConfigService,
  PlatformObjectSetAccessRequest
} from "../../core/runtime/platform_runtime_services.js";
import { accessCanUseFullObjectScope } from "../../platform/objects/platform_object_scope_access.js";
import {
  type ActionValidationActionService,
  validateActionTypeRequest
} from "../validation/action_validation_service.js";
import {
  actionTypeDefinitionFromFoundryConfigDraft,
  actionTypeDeletionTombstonesFromFoundryConfigDrafts
} from "./foundry_config_action_overlays.js";
import {
  validatePlatformActionRegistry,
  type PlatformActionRegistryValidationResult
} from "../validation/platform_action_registry_validation.js";
import type { FoundryConfigDraftRecord } from "../../platform/foundry-config/foundry_config_types.js";
import {
  foundryConfigPublishedAt,
  listFoundryConfigPublishedHistory
} from "../../platform/foundry-config/foundry_config_published_history.js";

type PlatformActionBaseService = ActionValidationActionService & {
  registry(): ActionTypeRegistryResponse;
  validateRegistry(registryOverride?: ActionTypeRegistryResponse): PlatformActionRegistryValidationResult;
  listValidations(limit: number): Promise<ActionTypeValidationAuditRecord[]>;
  getValidation(validationId: string): Promise<ActionTypeValidationAuditRecord>;
};

export interface PlatformActionOverlayContext {
  actions: PlatformActionService;
  foundryConfig?: PlatformFoundryConfigService;
}

export interface ScopedActionRegistryResult {
  registry: ActionTypeRegistryResponse;
  overlaysApplied: boolean;
}

export interface HistoricalActionDefinitionSource {
  actionTypeId: string;
  definition: ActionTypeDefinition;
  draftId: string;
  recordId?: string;
  publishedAt: string;
  publishedVersion?: string;
}

export interface HistoricalScopedActionRegistryResult {
  registry: ActionTypeRegistryResponse;
  coverage: "available" | "unavailable";
  sources: HistoricalActionDefinitionSource[];
  diagnostics: string[];
}

export function actionRegistryForScope(
  registry: ActionTypeRegistryResponse,
  scope: PlatformActionRegistryScope = {},
  access?: PlatformObjectSetAccessRequest
): ActionTypeRegistryResponse {
  if (!scope.projectId && scope.scope === "all" && accessCanUseFullObjectScope(access)) {
    return registry;
  }
  const actionTypes = registry.actionTypes.filter((action) =>
    scope.projectId
      ? actionVisibleInScope(action, scope)
      : actionVisibleGlobally(action)
  );
  return {
    ...registry,
    summary: actionRegistrySummary(actionTypes),
    actionTypes
  };
}

export function actionTypeForScope(
  registry: ActionTypeRegistryResponse,
  actionTypeId: ActionTypeId,
  scope: PlatformActionRegistryScope = {},
  access?: PlatformObjectSetAccessRequest
): ActionTypeDefinition | null {
  return actionTypeForScopedRegistry(registry, actionTypeId, scope, access);
}

export async function actionRegistryForScopeWithOverlays(
  context: PlatformActionOverlayContext,
  scope: PlatformActionRegistryScope,
  access?: PlatformObjectSetAccessRequest
): Promise<ScopedActionRegistryResult> {
  const registry = context.actions.registryForScope(scope, access);
  const publishedState = await publishedFoundryConfigActionState(context, scope);
  if (!publishedState.overlays.length && !publishedState.deletedActionTypeIds.length) return { registry, overlaysApplied: false };
  const deletedActionTypeIdSet = new Set(publishedState.deletedActionTypeIds);
  const publishedActionTypeIds = new Set(publishedState.overlays.map((action) => action.id));
  const actionTypes = mergeScopedActionTypes(
    registry.actionTypes.filter((action) => !publishedActionTypeIds.has(action.id)),
    publishedState.overlays
  )
    .filter((action) => !deletedActionTypeIdSet.has(action.id));
  return {
    registry: {
      ...registry,
      summary: actionRegistrySummary(actionTypes),
      actionTypes
    },
    overlaysApplied: true
  };
}

/**
 * Reconstructs the governed Action registry from immutable Foundry Config
 * publication snapshots. The current in-memory registry is used only as a
 * response envelope; its Action definitions are deliberately never included.
 */
export async function actionRegistryForScopeAt(
  context: PlatformActionOverlayContext,
  scope: PlatformActionRegistryScope,
  at: string,
  access?: PlatformObjectSetAccessRequest
): Promise<HistoricalScopedActionRegistryResult> {
  const requestedAt = normalizedHistoricalAt(at);
  const envelope = context.actions.registryForScope(scope, access);
  const emptyRegistry = historicalRegistry(envelope, requestedAt, []);
  if (!context.foundryConfig?.listPublishedDrafts) {
    return {
      registry: emptyRegistry,
      coverage: "unavailable",
      sources: [],
      diagnostics: ["Immutable Foundry Config Action publication snapshots are unavailable; current Action definitions were not used."]
    };
  }
  try {
    const publishedState = await publishedFoundryConfigActionState(context, scope, requestedAt);
    const deletedActionTypeIds = new Set(publishedState.deletedActionTypeIds);
    const actionTypes = mergeScopedActionTypes([], publishedState.overlays)
      .filter((action) => !deletedActionTypeIds.has(action.id));
    const latestEntryByIdentity = new Map<string, PublishedActionOverlayEntry>();
    for (const entry of publishedState.entries) latestEntryByIdentity.set(actionIdentityKey(entry.definition), entry);
    const sources = actionTypes.flatMap((definition): HistoricalActionDefinitionSource[] => {
      const entry = latestEntryByIdentity.get(actionIdentityKey(definition));
      if (!entry) return [];
      const publishedAt = publishedDraftIso(entry.draft);
      return [{
        actionTypeId: definition.id,
        definition,
        draftId: entry.draft.draftId,
        ...((entry.draft as FoundryConfigDraftRecord & { recordId?: string }).recordId
          ? { recordId: (entry.draft as FoundryConfigDraftRecord & { recordId?: string }).recordId }
          : {}),
        publishedAt,
        ...(entry.draft.publishedVersion ? { publishedVersion: entry.draft.publishedVersion } : {})
      }];
    });
    return {
      registry: historicalRegistry(envelope, requestedAt, actionTypes),
      coverage: "available",
      sources,
      diagnostics: []
    };
  } catch (error) {
    return {
      registry: emptyRegistry,
      coverage: "unavailable",
      sources: [],
      diagnostics: [`Immutable Foundry Config Action publication snapshots failed to load: ${error instanceof Error ? error.message : String(error)}. Current Action definitions were not used.`]
    };
  }
}

export async function validateActionRegistryForScopeWithOverlays(
  context: PlatformActionOverlayContext,
  scope: PlatformActionRegistryScope,
  access?: PlatformObjectSetAccessRequest
): Promise<PlatformActionRegistryValidationResult> {
  const { registry, overlaysApplied } = await actionRegistryForScopeWithOverlays(context, scope, access);
  return overlaysApplied
    ? validatePlatformActionRegistry(registry)
    : context.actions.validateRegistryForScope(scope, access);
}

export async function actionTypeForScopeWithOverlays(
  context: PlatformActionOverlayContext,
  actionTypeId: ActionTypeId,
  scope: PlatformActionRegistryScope,
  access?: PlatformObjectSetAccessRequest
): Promise<ActionTypeDefinition | null> {
  const { registry } = await actionRegistryForScopeWithOverlays(context, scope, access);
  return actionTypeForScopedRegistry(registry, actionTypeId, scope, access);
}

export async function actionValidationSupportedForScope(
  context: PlatformActionOverlayContext,
  actionTypeId: ActionTypeId,
  scope: PlatformActionRegistryScope,
  access?: PlatformObjectSetAccessRequest
): Promise<boolean> {
  const visibleAction = await actionTypeForScopeWithOverlays(context, actionTypeId, scope, access);
  if (!visibleAction) return true;
  const serviceAction = context.actions.getForScope(actionTypeId, scope, access);
  return Boolean(serviceAction && sameActionIdentity(visibleAction, serviceAction));
}

export function createScopedActionService(
  service: PlatformActionBaseService
): PlatformActionService {
  return {
    registry: (access) => actionRegistryForScope(service.registry(), {}, access),
    validateRegistry: (registryOverride?: ActionTypeRegistryResponse) => service.validateRegistry(registryOverride),
    get: (actionTypeId) => service.get(actionTypeId),
    listValidations: (limit) => service.listValidations(limit),
    getValidation: (validationId) => service.getValidation(validationId),
    validate: (actionTypeId, request) => service.validate(actionTypeId, request),
    registryForScope: (scope, access) => actionRegistryForScope(service.registry(), scope, access),
    validateRegistryForScope: (scope, access) => service.validateRegistry(actionRegistryForScope(service.registry(), scope, access)),
    getForScope: (actionTypeId, scope, access) => actionTypeForScope(service.registry(), actionTypeId, scope, access),
    validateRequest: (actionTypeId, request, context) => validateScopedActionTypeRequest(service, actionTypeId, request, context)
  };
}

export async function validateScopedActionTypeRequest(
  service: ActionValidationActionService & { registry(): ActionTypeRegistryResponse },
  actionTypeId: ActionTypeId,
  request: ActionTypeValidationRequest,
  context: PlatformActionValidationContext
) {
  const action = actionTypeForScope(service.registry(), actionTypeId, context.scope, {
    mode: "read",
    principal: context.principal as any,
    ...context.scope
  });
  if (!action) {
    throw new ActionServiceError("action type not found in requested project scope", 404);
  }
  const scopedActions: ActionValidationActionService = {
    get: () => action,
    validate: async (requestedActionTypeId, scopedRequest) => {
      const validation = await service.validate(requestedActionTypeId, scopedRequest);
      return {
        ...validation,
        actionType: action
      };
    }
  };
  return validateActionTypeRequest({
    actionTypeId,
    actions: scopedActions,
    objects: context.objects,
    principal: context.principal,
    request,
    targetPolicy: context.targetPolicy
  });
}

export class ActionServiceError extends Error {
  constructor(message: string, readonly status = 500) {
    super(message);
  }
}

function actionRegistrySummary(actionTypes: ActionTypeDefinition[]): ActionTypeRegistryResponse["summary"] {
  return {
    actionTypes: actionTypes.length,
    executorV0Supported: actionTypes.filter((action) => action.executionMode === "executor_v0" && action.executor?.supported).length,
    blocked: actionTypes.filter((action) => action.executionMode === "blocked").length,
    approvalRequired: actionTypes.filter((action) => action.approvalRequired).length,
    roleProtected: actionTypes.filter((action) =>
      actionAuthorizationUsesPrincipalConstraints(action.authorization)
    ).length,
    markingProtected: actionTypes.filter((action) => Boolean(
      actionAuthorizationUsesSecurityConstraints(action.authorization)
    )).length
  };
}

function actionVisibleForScope(
  action: ActionTypeDefinition,
  scope: PlatformActionRegistryScope,
  access?: PlatformObjectSetAccessRequest
): boolean {
  if (scope.projectId) return actionVisibleInScope(action, scope);
  if (scope.scope === "all" && accessCanUseFullObjectScope(access)) return true;
  return actionVisibleGlobally(action);
}

function actionTypeForScopedRegistry(
  registry: ActionTypeRegistryResponse,
  actionTypeId: ActionTypeId,
  scope: PlatformActionRegistryScope,
  access?: PlatformObjectSetAccessRequest
): ActionTypeDefinition | null {
  const matches = registry.actionTypes.filter((action) =>
    action.id === actionTypeId && actionVisibleForScope(action, scope, access)
  );
  return bestScopedActionTypeMatch(matches, scope);
}

function actionVisibleInScope(action: ActionTypeDefinition, scope: PlatformActionRegistryScope): boolean {
  if (!scope.projectId) return true;
  const actionScope = actionProjectScope(action);
  if (!actionScope.projectId) return true;
  if (actionScope.projectId !== scope.projectId) return false;
  if (scope.resourceId && actionScope.resourceId && actionScope.resourceId !== scope.resourceId) return false;
  if (scope.resourceType && actionScope.resourceType && actionScope.resourceType !== scope.resourceType) return false;
  return true;
}

function actionVisibleGlobally(action: ActionTypeDefinition): boolean {
  return !actionProjectScope(action).projectId;
}

function actionProjectScope(action: ActionTypeDefinition): PlatformActionRegistryScope {
  const projectId = stringValue(action.projectId) || stringValue(action.projectBinding?.projectId);
  if (!projectId) return {};
  const resourceId = stringValue(action.resourceId) || stringValue(action.projectBinding?.resourceId);
  const resourceType = stringValue(action.resourceType) || stringValue(action.projectBinding?.resourceType);
  return {
    projectId,
    ...(resourceId ? { resourceId } : {}),
    ...(resourceType ? { resourceType } : {})
  };
}

function bestScopedActionTypeMatch(
  matches: ActionTypeDefinition[],
  scope: PlatformActionRegistryScope
): ActionTypeDefinition | null {
  let best: { action: ActionTypeDefinition; rank: number } | null = null;
  for (const action of matches) {
    const rank = actionScopeSpecificity(action, scope);
    if (!best || rank > best.rank) {
      best = { action, rank };
    }
  }
  return best?.action ?? null;
}

function actionScopeSpecificity(action: ActionTypeDefinition, scope: PlatformActionRegistryScope): number {
  const actionScope = actionProjectScope(action);
  if (!scope.projectId) return actionScope.projectId ? 0 : 10;
  if (!actionScope.projectId) return 10;
  if (actionScope.projectId !== scope.projectId) return 0;
  const hasActionResource = Boolean(actionScope.resourceId || actionScope.resourceType);
  const hasRequestedResource = Boolean(scope.resourceId || scope.resourceType);
  const resourceIdMatches = !scope.resourceId || actionScope.resourceId === scope.resourceId;
  const resourceTypeMatches = !scope.resourceType || actionScope.resourceType === scope.resourceType;
  if (hasRequestedResource && hasActionResource && resourceIdMatches && resourceTypeMatches) return 40;
  if (!hasRequestedResource && !hasActionResource) return 40;
  if (!hasActionResource) return 30;
  if (!hasRequestedResource) return 20;
  return 10;
}

function actionIdentityKey(action: ActionTypeDefinition): string {
  const scope = actionProjectScope(action);
  return [
    action.id,
    scope.projectId ?? "",
    scope.resourceId ?? "",
    scope.resourceType ?? ""
  ].join("\n");
}

function sameActionIdentity(left: ActionTypeDefinition, right: ActionTypeDefinition): boolean {
  return actionIdentityKey(left) === actionIdentityKey(right);
}

function mergeScopedActionTypes(
  actionTypes: ActionTypeDefinition[],
  overlays: ActionTypeDefinition[]
): ActionTypeDefinition[] {
  const byIdentity = new Map(actionTypes.map((action) => [actionIdentityKey(action), action]));
  for (const overlay of overlays) {
    byIdentity.set(actionIdentityKey(overlay), overlay);
  }
  return Array.from(byIdentity.values());
}

interface PublishedActionOverlayEntry {
  definition: ActionTypeDefinition;
  draft: FoundryConfigDraftRecord;
}

async function publishedFoundryConfigActionState(
  context: PlatformActionOverlayContext,
  scope: PlatformActionRegistryScope,
  publishedAtTo?: string
): Promise<{ overlays: ActionTypeDefinition[]; entries: PublishedActionOverlayEntry[]; deletedActionTypeIds: string[] }> {
  if (!context.foundryConfig?.listPublishedDrafts) return { overlays: [], entries: [], deletedActionTypeIds: [] };
  const [actionDrafts, ontologyDrafts] = await Promise.all([
    listPublishedActionTypeDraftPages(context.foundryConfig, scope, "action_type", publishedAtTo),
    listPublishedActionTypeDraftPages(context.foundryConfig, scope, "ontology", publishedAtTo)
  ]);
  const visibleEntries = actionDrafts
    .map((draft): PublishedActionOverlayEntry | null => {
      const definition = actionTypeDefinitionFromFoundryConfigDraft(draft);
      return definition && actionVisibleForScope(definition, scope) ? { definition, draft } : null;
    })
    .filter((entry): entry is PublishedActionOverlayEntry => Boolean(entry));
  const entries = canonicalPublishedActionOverlayEntries(visibleEntries, scope);
  const latestOverlayTimestampByActionTypeId = new Map<string, number>();
  for (const entry of entries) {
    latestOverlayTimestampByActionTypeId.set(entry.definition.id, Math.max(
      latestOverlayTimestampByActionTypeId.get(entry.definition.id) ?? 0,
      publishedDraftTimestamp(entry.draft)
    ));
  }
  const latestDeletionTimestampByActionTypeId = new Map<string, number>();
  for (const tombstone of actionTypeDeletionTombstonesFromFoundryConfigDrafts(ontologyDrafts)) {
    const timestamp = Date.parse(tombstone.publishedAt) || 0;
    latestDeletionTimestampByActionTypeId.set(tombstone.actionTypeId, Math.max(
      latestDeletionTimestampByActionTypeId.get(tombstone.actionTypeId) ?? 0,
      timestamp
    ));
  }
  const deletedActionTypeIds = Array.from(latestDeletionTimestampByActionTypeId.entries())
    .filter(([actionTypeId, deletionTimestamp]) => (latestOverlayTimestampByActionTypeId.get(actionTypeId) ?? 0) <= deletionTimestamp)
    .map(([actionTypeId]) => actionTypeId);
  return {
    overlays: entries.map((entry) => entry.definition),
    entries,
    deletedActionTypeIds
  };
}

function canonicalPublishedActionOverlayEntries(
  entries: PublishedActionOverlayEntry[],
  scope: PlatformActionRegistryScope
): PublishedActionOverlayEntry[] {
  // An ActionType id is a semantic identity inside a project. Historical project-level
  // publications may coexist with a later resource-owned publication during migration,
  // but exposing both makes project consumers execute an arbitrary owner. First retain
  // the latest publication for each exact owner, then select one authoritative owner per id.
  const latestByIdentity = new Map<string, PublishedActionOverlayEntry>();
  for (const entry of entries) {
    const identity = actionIdentityKey(entry.definition);
    const current = latestByIdentity.get(identity);
    if (!current || publishedDraftTimestamp(entry.draft) >= publishedDraftTimestamp(current.draft)) {
      latestByIdentity.set(identity, entry);
    }
  }
  const authoritativeById = new Map<string, PublishedActionOverlayEntry>();
  for (const entry of latestByIdentity.values()) {
    const current = authoritativeById.get(entry.definition.id);
    if (!current || authoritativeOverlayRank(entry, scope) > authoritativeOverlayRank(current, scope)) {
      authoritativeById.set(entry.definition.id, entry);
    }
  }
  return [...authoritativeById.values()];
}

function authoritativeOverlayRank(entry: PublishedActionOverlayEntry, scope: PlatformActionRegistryScope): number {
  const specificity = actionScopeSpecificity(entry.definition, scope);
  const publishedAt = publishedDraftTimestamp(entry.draft);
  // Exact resource requests choose the exact owner before recency. Project-wide
  // discovery chooses the latest owner publication, using resource ownership as a tie-break.
  if (scope.resourceId || scope.resourceType) return specificity * 1_000_000_000_000_000 + publishedAt;
  const actionScope = actionProjectScope(entry.definition);
  return publishedAt * 10 + (actionScope.resourceId || actionScope.resourceType ? 1 : 0);
}

function normalizedHistoricalAt(at: string): string {
  const parsed = new Date(at);
  if (Number.isNaN(parsed.getTime())) throw new ActionServiceError("at must be an ISO-8601 timestamp", 400);
  return parsed.toISOString();
}

function historicalRegistry(
  envelope: ActionTypeRegistryResponse,
  requestedAt: string,
  actionTypes: ActionTypeDefinition[]
): ActionTypeRegistryResponse {
  return {
    ...envelope,
    generatedAt: requestedAt,
    version: `foundry-config-history:${requestedAt}`,
    summary: actionRegistrySummary(actionTypes),
    actionTypes
  };
}

function publishedDraftIso(draft: FoundryConfigDraftRecord): string {
  return foundryConfigPublishedAt(draft);
}

function publishedDraftTimestamp(draft: FoundryConfigDraftRecord): number {
  return Date.parse(draft.publishedAt ?? draft.updatedAt ?? draft.createdAt) || 0;
}

async function listPublishedActionTypeDraftPages(
  foundryConfig: Pick<PlatformFoundryConfigService, "listPublishedDrafts">,
  scope: PlatformActionRegistryScope,
  kind: "action_type" | "ontology",
  publishedAtTo?: string
): Promise<FoundryConfigDraftRecord[]> {
  return listFoundryConfigPublishedHistory(foundryConfig, {
    kind,
    ...(publishedAtTo ? { publishedAtTo } : {}),
    ...(scope.projectId ? { projectId: scope.projectId } : {})
  });
}

function stringValue(value: string | undefined): string {
  return value?.trim() ?? "";
}
