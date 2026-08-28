import { Button, Callout, Icon, Spinner, Tag } from "@blueprintjs/core";
import { useMemo, useRef } from "react";
import {
  useProductContextActions,
  useProductContextCrumb,
  useProductContextMenu
} from "../../../components/layout/ProductContextActions";
import type { I18nApi } from "../../../i18n";
import type { FileExplorerRecord, FoundryCodeProposal, FoundryCodeRepo } from "../../../shared/types";
import { formatTime } from "../domain/codeUtils";
import type { CodeHomeView } from "./domain/codeHomeModel";

type HomeTab = {
  id: CodeHomeView;
  label: string;
};

export type CodeDeveloperHomeDashboardProps = {
  homeTabs: HomeTab[];
  homeView: CodeHomeView;
  i18n: I18nApi;
  loading: boolean;
  notice: string | null;
  projectContext: FileExplorerRecord | null;
  pullRequestDescription: string;
  pullRequests: FoundryCodeProposal[];
  pullRequestTitle: string;
  query: string;
  repos: FoundryCodeRepo[];
  repositoryPullRequests: FoundryCodeProposal[];
  visibleRecentRepos: FoundryCodeRepo[];
  onCreateFlowOpen: () => void;
  onHomeViewChange: (view: CodeHomeView) => void;
  onOpenRepository: (repoId: string) => void;
  onQueryChange: (query: string) => void;
};

