import { useEffect, useState } from "react";
import type { I18nApi } from "../../../../i18n";
import type {
  FileExplorerRecord,
  FoundryCodeBranch,
  FoundryCodeBuildRecord,
  FoundryCodeChangeSummary,
  FoundryCodeCheck,
  FoundryCodeCommit,
  FoundryCodeDiff,
  FoundryCodeFile,
  FoundryCodeLineage,
  FoundryCodePreview,
  FoundryCodeProposal,
  FoundryCodeProjectContext,
  FoundryCodeRepo,
  FoundryCodeRepositoryTemplate,
  FoundryCodeTreeItem,
  FoundryCodeWorkspaceResponse
} from "../../../../shared/types";
import { firstFileInTree, updateTreeChildren } from "../../domain/codeUtils";
import {
  loadCodeDirectoryTree,
  loadCodeRepositoryReviewState,
  loadCodeRepositoryRuntime,
  loadCodeWorkspaceCatalog
} from "../../clients/codeRepositoryClient";

type UseCodeRepositoryDataOptions = {
  activeFile: FoundryCodeFile | null;
  defaultPortfolio: string;
  i18n: I18nApi;
  projectContext: FileExplorerRecord | null;
  onLoadWorkspaceStart: () => void;
  onDiffPathReset: () => void;
  onNotice: (message: string | null) => void;
  onOpenInitialFile: (
    path: string,
    repoId: string,
    projectContextOverride?: FoundryCodeProjectContext
  ) => Promise<void>;
};

export function useCodeRepositoryData({
  activeFile,
  defaultPortfolio,
  i18n,
  projectContext,
  onLoadWorkspaceStart,
  onDiffPathReset,
  onNotice,
  onOpenInitialFile
}: UseCodeRepositoryDataOptions) {
  const [workspace, setWorkspace] = useState<FoundryCodeWorkspaceResponse | null>(null);
  const [repos, setRepos] = useState<FoundryCodeRepo[]>([]);
  const [repositoryTemplates, setRepositoryTemplates] = useState<FoundryCodeRepositoryTemplate[]>([]);
  const [repoId, setRepoId] = useState("");
  const [repo, setRepo] = useState<FoundryCodeRepo | null>(null);
  const [branches, setBranches] = useState<FoundryCodeBranch[]>([]);
  const [tree, setTree] = useState<FoundryCodeTreeItem | null>(null);
  const [lineage, setLineage] = useState<FoundryCodeLineage | null>(null);
  const [preview, setPreview] = useState<FoundryCodePreview | null>(null);
  const [proposals, setProposals] = useState<FoundryCodeProposal[]>([]);
  const [workspaceProposals, setWorkspaceProposals] = useState<FoundryCodeProposal[]>([]);
  const [builds, setBuilds] = useState<FoundryCodeBuildRecord[]>([]);
  const [checks, setChecks] = useState<FoundryCodeCheck[]>([]);
  const [changes, setChanges] = useState<FoundryCodeChangeSummary | null>(null);
  const [diff, setDiff] = useState<FoundryCodeDiff | null>(null);
  const [commits, setCommits] = useState<FoundryCodeCommit[]>([]);
  const [loadingTreePaths, setLoadingTreePaths] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);

  async function loadDirectoryChildren(item: FoundryCodeTreeItem, targetRepoId = repoId) {
    if (!targetRepoId || item.kind !== "directory" || item.children !== undefined) return;
    setLoadingTreePaths((current) => new Set(current).add(item.path));
    try {
      const result = await loadCodeDirectoryTree(targetRepoId, { defaultPortfolio, projectContext }, item.path);
      setTree((current) => updateTreeChildren(current, result.root.path, result.root.children ?? []));
    } catch (err) {
      onNotice(err instanceof Error ? err.message : "Failed to load directory.");
    } finally {
      setLoadingTreePaths((current) => {
        const next = new Set(current);
        next.delete(item.path);
        return next;
      });
    }
  }

  async function refreshChecksAndChanges(targetRepoId = repoId) {
    if (!targetRepoId) return;
    const reviewState = await loadCodeRepositoryReviewState(targetRepoId, { defaultPortfolio, projectContext });
    setChecks(reviewState.checks);
    setChanges(reviewState.changes);
    setDiff(reviewState.diff);
    onDiffPathReset();
    setCommits(reviewState.commits);
  }

  async function loadRepo(
    nextRepoId: string,
    projectContextOverride?: FoundryCodeProjectContext
  ): Promise<boolean> {
    if (!nextRepoId) return false;
    setLoading(true);
    onNotice(null);
    try {
      const runtime = await loadCodeRepositoryRuntime(nextRepoId, {
        defaultPortfolio,
        projectContext: projectContextOverride ?? projectContext
      });
      setRepoId(nextRepoId);
      setRepo(runtime.repo);
      setBranches(runtime.branches);
      setTree(runtime.tree);
      setLoadingTreePaths(new Set());
      setBuilds(runtime.builds);
      setLineage(runtime.lineage);
      setPreview(runtime.preview);
      setProposals(runtime.proposals);
      setChecks(runtime.checks);
      setChanges(runtime.changes);
      setDiff(runtime.diff);
      onDiffPathReset();
      setCommits(runtime.commits);
      const file = activeFile?.repoId === nextRepoId ? activeFile : firstFileInTree(runtime.tree);
      if (file?.path) {
        try {
          await onOpenInitialFile(file.path, nextRepoId, projectContextOverride);
        } catch (error) {
          onNotice(error instanceof Error ? error.message : "Failed to open the initial repository file.");
        }
      }
      return true;
    } catch (err) {
      onNotice(err instanceof Error ? err.message : i18n.t("code.loadFailed"));
      return false;
    } finally {
      setLoading(false);
    }
  }

  async function loadWorkspace() {
    setLoading(true);
    onNotice(null);
    onLoadWorkspaceStart();
    try {
      const catalog = await loadCodeWorkspaceCatalog({ defaultPortfolio, projectContext });
      setWorkspace(catalog.workspace);
      setWorkspaceProposals(catalog.proposals);
      setRepos(catalog.repos);
      setRepositoryTemplates(catalog.templates);
      const initialRepoId = repoId || catalog.workspace.defaultRepoId || catalog.repos[0]?.repoId || "";
      setRepoId(initialRepoId);
    } catch (err) {
      onNotice(err instanceof Error ? err.message : i18n.t("code.loadFailed"));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadWorkspace();
  }, [projectContext?.id]);

  return {
    branches,
    builds,
    changes,
    checks,
    commits,
    diff,
    lineage,
    loadDirectoryChildren,
    loading,
    loadingTreePaths,
    loadRepo,
    preview,
    proposals,
    refreshChecksAndChanges,
    repo,
    repoId,
    repos,
    repositoryTemplates,
    setBranches,
    setBuilds,
    setChanges,
    setChecks,
    setCommits,
    setDiff,
    setLineage,
    setLoadingTreePaths,
    setPreview,
    setProposals,
    setWorkspaceProposals,
    setRepo,
    setRepoId,
    setRepos,
    setTree,
    tree,
    workspace,
    workspaceProposals
  };
}
