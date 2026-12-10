import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import type { I18nApi } from "../../../../i18n";
import type { FileExplorerRecord, FoundryCodeRepo } from "../../../../shared/types";
import type { CodeLibraryPackage } from "../../domain/codeTypes";
import {
  installCodeNpmDependency,
  loadCodeNpmDependencies
} from "../../clients/integrations/codeDependencyClient";

type UseCodeLibraryActionsOptions = {
  
  i18n: I18nApi;
  projectContext: FileExplorerRecord | null;
  repo: FoundryCodeRepo | null;
  repoId: string;
  refreshChecksAndChanges: (targetRepoId?: string) => Promise<void>;
  setNotice: Dispatch<SetStateAction<string | null>>;
};

export function useCodeLibraryActions({
  i18n,
  projectContext,
  repo,
  repoId,
  refreshChecksAndChanges,
  setNotice
}: UseCodeLibraryActionsOptions) {
  const [libraryQuery, setLibraryQuery] = useState("");
  const [selectedLibraryId, setSelectedLibraryId] = useState<string | null>(null);
  const [installingLibraryId, setInstallingLibraryId] = useState<string | null>(null);
  const [libraryTaskRunnerId, setLibraryTaskRunnerId] = useState<string | null>(null);
  const [libraryTaskLogs, setLibraryTaskLogs] = useState<string[]>([]);
  const [dependencies, setDependencies] = useState<Awaited<ReturnType<typeof loadCodeNpmDependencies>> | null>(null);

  useEffect(() => {
    let cancelled = false;
    setDependencies(null);
    setSelectedLibraryId(null);
    setLibraryTaskRunnerId(null);
    setLibraryTaskLogs([]);
    if (!repoId || repo?.kind !== "function" || !repo.languages.some((language) => /typescript|javascript/i.test(language))) {
      return () => { cancelled = true; };
    }
    void loadCodeNpmDependencies(repoId, { projectContext })
      .then((response) => {
        if (!cancelled) setDependencies(response);
      })
      .catch((error) => {
        if (!cancelled) setNotice(error instanceof Error ? error.message : i18n.t("code.loadFailed"));
      });
    return () => { cancelled = true; };
  }, [i18n, projectContext, repo?.kind, repo?.languages, repoId, setNotice]);

  const installedLibraryIds = useMemo(
    () => new Set(dependencies?.dependencies.map((dependency) => dependency.name) ?? []),
    [dependencies]
  );

  async function handleInstallLibrary(library: CodeLibraryPackage) {
    if (installedLibraryIds.has(library.id)) return;
    setLibraryTaskRunnerId(library.id);
    setInstallingLibraryId(library.id);
    setLibraryTaskLogs([]);
    setNotice(i18n.t("code.libraries.installStarted", { name: library.name }));
    try {
      const result = await installCodeNpmDependency(repoId, { projectContext }, {
        name: library.name,
        spec: library.spec,
        ...(dependencies?.manifestModifiedAt ? { expectedManifestModifiedAt: dependencies.manifestModifiedAt } : {}),
        ...(dependencies?.lockModifiedAt ? { expectedLockModifiedAt: dependencies.lockModifiedAt } : {})
      });
      setDependencies(result);
      setLibraryTaskLogs(result.logs);
      await refreshChecksAndChanges(repoId);
      setNotice(i18n.t("code.libraries.installComplete", { name: library.name }));
    } catch (error) {
      const message = error instanceof Error ? error.message : i18n.t("code.loadFailed");
      setLibraryTaskLogs([message]);
      setNotice(message);
    } finally {
      setInstallingLibraryId(null);
    }
  }

  return {
    dependencies,
    handleInstallLibrary,
    installedLibraryIds,
    installingLibraryId,
    libraryQuery,
    libraryTaskLogs,
    libraryTaskRunnerId,
    selectedLibraryId,
    setLibraryQuery,
    setSelectedLibraryId
  };
}
