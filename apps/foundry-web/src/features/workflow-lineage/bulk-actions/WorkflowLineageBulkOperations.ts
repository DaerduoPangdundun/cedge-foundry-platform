import type { WorkflowLineageNode } from "#shared/workflow-lineage";
import type {
  WorkflowLineageActionCriteriaCandidate,
  WorkflowLineageSubmissionScope,
  WorkflowLineageSubmitterMode
} from "./WorkflowLineageBulkActionCriteriaDialog";
import type { WorkflowLineageFunctionUpgradeCandidate } from "./WorkflowLineageBulkFunctionUpgradeDialog";
import type { WorkflowLineageModelReplacementCandidate } from "./WorkflowLineageBulkModelReplacementDialog";
import type { WorkflowLineageWorkshopPublishCandidate } from "./WorkflowLineageBulkPublishDialog";
import type {
  WorkflowLineageWorkshopFunctionReference,
  WorkflowLineageWorkshopFunctionUpgradeCandidate
} from "./WorkflowLineageBulkWorkshopFunctionUpgradeDialog";

export function workflowLineageOntologyObjectTypeId(node: WorkflowLineageNode): string | null {
  if (node.kind !== "ontology") return null;
  if (node.payload && typeof node.payload === "object" && !Array.isArray(node.payload)) {
    const id = (node.payload as { id?: unknown }).id;
    if (typeof id === "string" && id.trim()) return id.trim();
  }
  const prefix = "object-type:";
  return node.id.startsWith(prefix) && node.id.length > prefix.length ? node.id.slice(prefix.length) : null;
}

export function workflowLineageActionTypeId(node: WorkflowLineageNode): string | null {
  if (node.kind !== "action") return null;
  if (node.payload && typeof node.payload === "object" && !Array.isArray(node.payload)) {
    const payload = node.payload as Record<string, unknown>;
    const governance = payload.workflowLineageGovernance;
    if (governance && typeof governance === "object" && !Array.isArray(governance)) {
      const actionTypeId = (governance as Record<string, unknown>).actionTypeId;
      if (typeof actionTypeId === "string" && actionTypeId.trim()) return actionTypeId.trim();
    }
    if (typeof payload.id === "string" && payload.id.trim()) return payload.id.trim();
  }
  const prefix = "action-";
  return node.id.startsWith(prefix) && node.id.length > prefix.length ? node.id.slice(prefix.length) : null;
}

export function workflowLineageNodeMatchesFocusResource(node: WorkflowLineageNode, focusResourceId: string): boolean {
  if (node.resourceId === focusResourceId || node.id === focusResourceId) return true;
  if (!node.payload || typeof node.payload !== "object" || Array.isArray(node.payload)) return false;
  const payload = node.payload as Record<string, unknown>;
  const governance = payload.workflowLineageGovernance;
  const logic = payload.workflowLineageLogic;
  const source = payload.source;
  const identities = [payload.id, payload.draftId, payload.appId, payload.resourceId, payload.functionId];
  if (source && typeof source === "object" && !Array.isArray(source)) {
    const sourceRecord = source as Record<string, unknown>;
    identities.push(sourceRecord.repositoryId, sourceRecord.repositoryName);
  }
  if (governance && typeof governance === "object" && !Array.isArray(governance)) {
    const record = governance as Record<string, unknown>;
    identities.push(record.actionTypeId, record.sourceDraftId, record.resourceId);
  }
  if (logic && typeof logic === "object" && !Array.isArray(logic)) {
    const record = logic as Record<string, unknown>;
    identities.push(record.functionId, record.resourceId);
  }
  return identities.some((value) => typeof value === "string" && value === focusResourceId);
}

export function workflowLineageWorkshopPublishCandidate(node: WorkflowLineageNode): WorkflowLineageWorkshopPublishCandidate | null {
  if (node.kind !== "workshop" || !node.payload || typeof node.payload !== "object" || Array.isArray(node.payload)) return null;
  const payload = node.payload as Record<string, unknown>;
  const publication = payload.workflowLineagePublication;
  if (!publication || typeof publication !== "object" || Array.isArray(publication)) return null;
  const publishState = publication as Record<string, unknown>;
  const draftId = typeof payload.draftId === "string" ? payload.draftId.trim() : "";
  const projectId = typeof payload.projectId === "string" ? payload.projectId.trim() : "";
  const resourceId = typeof payload.resourceId === "string" ? payload.resourceId.trim() : "";
  const draftVersion = typeof payload.version === "number" && Number.isFinite(payload.version) ? payload.version : 0;
  if (!draftId || !projectId || !resourceId || draftVersion <= 0 || publishState.publishable !== true) return null;
  const latest = publishState.state === "latest_published";
  return {
    draftId,
    draftVersion,
    projectId,
    ...(typeof publishState.publishedDraftVersion === "number" ? { publishedDraftVersion: publishState.publishedDraftVersion } : {}),
    resourceId,
    selected: !latest,
    state: latest ? "latest" : "ready",
    title: typeof payload.title === "string" && payload.title.trim() ? payload.title : node.label
  };
}

