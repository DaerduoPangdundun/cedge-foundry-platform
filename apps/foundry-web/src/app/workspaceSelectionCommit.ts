import type { Selection } from "../shared/types";

/** Load selection parsing on interaction; a newer intent supersedes a pending chunk load. */
export function createWorkspaceSelectionCommitter(
  load: () => Promise<{ rememberWorkspaceSectionSelection(selection: Selection): void }> = () => import("../shared/contour-analysis-session")
) {
  let latest = 0;
  return async (selection: Selection, commit: () => void): Promise<void> => {
    const intent = ++latest;
    const { rememberWorkspaceSectionSelection } = await load();
    if (intent !== latest) return;
    rememberWorkspaceSectionSelection(selection);
    commit();
  };
}
