const selectedBranches = new Map<string, string>();
const STORAGE_PREFIX = "foundry:code:workspace-branch:";

export function selectedCodeWorkspaceBranch(repoId: string): string | undefined {
  const cached = selectedBranches.get(repoId);
  if (cached) return cached;
  try {
    const stored = globalThis.sessionStorage?.getItem(`${STORAGE_PREFIX}${repoId}`)?.trim();
    if (stored) selectedBranches.set(repoId, stored);
    return stored || undefined;
  } catch {
    return undefined;
  }
}

export function selectCodeWorkspaceBranch(repoId: string, branch: string): void {
  const normalized = branch.trim();
  if (!normalized) return;
  selectedBranches.set(repoId, normalized);
  try {
    globalThis.sessionStorage?.setItem(`${STORAGE_PREFIX}${repoId}`, normalized);
  } catch {
    // In-memory isolation remains available when browser storage is unavailable.
  }
}

export function codeRepositoryIdFromApiPath(path: string): string | undefined {
  const match = path.match(/\/api\/code\/repos\/([^/?#]+)/);
  if (!match?.[1]) return undefined;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return undefined;
  }
}
