import type { CodeLineageDataSource, CodeLineageSessionState } from "../integrations/code-lineage/CodeLineageModel";

const CODE_LINEAGE_SESSION_STORAGE_PREFIX = "platform-workflow-lineage-code-session-v1";
const CODE_LINEAGE_SAVED_LAYOUT_SUFFIX = ":saved-layout";

export type SavedCodeLineageLayout = Pick<CodeLineageSessionState, "colorNodes" | "expanded" | "selectedVertexId" | "showLegend"> & {
  sourceIds: string[];
};

export function codeLineageSessionStorageKey(
  projectId: string | null | undefined,
  resourceId: string
): string {
  return `${CODE_LINEAGE_SESSION_STORAGE_PREFIX}:${projectId || "unscoped"}:${resourceId}`;
}

function isCodeLineageDataSource(value: unknown): value is CodeLineageDataSource {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<CodeLineageDataSource>;
  return [candidate.icon, candidate.id, candidate.kind, candidate.name, candidate.owner, candidate.outputName, candidate.subtitle]
    .every((field) => typeof field === "string");
}

export function readCodeLineageSessionState(storageKey: string): CodeLineageSessionState {
  if (typeof window === "undefined") return { expanded: false, selectedVertexId: null, vertices: [] };
  try {
    const raw = window.sessionStorage.getItem(storageKey);
    const parsed = raw ? JSON.parse(raw) as Partial<CodeLineageSessionState> : null;
    const vertices = Array.isArray(parsed?.vertices) ? parsed.vertices.filter(isCodeLineageDataSource) : [];
    const selectedVertexId = typeof parsed?.selectedVertexId === "string"
      && vertices.some((vertex) => vertex.id === parsed.selectedVertexId)
      ? parsed.selectedVertexId
      : null;
    return {
      colorNodes: parsed?.colorNodes !== false,
      expanded: Boolean(parsed?.expanded && vertices.length),
      showLegend: parsed?.showLegend !== false,
      selectedVertexId,
      vertices
    };
  } catch {
    return { expanded: false, selectedVertexId: null, vertices: [] };
  }
}

export function writeCodeLineageSessionState(storageKey: string, state: CodeLineageSessionState): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(storageKey, JSON.stringify(state));
  } catch {
    // Session persistence is progressive enhancement; graph interaction remains available without storage.
  }
}

export function readSavedCodeLineageLayout(storageKey: string): SavedCodeLineageLayout | null {
  try {
    const raw = window.localStorage.getItem(storageKey + CODE_LINEAGE_SAVED_LAYOUT_SUFFIX);
    const layout = raw ? JSON.parse(raw) as Partial<SavedCodeLineageLayout> | null : null;
    if (!layout || !Array.isArray(layout.sourceIds)) return null;
    const sourceIds = [...new Set(layout.sourceIds.filter((id): id is string => typeof id === "string" && Boolean(id)))];
    return {
      colorNodes: layout.colorNodes !== false,
      expanded: Boolean(layout.expanded),
      selectedVertexId: typeof layout.selectedVertexId === "string" ? layout.selectedVertexId : null,
      showLegend: layout.showLegend !== false,
      sourceIds
    };
  } catch {
    return null;
  }
}

export function saveCodeLineageLayout(storageKey: string, layout: SavedCodeLineageLayout): boolean {
  try {
    window.localStorage.setItem(storageKey + CODE_LINEAGE_SAVED_LAYOUT_SUFFIX, JSON.stringify(layout));
    return true;
  } catch {
    return false;
  }
}
