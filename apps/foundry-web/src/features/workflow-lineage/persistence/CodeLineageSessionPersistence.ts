import type { CodeLineageDataSource, CodeLineageSessionState } from "../integrations/code-lineage/CodeLineageModel";

const CODE_LINEAGE_SESSION_STORAGE_PREFIX = "platform-workflow-lineage-code-session-v1";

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
      expanded: Boolean(parsed?.expanded && vertices.length),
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
