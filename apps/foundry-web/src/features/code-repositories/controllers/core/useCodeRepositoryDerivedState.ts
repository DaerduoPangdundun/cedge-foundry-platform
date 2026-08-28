import { useMemo } from "react";
import type { DataConnectionSource } from "#shared/data-connection";
import type {
  DataConnectionRegistryResponse,
  FileExplorerRecord,
  FoundryCodeBranch,
  FoundryCodeBuildRecord,
  FoundryCodeChangeSummary,
  FoundryCodeCheck,
  FoundryCodeFile,
  FoundryCodeLineage,
  FoundryCodeRepo,
  FoundryCodeRepositoryTemplate,
  FoundryCodeProjectContext,
  Selection
} from "../../../../shared/types";
import { matchesQuery } from "../../../../shared/utils";
import type {
  CodeLibraryPackage,
  CodeSourceControlFileRow,
  OpenFileBuffer
} from "../../domain/codeTypes";
import { codeLibraryPackages } from "../../integrations/libraries/codeRepositoryLibraryModel";
import {
  codeHomeTemplatesForCard,
  filterCodeHomeRepos,
  selectCodeHomeCard,
  type CodeHomeCardId
} from "../../home/domain/codeHomeModel";
import { toCodeProjectContext } from "../../domain/codeUtils";

type UseCodeRepositoryDerivedStateOptions = {
  activeFile: FoundryCodeFile | null;
  branches: FoundryCodeBranch[];
  builds: FoundryCodeBuildRecord[];
  changes: FoundryCodeChangeSummary | null;
  checks: FoundryCodeCheck[];
  dataConnectionRegistry: DataConnectionRegistryResponse | null;
  defaultPortfolio: string;
  developerHomeQuery: string;
  editorContent: string;
  fileBuffers: Record<string, OpenFileBuffer>;
  installedLibraryIds: Set<string>;
  lineage: FoundryCodeLineage | null;
  originalContent: string;
  projectContext: FileExplorerRecord | null;
  query: string;
  repos: FoundryCodeRepo[];
  repositoryTemplates: FoundryCodeRepositoryTemplate[];
  selectedCommitPaths: string[];
  selectedHomeCardId: CodeHomeCardId | null;
  selectedImportedSourceId: string | null;
  selectedLibraryId: string | null;
  selection: Selection;
};