export function workflowLineageWorkshopFunctionUpgradeCandidate(node: WorkflowLineageNode): WorkflowLineageWorkshopFunctionUpgradeCandidate | null {
  if (node.kind !== "workshop" || !node.payload || typeof node.payload !== "object" || Array.isArray(node.payload)) return null;
  const payload = node.payload as Record<string, unknown>;
  const rawUpgrades = payload.workflowLineageFunctionUpgrades;
  const sourcePayload = payload.payload;
  const draftId = typeof payload.draftId === "string" ? payload.draftId.trim() : "";
  const projectId = typeof payload.projectId === "string" ? payload.projectId.trim() : "";
  const resourceId = typeof payload.resourceId === "string" ? payload.resourceId.trim() : "";
  if (!draftId || !projectId || !resourceId || !Array.isArray(rawUpgrades) || !sourcePayload || typeof sourcePayload !== "object" || Array.isArray(sourcePayload)) return null;
  const upgrades = rawUpgrades.flatMap((value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return [];
    const record = value as Record<string, unknown>;
    const widgetId = typeof record.widgetId === "string" ? record.widgetId.trim() : "";
    const functionId = typeof record.functionId === "string" ? record.functionId.trim() : "";
    const currentVersion = typeof record.currentVersion === "string" ? record.currentVersion.trim() : "";
    const latestVersion = typeof record.latestVersion === "string" ? record.latestVersion.trim() : "";
    const compatibility: WorkflowLineageWorkshopFunctionUpgradeCandidate["upgrades"][number]["compatibility"] = record.compatibility === "compatible" || record.compatibility === "breaking" || record.compatibility === "unknown"
      ? record.compatibility
      : "unknown";
    if (!widgetId || !functionId || !currentVersion || !latestVersion) return [];
    const signature = (candidate: unknown) => Array.isArray(candidate)
      ? candidate.flatMap((entry) => {
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
        const parameter = entry as Record<string, unknown>;
        const id = typeof parameter.id === "string" ? parameter.id.trim() : "";
        const type = typeof parameter.type === "string" ? parameter.type.trim() : "";
        return id && type ? [{ id, type, required: parameter.required === true }] : [];
      })
      : undefined;
    return [{
      widgetId,
      functionId,
      functionTitle: typeof record.latestTitle === "string" && record.latestTitle.trim() ? record.latestTitle.trim() : functionId,
      currentVersion,
      latestVersion,
      compatibility,
      reasons: Array.isArray(record.reasons) ? record.reasons.filter((reason): reason is string => typeof reason === "string") : [],
      canUpgrade: record.canUpgrade === true,
      ...(signature(record.latestInputSignature) ? { latestInputSignature: signature(record.latestInputSignature) } : {}),
      ...(signature(record.latestOutputSignature) ? { latestOutputSignature: signature(record.latestOutputSignature) } : {})
    }];
  });
  const canUpgrade = upgrades.some((upgrade) => upgrade.canUpgrade);
  return {
    draftId,
    projectId,
    purpose: typeof payload.purpose === "string" ? payload.purpose : "",
    resourceId,
    selected: canUpgrade,
    sourcePayload: sourcePayload as WorkflowLineageWorkshopFunctionUpgradeCandidate["sourcePayload"],
    state: canUpgrade ? "ready" : "latest",
    title: typeof payload.title === "string" && payload.title.trim() ? payload.title : node.label,
    upgrades
  };
}