export function CodeDeveloperHomeDashboard({
  homeTabs,
  homeView,
  i18n,
  loading,
  notice,
  projectContext,
  pullRequestDescription,
  pullRequests,
  pullRequestTitle,
  query,
  repos,
  repositoryPullRequests,
  visibleRecentRepos,
  onCreateFlowOpen,
  onHomeViewChange,
  onOpenRepository,
  onQueryChange
}: CodeDeveloperHomeDashboardProps) {
  const handlersRef = useRef({ onCreateFlowOpen });
  handlersRef.current = { onCreateFlowOpen };
  const currentProjectDisplayPath = projectDisplayPath(projectContext, i18n.t("code.home.noProjectSelected"));
  const contextActions = useMemo(() => (
    <Button disabled={loading} intent="success" icon="plus" loading={loading} onClick={() => handlersRef.current.onCreateFlowOpen()}>
      {i18n.t("code.home.newRepository")}
    </Button>
  ), [i18n, loading]);

  useProductContextCrumb(null);
  useProductContextMenu(false);
  useProductContextActions(contextActions);

  return (
    <div className="code-developer-home">
      <section className="code-home-hero" aria-labelledby="code-home-title">
        <div className="code-home-hero__inner">
          <div className="code-home-hero__copy">
            <h1 id="code-home-title">{i18n.t("code.title")}</h1>
            <p>{i18n.t("code.subtitle")}</p>
            <span className="code-home-project-context">
              <Icon icon="folder-close" size={13} />
              {currentProjectDisplayPath}
            </span>
          </div>
          <div className="code-home-hero__art" aria-hidden="true">
            <svg className="code-home-hero__svg" viewBox="0 0 320 118" role="presentation">
              <g className="hero-grid">
                <path d="M32 16H304" />
                <path d="M32 58H304" />
                <path d="M32 100H304" />
                <path d="M70 8V108" />
                <path d="M154 8V108" />
                <path d="M238 8V108" />
              </g>
              <path className="hero-plane plane-blue" d="M78 68h82l28 24-28 24H78z" />
              <path className="hero-plane plane-green" d="M174 22h80l32 28-32 28h-80z" />
              <path className="hero-plane plane-neutral" d="M212 66h76l26 22-26 22h-76z" />
              <path className="hero-flow flow-muted" d="M18 38c42 20 82 22 122 18 46-4 72-28 118-28" />
              <path className="hero-flow flow-blue" d="M22 88c42-58 86-52 122-12 32 36 70 24 106-20 20-25 41-36 66-35" />
              <path className="hero-flow flow-blue flow-secondary" d="M34 102c28-34 58-42 88-30 33 14 58 42 96 18 31-20 48-54 90-62" />
              <g className="hero-nodes">
                <circle className="node-blue" cx="54" cy="72" r="8" />
                <circle className="node-blue" cx="120" cy="56" r="8" />
                <circle className="node-blue" cx="190" cy="52" r="8" />
                <circle className="node-blue" cx="266" cy="38" r="8" />
                <circle className="node-green" cx="218" cy="78" r="7" />
                <circle className="node-neutral" cx="286" cy="84" r="5" />
              </g>
            </svg>
          </div>
        </div>
      </section>
      <main className="code-developer-home__main code-developer-home__main--repositories">
        {notice ? (
          <Callout className="code-home-notice" intent={notice.includes("returned") || notice.includes("Failed") ? "danger" : "primary"} icon="info-sign">
            {notice}
          </Callout>
        ) : null}

        <section className="code-home-project-tracking" aria-label={i18n.t("code.home.projectTracking")}>
          <div className="code-home-project-tracking__title">
            <strong>{i18n.t("code.home.projectTracking")}</strong>
            <div className="code-home-project-tabs" role="tablist" aria-label={i18n.t("code.home.projectTracking")}>
              <button aria-selected="true" className="is-active" role="tab" type="button">
                {i18n.t("code.home.recents")}
              </button>
              <button aria-selected="false" disabled role="tab" type="button">
                {i18n.t("code.home.favorites")}
              </button>
              <button aria-selected="false" role="tab" type="button">
                {i18n.t("code.home.all")}
              </button>
            </div>
            <div className="code-home-tracking-project-context">
              <span>{i18n.t("code.home.currentProject")}</span>
              <strong>{currentProjectDisplayPath}</strong>
            </div>
          </div>
        </section>

        <div className="code-repository-home">
          <section className="code-pr-home">
            <div className="code-home-toolbar code-home-toolbar--repositories">
              <nav aria-label={i18n.t("code.home.pullRequests")} className="code-home-tabs code-home-tabs--pills">
                {homeTabs.map((tab) => (
                  <button
                    className={homeView === tab.id ? "active" : ""}
                    key={tab.id}
                    type="button"
                    onClick={() => onHomeViewChange(tab.id)}
                  >
                    {tab.label}
                  </button>
                ))}
              </nav>
              <label className="code-home-search code-home-search--pull-requests">
                <span className="code-home-visually-hidden">{i18n.t("code.home.findPullRequests")}</span>
                <Icon icon="search" />
                <input
                  placeholder={i18n.t("code.home.findPullRequests")}
                  type="search"
                  value={query}
                  onChange={(event) => onQueryChange(event.currentTarget.value)}
                />
              </label>
            </div>

            {pullRequests.length ? (
              <div className="code-home-pull-request-list">
                {pullRequests.map((proposal) => {
                  const proposalRepo = repos.find((repo) => repo.repoId === proposal.repoId);
                  return (
                    <button disabled={loading} key={proposal.proposalId} onClick={() => onOpenRepository(proposal.repoId)} type="button">
                      <span className="code-home-pull-request-list__title">
                        <Icon icon="git-pull" />
                        <span>
                          <strong>{proposal.title}</strong>
                          <small>{proposalRepo?.name ?? proposal.repoId} · #{proposal.proposalId.slice(0, 8)}</small>
                        </span>
                        <Tag intent={proposal.status === "blocked" ? "danger" : "primary"} minimal>{proposal.status}</Tag>
                      </span>
                      <span className="code-home-pull-request-list__meta">
                        <span>{proposal.branch}</span>
                        <span>{proposal.createdBy}</span>
                        <span>{formatTime(i18n.locale, proposal.createdAt)}</span>
                        <span>{i18n.t("code.pullRequests.changedFiles", { count: proposal.changeSummary.summary.changedFiles })}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="code-pr-empty-card">
                <div className="code-pr-empty-card__content">
                  <span className="code-pr-empty-card__icon" aria-hidden="true">
                    {loading ? <Spinner size={18} /> : <Icon icon="git-pull" size={20} />}
                  </span>
                  <strong>{loading ? i18n.t("status.loading") : pullRequestTitle}</strong>
                  <p>{pullRequestDescription}</p>
                </div>
              </div>
            )}
          </section>

          <aside className="code-repository-home__sidebar">
            <section className="code-home-side-card">
              <header>
                <h2>{i18n.t("code.home.whatsNew")}</h2>
                <Button minimal small rightIcon="share">{i18n.t("code.home.seeAll")}</Button>
              </header>
              <article className="code-home-news-card">
                <div>
                  <Tag minimal>{i18n.t("code.home.feature")}</Tag>
                  <span>{i18n.t("code.home.newsDate")}</span>
                </div>
                <strong>{i18n.t("code.home.codeScanningTitle")}</strong>
                <p>{i18n.t("code.home.codeScanningDescription")}</p>
                <button type="button">{i18n.t("code.home.more")}</button>
              </article>
            </section>

            <section className="code-home-side-card">
              <header>
                <h2>{i18n.t("code.home.repositories")}</h2>
                <Tag minimal round>{i18n.t("code.repoCount", { count: repos.length })}</Tag>
              </header>
              <div className="code-home-recents">
                <strong>{i18n.t("code.home.recents")}</strong>
                {visibleRecentRepos.map((repoItem) => (
                  <button disabled={loading} key={repoItem.repoId} onClick={() => onOpenRepository(repoItem.repoId)} type="button">
                    <Icon icon="folder-close" />
                    <span>
                      <strong>{repoItem.name}</strong>
                      <small>{repoItem.repoId}</small>
                    </span>
                    <Tag icon="git-pull" minimal>
                      {repositoryPullRequests.filter((proposal) => proposal.repoId === repoItem.repoId).length}
                    </Tag>
                  </button>
                ))}
                {!visibleRecentRepos.length ? (
                  <div className="code-home-recents__empty">
                    <Icon icon="folder-open" size={18} />
                    <small>{i18n.t("code.home.noRepositories")}</small>
                  </div>
                ) : null}
              </div>
            </section>

            <section className="code-home-side-card code-home-favorites">
              <h2>{i18n.t("code.home.favorites")}</h2>
              <p><Icon icon="star-empty" size={16} /> {i18n.t("code.home.noFavorites")}</p>
            </section>
          </aside>
        </div>
      </main>
    </div>
  );
}

function projectDisplayPath(project: FileExplorerRecord | null, fallback: string): string {
  const segments = [project?.portfolio, project?.name]
    .map((segment) => segment?.trim())
    .filter((segment): segment is string => Boolean(segment));
  return segments.length ? segments.join(" / ") : fallback;
}
