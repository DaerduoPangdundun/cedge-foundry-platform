import type {
  WorkflowLineageActionRule,
  WorkflowLineageAipUsageOutcome,
  WorkflowLineageGraphColorMode,
  WorkflowLineageNode,
  WorkflowLineageOntologyPermission,
  WorkflowLineageResourcePermission
} from "#shared/workflow-lineage";
import type { OntologyResourceDevelopmentStatus } from "#shared/ontology";
import type { WorkflowLineageLayoutMode } from "../domain/WorkflowLineageModel";
import {
  workflowLineageMetadataColorAccent,
  workflowLineageMetadataColorModes,
  workflowLineageMetadataColorValue,
  type WorkflowLineageMetadataColorMode
} from "../graph/color/WorkflowLineageOfficialColorModes";

export type WorkflowLineageOntologyStatus = Exclude<OntologyResourceDevelopmentStatus, "unknown">;

const workflowLineageOntologyStatuses = new Set<WorkflowLineageOntologyStatus>([
  "promoted",
  "active",
  "experimental",
  "deprecated",
  "example"
]);

export function workflowLineageOntologyStatus(
  node: WorkflowLineageNode
): WorkflowLineageOntologyStatus | null {
  if (node.kind !== "ontology" && node.kind !== "action") return null;
  if (!node.payload || typeof node.payload !== "object" || Array.isArray(node.payload)) return null;
  const value = (node.payload as { developmentStatus?: unknown }).developmentStatus;
  return typeof value === "string" && workflowLineageOntologyStatuses.has(value as WorkflowLineageOntologyStatus)
    ? value as WorkflowLineageOntologyStatus
    : null;
}

export function workflowLineageActionRule(
  node: WorkflowLineageNode
): WorkflowLineageActionRule | null {
  return node.kind === "action" ? node.actionRule?.classification ?? null : null;
}

export function workflowLineageActionRuleAccent(rule: WorkflowLineageActionRule | null): string {
  return {
    runs_function: "#7b59bd",
    creates_objects: "#238551",
    modifies_objects: "#2d72d2",
    deletes_objects: "#c23030",
    combination: "#d9822b",
    unavailable: "#8a9ba8"
  }[rule ?? "unavailable"];
}

export function workflowLineageOntologyPermissionAccent(
  permission: WorkflowLineageOntologyPermission | null
): string {
  return {
    owner: "#7b59bd",
    editor: "#2d72d2",
    viewer: "#238551",
    platform_admin: "#0f9960",
    no_access: "#c23030",
    unavailable: "#8a9ba8"
  }[permission ?? "unavailable"];
}

export function workflowLineageResourcePermissionAccent(
  permission: WorkflowLineageResourcePermission | null
): string {
  return {
    owner: "#7b59bd",
    editor: "#2d72d2",
    viewer: "#238551",
    discoverer: "#d9822b",
    platform_admin: "#0f9960",
    no_access: "#c23030",
    unavailable: "#8a9ba8"
  }[permission ?? "unavailable"];
}

export function workflowLineageNodeAccent(
  node: WorkflowLineageNode,
  colorMode: WorkflowLineageGraphColorMode
): string {
  if (workflowLineageMetadataColorModes.includes(colorMode as WorkflowLineageMetadataColorMode)) {
    const mode = colorMode as WorkflowLineageMetadataColorMode;
    return workflowLineageMetadataColorAccent(workflowLineageMetadataColorValue(node, mode), mode);
  }
  if (colorMode === "ontologyStatus") {
    const status = workflowLineageOntologyStatus(node);
    if (!status) return "#8a9ba8";
    return {
      promoted: "#238551",
      active: "#2d72d2",
      experimental: "#d9822b",
      deprecated: "#c23030",
      example: "#7b59bd"
    }[status];
  }
  if (colorMode === "actionRule") return workflowLineageActionRuleAccent(workflowLineageActionRule(node));
  if (colorMode === "ontologyPermission" || colorMode === "resourcePermission") return "#8a9ba8";
  if (colorMode === "status") {
    return {
      ready: "#238551",
      partial: "#d9822b",
      blocked: "#c23030",
      draft: "#7b59bd"
    }[node.status];
  }
  if (colorMode === "branch") {
    return {
      live: "#5f6b7a",
      onBranch: "#7b59bd",
      changed: "#d28a1b"
    }[node.branchState];
  }
  return {
    branch: "#7b59bd",
    source: "#2d72d2",
    sync: "#008f83",
    ontology: "#a66321",
    action: "#c23030",
    toolbox: "#5c7080",
    workshop: "#8f398f",
    aip: "#d64583",
    model: "#6f42c1",
    output: "#238551",
    draft: "#7b59bd"
  }[node.kind];
}

export function workflowLineageAipUsageAccent(
  value: number,
  max: number,
  outcome: WorkflowLineageAipUsageOutcome
): string {
  if (value <= 0) return "#cbd2d9";
  const intensity = Math.max(0.22, Math.min(1, value / Math.max(1, max)));
  const base = outcome === "rate_limited" ? [194, 48, 48] : outcome === "successful" ? [35, 133, 81] : [45, 114, 210];
  const blend = (channel: number) => Math.round(245 + (channel - 245) * intensity);
  return `rgb(${blend(base[0])}, ${blend(base[1])}, ${blend(base[2])})`;
}

export function escapeSvgText(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export async function copyWorkflowLineageText(value: string): Promise<boolean> {
  if (typeof document !== "undefined") {
    const textarea = document.createElement("textarea");
    textarea.value = value;
    textarea.setAttribute("readonly", "true");
    textarea.style.position = "fixed";
    textarea.style.left = "-9999px";
    textarea.style.top = "0";
    document.body.append(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, value.length);
    try {
      if (document.execCommand("copy")) return true;
    } catch {
      // Continue to the asynchronous Clipboard API where available.
    } finally {
      textarea.remove();
    }
  }
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    const nativeCopied = await Promise.race([
      navigator.clipboard.writeText(value).then(() => true, () => false),
      new Promise<boolean>((resolve) => window.setTimeout(() => resolve(false), 400))
    ]);
    if (nativeCopied) return true;
  }
  return false;
}

export function keyboardEventTargetsEditableControl(event: KeyboardEvent): boolean {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || Boolean(target.closest("input, textarea, select, [contenteditable='true']"));
}

export function workflowLineageLayoutShortcut(mode: WorkflowLineageLayoutMode): string {
  return {
    hierarchy: "Shift L",
    clusteredHierarchy: "Alt L",
    grid: "G",
    vertical: "V",
    horizontal: "H"
  }[mode];
}

export function workflowLineageLocalId(prefix: string): string {
  const suffix = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${suffix}`;
}

export function structuredCloneRecord<T extends { x: number; y: number }>(
  value: Record<string, T>
): Record<string, T> {
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, { ...item } as T]));
}

export function markdownPlainText(value: string): string {
  return value
    .replace(/^```.*$/gm, "")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^[-*>]\s*/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .trim();
}