export function workflowLineageWorkshopFunctionUpgradePayload(
  sourcePayload: WorkflowLineageWorkshopFunctionUpgradeCandidate["sourcePayload"],
  upgrades: WorkflowLineageWorkshopFunctionReference[]
): WorkflowLineageWorkshopFunctionUpgradeCandidate["sourcePayload"] {
  const upgradeByWidgetId = new Map(upgrades.map((upgrade) => [upgrade.widgetId, upgrade]));
  return {
    ...sourcePayload,
    widgets: sourcePayload.widgets.map((widget) => {
      const upgrade = upgradeByWidgetId.get(widget.id);
      if (
        !upgrade ||
        widget.configuration.functionId !== upgrade.functionId
      ) {
        return widget;
      }
      return {
        ...widget,
        configuration: {
          ...widget.configuration,
          functionVersion: upgrade.latestVersion,
          ...(upgrade.latestInputSignature
            ? { functionInputSignature: upgrade.latestInputSignature }
            : {}),
          ...(upgrade.latestOutputSignature
            ? { functionOutputSignature: upgrade.latestOutputSignature }
            : {}),
        },
      };
    })
  };
}

export function workflowLineageModelReplacementCandidate(node: WorkflowLineageNode): WorkflowLineageModelReplacementCandidate | null {
  if (node.kind !== "aip" || !node.payload || typeof node.payload !== "object" || Array.isArray(node.payload)) return null;
  const payload = node.payload as Record<string, unknown>;
  const replacement = payload.workflowLineageModelReplacement;
  if (!replacement || typeof replacement !== "object" || Array.isArray(replacement)) return null;
  const record = replacement as Record<string, unknown>;
  const sourceDefinition = record.sourceDefinition;
  const draftId = typeof record.draftId === "string" ? record.draftId.trim() : "";
  const projectId = typeof record.projectId === "string" ? record.projectId.trim() : "";
  const resourceId = typeof record.resourceId === "string" ? record.resourceId.trim() : "";
  const modelIds = Array.isArray(record.modelIds)
    ? record.modelIds.filter((modelId): modelId is string => typeof modelId === "string" && Boolean(modelId.trim()))
    : [];
  if (
    record.canReplaceModels !== true
    || !draftId
    || !projectId
    || !resourceId
    || !sourceDefinition
    || typeof sourceDefinition !== "object"
    || Array.isArray(sourceDefinition)
  ) return null;
  const status = record.status === "validated" || record.status === "publish_ready" ? record.status : "draft";
  return {
    ...(record.config && typeof record.config === "object" && !Array.isArray(record.config) ? { config: record.config as Record<string, unknown> } : {}),
    draftId,
    functionId: typeof (sourceDefinition as Record<string, unknown>).id === "string"
      ? (sourceDefinition as Record<string, unknown>).id as string
      : node.id,
    ...(record.inputDrafts && typeof record.inputDrafts === "object" && !Array.isArray(record.inputDrafts) ? { inputDrafts: record.inputDrafts as Record<string, string> } : {}),
    modelIds,
    projectId,
    resourceId,
    selected: modelIds.length > 0,
    sourceDefinition: sourceDefinition as WorkflowLineageModelReplacementCandidate["sourceDefinition"],
    state: "ready",
    status,
    title: node.label
  };
}

export function workflowLineageModelReplacementDefinition(
  definition: WorkflowLineageModelReplacementCandidate["sourceDefinition"],
  sourceModelId: string,
  targetModelId: string
): WorkflowLineageModelReplacementCandidate["sourceDefinition"] {
  return {
    ...definition,
    blocks: definition.blocks.map((block) => block.kind === "use_llm" && block.model === sourceModelId
      ? { ...block, model: targetModelId }
      : block)
  };
}

export function workflowLineageActionCriteriaCandidate(node: WorkflowLineageNode): WorkflowLineageActionCriteriaCandidate | null {
  if (node.kind !== "action" || !node.payload || typeof node.payload !== "object" || Array.isArray(node.payload)) return null;
  const governance = (node.payload as Record<string, unknown>).workflowLineageGovernance;
  if (!governance || typeof governance !== "object" || Array.isArray(governance)) return null;
  const record = governance as Record<string, unknown>;
  const sourcePayload = record.sourcePayload;
  const actionTypeId = typeof record.actionTypeId === "string" ? record.actionTypeId.trim() : "";
  const sourceDraftId = typeof record.sourceDraftId === "string" ? record.sourceDraftId.trim() : "";
  const projectId = typeof record.projectId === "string" ? record.projectId.trim() : "";
  if (
    !actionTypeId
    || !sourceDraftId
    || !projectId
    || record.sourceDraftStatus !== "published"
    || record.canUpdateSubmissionCriteria !== true
    || !sourcePayload
    || typeof sourcePayload !== "object"
    || Array.isArray(sourcePayload)
  ) return null;
  return {
    actionTypeId,
    projectId,
    ...(typeof record.resourceId === "string" && record.resourceId.trim() ? { resourceId: record.resourceId.trim() } : {}),
    ...(typeof record.resourceName === "string" && record.resourceName.trim() ? { resourceName: record.resourceName.trim() } : {}),
    ...(typeof record.resourceType === "string" && record.resourceType.trim() ? { resourceType: record.resourceType.trim() } : {}),
    selected: true,
    sourceDraftId,
    sourcePayload: sourcePayload as Record<string, unknown>,
    state: "ready",
    title: node.label
  };
}

