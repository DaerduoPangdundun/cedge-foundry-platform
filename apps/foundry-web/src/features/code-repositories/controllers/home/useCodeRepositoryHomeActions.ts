import { useState, type Dispatch, type FormEvent, type SetStateAction } from "react";
import type { I18nApi } from "../../../../i18n";
import type {
  FoundryCodeProjectContext,
  FoundryCodeProposal,
  FoundryCodeRepo,
  FoundryCodeRepositoryTemplate,
  Selection
} from "../../../../shared/types";
import type {
  CodeCreateOpenTarget,
  CodeMode,
  CodeNewRepositoryTemplate
} from "../../domain/codeTypes";
import {
  selectCodeHomeCard,
  selectInitialCodeHomeTemplate,
  type CodeHomeCard,
  type CodeHomeCardId
} from "../../home/domain/codeHomeModel";
import {
  createCodeRepository,
  deleteCodeRepository,
  downloadCodeRepositoryArchive,
  updateCodeRepository
} from "../../clients/codeRepositoryClient";

type UseCodeRepositoryHomeActionsOptions = {
  codeProjectContext: FoundryCodeProjectContext | undefined;
  i18n: I18nApi;
  loadRepo: (repoId: string, projectContextOverride?: FoundryCodeProjectContext) => Promise<boolean>;
  newRepoName: string;
  openFile: (
    path: string,
    targetRepoId?: string,
    projectContextOverride?: FoundryCodeProjectContext
  ) => Promise<void>;
  repositoryTemplates: FoundryCodeRepositoryTemplate[];
  selectedCardTemplates: FoundryCodeRepositoryTemplate[];
  selectedHomeCard: CodeHomeCard | null;
  selectedTemplateId: string;
  setCreateRepoOpen: Dispatch<SetStateAction<boolean>>;
  setDeveloperHomeOpen: Dispatch<SetStateAction<boolean>>;
  setMode: Dispatch<SetStateAction<CodeMode>>;
  setNewRepoName: Dispatch<SetStateAction<string>>;
  setNewRepositoryTemplateOpen: Dispatch<SetStateAction<boolean>>;
  setNewRepositoryWizardTemplate: Dispatch<SetStateAction<CodeNewRepositoryTemplate | null>>;
  setNotice: Dispatch<SetStateAction<string | null>>;
  setRepos: Dispatch<SetStateAction<FoundryCodeRepo[]>>;
  setWorkspaceProposals: Dispatch<SetStateAction<FoundryCodeProposal[]>>;
  setRepo: Dispatch<SetStateAction<FoundryCodeRepo | null>>;
  setRepoId: Dispatch<SetStateAction<string>>;
  setSelectedHomeCardId: Dispatch<SetStateAction<CodeHomeCardId | null>>;
  setSelectedTemplateId: Dispatch<SetStateAction<string>>;
  onSelect: (selection: Selection) => void;
};

