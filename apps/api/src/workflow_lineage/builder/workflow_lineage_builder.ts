import type {
  FoundryConfigDraftRecord
} from "#shared/foundry-config";
import type { OntologyLinkDefinition } from "#shared/ontology";
import type {
  DataConnectionRegistryResponse
} from "#shared/data-connection";
import {
  workshopActionTypeIds,
  workshopFunctionIds,
  workshopObjectTypeIds,
  type WorkshopDraftRecord,
  type WorkshopFunctionParameterSignature,
  type WorkshopPublishedAppRecord
} from "#shared/workshop";
import type { LogicFunctionDefinition, LogicFunctionRunRecord } from "#shared/logic";
import { actionRegistryForScopeWithOverlays } from "../../actions/registry/service.js";
import type { PlatformRuntime } from "../../core/runtime/platform_runtime_core.js";
import type { PlatformFoundryConfigService, PlatformLogicService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformWorkflowLineageReadScope } from "../workflow_lineage_contract.js";
import type { PlatformProjectContextFilters } from "../../platform/projects/access/project_context_filtering.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type {
  WorkflowLineageEdge,
  WorkflowLineageHistoryItem,
  WorkflowLineageAipUsage,
  WorkflowLineageNode,
  WorkflowLineageColumnProvenance,
  WorkflowLineagePropertyProvenance,
  WorkflowLineagePropertyUsage,
  WorkflowLineageRelationships,
  WorkflowLineageResponse,
  WorkflowLineageSettings
} from "#shared/workflow-lineage";
import {
  platformDatasetKernelReadModelFromWorkflowLineageGraph,
  platformDatasetKernelWorkflowLineageStorageMetadata as workflowLineageStorageMetadata
} from "#shared/platform-dataset-kernel";
import { buildWorkshopBindings } from "../../workshop/workshop_bindings.js";
import {
  branchResourcesFromDrafts
} from "./workflow_lineage_branch_resources.js";
import {
  actionNodeId,
  actionRelation,
  branchResourceNodeId,
  branchResourceState,
  branchStateFromStatus,
  edge,
  emptyRelationships,
  kindIcons,
  logicNodeId,
  modelNodeId,
  localized,
  node,
  nowIso,
  objectName,
  ontologyNodeId,
  runtimeDescription,
  runtimeLabel,
  statusFromString,
  workshopNodeId,
  type ActionRecord,
  actionName,
  type OntologyObject
} from "./workflow_lineage_model.js";
import { mergeRelationshipOverlay } from "./relationship_overlay.js";
import { workflowLineageActionRule } from "./workflow_lineage_action_rule.js";
import { workflowLineageLogicDependencies } from "./workflow_lineage_logic_dependencies.js";
import { readPublishedArtifactLineage } from "./published_artifact_lineage.js";
import { encodeFoundryConfigDraftCursor } from "../../platform/foundry-config/persistence/foundry_config_persistence.js";

const WORKFLOW_LINEAGE_BRANCH_DRAFT_PAGE_SIZE = 500;
// Workflow Lineage only needs a recent usage window for AIP/model coloring.
// Pulling the full execution payload history into every graph request makes
// the graph compete with Logic monitoring for the same Postgres connection.
const WORKFLOW_LINEAGE_LOGIC_RUN_LIMIT = 20;

interface WorkflowLineageLogicSources {
  functions: LogicFunctionDefinition[];
  drafts: Awaited<ReturnType<PlatformLogicService["listDrafts"]>>;
  runs: LogicFunctionRunRecord[];
  runHistoryDiagnostic?: string;
}

async function loadWorkflowLineageLogicSources(
  logicService: PlatformLogicService | null | undefined,
  scope: PlatformProjectContextFilters & PlatformTenantScope
): Promise<WorkflowLineageLogicSources> {
  if (!logicService) return { functions: [], drafts: [], runs: [] };

  const listFunctions = logicService.listFunctions;
  const hasDirectFunctionCatalog = typeof listFunctions === "function";
  const [functions, drafts] = await Promise.all([
    hasDirectFunctionCatalog
      ? listFunctions(scope)
      : logicService.registry(scope).then((registry) => registry.functions),
    typeof logicService.listDrafts === "function"
      ? logicService.listDrafts(500, scope)
      : []
  ]);
  const requiresRunHistory = !hasDirectFunctionCatalog
    || functions.some((definition) => definition.blocks.some((block) => block.kind === "use_llm"));
  if (!requiresRunHistory || typeof logicService.listRuns !== "function") return { functions, drafts, runs: [] };
  try {
    return {
      functions,
      drafts,
      runs: await logicService.listRuns(WORKFLOW_LINEAGE_LOGIC_RUN_LIMIT, scope)
    };
  } catch (error) {
    return {
      functions,
      drafts,
      runs: [],
      runHistoryDiagnostic: `Logic run history unavailable; AIP usage is not shown (${error instanceof Error ? error.message : "unknown error"}).`
    };
  }
}

function workflowLineageText(locale: string, translations: { en: string; zh: string; ja: string; de?: string }): string {
  const language = locale.toLowerCase().split("-")[0];
  if (language === "zh") return translations.zh;
  if (language === "ja") return translations.ja;
  if (language === "de") return translations.de ?? translations.en;
  return translations.en;
}

