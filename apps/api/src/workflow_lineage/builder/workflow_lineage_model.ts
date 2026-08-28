import type { PlatformRuntimeMetadata } from "../../core/runtime/platform_runtime_core.js";
import type {
  WorkflowLineageBranchResource,
  WorkflowLineageBranchState,
  WorkflowLineageEdge,
  WorkflowLineageColumnProvenance,
  WorkflowLineageNode,
  WorkflowLineageNodeKind,
  WorkflowLineagePropertyProvenance,
  WorkflowLineageRelationships,
  WorkflowLineageStatus
} from "#shared/workflow-lineage";
import type { WorkshopActionBinding } from "#shared/workshop";
import type { OntologyTypeDevelopmentStatus } from "#shared/ontology";

export type LocalizedText = string | { default?: string; translations?: Record<string, string> };
export type OntologySource = {
  id?: string;
  name?: string;
  label?: LocalizedText;
  kind?: string;
  status?: string;
  description?: LocalizedText;
  coverage?: string[];
  gaps?: string[];
};
export type OntologyObject = {
  id?: string;
  name?: string;
  label?: LocalizedText;
  /** Blueprint/Ontology icon configured for this object type. */
  icon?: string;
  /** Blueprint/Ontology icon color configured for this object type. */
  iconColor?: string;
  category?: string;
  primaryKey?: string;
  displayField?: string;
  dataSources?: string[];
  properties?: Array<{
    id: string;
    label?: LocalizedText;
    type?: string;
    required?: boolean;
    sourceField?: string;
  }>;
  developmentStatus?: OntologyTypeDevelopmentStatus;
  localDraft?: boolean;
};
export type ActionRecord = {
  id?: string;
  name?: string;
  title?: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  resourceName?: string;
  objectTypes?: string[];
  toolboxes?: string[];
  requiredToolboxes?: string[];
  executionMode?: string;
  writeCapable?: boolean;
  approvalRequired?: boolean;
  effects?: Array<{ kind?: string }>;
};
export const kindIcons: Record<WorkflowLineageNodeKind, string> = {
  branch: "git-branch",
  source: "cloud",
  sync: "flow-linear",
  ontology: "cube",
  action: "endorsed",
  toolbox: "box",
  workshop: "layout",
  aip: "clean",
  model: "predictive-analysis",
  output: "archive",
  draft: "document"
};

export function nowIso(): string {
  return new Date().toISOString();
}

export function localized(value: unknown, locale = "en-US"): string | undefined {
  if (typeof value === "string" && value.trim()) return value;
  if (!value || typeof value !== "object") return undefined;
  const text = value as { default?: string; translations?: Record<string, string> };
  return text.translations?.[locale] ?? text.default;
}

export function statusFromString(status: unknown): WorkflowLineageStatus {
  const value = String(status ?? "").trim().toLowerCase();
  const statuses: Readonly<Record<string, WorkflowLineageStatus>> = {
    active: "ready",
    approved: "ready",
    completed: "ready",
    deployed: "ready",
    published: "ready",
    ready: "ready",
    succeeded: "ready",
    blocked: "blocked",
    error: "blocked",
    failed: "blocked",
    rejected: "blocked",
    draft: "draft",
    in_review: "draft",
    review: "draft",
    validating: "draft",
    partial: "partial",
    planned: "partial",
    queued: "partial",
    running: "partial",
    warning: "partial"
  };
  return statuses[value] ?? "partial";
}

export function branchStateFromStatus(status: unknown): WorkflowLineageBranchState {
  const normalized = statusFromString(status);
  if (normalized === "draft") return "onBranch";
  if (normalized === "ready") return "live";
  return "changed";
}

export function runtimeLabel(metadata: PlatformRuntimeMetadata, locale: string): string {
  return localized(metadata.shell.workspaceName, locale)
    ?? localized(metadata.title, locale)
    ?? metadata.id;
}

export function runtimeDescription(metadata: PlatformRuntimeMetadata, locale: string): string {
  return localized(metadata.sourceSystem?.description, locale)
    ?? localized(metadata.preset.description, locale)
    ?? "Runtime metadata, ontology, object, and workflow resources.";
}

export function objectName(objectType: OntologyObject, locale: string): string {
  return localized(objectType.label, locale) ?? objectType.name ?? objectType.id ?? "Ontology resource";
}

export function actionName(action: ActionRecord): string {
  return action.title ?? action.name ?? action.id ?? "Action type";
}

export function ontologyNodeId(objectTypeId: string): string {
  return `ontology-${objectTypeId}`;
}

export function actionNodeId(actionId: string): string {
  return `action-${actionId}`;
}

export function workshopNodeId(draftId: string): string {
  return `workshop-${draftId.replace(/[^a-zA-Z0-9:_-]+/g, "-")}`;
}

export function logicNodeId(functionId: string): string {
  return `aip-${functionId.replace(/[^a-zA-Z0-9:_-]+/g, "-")}`;
}

export function modelNodeId(modelId: string): string {
  return `model-${modelId.replace(/[^a-zA-Z0-9:_-]+/g, "-")}`;
}

export function branchResourceNodeId(resourceId: string): string {
  return `branch-resource-${resourceId.replace(/[^a-zA-Z0-9:_-]+/g, "-")}`;
}

export function branchResourceState(resource: WorkflowLineageBranchResource): WorkflowLineageBranchState {
  if (resource.status === "blocked" || resource.status === "partial") return "changed";
  return "onBranch";
}

export function actionRelation(binding: WorkshopActionBinding, action: ActionRecord | undefined): {
  label: string;
  relationType: string;
} {
  if (binding.role === "primary") {
    return {
      label: action?.writeCapable ? "writes" : "reads",
      relationType: action?.writeCapable ? "action_writes_object_type" : "action_reads_object_type"
    };
  }
  if (binding.role === "affected") {
    return {
      label: "affects",
      relationType: "action_affects_object_type"
    };
  }
  if (binding.role === "effect") {
    return {
      label: "effects",
      relationType: "action_effects_object_type"
    };
  }
  return {
    label: binding.role,
    relationType: "action_declared_object_type"
  };
}

export function node(
  options: Omit<WorkflowLineageNode, "provenance"> & {
    sourceContract: string;
    confidence: WorkflowLineageNode["provenance"]["confidence"];
    diagnostics?: string[];
    propertyProvenance?: WorkflowLineagePropertyProvenance[];
    columnProvenance?: WorkflowLineageColumnProvenance[];
  }
): WorkflowLineageNode {
  const { sourceContract, confidence, diagnostics = [], propertyProvenance, columnProvenance, ...rest } = options;
  return {
    ...rest,
    provenance: {
      sourceContract,
      confidence,
      diagnostics,
      ...(propertyProvenance?.length ? { properties: propertyProvenance } : {}),
      ...(columnProvenance?.length ? { columns: columnProvenance } : {})
    }
  };
}

export function edge(
  options: Omit<WorkflowLineageEdge, "provenance"> & {
    sourceContract: string;
    confidence: WorkflowLineageEdge["provenance"]["confidence"];
  }
): WorkflowLineageEdge {
  const { sourceContract, confidence, ...rest } = options;
  return {
    ...rest,
    provenance: {
      sourceContract,
      confidence
    }
  };
}

export function emptyRelationships(): WorkflowLineageRelationships {
  return {
    relationships: [],
    removedEdgeIds: [],
    updatedAt: new Date(0).toISOString()
  };
}