export function useCodeRepositoryDerivedState({
  activeFile,
  branches,
  builds,
  changes,
  checks,
  dataConnectionRegistry,
  defaultPortfolio,
  developerHomeQuery,
  editorContent,
  fileBuffers,
  installedLibraryIds,
  lineage,
  originalContent,
  projectContext,
  query,
  repos,
  repositoryTemplates,
  selectedCommitPaths,
  selectedHomeCardId,
  selectedImportedSourceId,
  selectedLibraryId,
  selection,
}: UseCodeRepositoryDerivedStateOptions) {
  const editorDirty = Boolean(activeFile && editorContent !== originalContent);
  const activeFileChanged = Boolean(activeFile && changes?.files.some((file) => file.path === activeFile.path));
  const dirtyOpenTabCount = Object.values(fileBuffers).filter((buffer) => buffer.content !== buffer.originalContent).length;
  const workingTreeDirty = Boolean(changes?.dirty || dirtyOpenTabCount);
  const changeFilePaths = useMemo(() => (changes?.files ?? []).map((file) => file.path), [changes]);
  const dirtyBufferPaths = useMemo(() => {
    const paths = new Set<string>();
    for (const buffer of Object.values(fileBuffers)) {
      if (buffer.content !== buffer.originalContent) paths.add(buffer.file.path);
    }
    if (activeFile && editorDirty) paths.add(activeFile.path);
    return [...paths];
  }, [activeFile, editorDirty, fileBuffers]);
  const commitTargetPaths = useMemo(
    () => [...new Set([...selectedCommitPaths, ...dirtyBufferPaths])],
    [dirtyBufferPaths, selectedCommitPaths]
  );
  const selectedChangeCount = selectedCommitPaths.filter((path) => changeFilePaths.includes(path)).length;
  const allChangeFilesSelected = Boolean(changeFilePaths.length && selectedChangeCount === changeFilePaths.length);
  const currentBranch = branches.find((branch) => branch.current) ?? branches[0];
  const commitBlockedByProtection = Boolean(currentBranch?.protected);
  const commitDisabled = commitBlockedByProtection
    || !workingTreeDirty
    || (Boolean(changes?.files.length) && !commitTargetPaths.length);
  const sourceControlFileRows = useMemo<CodeSourceControlFileRow[]>(() => {
    const rows = new Map<string, CodeSourceControlFileRow>();
    for (const file of changes?.files ?? []) {
      rows.set(file.path, {
        path: file.path,
        status: file.status,
        selected: selectedCommitPaths.includes(file.path),
        saved: true
      });
    }
    for (const path of dirtyBufferPaths) {
      if (!rows.has(path)) {
        rows.set(path, {
          path,
          status: "unsaved",
          selected: true,
          saved: false
        });
      }
    }
    return [...rows.values()];
  }, [changes?.files, dirtyBufferPaths, selectedCommitPaths]);
  const activeBuild = builds.find((build) => selection?.id === build.buildId) ?? builds[0];
  const filteredBuilds = builds.filter((build) => matchesQuery(query, build));
  const failedChecks = checks.filter((check) => check.status === "failed").length;
  const warningChecks = checks.filter((check) => check.status === "warning").length;
  const outputDatasets = useMemo(
    () => [...new Set((lineage?.transforms ?? []).flatMap((transform) => transform.outputs))],
    [lineage]
  );
  const codeProjectContext = useMemo<FoundryCodeProjectContext | undefined>(
    () => toCodeProjectContext(projectContext, defaultPortfolio),
    [defaultPortfolio, projectContext]
  );
  const breadcrumbSegments = codeProjectContext?.pathSegments ?? [defaultPortfolio];
  const visibleHomeRepos = useMemo(
    () => filterCodeHomeRepos(repos, developerHomeQuery),
    [developerHomeQuery, repos]
  );
  const selectedHomeCard = selectCodeHomeCard(selectedHomeCardId);
  const libraryPackages = useMemo<CodeLibraryPackage[]>(
    () => codeLibraryPackages.map((library) => ({ ...library, installed: installedLibraryIds.has(library.id) })),
    [installedLibraryIds]
  );
  const selectedLibrary = libraryPackages.find((library) => library.id === selectedLibraryId) ?? null;
  const importedSources = useMemo<DataConnectionSource[]>(
    () => dataConnectionRegistry?.sources ?? [],
    [dataConnectionRegistry]
  );
  const selectedImportedSource = importedSources.find((source) => source.id === selectedImportedSourceId) ?? null;
  const selectedCardTemplates = useMemo(
    () => codeHomeTemplatesForCard(repositoryTemplates, selectedHomeCard),
    [repositoryTemplates, selectedHomeCard]
  );

  return {
    activeBuild,
    activeFileChanged,
    allChangeFilesSelected,
    breadcrumbSegments,
    changeFilePaths,
    codeProjectContext,
    commitDisabled,
    commitBlockedByProtection,
    commitTargetPaths,
    currentBranch,
    dirtyBufferPaths,
    dirtyOpenTabCount,
    editorDirty,
    failedChecks,
    filteredBuilds,
    importedSources,
    libraryPackages,
    outputDatasets,
    selectedCardTemplates,
    selectedChangeCount,
    selectedHomeCard,
    selectedImportedSource,
    selectedLibrary,
    sourceControlFileRows,
    visibleHomeRepos,
    warningChecks,
    workingTreeDirty
  };
}