export function workflowLineageActionCriteriaGuardrails(
  value: unknown,
  scope: WorkflowLineageSubmissionScope,
  submitterMode: WorkflowLineageSubmitterMode
): string[] {
  const existing = Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
  return Array.from(new Set([
    ...existing.filter((item) => !item.startsWith("submitter_scope:") && !item.startsWith("submitter_mode:")),
    "submission_criteria_required",
    `submitter_scope:${scope}`,
    `submitter_mode:${submitterMode}`
  ]));
}

export function workflowLineageFunctionUpgradeCandidate(node: WorkflowLineageNode): WorkflowLineageFunctionUpgradeCandidate | null {
  if (node.kind !== "action" || !node.payload || typeof node.payload !== "object" || Array.isArray(node.payload)) return null;
  const governance = (node.payload as Record<string, unknown>).workflowLineageGovernance;
  if (!governance || typeof governance !== "object" || Array.isArray(governance)) return null;
  const record = governance as Record<string, unknown>;
  const upgrade = record.functionUpgrade;
  const sourcePayload = record.sourcePayload;
  if (!upgrade || typeof upgrade !== "object" || Array.isArray(upgrade)) return null;
  const functionUpgrade = upgrade as Record<string, unknown>;
  const actionTypeId = typeof record.actionTypeId === "string" ? record.actionTypeId.trim() : "";
  const sourceDraftId = typeof record.sourceDraftId === "string" ? record.sourceDraftId.trim() : "";
  const projectId = typeof record.projectId === "string" ? record.projectId.trim() : "";
  const functionId = typeof functionUpgrade.functionId === "string" ? functionUpgrade.functionId.trim() : "";
  const currentVersion = typeof functionUpgrade.currentVersion === "string" ? functionUpgrade.currentVersion.trim() : "";
  const latestVersion = typeof functionUpgrade.latestVersion === "string" ? functionUpgrade.latestVersion.trim() : "";
  if (
    !actionTypeId
    || !sourceDraftId
    || !projectId
    || !functionId
    || !currentVersion
    || !latestVersion
    || record.sourceDraftStatus !== "published"
    || !sourcePayload
    || typeof sourcePayload !== "object"
    || Array.isArray(sourcePayload)
  ) return null;
  const canUpgrade = functionUpgrade.canUpgrade === true;
  return {
    actionTypeId,
    autoUpgrade: functionUpgrade.autoUpgrade === true,
    currentVersion,
    functionId,
    functionTitle: typeof functionUpgrade.latestTitle === "string" && functionUpgrade.latestTitle.trim()
      ? functionUpgrade.latestTitle.trim()
      : functionId,
    latestVersion,
    projectId,
    ...(typeof record.resourceId === "string" && record.resourceId.trim() ? { resourceId: record.resourceId.trim() } : {}),
    ...(typeof record.resourceName === "string" && record.resourceName.trim() ? { resourceName: record.resourceName.trim() } : {}),
    ...(typeof record.resourceType === "string" && record.resourceType.trim() ? { resourceType: record.resourceType.trim() } : {}),
    selected: canUpgrade,
    sourceDraftId,
    sourcePayload: sourcePayload as Record<string, unknown>,
    state: canUpgrade ? "ready" : "latest",
    title: node.label
  };
}

export function workflowLineageFunctionUpgradePayload(sourcePayload: Record<string, unknown>, latestVersion: string): Record<string, unknown> {
  const executor = sourcePayload.executor && typeof sourcePayload.executor === "object" && !Array.isArray(sourcePayload.executor)
    ? sourcePayload.executor as Record<string, unknown>
    : {};
  const functionBinding = executor.function && typeof executor.function === "object" && !Array.isArray(executor.function)
    ? executor.function as Record<string, unknown>
    : {};
  return {
    ...sourcePayload,
    executor: {
      ...executor,
      function: {
        ...functionBinding,
        version: latestVersion
      }
    }
  };
}
