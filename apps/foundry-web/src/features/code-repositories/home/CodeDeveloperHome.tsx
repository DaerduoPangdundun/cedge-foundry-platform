import { useMemo, useState } from "react";
import type { I18nApi } from "../../../i18n";
import type { FileExplorerRecord, FoundryCodeProposal, FoundryCodeRepo, FoundryCodeRepositoryTemplate } from "../../../shared/types";
import { filterCodeHomePullRequests, type CodeHomeCard, type CodeHomeView } from "./domain/codeHomeModel";
import type { CodeCreateOpenTarget } from "../domain/codeTypes";
import { CodeDeveloperHomeDashboard } from "./CodeDeveloperHomeDashboard";
import { CodeRepositoryCreateFlow } from "./create/CodeRepositoryCreateFlow";

export function CodeDeveloperHome({
  homeView,
  i18n,
  loading,
  notice,
  projectContext,
  query,
  repos,
  repositoryTemplates,
  creatingRepository,
  currentUserId,
  proposals,
  onHomeViewChange,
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
  const homeTabs: Array<{ id: CodeHomeView; label: string }> = [
    { id: "all", label: i18n.t("code.home.pullRequests") },
    { id: "vscode", label: i18n.t("code.home.createdByYou") },
    { id: "learn", label: i18n.t("code.home.reviewRequested") }
  ];
  const visibleRecentRepos = repos.slice(0, 2);
  const visibleProposals = useMemo(
    () => filterCodeHomePullRequests(proposals, homeView, query, currentUserId, i18n.locale),
    [currentUserId, homeView, i18n.locale, proposals, query]
  );
  const pullRequestTitle = homeView === "learn"
    ? i18n.t("code.home.noReviewRequested")
    : i18n.t("code.home.noPullRequestsCreatedByYou");
  const pullRequestDescription = homeView === "learn"
    ? i18n.t("code.home.noReviewRequestedDescription")
    : i18n.t("code.home.noPullRequestsCreatedByYouDescription");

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
      />
    );
  }

  return (
    <CodeDeveloperHomeDashboard
      homeTabs={homeTabs}
      homeView={homeView}
      i18n={i18n}
      loading={loading}
      notice={notice}
      projectContext={projectContext}
      pullRequestDescription={pullRequestDescription}
      pullRequests={visibleProposals}
      pullRequestTitle={pullRequestTitle}
      repos={repos}
      query={query}
      repositoryPullRequests={proposals.filter((proposal) => proposal.status === "open" || proposal.status === "blocked")}
      visibleRecentRepos={visibleRecentRepos}
      onCreateFlowOpen={() => setCreateFlowOpen(true)}
      onHomeViewChange={onHomeViewChange}
      onOpenRepository={onOpenRepository}
      onQueryChange={onQueryChange}
    />
  );
}
