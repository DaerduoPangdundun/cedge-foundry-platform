import type {
  MarketplacePipelinePackage,
  MarketplaceProduct,
  MarketplaceProductContent
} from "#shared/marketplace";

export const MARKETPLACE_PIPELINE_PACKAGE_SOURCE_VERSION = "pipeline-workspace-package-v1";

const REQUIRED_WORKSPACE_ARRAYS = [
  "localUploads",
  "localTransforms",
  "localJoins",
  "localOutputs"
] as const;

export function marketplacePipelinePackages(
  content: MarketplaceProductContent
): MarketplacePipelinePackage[] {
  return Array.isArray(content.pipelinePackages) ? content.pipelinePackages : [];
}

export function marketplacePipelinePackageById(
  product: MarketplaceProduct,
  pipelineId: string
): MarketplacePipelinePackage | undefined {
  return marketplacePipelinePackages(product.content).find((packaged) =>
    packaged.pipelineId.trim() === pipelineId.trim()
  );
}

/**
 * Validate only portable Pipeline Builder state. Runtime/project bindings are
 * installation outputs and must never be accepted from a product payload.
 */
export function marketplacePipelinePackageIssues(
  packaged: MarketplacePipelinePackage
): string[] {
  const issues: string[] = [];
  const raw = packaged as unknown as Record<string, unknown>;
  const pipelineId = stringValue(raw.pipelineId);
  const name = stringValue(raw.name);
  if (!pipelineId) issues.push("pipelineId is required");
  if (!name) issues.push("name is required");
  const workspace = recordValue(raw.workspace);
  if (!workspace) return [...issues, "workspace is required"];
  if (workspace.version !== 1) issues.push("workspace version must be 1");
  if (Object.prototype.hasOwnProperty.call(workspace, "projectBinding")) {
    issues.push("projectBinding is not portable and is assigned during installation");
  }
  if (Object.prototype.hasOwnProperty.call(workspace, "deployment")) {
    issues.push("deployment evidence is not portable and cannot be packaged");
  }
  if (Array.isArray(workspace.dataConnectionInputs) && workspace.dataConnectionInputs.length) {
    issues.push("dataConnectionInputs require target-project input bindings and cannot be packaged directly");
  }
  for (const key of REQUIRED_WORKSPACE_ARRAYS) {
    if (!Array.isArray(workspace[key])) issues.push(`workspace.${key} must be an array`);
  }
  for (const upload of Array.isArray(workspace.localUploads) ? workspace.localUploads : []) {
    const candidate = recordValue(upload);
    const sourceDataset = recordValue(candidate?.sourceDataset);
    if (sourceDataset && ["projectId", "resourceId", "fileId", "fileSha256"].some((key) =>
      Object.prototype.hasOwnProperty.call(sourceDataset, key)
    )) {
      issues.push("localUploads cannot carry source project, resource, file, or checksum bindings");
      break;
    }
  }
  const datasetInputs = Array.isArray(raw.datasetInputs) ? raw.datasetInputs : [];
  const inputIds = new Set<string>();
  const nodeIds = new Set<string>();
  for (const value of datasetInputs) {
    const input = recordValue(value);
    const inputId = stringValue(input?.inputId);
    const nodeId = stringValue(input?.nodeId);
    const label = stringValue(input?.label);
    if (!inputId || !nodeId || !label) {
      issues.push("datasetInputs require inputId, nodeId, and label");
      continue;
    }
    const columns = Array.isArray(input?.columns) ? input.columns : [];
    if (!columns.length || columns.some((value) => {
      const column = recordValue(value);
      return !stringValue(column?.key) || !stringValue(column?.type);
    })) {
      issues.push(`dataset input '${inputId}' requires a non-empty key/type column schema`);
    }
    if (!nodeId.startsWith("marketplace-dataset-input:")) {
      issues.push(`dataset input '${inputId}' nodeId must use the marketplace-dataset-input: prefix`);
    }
    if (inputIds.has(inputId)) issues.push(`duplicate dataset inputId '${inputId}'`);
    if (nodeIds.has(nodeId)) issues.push(`duplicate dataset input nodeId '${nodeId}'`);
    inputIds.add(inputId);
    nodeIds.add(nodeId);
  }
  const referencedSockets = new Set<string>();
  collectNodeReferences(workspace, referencedSockets);
  for (const nodeId of referencedSockets) {
    if (nodeId.startsWith("marketplace-dataset-input:") && !nodeIds.has(nodeId)) {
      issues.push(`workspace references undeclared dataset input node '${nodeId}'`);
    }
  }
  for (const nodeId of nodeIds) {
    if (!referencedSockets.has(nodeId)) issues.push(`dataset input node '${nodeId}' is not used by the workspace graph`);
  }
  if (!recordValue(workspace.layout)) issues.push("workspace.layout must be an object");
  return [...new Set(issues)];
}

function collectNodeReferences(value: unknown, output: Set<string>, key?: string): void {
  if (typeof value === "string") {
    if (key && ["sourceNodeId", "leftNodeId", "rightNodeId", "inputNodeIds"].includes(key)) {
      output.add(value);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectNodeReferences(item, output, key);
    return;
  }
  const record = recordValue(value);
  if (!record) return;
  for (const [childKey, child] of Object.entries(record)) collectNodeReferences(child, output, childKey);
}

function recordValue(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