function recordValue(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Workflow Lineage node ids are the graph's stable identity contract. Runtime
 * registries can temporarily contain the same resource twice while a draft or
 * overlay is being reconciled; projecting both entries would produce duplicate
 * React keys and make the graph nondeterministic. Keep the first authoritative
 * record and ignore later copies with the same resource id.
 */
function uniqueRecordsById<T>(records: readonly T[], idFor: (record: T, index: number) => string): T[] {
  const seen = new Set<string>();
  return records.filter((record, index) => {
    const id = idFor(record, index);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

function objectLinkEditEvidencePaths(payload: unknown, linkTypeId: string): string[] {
  const draft = recordValue(payload);
  if (!draft) return [];
  const paths: string[] = [];
  const workingState = recordValue(draft.ontologyWorkingState);
  const affectedResources = Array.isArray(workingState?.affectedResources)
    ? workingState.affectedResources
    : [];
  affectedResources.forEach((candidate, index) => {
    const resource = recordValue(candidate);
    if (resource?.kind === "link_type" && stringValue(resource.id) === linkTypeId) {
      paths.push(`ontologyWorkingState.affectedResources[${index}].id`);
    }
  });
  const draftPayload = recordValue(draft.payload);
  const linkChangeImpact = recordValue(draftPayload?.linkChangeImpact);
  if (stringValue(linkChangeImpact?.linkTypeId) === linkTypeId) {
    paths.push("payload.linkChangeImpact.linkTypeId");
  }
  return [...new Set(paths)];
}

function workflowLineageAipUsageForRuns(
  runs: LogicFunctionRunRecord[],
  modelIdsByFunction: ReadonlyMap<string, string[]>,
  filterModelId?: string
): WorkflowLineageAipUsage {
  const generatedAt = nowIso();
  const series = new Map<string, WorkflowLineageAipUsage["series"][number]>();
  const relevantRuns = new Map<string, LogicFunctionRunRecord>();
  const modelIds = new Set<string>();
  let successfulRequests = 0;
  let attemptedRequests = 0;
  let rateLimitedRequests = 0;
  let successfulTokens = 0;
  let attemptedTokens = 0;
  let rateLimitedTokens = 0;

  for (const run of runs) {
    const definitionModelIds = modelIdsByFunction.get(run.functionId) ?? [];
    for (const block of run.blocks.filter((candidate) => candidate.kind === "use_llm")) {
      const blockModelId = block.tokenUsage?.model ?? (definitionModelIds.length === 1 ? definitionModelIds[0] : undefined);
      if (filterModelId && blockModelId !== filterModelId) continue;
      relevantRuns.set(run.runId, run);
      if (blockModelId) modelIds.add(blockModelId);
      attemptedRequests += 1;
      const rateLimited = [...(block.diagnostics ?? []), ...run.problems]
        .filter((problem) => !problem.blockId || problem.blockId === block.blockId)
        .some((problem) => /rate[_ -]?limit|\b429\b/i.test(`${problem.code} ${problem.message}`));
      if (rateLimited) rateLimitedRequests += 1;
      if (block.status === "completed" && !rateLimited) successfulRequests += 1;
      const blockTokens = block.tokenUsage?.totalTokens ?? 0;
      attemptedTokens += blockTokens;
      if (rateLimited) rateLimitedTokens += blockTokens;
      if (block.status === "completed" && !rateLimited) successfulTokens += blockTokens;
      const timestamp = run.startedAt.slice(0, 10);
      const point = series.get(timestamp) ?? {
        timestamp: `${timestamp}T00:00:00.000Z`,
        successfulRequests: 0,
        attemptedRequests: 0,
        rateLimitedRequests: 0,
        successfulTokens: 0,
        attemptedTokens: 0,
        rateLimitedTokens: 0,
        tokens: 0
      };
      point.attemptedRequests += 1;
      point.successfulRequests += block.status === "completed" && !rateLimited ? 1 : 0;
      point.rateLimitedRequests += rateLimited ? 1 : 0;
      point.attemptedTokens += blockTokens;
      point.rateLimitedTokens += rateLimited ? blockTokens : 0;
      point.successfulTokens += block.status === "completed" && !rateLimited ? blockTokens : 0;
      point.tokens += blockTokens;
      series.set(timestamp, point);
    }
  }

  const scopedRuns = Array.from(relevantRuns.values());
  const durations = scopedRuns.flatMap((run) => {
    if (!run.completedAt) return [];
    const duration = Date.parse(run.completedAt) - Date.parse(run.startedAt);
    return Number.isFinite(duration) && duration >= 0 ? [duration] : [];
  }).sort((left, right) => left - right);
  const timestamps = scopedRuns.flatMap((run) => [run.startedAt, run.completedAt].filter((value): value is string => Boolean(value))).sort();
  return {
    sourceContract: "logic.run_history",
    generatedAt,
    ...(timestamps[0] ? { windowStart: timestamps[0] } : {}),
    ...(timestamps.at(-1) ? { windowEnd: timestamps.at(-1) } : {}),
    runCount: scopedRuns.length,
    successfulRuns: scopedRuns.filter((run) => run.status === "completed").length,
    failedRuns: scopedRuns.filter((run) => run.status === "failed" || run.status === "blocked").length,
    ...(durations.length ? { p95DurationMs: durations[Math.max(0, Math.ceil(durations.length * 0.95) - 1)] } : {}),
    modelIds: Array.from(modelIds).sort(),
    successfulRequests,
    attemptedRequests,
    rateLimitedRequests,
    successfulTokens,
    attemptedTokens,
    rateLimitedTokens,
    tokens: attemptedTokens,
    series: Array.from(series.values()).sort((left, right) => left.timestamp.localeCompare(right.timestamp))
  };
}

type FunctionSignature = Array<{ id: string; type: string; required: boolean }>;
type WorkshopFunctionUpgradeProjection = {
  widgetId: string;
  functionId: string;
  currentVersion: string;
  latestVersion: string;
  latestTitle: string;
  compatibility: "compatible" | "breaking" | "unknown";
  reasons: string[];
  canUpgrade: boolean;
  latestInputSignature?: FunctionSignature;
  latestOutputSignature?: FunctionSignature;
};

function logicFunctionSignature(parameters: readonly { id: string; type: string; required: boolean }[]): FunctionSignature {
  return parameters.map((parameter) => ({ id: parameter.id, type: parameter.type, required: parameter.required }));
}

function workshopFunctionCompatibility({
  currentInputs,
  currentOutputs,
  latestInputs,
  latestOutputs
}: {
  currentInputs?: FunctionSignature;
  currentOutputs?: FunctionSignature;
  latestInputs: FunctionSignature;
  latestOutputs: FunctionSignature;
}): { compatibility: "compatible" | "breaking" | "unknown"; reasons: string[] } {
  if (!currentInputs || !currentOutputs) return { compatibility: "unknown", reasons: ["Stored interface snapshot is unavailable."] };
  const reasons: string[] = [];
  const latestInputById = new Map(latestInputs.map((parameter) => [parameter.id, parameter]));
  const currentInputById = new Map(currentInputs.map((parameter) => [parameter.id, parameter]));
  const latestOutputById = new Map(latestOutputs.map((parameter) => [parameter.id, parameter]));
  currentInputs.forEach((parameter) => {
    const latest = latestInputById.get(parameter.id);
    if (!latest) reasons.push(`Input '${parameter.id}' was removed.`);
    else if (latest.type !== parameter.type) reasons.push(`Input '${parameter.id}' changed from ${parameter.type} to ${latest.type}.`);
  });
  latestInputs.forEach((parameter) => {
    if (parameter.required && !currentInputById.has(parameter.id)) reasons.push(`Required input '${parameter.id}' was added.`);
  });
  currentOutputs.forEach((parameter) => {
    const latest = latestOutputById.get(parameter.id);
    if (!latest) reasons.push(`Output '${parameter.id}' was removed.`);
    else if (latest.type !== parameter.type) reasons.push(`Output '${parameter.id}' changed from ${parameter.type} to ${latest.type}.`);
  });
  return reasons.length
    ? { compatibility: "breaking", reasons }
    : { compatibility: "compatible", reasons: [] };
}

function exactReferencePathsById(
  value: unknown,
  referenceIds: ReadonlySet<string>
): Map<string, string[]> {
  const pathsById = new Map<string, string[]>();
  const visited = new WeakSet<object>();

  function addPath(referenceId: string, path: string): void {
    const paths = pathsById.get(referenceId) ?? [];
    if (paths.length >= 12 || paths.includes(path)) return;
    paths.push(path);
    pathsById.set(referenceId, paths);
  }

  function visit(candidate: unknown, path: string, depth: number): void {
    if (depth > 9 || candidate == null) return;
    if (typeof candidate === "string") {
      const referenceId = candidate.trim();
      if (referenceIds.has(referenceId)) addPath(referenceId, path || "value");
      return;
    }
    if (typeof candidate !== "object") return;
    if (visited.has(candidate)) return;
    visited.add(candidate);
    if (Array.isArray(candidate)) {
      candidate.forEach((item, index) => visit(item, `${path}[${index}]`, depth + 1));
      return;
    }
    Object.entries(candidate as Record<string, unknown>).forEach(([key, item]) => {
      const nextPath = path ? `${path}.${key}` : key;
      if (referenceIds.has(key)) addPath(key, nextPath);
      visit(item, nextPath, depth + 1);
    });
  }

  visit(value, "", 0);
  return pathsById;
}

function exactReferencePaths(value: unknown, referenceId: string): string[] {
  return exactReferencePathsById(value, new Set([referenceId])).get(referenceId) ?? [];
}

function downstreamNodeIds(startNodeId: string, edges: readonly WorkflowLineageEdge[]): Set<string> {
  const downstream = new Set<string>();
  const queue = [startNodeId];
  while (queue.length) {
    const current = queue.shift()!;
    edges.filter((edge) => edge.from === current).forEach((edge) => {
      if (edge.to === startNodeId || downstream.has(edge.to)) return;
      downstream.add(edge.to);
      queue.push(edge.to);
    });
  }
  return downstream;
}

function propertyProvenanceForObjectNode({
  edges,
  locale,
  node: objectNode,
  nodes,
  objectType
}: {
  edges: readonly WorkflowLineageEdge[];
  locale: string;
  node: WorkflowLineageNode;
  nodes: readonly WorkflowLineageNode[];
  objectType: OntologyObject;
}): WorkflowLineagePropertyProvenance[] {
  const sourceNodeIds = edges
    .filter((edge) => edge.to === objectNode.id)
    .map((edge) => edge.from)
    .filter((nodeId, index, values) => values.indexOf(nodeId) === index);
  const downstream = downstreamNodeIds(objectNode.id, edges);
  const candidateNodes = nodes.filter((candidate) => downstream.has(candidate.id));

  return (objectType.properties ?? []).map((property) => {
    const usages: WorkflowLineagePropertyUsage[] = [];
    const declaredPaths = [
      ...(objectType.primaryKey === property.id ? ["primaryKey"] : []),
      ...(objectType.displayField === property.id ? ["displayField"] : [])
    ];
    if (declaredPaths.length) {
      usages.push({
        nodeId: objectNode.id,
        nodeLabel: objectNode.label,
        nodeKind: objectNode.kind,
        count: declaredPaths.length,
        paths: declaredPaths,
        confidence: "declared"
      });
    }
    candidateNodes.forEach((candidate) => {
      const paths = exactReferencePaths(candidate.payload, property.id);
      if (!paths.length) return;
      usages.push({
        nodeId: candidate.id,
        nodeLabel: candidate.label,
        nodeKind: candidate.kind,
        count: paths.length,
        paths,
        confidence: "derived"
      });
    });
    return {
      propertyId: property.id,
      label: localized(property.label, locale) ?? property.id,
      type: property.type ?? "unknown",
      required: property.required === true,
      ...(property.sourceField ? { sourceField: property.sourceField } : {}),
      sourceNodeIds,
      sourceContract: property.sourceField
        ? "ontology.object_type.properties.sourceField"
        : "ontology.object_type.properties",
      usageCount: usages.reduce((total, usage) => total + usage.count, 0),
      usages
    };
  });
}

export function columnProvenanceForObjectNode({
  edges,
  locale,
  node: objectNode,
  nodes,
  objectType
}: {
  edges: readonly WorkflowLineageEdge[];
  locale: string;
  node: WorkflowLineageNode;
  nodes: readonly WorkflowLineageNode[];
  objectType: OntologyObject;
}): WorkflowLineageColumnProvenance[] {
  const incomingNodeIds = edges
    .filter((candidate) => candidate.to === objectNode.id)
    .map((candidate) => candidate.from)
    .filter((nodeId, index, values) => values.indexOf(nodeId) === index);
  const sourceNodes = incomingNodeIds
    .map((nodeId) => nodes.find((candidate) => candidate.id === nodeId))
    .filter((candidate): candidate is WorkflowLineageNode => Boolean(candidate));

  return (objectType.properties ?? []).map((property) => {
    const output = {
      nodeId: objectNode.id,
      columnId: property.id,
      label: localized(property.label, locale) ?? property.id,
      type: property.type ?? "unknown"
    };
    const sourceColumnId = property.sourceField?.trim();
    const inputs = sourceColumnId
      ? sourceNodes.map((sourceNode) => ({
        nodeId: sourceNode.id,
        columnId: sourceColumnId,
        label: sourceColumnId,
        type: property.type ?? "unknown"
      }))
      : [];
    return {
      output,
      inputs,
      transformation: sourceColumnId
        ? { kind: sourceColumnId === property.id ? "identity" : "renamed" }
        : { kind: "unknown" },
      sourceContract: sourceColumnId
        ? "ontology.object_type.properties.sourceField"
        : "ontology.object_type.properties",
      confidence: sourceColumnId ? "declared" : "unknown"
    };
  });
}

function actionTypeIdFromDraft(draft: FoundryConfigDraftRecord): string {
  return stringValue(recordValue(draft.payload)?.id) || draft.draftId;
}

function actionDraftsByActionTypeId(drafts: readonly FoundryConfigDraftRecord[]): Map<string, FoundryConfigDraftRecord> {
  const byActionTypeId = new Map<string, FoundryConfigDraftRecord>();
  drafts
    .filter((draft) => draft.kind === "action_type" && draft.status !== "rejected")
    .slice()
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.draftId.localeCompare(left.draftId))
    .forEach((draft) => {
      const actionTypeId = actionTypeIdFromDraft(draft);
      if (!byActionTypeId.has(actionTypeId)) byActionTypeId.set(actionTypeId, draft);
    });
  return byActionTypeId;
}

export interface WorkflowLineageBuildOptions {
  workflowName?: string;
  settings?: WorkflowLineageSettings;
  relationships?: WorkflowLineageRelationships;
  scope?: PlatformWorkflowLineageReadScope;
  artifactResourceId?: string;
}

export async function buildWorkflowLineage(
  runtime: PlatformRuntime,
  locale = "en-US",
  options: WorkflowLineageBuildOptions = {}
): Promise<WorkflowLineageResponse> {
  const generatedAt = nowIso();
  const scope = options.scope ?? {};
  const metadata = await runtime.metadata();
  const dataConnectionService = runtime.capabilities.getService("dataConnection");
  const ontologyService = runtime.capabilities.getService("ontology");
  const actionService = runtime.capabilities.getService("actions");
  const toolService = runtime.capabilities.getService("tools");
  const foundryConfigService = runtime.capabilities.getService("foundryConfig");
  const workshopService = runtime.capabilities.getService("workshop");
  const logicService = runtime.capabilities.getService("logic");
  const modelResourceService = runtime.capabilities.getService("modelResources");

  const [dataConnection, ontology, actionRegistry, branchDrafts, workshopDrafts, workshopPublishedApps, logicSources, modelResources, artifactGraph] = await Promise.all([
    dataConnectionService ? dataConnectionService.registry(scope) as Promise<DataConnectionRegistryResponse | null> : null,
    ontologyService ? ontologyService.registry(scope) : null,
    actionService ? actionRegistryForScopeWithOverlays({
      actions: actionService,
      foundryConfig: foundryConfigService ?? undefined
    }, scope).then(({ registry }) => registry) : null,
    foundryConfigService ? listWorkflowLineageBranchDrafts(foundryConfigService, scope) : [] as FoundryConfigDraftRecord[],
    workshopService ? workshopService.listDrafts(scope) : [] as WorkshopDraftRecord[],
    workshopService ? workshopService.listPublishedApps(scope) : [] as WorkshopPublishedAppRecord[],
    logicService
      ? loadWorkflowLineageLogicSources(logicService, scope)
      : { functions: [], drafts: [], runs: [] } as WorkflowLineageLogicSources,
    modelResourceService ? modelResourceService.registry(scope) : null,
    options.artifactResourceId
      ? readPublishedArtifactLineage(runtime.capabilities.getService("projects"), scope, options.artifactResourceId)
      : null
  ]);
  const { functions: logicFunctions, drafts: logicDrafts, runs: logicRuns, runHistoryDiagnostic } = logicSources;
  const canViewActionType = scope.canViewActionType;
  const actions = actionRegistry && canViewActionType
    ? { ...actionRegistry, actionTypes: actionRegistry.actionTypes.filter((action) => canViewActionType(action.id)) }
    : actionRegistry;
  const drafts = canViewActionType
    ? branchDrafts.filter((draft) => draft.kind !== "action_type" || canViewActionType(actionTypeIdFromDraft(draft)))
    : branchDrafts;

  const objects = uniqueRecordsById(
    (ontology?.objectTypes ?? []) as OntologyObject[],
    (objectType, index) => stringValue(objectType.id) || `object-${index}`
  );
  const ontologyLinks = (ontology?.links ?? []) as OntologyLinkDefinition[];
  // Raw Data Connection sources and syncs belong to Pipeline Builder/Data Lineage.
  // Workflow Lineage starts at Ontology resources and follows the workflow dependencies
  // built on top of them. Keep the scoped registry read for governed availability
  // provenance, but do not materialize those pipeline resources in this graph.
  const workshopBindings = buildWorkshopBindings({
    ontology: ontology ? { registry: () => ontology } : undefined,
    actions: actions ? { registry: () => actions } : undefined,
    tools: toolService,
    projectId: scope.projectId,
    locale
  });
  const bindingByObjectType = new Map(workshopBindings.objects.map((binding) => [binding.objectTypeId, binding]));
  const visibleObjectBindings = objects
    .map((objectType, index) => bindingByObjectType.get(objectType.id ?? `object-${index}`))
    .filter((binding): binding is NonNullable<typeof binding> => Boolean(binding));
  const allActionTypes = (actions?.actionTypes ?? []) as ActionRecord[];
  const actionDraftByActionTypeId = actionDraftsByActionTypeId(drafts);
  const actionBoundFunctionIdByActionTypeId = new Map<string, string>();
  const boundActionIds = new Set(
    visibleObjectBindings.flatMap((binding) => binding.actions.map((action) => action.actionTypeId))
  );
  const boundToolboxIds = new Set(
    visibleObjectBindings.flatMap((binding) => binding.toolboxes.map((toolbox) => toolbox.toolboxId))
  );
  const actionTypes = [
    ...allActionTypes.filter((action, index) => boundActionIds.has(action.id ?? `action-${index}`))
  ];
  const selectedActionIds = new Set(actionTypes.map((action, index) => action.id ?? `action-${index}`));
  const actionById = new Map(actionTypes.map((action, index) => [action.id ?? `action-${index}`, action]));
  const nodes: WorkflowLineageNode[] = [];
  const edges: WorkflowLineageEdge[] = [];
  const edgeIds = new Set<string>();

  function addEdge(nextEdge: WorkflowLineageEdge): void {
    if (edgeIds.has(nextEdge.id)) return;
    edgeIds.add(nextEdge.id);
    edges.push(nextEdge);
  }

  objects.forEach((objectType, index) => {
    const objectId = objectType.id ?? `object-${index}`;
    nodes.push(node({
      id: ontologyNodeId(objectId),
      kind: "ontology",
      label: objectName(objectType, locale),
      subtitle: objectType.category ?? "ontology object",
      status: objectType.localDraft ? "draft" : "ready",
      x: 590,
      y: 96 + index * 104,
      // Workflow Lineage uses the icon configured on the Ontology object type;
      // only fall back to the generic cube when the registry has no icon.
      icon: objectType.icon?.trim() || kindIcons.ontology,
      branchState: objectType.localDraft ? "onBranch" : "live",
      payload: objectType,
      sourceContract: "ontology.object_type",
      confidence: "declared"
    }));
  });

  actionTypes.forEach((action, index) => {
    const actionId = action.id ?? `action-${index}`;
    const workshopBindings = visibleObjectBindings
      .filter((binding) => binding.actions.some((candidate) => candidate.actionTypeId === actionId))
      .map((binding) => ({
        objectTypeId: binding.objectTypeId,
        toolboxIds: binding.toolboxes
          .map((toolbox) => toolbox.toolboxId)
          .filter((toolboxId) => boundToolboxIds.has(toolboxId))
      }));
    const actionDraft = actionDraftByActionTypeId.get(actionId);
    const actionDraftOnBranch = Boolean(actionDraft && actionDraft.status !== "published");
    const actionProjectId = actionDraft?.projectId ?? action.projectId ?? scope.projectId;
    const actionResourceId = actionDraft?.resourceId ?? action.resourceId;
    const actionResourceType = actionDraft?.resourceType ?? action.resourceType;
    const actionResourceName = actionDraft?.resourceName ?? action.resourceName ?? actionName(action);
    const actionSourcePayload = recordValue(actionDraft?.payload);
    const actionExecutor = recordValue(actionSourcePayload?.executor);
    const actionFunction = recordValue(actionExecutor?.function);
    const boundFunctionId = stringValue(actionFunction?.functionId);
    const boundFunctionVersion = stringValue(actionFunction?.version);
    const latestFunction = boundFunctionId
      ? logicFunctions.find((candidate) => candidate.id === boundFunctionId)
      : undefined;
    const latestFunctionVersion = stringValue(latestFunction?.version);
    if (boundFunctionId) actionBoundFunctionIdByActionTypeId.set(actionId, boundFunctionId);
    nodes.push(node({
      id: actionNodeId(actionId),
      kind: "action",
      label: actionName(action),
      subtitle: action.executionMode ?? (action.writeCapable ? "write action" : "read action"),
      status: actionDraftOnBranch ? statusFromString(actionDraft?.status) : action.approvalRequired ? "partial" : "ready",
      x: 850,
      y: 130 + index * 116,
      icon: kindIcons.action,
      branchState: actionDraft ? branchStateFromStatus(actionDraft.status) : action.approvalRequired ? "changed" : "live",
      resourceId: actionResourceId,
      actionRule: workflowLineageActionRule(action, actionDraft?.payload),
      payload: {
        ...action,
        workflowLineageWorkshopBindings: workshopBindings,
        ...(latestFunction ? {
          workflowLineageActionFunction: {
            id: latestFunction.id,
            version: latestFunction.version,
            title: latestFunction.title,
            source: latestFunction.source
          }
        } : {}),
        ...(actionDraft && actionProjectId ? {
          workflowLineageGovernance: {
            actionTypeId: actionId,
            sourceDraftId: actionDraft.draftId,
            sourceDraftStatus: actionDraft.status,
            sourceRevision: actionDraft.revision,
            projectId: actionProjectId,
            resourceId: actionResourceId,
            resourceType: actionResourceType,
            resourceName: actionResourceName,
            sourcePayload: actionDraft.payload,
            ...(boundFunctionId && boundFunctionVersion && latestFunctionVersion ? {
              functionUpgrade: {
                functionId: boundFunctionId,
                currentVersion: boundFunctionVersion,
                latestVersion: latestFunctionVersion,
                latestTitle: localized(latestFunction?.title, locale) ?? boundFunctionId,
                autoUpgrade: actionFunction?.autoUpgrade === true,
                canUpgrade: actionFunction?.autoUpgrade !== true && boundFunctionVersion !== latestFunctionVersion
              }
            } : {}),
            canUpdateSubmissionCriteria: true
          }
        } : {})
      },
      sourceContract: "action_type.registry",
      confidence: "declared"
    }));
  });

  const publishedWorkshopByDraftId = new Map(workshopPublishedApps.map((published) => [published.draftId, published]));
  const visibleWorkshopDrafts = workshopDrafts;
  // A published Workshop application can outlive the editable draft record.
  // It is still an official Workflow Lineage resource and must remain discoverable.
  const publishedOnlyWorkshopApps = workshopPublishedApps.filter(
    (published) => !visibleWorkshopDrafts.some((draft) => draft.draftId === published.draftId)
  );
  visibleWorkshopDrafts.forEach((draft, index) => {
    const published = publishedWorkshopByDraftId.get(draft.draftId);
    const publishState = !published
      ? "unpublished"
      : draft.version > published.draftVersion ? "unpublished_changes" : "latest_published";
    const functionBindings = [
      ...draft.payload.widgets.flatMap((widget) => {
        const functionId = stringValue(widget.configuration.functionId);
        const functionVersion = stringValue(widget.configuration.functionVersion);
        if (!functionId || !functionVersion) return [];
        return [{
          widgetId: widget.id,
          functionId,
          functionVersion,
          functionInputSignature: Array.isArray(widget.configuration.functionInputSignature)
            ? widget.configuration.functionInputSignature as WorkshopFunctionParameterSignature[]
            : undefined,
          functionOutputSignature: Array.isArray(widget.configuration.functionOutputSignature)
            ? widget.configuration.functionOutputSignature as WorkshopFunctionParameterSignature[]
            : undefined
        }];
      }),
      ...draft.payload.variables.flatMap((variable) =>
        variable.definition.kind === "function" && variable.definition.functionVersion
          ? [{
              widgetId: variable.id,
              functionId: variable.definition.functionId,
              functionVersion: variable.definition.functionVersion,
              functionInputSignature: undefined,
              functionOutputSignature: undefined
            }]
          : []
      )
    ];
    const functionUpgrades = functionBindings.flatMap<WorkshopFunctionUpgradeProjection>((binding) => {
      const latest = logicFunctions.find((definition) => definition.id === binding.functionId);
      if (!latest) return [{
        widgetId: binding.widgetId,
        functionId: binding.functionId,
        currentVersion: binding.functionVersion,
        latestVersion: binding.functionVersion,
        latestTitle: binding.functionId,
        compatibility: "unknown" as const,
        reasons: ["Function is not available in the current Logic registry."],
        canUpgrade: false
      }];
      const latestInputs = logicFunctionSignature(latest.inputs);
      const latestOutputs = logicFunctionSignature(latest.outputs);
      const compatibility = workshopFunctionCompatibility({
        currentInputs: binding.functionInputSignature,
        currentOutputs: binding.functionOutputSignature,
        latestInputs,
        latestOutputs
      });
      return [{
        widgetId: binding.widgetId,
        functionId: binding.functionId,
        currentVersion: binding.functionVersion,
        latestVersion: latest.version,
        latestTitle: localized(latest.title, locale) ?? latest.id,
        compatibility: compatibility.compatibility,
        reasons: compatibility.reasons,
        canUpgrade: binding.functionVersion !== latest.version,
        latestInputSignature: latestInputs,
        latestOutputSignature: latestOutputs
      }];
    });
    nodes.push(node({
      id: workshopNodeId(draft.draftId),
      kind: "workshop",
      label: draft.title,
      subtitle: publishState === "latest_published"
        ? `Published v${published?.version ?? 1}`
        : publishState === "unpublished_changes" ? `Draft v${draft.version} has unpublished changes` : `Draft v${draft.version} is unpublished`,
      status: publishState === "latest_published" ? "ready" : "partial",
      x: 1110,
      y: 64 + index * 116,
      icon: kindIcons.workshop,
      branchState: publishState === "latest_published" ? "live" : "changed",
      resourceId: draft.resourceId,
      payload: {
        ...draft,
        workflowLineagePublication: {
          state: publishState,
          publishable: Boolean(draft.resourceId),
          publishedVersion: published?.version,
          publishedDraftVersion: published?.draftVersion
        },
        workflowLineageFunctionUpgrades: functionUpgrades
      },
      sourceContract: "workshop.drafts",
      confidence: "declared"
    }));
  });
  publishedOnlyWorkshopApps.forEach((published, index) => {
    nodes.push(node({
      id: workshopNodeId(published.draftId),
      kind: "workshop",
      label: published.title,
      subtitle: `Published v${published.version}`,
      status: "ready",
      x: 1110,
      y: 64 + (visibleWorkshopDrafts.length + index) * 116,
      icon: kindIcons.workshop,
      branchState: "live",
      resourceId: published.resourceId,
      payload: {
        ...published,
        workflowLineagePublication: {
          state: "latest_published",
          publishable: false,
          publishedVersion: published.version,
          publishedDraftVersion: published.draftVersion
        }
      },
      sourceContract: "workshop.published_apps",
      confidence: "declared"
    }));
  });
  const workshopNodeCount = visibleWorkshopDrafts.length + publishedOnlyWorkshopApps.length;
  const visibleLogicFunctions = logicFunctions
    .filter((definition) => !scope.projectId || !definition.projectBinding?.projectId || definition.projectBinding.projectId === scope.projectId);
  const modelIdsByFunction = new Map(visibleLogicFunctions.map((definition) => [
    definition.id,
    Array.from(new Set(definition.blocks
      .filter((block) => block.kind === "use_llm" && block.model)
      .map((block) => block.model!)))
  ]));
  visibleLogicFunctions.forEach((definition, index) => {
    const modelIds = modelIdsByFunction.get(definition.id) ?? [];
    const usage = workflowLineageAipUsageForRuns(
      logicRuns.filter((run) => run.functionId === definition.id),
      modelIdsByFunction
    );
    const writableDraft = logicDrafts
      .filter((draft) => draft.publishedFunctionId === definition.id || draft.definition.id === definition.id)
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.draftId.localeCompare(left.draftId))[0];
    nodes.push(node({
      id: logicNodeId(definition.id),
      kind: "aip",
      label: localized(definition.title, locale) ?? definition.id,
      subtitle: `v${definition.version} · ${modelIds.length} model${modelIds.length === 1 ? "" : "s"}`,
      status: definition.status === "deprecated" ? "partial" : "ready",
      x: workshopNodeCount ? 1370 : 1110,
      y: 64 + index * 116,
      icon: kindIcons.aip,
      branchState: "live",
      resourceId: definition.projectBinding?.resourceId,
      payload: {
        ...definition,
        workflowLineageLogic: {
          functionId: definition.id,
          version: definition.version,
          projectId: definition.projectBinding?.projectId,
          resourceId: definition.projectBinding?.resourceId,
          modelIds,
          usage
        },
        workflowLineageModelReplacement: {
          modelIds,
          canReplaceModels: Boolean(writableDraft?.projectId && writableDraft.resourceId),
          ...(writableDraft ? {
            draftId: writableDraft.draftId,
            projectId: writableDraft.projectId,
            resourceId: writableDraft.resourceId,
            sourceDefinition: writableDraft.definition,
            config: writableDraft.config,
            inputDrafts: writableDraft.inputDrafts,
            status: writableDraft.status
          } : {})
        }
      },
      sourceContract: "logic.registry",
      confidence: "declared"
    }));
  });

  const nodeIds = new Set(nodes.map((candidate) => candidate.id));
  workflowLineageLogicDependencies(visibleLogicFunctions, nodeIds).forEach(addEdge);
  const workshopLineagePayloads = [
    ...visibleWorkshopDrafts.map((draft) => ({
      draftId: draft.draftId,
      payload: draft.payload,
      sourceContractPrefix: "workshop.draft.payload"
    })),
    ...publishedOnlyWorkshopApps.map((published) => ({
      draftId: published.draftId,
      payload: published.payload,
      sourceContractPrefix: "workshop.published_app.payload"
    }))
  ];
  workshopLineagePayloads.forEach(({ draftId, payload, sourceContractPrefix }) => {
    const targetNodeId = workshopNodeId(draftId);
    const targetNode = nodes.find((candidate) => candidate.id === targetNodeId);
    if (!targetNode) return;

    for (const objectTypeId of workshopObjectTypeIds(payload)) {
      const sourceNodeId = ontologyNodeId(objectTypeId);
      if (!nodeIds.has(sourceNodeId)) continue;
      addEdge(edge({
        id: `edge-object-workshop-${objectTypeId}-${draftId}`,
        from: sourceNodeId,
        to: targetNodeId,
        label: "used by",
        relationType: "workshop_uses_object_type",
        branchState: targetNode.branchState,
        sourceContract: `${sourceContractPrefix}.variables.type.objectTypeIds`,
        confidence: "declared"
      }));
    }

    for (const actionTypeId of workshopActionTypeIds(payload)) {
      const sourceNodeId = actionNodeId(actionTypeId);
      if (!nodeIds.has(sourceNodeId)) continue;
      addEdge(edge({
        id: `edge-action-workshop-${actionTypeId}-${draftId}`,
        from: sourceNodeId,
        to: targetNodeId,
        label: "used by",
        relationType: "workshop_uses_action_type",
        branchState: targetNode.branchState,
        sourceContract: `${sourceContractPrefix}.widgets.configuration.actionId`,
        confidence: "declared"
      }));
    }

    for (const functionId of workshopFunctionIds(payload)) {
      const sourceNodeId = logicNodeId(functionId);
      if (!nodeIds.has(sourceNodeId)) continue;
      const declaredByWidget = payload.widgets.some(
        (widget) => stringValue(widget.configuration.functionId) === functionId
      );
      addEdge(edge({
        id: `edge-function-workshop-${functionId}-${draftId}`,
        from: sourceNodeId,
        to: targetNodeId,
        label: "used by",
        relationType: "workshop_uses_function",
        branchState: targetNode.branchState,
        sourceContract: declaredByWidget
          ? `${sourceContractPrefix}.widgets.configuration.functionId`
          : `${sourceContractPrefix}.variables.definition.functionId`,
        confidence: "declared"
      }));
    }
  });
  const visibleModelIds = Array.from(new Set(Array.from(modelIdsByFunction.values()).flat())).sort();
  const modelAssetById = new Map((modelResources?.assets ?? []).flatMap((asset) => [
    [asset.assetId, asset] as const,
    [asset.providerModel, asset] as const
  ]));
  visibleModelIds.forEach((modelId, index) => {
    const usage = workflowLineageAipUsageForRuns(logicRuns, modelIdsByFunction, modelId);
    const modelAsset = modelAssetById.get(modelId);
    nodes.push(node({
      id: modelNodeId(modelId),
      kind: "model",
      label: modelId,
      subtitle: `${usage.attemptedRequests} requests · ${usage.tokens} tokens`,
      status: usage.rateLimitedRequests ? "partial" : "ready",
      x: 1630,
      y: 64 + index * 116,
      icon: kindIcons.model,
      branchState: "live",
      payload: {
        modelId,
        ...(modelAsset ? { workflowLineageModel: modelAsset } : {}),
        workflowLineageAipUsage: usage
      },
      sourceContract: "logic.run_history",
      confidence: "declared",
      diagnostics: usage.rateLimitedRequests ? [`${usage.rateLimitedRequests} rate-limited model request(s).`] : []
    }));
  });
  const branchResources = drafts.length ? branchResourcesFromDrafts(drafts) : [];

  branchResources.forEach((resource, index) => {
    nodes.push(node({
      id: branchResourceNodeId(resource.id),
      kind: "draft",
      label: resource.name,
      subtitle: `${resource.kind} - ${resource.change}`,
      status: resource.status,
      x: 610,
      y: 596 + index * 82,
      icon: kindIcons.draft,
      branchState: branchResourceState(resource),
      resourceId: resource.id,
      payload: resource.payload ?? resource,
      sourceContract: "foundry_config.drafts",
      confidence: "declared"
    }));
  });

  const linkIdByReference = new Map<string, string>();
  ontologyLinks.forEach((link) => {
    linkIdByReference.set(link.id, link.id);
    if (link.rid) linkIdByReference.set(link.rid, link.id);
  });
  const linkReferencePathsByLinkId = new Map<string, Map<string, string[]>>();
  if (linkIdByReference.size) {
    const referenceIds = new Set(linkIdByReference.keys());
    nodes.forEach((candidate) => {
      exactReferencePathsById(candidate.payload, referenceIds).forEach((paths, referenceId) => {
        const linkId = linkIdByReference.get(referenceId);
        if (!linkId) return;
        const pathsByNode = linkReferencePathsByLinkId.get(linkId) ?? new Map<string, string[]>();
        pathsByNode.set(candidate.id, [...new Set([...(pathsByNode.get(candidate.id) ?? []), ...paths])]);
        linkReferencePathsByLinkId.set(linkId, pathsByNode);
      });
    });
  }

  ontologyLinks.forEach((link) => {
    const fromNodeId = ontologyNodeId(link.from);
    const toNodeId = ontologyNodeId(link.to);
    const endpointNodes = [fromNodeId, toNodeId]
      .filter((nodeId, index, values) => values.indexOf(nodeId) === index)
      .map((nodeId) => nodes.find((candidate) => candidate.id === nodeId))
      .filter((candidate): candidate is WorkflowLineageNode => Boolean(candidate));
    if (!nodes.some((candidate) => candidate.id === fromNodeId)
      || !nodes.some((candidate) => candidate.id === toNodeId)) return;

    const declaredUsages = endpointNodes.map((candidate) => ({
      nodeId: candidate.id,
      nodeLabel: candidate.label,
      nodeKind: candidate.kind,
      paths: [candidate.id === fromNodeId ? "from" : "to"],
      confidence: "declared" as const,
      edited: false
    }));
    const referencedUsages = nodes.flatMap((candidate) => {
      if (endpointNodes.some((endpoint) => endpoint.id === candidate.id)) return [];
      const uniquePaths = linkReferencePathsByLinkId.get(link.id)?.get(candidate.id) ?? [];
      if (!uniquePaths.length) return [];
      const editEvidencePaths = candidate.kind === "draft"
        ? objectLinkEditEvidencePaths(candidate.payload, link.id)
        : [];
      if (candidate.kind === "draft" && !editEvidencePaths.length) return [];
      return [{
        nodeId: candidate.id,
        nodeLabel: candidate.label,
        nodeKind: candidate.kind,
        paths: candidate.kind === "draft" ? editEvidencePaths : uniquePaths,
        confidence: "derived" as const,
        edited: editEvidencePaths.length > 0
      }];
    });
    const usages = [...declaredUsages, ...referencedUsages];
    addEdge(edge({
      id: `edge-object-link-${link.id}`,
      from: fromNodeId,
      to: toNodeId,
      label: localized(link.label, locale) ?? link.id,
      relationType: "ontology_object_link",
      branchState: branchStateFromStatus(link.developmentStatus),
      objectLink: {
        linkTypeId: link.id,
        fromObjectTypeId: link.from,
        toObjectTypeId: link.to,
        cardinality: link.cardinality,
        ...(localized(link.description, locale) ? { description: localized(link.description, locale) } : {}),
        ...(link.joinMethod ? { joinMethod: link.joinMethod } : {}),
        ...(link.sourceProperty ? { sourceProperty: link.sourceProperty } : {}),
        ...(link.targetProperty ? { targetProperty: link.targetProperty } : {}),
        implemented: link.implemented,
        usageCount: usages.length,
        usages
      },
      sourceContract: "ontology.link_type",
      confidence: "declared"
    }));
  });

  objects.forEach((objectType, index) => {
    const objectId = objectType.id ?? `object-${index}`;
    const objectBinding = bindingByObjectType.get(objectId);
    for (const actionBinding of objectBinding?.actions ?? []) {
      if (!selectedActionIds.has(actionBinding.actionTypeId)) continue;
      const action = actionById.get(actionBinding.actionTypeId);
      const relation = actionRelation(actionBinding, action);
      addEdge(edge({
        id: `edge-object-action-${objectId}-${actionBinding.actionTypeId}`,
        from: ontologyNodeId(objectId),
        to: actionNodeId(actionBinding.actionTypeId),
        label: relation.label,
        relationType: relation.relationType,
        branchState: action?.approvalRequired ? "changed" : "live",
        sourceContract: actionBinding.sourceContract,
        confidence: actionBinding.confidence
      }));
    }
  });

  actionTypes.forEach((action, index) => {
    const actionId = action?.id ?? `action-${index}`;
    const boundFunctionId = actionBoundFunctionIdByActionTypeId.get(actionId);
    if (!boundFunctionId) return;
    const boundLogicNodeId = logicNodeId(boundFunctionId);
    if (!nodes.some((item) => item.id === boundLogicNodeId)) return;
    addEdge(edge({
      id: `edge-action-function-${actionId}-${boundFunctionId}`,
      from: actionNodeId(actionId),
      to: boundLogicNodeId,
      label: "uses function",
      relationType: "action_uses_function",
      branchState: action.approvalRequired ? "changed" : "live",
      sourceContract: "action_type.executor.function.functionId",
      confidence: "declared"
    }));
  });
  visibleLogicFunctions.forEach((definition) => {
    for (const modelId of modelIdsByFunction.get(definition.id) ?? []) {
      addEdge(edge({
        id: `edge-logic-model-${definition.id}-${modelId}`,
        from: logicNodeId(definition.id),
        to: modelNodeId(modelId),
        label: "uses model",
        relationType: "logic_uses_language_model",
        branchState: "live",
        sourceContract: "logic.function.blocks.model",
        confidence: "declared"
      }));
    }
  });
  branchResources.forEach((resource) => {
    const resourceNodeId = branchResourceNodeId(resource.id);
    if (!resource.nodeId || !nodes.some((item) => item.id === resource.nodeId)) return;
    addEdge(edge({
      id: `edge-branch-resource-target-${resource.id}`,
      from: resourceNodeId,
      to: resource.nodeId,
      label: resource.status === "draft" ? "drafts" : "changes",
      relationType: "branch_resource_targets_lineage_node",
      branchState: branchResourceState(resource),
      sourceContract: "foundry_config.drafts.nodeId",
      confidence: "declared"
    }));
  });

  const relationships = options.relationships ?? emptyRelationships();
  const relationshipOverlayChanged = relationships.relationships.length > 0 || relationships.removedEdgeIds.length > 0;
  const history: WorkflowLineageHistoryItem[] = [
    ...(relationshipOverlayChanged ? [
      {
        id: "history-relationships",
        title: workflowLineageText(locale, {
          en: "Relationship overlay applied",
          zh: "关系覆盖已应用",
          ja: "関係オーバーレイを適用しました",
          de: "Beziehungsüberlagerung angewendet"
        }),
        detail: workflowLineageText(locale, {
          en: `${relationships.relationships.length} saved relationship(s), ${relationships.removedEdgeIds.length} removed generated edge(s).`,
          zh: `已保存 ${relationships.relationships.length} 条关系，已移除 ${relationships.removedEdgeIds.length} 条生成关系。`,
          ja: `${relationships.relationships.length} 件の関係を保存し、${relationships.removedEdgeIds.length} 件の生成済みエッジを削除しました。`,
          de: `${relationships.relationships.length} Beziehung(en) gespeichert, ${relationships.removedEdgeIds.length} generierte Kante(n) entfernt.`
        }),
        status: "ready" as const,
        createdAt: relationships.updatedAt
      }
    ] : []),
    {
      id: "history-review",
      title: workflowLineageText(locale, {
        en: "Review prepared",
        zh: "评审视图已准备",
        ja: "レビューの準備が完了しました",
        de: "Prüfung vorbereitet"
      }),
      detail: workflowLineageText(locale, {
        en: "Governed lineage resources were prepared for review.",
        zh: "受治理的关系资源已整理到评审视图。",
        ja: "ガバナンス対象の関係リソースをレビュー用に準備しました。",
        de: "Governance-verwaltete Beziehungsressourcen wurden für die Prüfung vorbereitet."
      }),
      status: "draft",
      createdAt: generatedAt
    },
    {
      id: "history-branch",
      title: workflowLineageText(locale, {
        en: "Branch resources resolved",
        zh: "分支资源已解析",
        ja: "ブランチリソースを解決しました",
        de: "Branch-Ressourcen aufgelöst"
      }),
      detail: workflowLineageText(locale, {
        en: `${branchResources.length} branch resource(s) are linked to lineage nodes.`,
        zh: `${branchResources.length} 个分支资源已关联到关系节点。`,
        ja: `${branchResources.length} 件のブランチリソースが関係ノードにリンクされています。`,
        de: `${branchResources.length} Branch-Ressource(n) sind mit Beziehungsknoten verknüpft.`
      }),
      status: branchResources.some((resource) => resource.status === "blocked") ? "blocked" : "ready",
      createdAt: generatedAt
    },
    {
      id: "history-snapshot",
      title: workflowLineageText(locale, {
        en: "Snapshot generated",
        zh: "关系快照已生成",
        ja: "スナップショットを生成しました",
        de: "Snapshot erstellt"
      }),
      detail: workflowLineageText(locale, {
        en: "A lineage snapshot was generated from runtime platform contracts.",
        zh: "已根据运行时平台契约生成关系快照。",
        ja: "ランタイムプラットフォーム契約から関係スナップショットを生成しました。",
        de: "Aus den Laufzeit-Plattformverträgen wurde ein Beziehungs-Snapshot erstellt."
      }),
      status: "ready",
      createdAt: generatedAt
    }
  ];

  const workflowName = options.settings?.workflowName ?? options.workflowName ?? (locale.toLowerCase().startsWith("zh") ? "新工作流" : "New workflow");
  const settings = options.settings ?? {
    workflowName,
    updatedAt: new Date(0).toISOString()
  };
  const relationshipMerge = mergeRelationshipOverlay(nodes, edges, relationships);
  const mergedEdges = [...relationshipMerge.edges];
  if (artifactGraph) {
    const { datasetNode, relatedNodes } = artifactGraph;
    nodes.push(datasetNode, ...relatedNodes);
    mergedEdges.push(...artifactGraph.edges);
    const dataSourceId = `dataset:${scope.projectId}:${datasetNode.resourceId}`;
    const publishedSource = ontology?.dataSources.some((source) => source.id === dataSourceId);
    if (publishedSource) {
      const nodeIds = new Set(nodes.map((candidate) => candidate.id));
      for (const objectType of objects) {
        if (!objectType.id || !objectType.dataSources?.includes(dataSourceId)) continue;
        const to = ontologyNodeId(objectType.id);
        if (!nodeIds.has(to)) continue;
        mergedEdges.push(edge({
          id: `${datasetNode.id}->${to}:dataset_defines_object_type`,
          from: datasetNode.id,
          to,
          relationType: "dataset_defines_object_type",
          sourceContract: "ontology.published_data_source",
          confidence: "declared"
        }));
      }
    }
  }
  objects.forEach((objectType, index) => {
    const objectNodeId = ontologyNodeId(objectType.id ?? `object-${index}`);
    const objectNode = nodes.find((candidate) => candidate.id === objectNodeId);
    if (!objectNode) return;
    const properties = propertyProvenanceForObjectNode({
      edges: mergedEdges,
      locale,
      node: objectNode,
      nodes,
      objectType
    });
    if (properties.length) objectNode.provenance.properties = properties;
    const columns = columnProvenanceForObjectNode({
      edges: mergedEdges,
      locale,
      node: objectNode,
      nodes,
      objectType
    });
    if (columns.length) objectNode.provenance.columns = columns;
  });
  const kernel = platformDatasetKernelReadModelFromWorkflowLineageGraph({
    generatedAt,
    runtimeId: metadata.id,
    ...(scope.projectId ? { projectId: scope.projectId } : {}),
    nodes,
    edges: mergedEdges,
    relationships
  });

  return {
    ok: true,
    kind: "workflow_lineage",
    generatedAt,
    runtimeId: metadata.id,
    workflowName,
    settings,
    workspaceLabel: runtimeLabel(metadata, locale),
    workspaceDescription: runtimeDescription(metadata, locale),
    branchName: "global branch",
    nodes,
    edges: mergedEdges,
    branchResources,
    history,
    relationships,
    stats: {
      resources: branchResources.length,
      changed: nodes.filter((item) => item.branchState !== "live").length,
      blocked: nodes.filter((item) => item.status === "blocked").length,
      partial: nodes.filter((item) => item.status === "partial").length
    },
    storage: workflowLineageStorageMetadata({
      source: "workflow_lineage_graph",
      generatedAt
    }),
    provenance: {
      providers: [
        dataConnection ? "dataConnection:metadata" : "dataConnection:unavailable",
        ...(artifactGraph ? ["projectDataset:publishedLineage"] : []),
        ontology ? "ontology" : "ontology:fallback",
        actions ? "actions" : "actions:fallback",
        `workshopBindings:${workshopBindings.objects.length}`,
        workshopService ? `workshopDrafts:${workshopDrafts.length}/${workshopPublishedApps.length}` : "workshopDrafts:unavailable",
        logicService ? `logicFunctions:${logicFunctions.length}/${logicDrafts.length}` : "logicFunctions:unavailable",
        drafts.length ? "foundryConfig" : "foundryConfig:fallback",
        relationshipOverlayChanged
          ? `workflowLineageRelationships:${relationships.relationships.length}/${relationships.removedEdgeIds.length}`
          : "workflowLineageRelationships:empty"
      ],
      diagnostics: [
        ...(!dataConnection ? ["Data Connection registry unavailable; pipeline resources are not included in Workflow Lineage."] : []),
        ...(!ontology ? ["Ontology registry unavailable; lineage graph may be sparse."] : []),
        ...(!actions ? ["Action registry unavailable; action lineage graph may be sparse."] : []),
        ...(runHistoryDiagnostic ? [runHistoryDiagnostic] : []),
        ...relationshipMerge.diagnostics
      ]
    },
    kernel
  };
}

async function listWorkflowLineageBranchDrafts(
  foundryConfigService: PlatformFoundryConfigService,
  scope: PlatformProjectContextFilters & PlatformTenantScope
): Promise<FoundryConfigDraftRecord[]> {
  const drafts: FoundryConfigDraftRecord[] = [];
  const seenCursors = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await foundryConfigService.listDrafts({
      limit: WORKFLOW_LINEAGE_BRANCH_DRAFT_PAGE_SIZE,
      ...(cursor ? { cursor } : {}),
      ...scope
    });
    drafts.push(...page);
    const lastDraft = page.at(-1);
    const nextCursor = page.length >= WORKFLOW_LINEAGE_BRANCH_DRAFT_PAGE_SIZE && lastDraft
      ? encodeFoundryConfigDraftCursor(lastDraft)
      : undefined;
    if (!nextCursor) {
      cursor = undefined;
    } else if (seenCursors.has(nextCursor)) {
      throw new Error("workflow lineage branch draft pagination cursor did not advance");
    } else {
      seenCursors.add(nextCursor);
      cursor = nextCursor;
    }
  } while (cursor);
  return drafts;
}
