import { useState } from "react";
import type { CodeHomeCardId, CodeHomeView } from "../../home/domain/codeHomeModel";
import type { CodeActivityView, CodeMode, CodeNewRepositoryTemplate } from "../../domain/codeTypes";

export function useCodeRepositoryShellState() {
  const [diffPath, setDiffPath] = useState<string | null>(null);
  const [fileSearchQuery, setFileSearchQuery] = useState("");
  const [mode, setMode] = useState<CodeMode>("code");
  const [codeActivityView, setCodeActivityView] = useState<CodeActivityView>("files");
  const [developerHomeOpen, setDeveloperHomeOpen] = useState(true);
  const [developerHomeView, setDeveloperHomeView] = useState<CodeHomeView>("all");
  const [developerHomeQuery, setDeveloperHomeQuery] = useState("");
  const [createRepoOpen, setCreateRepoOpen] = useState(false);
  const [newRepositoryTemplateOpen, setNewRepositoryTemplateOpen] = useState(false);
  const [newRepositoryWizardTemplate, setNewRepositoryWizardTemplate] = useState<CodeNewRepositoryTemplate | null>(null);
  const [selectedHomeCardId, setSelectedHomeCardId] = useState<CodeHomeCardId | null>(null);
  const [handledCreateIntentId, setHandledCreateIntentId] = useState<string | null>(null);
  const [handledRepositoryIntentId, setHandledRepositoryIntentId] = useState<string | null>(null);
  const [newRepoName, setNewRepoName] = useState("");
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  return {
    codeActivityView,
    createRepoOpen,
    developerHomeOpen,
    developerHomeQuery,
    developerHomeView,
    diffPath,
    fileSearchQuery,
    handledCreateIntentId,
    handledRepositoryIntentId,
    mode,
    newRepoName,
    newRepositoryTemplateOpen,
    newRepositoryWizardTemplate,
    notice,
    selectedHomeCardId,
    selectedTemplateId,
    setCodeActivityView,
    setCreateRepoOpen,
    setDeveloperHomeOpen,
    setDeveloperHomeQuery,
    setDeveloperHomeView,
    setDiffPath,
    setFileSearchQuery,
    setHandledCreateIntentId,
    setHandledRepositoryIntentId,
    setMode,
    setNewRepoName,
    setNewRepositoryTemplateOpen,
    setNewRepositoryWizardTemplate,
    setNotice,
    setSelectedHomeCardId,
    setSelectedTemplateId
  };
}