export function useCodeRepositoryHomeActions({
  codeProjectContext,
  i18n,
  loadRepo,
  newRepoName,
  openFile,
  repositoryTemplates,
  selectedCardTemplates,
  selectedHomeCard,
  selectedTemplateId,
  setCreateRepoOpen,
  setDeveloperHomeOpen,
  setMode,
  setNewRepoName,
  setNewRepositoryTemplateOpen,
  setNewRepositoryWizardTemplate,
  setNotice,
  setRepos,
  setWorkspaceProposals,
  setRepo,
  setRepoId,
  setSelectedHomeCardId,
  setSelectedTemplateId,
  onSelect
}: UseCodeRepositoryHomeActionsOptions) {
  const [creatingRepository, setCreatingRepository] = useState(false);
  const [deletingRepository, setDeletingRepository] = useState(false);

  async function handleOpenRepositoryFromHome(targetRepoId: string) {
    setMode("code");
    const loaded = await loadRepo(targetRepoId);
    if (loaded) setDeveloperHomeOpen(false);
  }

  function handleStartRepositoryCreate(cardId: CodeHomeCardId) {
    const card = selectCodeHomeCard(cardId);
    if (!card) return;
    const template = selectInitialCodeHomeTemplate(repositoryTemplates, card);
    if (!template) {
      setNotice(i18n.t("code.home.noTemplates"));
      return;
    }
    setSelectedHomeCardId(card.id);
    setSelectedTemplateId(template.templateId);
    setNewRepoName(template.defaultName);
    setCreateRepoOpen(true);
  }

  function closeRepositoryCreateDialog() {
    if (creatingRepository) return;
    setCreateRepoOpen(false);
    setSelectedHomeCardId(null);
    setSelectedTemplateId("");
    setNewRepoName("");
  }

  async function createRepositoryFromTemplate(
    card: CodeHomeCard,
    template: FoundryCodeRepositoryTemplate,
    repositoryName: string,
    openTarget: CodeCreateOpenTarget = "repository"
  ) {
    const name = repositoryName.trim();
    if (!name) return false;
    setCreatingRepository(true);
    setNotice(null);
    try {
      const result = await createCodeRepository({
        name,
        templateId: template.templateId,
        kind: card.repositoryKind,
        projectContext: codeProjectContext
      });
      setRepos((current) => [result.repo, ...current.filter((item) => item.repoId !== result.repo.repoId)]);
      window.dispatchEvent(new CustomEvent("foundry-code-repositories-changed", { detail: { repoId: result.repo.repoId } }));
      setCreateRepoOpen(false);
      setNewRepositoryTemplateOpen(false);
      setNewRepositoryWizardTemplate(null);
      setSelectedHomeCardId(null);
      setSelectedTemplateId("");
      setNewRepoName("");
      setMode("code");
      const loaded = await loadRepo(
        result.repo.repoId,
        result.repo.projectContext ?? codeProjectContext
      );
      if (loaded) {
        setDeveloperHomeOpen(false);
        if (result.entrypoint) {
          await openFile(
            result.entrypoint,
            result.repo.repoId,
            result.repo.projectContext ?? codeProjectContext
          );
        }
      }
      setNotice(i18n.t("code.home.createdRepository", { name: result.repo.name }));
      onSelect({ type: "foundryCodeRepository", id: result.repo.repoId, payload: result.repo });
      if (openTarget === "download") {
        await downloadCodeRepositoryArchive(result.repo.repoId, {
          projectContext: result.repo.projectContext ?? null
        });
        setNotice(i18n.t("code.home.exportedSourceArchive", { name: result.repo.name }));
      }
      return true;
    } catch (err) {
      setNotice(err instanceof Error ? err.message : i18n.t("code.home.createFailed"));
      return false;
    } finally {
      setCreatingRepository(false);
    }
  }

  async function handleCreateRepository(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const card = selectedHomeCard;
    const template = repositoryTemplates.find((item) => item.templateId === selectedTemplateId) ?? selectedCardTemplates[0];
    if (!card || !template) return;
    await createRepositoryFromTemplate(card, template, newRepoName.trim());
  }

  async function handleDeleteRepository(targetRepo: FoundryCodeRepo) {
    setDeletingRepository(true);
    setNotice(null);
    try {
      await deleteCodeRepository(targetRepo.repoId, codeProjectContext);
      setRepos((current) => current.filter((item) => item.repoId !== targetRepo.repoId));
      setWorkspaceProposals((current) => current.filter((proposal) => proposal.repoId !== targetRepo.repoId));
      setRepoId("");
      setDeveloperHomeOpen(true);
      setMode("code");
      window.dispatchEvent(new CustomEvent("foundry-code-repositories-changed", {
        detail: { deleted: true, repoId: targetRepo.repoId }
      }));
      setNotice(i18n.t("code.settings.deletedRepository", { name: targetRepo.name }));
      return true;
    } catch (err) {
      setNotice(err instanceof Error ? err.message : i18n.t("code.settings.deleteFailed"));
      return false;
    } finally {
      setDeletingRepository(false);
    }
  }

  async function handleUpdateRepository(
    targetRepo: FoundryCodeRepo,
    name: string,
    description: string,
    settings?: FoundryCodeRepo["settings"]
  ) {
    const normalizedName = name.trim();
    if (!normalizedName) return false;
    setNotice(null);
    try {
      const result = await updateCodeRepository(targetRepo.repoId, {
        name: normalizedName,
        description: description.trim(),
        settings,
        projectContext: codeProjectContext
      });
      setRepo(result.repo);
      setRepos((current) => current.map((item) => item.repoId === result.repo.repoId ? result.repo : item));
      window.dispatchEvent(new CustomEvent("foundry-code-repositories-changed", {
        detail: { repoId: result.repo.repoId, updated: true }
      }));
      setNotice(i18n.t("code.settings.savedRepository"));
      onSelect({ type: "foundryCodeRepository", id: result.repo.repoId, payload: result.repo });
      return true;
    } catch (err) {
      setNotice(err instanceof Error ? err.message : i18n.t("code.settings.saveFailed"));
      return false;
    }
  }

  return {
    closeRepositoryCreateDialog,
    createRepositoryFromTemplate,
    creatingRepository,
    deletingRepository,
    handleDeleteRepository,
    handleCreateRepository,
    handleOpenRepositoryFromHome,
    handleUpdateRepository,
    handleStartRepositoryCreate
  };
}
