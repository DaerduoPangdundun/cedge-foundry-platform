import type {
  WorkflowLineageGraphColorMode,
  WorkflowLineageNode
} from "#shared/workflow-lineage";

export const workflowLineageMetadataColorModes = [
  "usage",
  "outOfDateFunctions",
  "applicationViews",
  "automationExpiration",
  "lastModified",
  "folder",
  "project",
  "portfolio",
  "functionsRepository"
] as const satisfies ReadonlyArray<WorkflowLineageGraphColorMode>;

export type WorkflowLineageMetadataColorMode = typeof workflowLineageMetadataColorModes[number];

const categoricalPalette = [
  "#2d72d2",
  "#238551",
  "#7b59bd",
  "#d9822b",
  "#c23030",
  "#008f83",
  "#8f398f",
  "#5f6b7a"
] as const;

export function workflowLineageMetadataColorValue(
  node: WorkflowLineageNode,
  mode: WorkflowLineageMetadataColorMode
): string | null {
  const payload = recordValue(node.payload);
  if (!payload) return null;

  if (mode === "outOfDateFunctions") {
    const governanceUpgrade = recordValue(recordValue(payload.workflowLineageGovernance)?.functionUpgrade);
    if (typeof governanceUpgrade?.canUpgrade === "boolean") {
      return governanceUpgrade.canUpgrade ? "out_of_date" : "up_to_date";
    }
    const upgrades = Array.isArray(payload.workflowLineageFunctionUpgrades)
      ? payload.workflowLineageFunctionUpgrades.map(recordValue).filter(Boolean)
      : [];
    if (upgrades.length) {
      return upgrades.some((upgrade) => upgrade?.canUpgrade === true) ? "out_of_date" : "up_to_date";
    }
    return null;
  }

  if (mode === "usage" || mode === "applicationViews") {
    if (mode === "applicationViews" && node.kind !== "workshop") return null;
    const views = finiteNumberAt(payload, [
      ["workflowLineageUsage", "viewsLastFourWeeks"],
      ["viewsLastFourWeeks"],
      ["applicationViews"]
    ]);
    return views === null ? null : String(views);
  }

  if (mode === "automationExpiration") {
    if (!node.provenance.sourceContract.toLowerCase().includes("automat")) return null;
    return stringAt(payload, [
      ["workflowLineageAutomation", "expiresAt"],
      ["workflowLineageAutomation", "expirationDate"],
      ["expiresAt"],
      ["expirationDate"]
    ]);
  }

  if (mode === "lastModified") {
    const timestamp = stringAt(payload, [
      ["lastModifiedAt"],
      ["updatedAt"],
      ["modifiedAt"],
      ["workflowLineageGovernance", "updatedAt"],
      ["workflowLineageLogic", "updatedAt"]
    ]);
    if (!timestamp || !Number.isFinite(Date.parse(timestamp))) return null;
    return timestamp.slice(0, 7);
  }

  if (mode === "folder") {
    return stringAt(payload, [
      ["folderName"],
      ["folderId"],
      ["folder", "name"],
      ["folder", "id"]
    ]);
  }

  if (mode === "project") {
    return stringAt(payload, [
      ["projectName"],
      ["projectId"],
      ["projectBinding", "projectId"],
      ["workflowLineageGovernance", "projectId"],
      ["workflowLineageLogic", "projectId"],
      ["workflowLineageModelReplacement", "projectId"]
    ]);
  }

  if (mode === "portfolio") {
    return stringAt(payload, [
      ["portfolioName"],
      ["portfolioId"],
      ["portfolio", "name"],
      ["portfolio", "id"]
    ]);
  }

  return stringAt(payload, [
    ["repositoryName"],
    ["repositoryId"],
    ["source", "repositoryId"],
    ["repository", "name"],
    ["repository", "id"]
  ]);
}

export function workflowLineageMetadataColorAccent(
  value: string | null,
  mode: WorkflowLineageMetadataColorMode
): string {
  if (!value) return "#8a9ba8";
  if (mode === "outOfDateFunctions") return value === "out_of_date" ? "#d9822b" : "#238551";
  if (mode === "automationExpiration") {
    const expiresAt = Date.parse(value);
    if (!Number.isFinite(expiresAt)) return "#8a9ba8";
    return expiresAt <= Date.now() ? "#c23030" : "#2d72d2";
  }
  if (mode === "usage" || mode === "applicationViews") {
    const views = Number(value);
    if (!Number.isFinite(views) || views <= 0) return "#cbd2d9";
    if (views < 10) return "#9ec4f0";
    if (views < 100) return "#2d72d2";
    return "#7b59bd";
  }
  return categoricalPalette[stableHash(value) % categoricalPalette.length] ?? "#8a9ba8";
}

export function workflowLineageAvailableMetadataColorModes(
  nodes: readonly WorkflowLineageNode[]
): Set<WorkflowLineageMetadataColorMode> {
  return new Set(workflowLineageMetadataColorModes.filter((mode) =>
    nodes.some((node) => workflowLineageMetadataColorValue(node, mode) !== null)
  ));
}

function recordValue(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function valueAt(record: Record<string, unknown>, path: readonly string[]): unknown {
  let current: unknown = record;
  for (const key of path) {
    const next = recordValue(current);
    if (!next) return undefined;
    current = next[key];
  }
  return current;
}

function stringAt(record: Record<string, unknown>, paths: ReadonlyArray<readonly string[]>): string | null {
  for (const path of paths) {
    const value = valueAt(record, path);
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

function finiteNumberAt(record: Record<string, unknown>, paths: ReadonlyArray<readonly string[]>): number | null {
  for (const path of paths) {
    const value = valueAt(record, path);
    if (typeof value === "number" && Number.isFinite(value) && value >= 0) return value;
  }
  return null;
}

function stableHash(value: string): number {
  let result = 0;
  for (let index = 0; index < value.length; index += 1) {
    result = ((result << 5) - result + value.charCodeAt(index)) | 0;
  }
  return Math.abs(result);
}
