import { useState, type Dispatch, type SetStateAction } from "react";
import type { I18nApi } from "../../../../i18n";
import type { CodeLibraryPackage } from "../../domain/codeTypes";
import { codeLibraryPackages } from "./codeRepositoryLibraryModel";

type UseCodeLibraryActionsOptions = {
  i18n: I18nApi;
  setNotice: Dispatch<SetStateAction<string | null>>;
};

export function useCodeLibraryActions({ i18n, setNotice }: UseCodeLibraryActionsOptions) {
  const [libraryQuery, setLibraryQuery] = useState("");
  const [selectedLibraryId, setSelectedLibraryId] = useState<string | null>(null);
  const [installingLibraryId, setInstallingLibraryId] = useState<string | null>(null);
  const [libraryTaskRunnerId, setLibraryTaskRunnerId] = useState<string | null>(null);
  const [installedLibraryIds, setInstalledLibraryIds] = useState(
    () => new Set(codeLibraryPackages.filter((library) => library.installed).map((library) => library.id))
  );

  async function handleInstallLibrary(library: CodeLibraryPackage) {
    if (installedLibraryIds.has(library.id)) return;
    setLibraryTaskRunnerId(library.id);
    setInstallingLibraryId(library.id);
    setNotice(i18n.t("code.libraries.installStarted", { name: library.name }));
    await new Promise((resolve) => setTimeout(resolve, 900));
    setInstalledLibraryIds((current) => {
      const next = new Set(current);
      next.add(library.id);
      return next;
    });
    setInstallingLibraryId(null);
    setNotice(i18n.t("code.libraries.installComplete", { name: library.name }));
  }

  return {
    handleInstallLibrary,
    installedLibraryIds,
    installingLibraryId,
    libraryQuery,
    libraryTaskRunnerId,
    selectedLibraryId,
    setLibraryQuery,
    setSelectedLibraryId
  };
}
