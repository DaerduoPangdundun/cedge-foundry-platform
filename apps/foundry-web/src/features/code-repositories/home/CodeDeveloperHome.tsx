import { useState } from "react";
import type { I18nApi } from "../../../i18n";
import type { FileExplorerRecord, FoundryCodeProposal, FoundryCodeRepo, FoundryCodeRepositoryTemplate } from "../../../shared/types";
import { type CodeHomeCard, type CodeHomeView } from "./domain/codeHomeModel";
import type { CodeCreateOpenTarget } from "../domain/codeTypes";
import { CodeDeveloperHomeDashboard } from "./CodeDeveloperHomeDashboard";
import { CodeRepositoryCreateFlow } from "./create/CodeRepositoryCreateFlow";
import { CodeFreeApplicationManager } from "../free-applications/CodeFreeApplicationManager";
import { CodeProjectSourceList } from "../free-applications/CodeProjectSourceList";

export function CodeDeveloperHome({
  i18n,
  loading,
  notice,
  projectContext,
  query,
  repos,
  repositoryTemplates,
  creatingRepository,
  onOpenRepository,
  onCreateRepository,
  onQueryChange
}: {
  homeView: CodeHomeView;
  i18n: I18nApi;
  loading: boolean;
  notice: string | null;
  projectContext: FileExplorerRecord | null;
  query: string;
  repos: FoundryCodeRepo[];
  repositoryTemplates: FoundryCodeRepositoryTemplate[];
  creatingRepository: boolean;
  currentUserId: string | null;
  proposals: FoundryCodeProposal[];
  onHomeViewChange: (view: CodeHomeView) => void;
  onOpenRepository: (repoId: string) => void;
  onCreateRepository: (
    card: CodeHomeCard,
    template: FoundryCodeRepositoryTemplate,
    name: string,
    openTarget: CodeCreateOpenTarget
  ) => Promise<boolean>;
  onQueryChange: (query: string) => void;
}) {
  const [createFlowOpen, setCreateFlowOpen] = useState(false);
  const [freeApplicationCreateOpen, setFreeApplicationCreateOpen] = useState(false);

  if (createFlowOpen) {
    return (
      <CodeRepositoryCreateFlow
        creatingRepository={creatingRepository}
        i18n={i18n}
        notice={notice}
        projectContext={projectContext}
        repositoryTemplates={repositoryTemplates}
        onClose={() => setCreateFlowOpen(false)}
        onCreateRepository={onCreateRepository}
        onCreateFreeApplication={() => {
          setCreateFlowOpen(false);
          setFreeApplicationCreateOpen(true);
        }}
      />
    );
  }

  if (freeApplicationCreateOpen) {
    return <div className="code-developer-home"><main className="code-developer-home__main">
      <CodeFreeApplicationManager i18n={i18n} projectContext={projectContext} createOpen onCreateClose={() => setFreeApplicationCreateOpen(false)} />
    </main></div>;
  }

  return (
    <CodeDeveloperHomeDashboard
      i18n={i18n}
      loading={loading}
      notice={notice}
      projectContext={projectContext}
      codeSources={<CodeProjectSourceList i18n={i18n} projectContext={projectContext} repos={repos} loading={loading} query={query} onQueryChange={onQueryChange} onOpenRepository={onOpenRepository} />}
      onCreateFlowOpen={() => setCreateFlowOpen(true)}
    />
  );
}
