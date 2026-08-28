import { Button, Callout, Card, FormGroup, HTMLSelect, Icon, InputGroup, Intent, NonIdealState, Spinner, Tag } from "@blueprintjs/core";
import type { IconName } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import { apiGet, apiPatch } from "../../../shared/api";
import { useI18n } from "../../../i18n/context";
import type {
  CodeBuildsResponse,
  CodeRepositoriesResponse,
  CodeRepositoryTemplatesResponse,
  FoundryCodeBuildRecord,
  FoundryCodeRepo,
  FoundryCodeRepositoryTemplate,
  FoundryCodeRepositoryUpdateResult,
  FoundryCodeWorkspaceResponse,
  PlatformAuthSessionResponse,
  SectionId
} from "../../../shared/types";
import { PLATFORM_ADMIN_PERMISSION, sessionHasPlatformPermission } from "../shared/access";
import { compactDateTimeLabel, serviceAccountErrorMessage } from "../shared/utils";

type CodeWorkbookFilter = "all" | "repos" | "templates" | "builds" | "attention";
type CodeWorkbookRowState = "ready" | "attention" | "blocked";

type CodeWorkbookRow = {
  id: string;
  description: string;
  details: string[];
  icon: IconName;
  kind: "repo" | "template" | "build";
  repo?: FoundryCodeRepo;
  searchText: string;
  state: CodeWorkbookRowState;
  status: string;
  tags: string[];
  title: string;
  updatedAt?: string;
};

export function ControlPanelCodeWorkbookProfiles({
  authSession,
  onNavigate
}: {
  authSession: PlatformAuthSessionResponse | null;
  onNavigate: (section: SectionId) => void;
}) {
  const i18n = useI18n();
  const canRead = sessionHasPlatformPermission(authSession, PLATFORM_ADMIN_PERMISSION);
  const [workspace, setWorkspace] = useState<FoundryCodeWorkspaceResponse | null>(null);
  const [repos, setRepos] = useState<FoundryCodeRepo[]>([]);
  const [templates, setTemplates] = useState<FoundryCodeRepositoryTemplate[]>([]);
  const [builds, setBuilds] = useState<FoundryCodeBuildRecord[]>([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<CodeWorkbookFilter>("all");
  const [loading, setLoading] = useState(false);
  const [pendingRepoId, setPendingRepoId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function loadCodeWorkbookProfiles() {
    if (!canRead) return;
    setLoading(true);
    setError(null);
    try {
      const [workspaceResponse, reposResponse, templatesResponse, buildsResponse] = await Promise.all([
        apiGet<FoundryCodeWorkspaceResponse>("/api/code/workspaces"),
        apiGet<CodeRepositoriesResponse>("/api/code/repos?includeArchived=true"),
        apiGet<CodeRepositoryTemplatesResponse>("/api/code/repository-templates"),
        apiGet<CodeBuildsResponse>("/api/code/builds")
      ]);
      setWorkspace(workspaceResponse);
      setRepos(reposResponse.repos);
      setTemplates(templatesResponse.templates);
      setBuilds(buildsResponse.builds);
    } catch (loadError) {
      setError(serviceAccountErrorMessage(loadError, i18n.t("aipControl.codeWorkbook.loadFailed")));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadCodeWorkbookProfiles();
  }, [canRead]);

  function replaceRepo(repo: FoundryCodeRepo) {
    setRepos((current) => [repo, ...current.filter((item) => item.repoId !== repo.repoId)]);
  }

  async function setRepoArchived(repo: FoundryCodeRepo, archived: boolean) {
    setPendingRepoId(repo.repoId);
    setNotice(null);
    setError(null);
    try {
      const response = await apiPatch<FoundryCodeRepositoryUpdateResult>(
        `/api/code/repos/${encodeURIComponent(repo.repoId)}`,
        { archived }
      );
      replaceRepo(response.repo);
      setNotice(i18n.t(archived ? "aipControl.codeWorkbook.repoArchived" : "aipControl.codeWorkbook.repoRestored", {
        name: response.repo.name || response.repo.repoId
      }));
    } catch (archiveError) {
      setError(serviceAccountErrorMessage(archiveError, i18n.t("aipControl.codeWorkbook.repoActionFailed")));
    } finally {
      setPendingRepoId(null);
    }
  }

  const rows = useMemo(() => [
    ...repos.map((repo) => repoWorkbookRow(repo, i18n)),
    ...templates.map((template) => templateWorkbookRow(template, i18n)),
    ...builds.map((build) => buildWorkbookRow(build, i18n))
  ].sort((left, right) => rowStateRank(left.state) - rowStateRank(right.state) || (right.updatedAt ?? "").localeCompare(left.updatedAt ?? "")), [
    builds,
    i18n,
    repos,
    templates
  ]);

  const visibleRows = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (filter === "repos" && row.kind !== "repo") return false;
      if (filter === "templates" && row.kind !== "template") return false;
      if (filter === "builds" && row.kind !== "build") return false;
      if (filter === "attention" && row.state === "ready") return false;
      return !normalizedQuery || row.searchText.toLowerCase().includes(normalizedQuery);
    });
  }, [filter, query, rows]);

  const activeRepos = repos.filter((repo) => repo.status !== "archived").length;
  const failedBuilds = builds.filter((build) => build.status === "failed").length;
  const warningBuilds = builds.filter((build) => build.summary.warnings > 0 || build.summary.errors > 0).length;
  const filterOptions: Array<{ id: CodeWorkbookFilter; label: string; count: number }> = [
    { id: "all", label: i18n.t("aipControl.codeWorkbook.filter.all"), count: rows.length },
    { id: "repos", label: i18n.t("aipControl.codeWorkbook.filter.repos"), count: repos.length },
    { id: "templates", label: i18n.t("aipControl.codeWorkbook.filter.templates"), count: templates.length },
    { id: "builds", label: i18n.t("aipControl.codeWorkbook.filter.builds"), count: builds.length },
    { id: "attention", label: i18n.t("aipControl.codeWorkbook.filter.attention"), count: rows.filter((row) => row.state !== "ready").length }
  ];

  function exportCodeWorkbookCsv() {
    const blob = new Blob([buildCodeWorkbookRowsCsv(visibleRows)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `control-panel-code-workbook-${filter}-${dateSlug(new Date())}.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <header className="control-panel-home-header">
        <div className="control-panel-home-heading">
          <div>
            <h1>{i18n.t("aipControl.codeWorkbook.title")}</h1>
            <p>{i18n.t("aipControl.codeWorkbook.subtitle")}</p>
          </div>
          <div className="aip-control-code-actions">
            <Button icon="code" onClick={() => onNavigate("code")}>
              {i18n.t("aipControl.codeWorkbook.openCode")}
            </Button>
            <Button icon="refresh" loading={loading} disabled={!canRead} onClick={() => void loadCodeWorkbookProfiles()}>
              {i18n.t("common.refresh")}
            </Button>
          </div>
        </div>
      </header>
      <div className="control-panel-home-body">
        {!canRead ? (
          <Callout intent={Intent.WARNING} title={i18n.t("aipControl.codeWorkbook.permissionTitle")}>
            {i18n.t("aipControl.codeWorkbook.permissionDescription")}
          </Callout>
        ) : null}
        {error ? <Callout intent={Intent.DANGER} title={i18n.t("aipControl.codeWorkbook.errorTitle")}>{error}</Callout> : null}
        {notice ? <Callout intent={Intent.SUCCESS}>{notice}</Callout> : null}

        <section className="control-panel-service-metrics" aria-label={i18n.t("aipControl.codeWorkbook.metrics")}>
          <div><strong>{repos.length}</strong><span>{i18n.t("aipControl.codeWorkbook.repositories")}</span></div>
          <div><strong>{activeRepos}</strong><span>{i18n.t("aipControl.codeWorkbook.activeRepos")}</span></div>
          <div><strong>{templates.length}</strong><span>{i18n.t("aipControl.codeWorkbook.templates")}</span></div>
          <div><strong>{failedBuilds}</strong><span>{i18n.t("aipControl.codeWorkbook.failedBuilds")}</span></div>
        </section>

        <section className="control-panel-home-panel">
          <header>
            <div>
              <h2>{i18n.t("aipControl.codeWorkbook.posture")}</h2>
              <p>{i18n.t("aipControl.codeWorkbook.postureDescription")}</p>
            </div>
            <span>{workspace?.generatedAt ? compactDateTimeLabel(workspace.generatedAt) : i18n.t("common.notAvailable")}</span>
          </header>
          <div className="aip-control-code-posture-grid">
            <CodePostureCard icon="folder-open" label={i18n.t("aipControl.codeWorkbook.root")} value={workspace?.root ?? i18n.t("common.notAvailable")} intent={workspace ? Intent.SUCCESS : Intent.NONE} />
            <CodePostureCard icon="git-branch" label={i18n.t("aipControl.codeWorkbook.defaultRepo")} value={workspace?.defaultRepoId ?? i18n.t("common.notAvailable")} intent={workspace?.defaultRepoId ? Intent.SUCCESS : Intent.WARNING} />
            <CodePostureCard icon="applications" label={i18n.t("aipControl.codeWorkbook.provider")} value={workspace?.provider ?? i18n.t("common.notAvailable")} intent={workspace?.provider ? Intent.SUCCESS : Intent.NONE} />
            <CodePostureCard icon="build" label={i18n.t("aipControl.codeWorkbook.buildWarnings")} value={warningBuilds} intent={warningBuilds ? Intent.WARNING : Intent.SUCCESS} />
            <CodePostureCard icon="disable" label={i18n.t("aipControl.codeWorkbook.archivedRepos")} value={repos.length - activeRepos} intent={repos.length - activeRepos ? Intent.WARNING : Intent.SUCCESS} />
            <CodePostureCard icon="endorsed" label={i18n.t("aipControl.codeWorkbook.nextActions")} value={workspace?.nextActions.length ?? 0} intent={workspace?.nextActions.length ? Intent.WARNING : Intent.SUCCESS} />
          </div>
        </section>

        <Card className="aip-control-code-toolbar">
          <FormGroup label={i18n.t("common.search")} labelFor="control-panel-code-workbook-search">
            <InputGroup
              id="control-panel-code-workbook-search"
              leftIcon="search"
              placeholder={i18n.t("aipControl.codeWorkbook.searchPlaceholder")}
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
            />
          </FormGroup>
          <FormGroup label={i18n.t("aipControl.codeWorkbook.filterLabel")} labelFor="control-panel-code-workbook-filter">
            <HTMLSelect id="control-panel-code-workbook-filter" fill value={filter} onChange={(event) => setFilter(event.currentTarget.value as CodeWorkbookFilter)}>
              {filterOptions.map((option) => (
                <option key={option.id} value={option.id}>{option.label} ({option.count})</option>
              ))}
            </HTMLSelect>
          </FormGroup>
          <Button icon="download" disabled={!visibleRows.length} onClick={exportCodeWorkbookCsv}>
            {i18n.t("aipControl.codeWorkbook.download")}
          </Button>
        </Card>

        <section className="control-panel-home-panel">
          <header>
            <h2>{i18n.t("aipControl.codeWorkbook.profileMap")}</h2>
            <span>{i18n.t("aipControl.codeWorkbook.visibleCount", { count: visibleRows.length })}</span>
          </header>
          {loading ? (
            <div className="aip-control-code-loading"><Spinner size={24} />{i18n.t("common.loading")}</div>
          ) : visibleRows.length ? (
            <div className="aip-control-code-list">
              {visibleRows.map((row) => (
                <Card className="aip-control-code-row" key={row.id}>
                  <span className="control-panel-task-card-icon"><Icon icon={row.icon} /></span>
                  <span>
                    <strong>{row.title}</strong>
                    <em>{row.description}</em>
                    <small>{row.kind} / {row.status}</small>
                  </span>
                  <Tag minimal intent={codeRowIntent(row.state)}>{codeRowLabel(row.state, i18n)}</Tag>
                  <div className="aip-control-code-tags">
                    {row.details.slice(0, 3).map((detail) => <Tag key={detail} minimal>{detail}</Tag>)}
                    {row.tags.slice(0, 4).map((tag) => <Tag key={tag} minimal intent={Intent.PRIMARY}>{tag}</Tag>)}
                  </div>
                  {row.kind === "repo" && row.repo ? (() => {
                    const repo = row.repo;
                    return (
                      <CodeRepoLifecycleButton
                        i18n={i18n}
                        isDefaultRepo={workspace?.defaultRepoId === repo.repoId}
                        pending={pendingRepoId === repo.repoId}
                        repo={repo}
                        onSetArchived={(archived) => void setRepoArchived(repo, archived)}
                      />
                    );
                  })() : null}
                </Card>
              ))}
            </div>
          ) : (
            <NonIdealState icon="code" title={i18n.t("aipControl.codeWorkbook.empty")} description={i18n.t("aipControl.codeWorkbook.emptyDescription")} />
          )}
        </section>
      </div>
    </>
  );
}

function dateSlug(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return `"${text.replace(/"/g, '""')}"`;
}

function buildCodeWorkbookRowsCsv(rows: CodeWorkbookRow[]): string {
  const csvRows = [
    ["id", "kind", "title", "description", "status", "state", "details", "tags", "updated_at"],
    ...rows.map((row) => [
      row.id,
      row.kind,
      row.title,
      row.description,
      row.status,
      row.state,
      row.details.join("; "),
      row.tags.join("; "),
      row.updatedAt ?? ""
    ])
  ];
  return `${csvRows.map((row) => row.map(csvCell).join(",")).join("\n")}\n`;
}

function repoWorkbookRow(repo: FoundryCodeRepo, i18n: ReturnType<typeof useI18n>): CodeWorkbookRow {
  const archived = repo.status === "archived";
  const state: CodeWorkbookRowState = archived ? "attention" : "ready";
  return {
    id: `repo-${repo.repoId}`,
    description: repo.description || repo.root,
    details: [repo.root, repo.projectContext?.name ?? "", repo.entrypoint ?? ""].filter(Boolean),
    icon: "code",
    kind: "repo",
    repo,
    searchText: `${repo.repoId} ${repo.name} ${repo.description ?? ""} ${repo.branch} ${repo.root} ${repo.kind ?? ""} ${repo.status ?? ""} ${repo.languages.join(" ")} ${repo.capabilities.join(" ")} ${(repo.tags ?? []).join(" ")}`,
    state,
    status: repo.status ?? i18n.t("aipControl.codeWorkbook.state.ready"),
    tags: [repo.kind ?? "general", repo.branch, ...repo.languages, ...(repo.tags ?? [])],
    title: repo.name || repo.repoId,
    updatedAt: repo.updatedAt
  };
}

function templateWorkbookRow(template: FoundryCodeRepositoryTemplate, i18n: ReturnType<typeof useI18n>): CodeWorkbookRow {
  return {
    id: `template-${template.templateId}`,
    description: template.description,
    details: [template.defaultName, template.entrypoint ?? "", ...(template.starterFiles ?? [])].filter(Boolean),
    icon: "application",
    kind: "template",
    searchText: `${template.templateId} ${template.name} ${template.description} ${template.kind} ${template.defaultName} ${template.languages.join(" ")} ${template.capabilities.join(" ")} ${template.tags.join(" ")}`,
    state: "ready",
    status: i18n.t("aipControl.codeWorkbook.template"),
    tags: [template.kind, ...template.languages, ...template.tags],
    title: template.name
  };
}

function buildWorkbookRow(build: FoundryCodeBuildRecord, i18n: ReturnType<typeof useI18n>): CodeWorkbookRow {
  const state: CodeWorkbookRowState = build.status === "failed"
    ? "blocked"
    : build.status === "queued" || build.status === "running" || build.summary.errors || build.summary.warnings ? "attention" : "ready";
  return {
    id: `build-${build.buildId}`,
    description: i18n.t("aipControl.codeWorkbook.buildSummary", {
      errors: build.summary.errors,
      files: build.summary.filesChecked,
      warnings: build.summary.warnings
    }),
    details: [build.branch, build.requestedBy, ...build.diagnostics.slice(0, 2).map((diagnostic) => diagnostic.message)],
    icon: build.status === "failed" ? "error" : "build",
    kind: "build",
    searchText: `${build.buildId} ${build.repoId} ${build.branch} ${build.status} ${build.requestedBy} ${build.diagnostics.map((diagnostic) => diagnostic.message).join(" ")}`,
    state,
    status: build.status,
    tags: [build.repoId, build.branch],
    title: build.buildId,
    updatedAt: build.completedAt || build.requestedAt
  };
}

function CodePostureCard({
  icon,
  intent,
  label,
  value
}: {
  icon: IconName;
  intent: Intent;
  label: string;
  value: number | string;
}) {
  return (
    <Card className={`aip-control-code-posture-card is-${intent}`}>
      <Icon icon={icon} />
      <span>{label}</span>
      <strong>{value}</strong>
    </Card>
  );
}

function CodeRepoLifecycleButton({
  i18n,
  isDefaultRepo,
  onSetArchived,
  pending,
  repo
}: {
  i18n: ReturnType<typeof useI18n>;
  isDefaultRepo: boolean;
  onSetArchived: (archived: boolean) => void;
  pending: boolean;
  repo: FoundryCodeRepo;
}) {
  const archived = repo.status === "archived";
  return (
    <Button
      className="aip-control-code-row-action"
      icon={archived ? "undo" : "archive"}
      intent={archived ? Intent.PRIMARY : Intent.WARNING}
      loading={pending}
      disabled={isDefaultRepo && !archived}
      onClick={() => onSetArchived(!archived)}
    >
      {archived ? i18n.t("aipControl.codeWorkbook.restoreRepo") : i18n.t("aipControl.codeWorkbook.archiveRepo")}
    </Button>
  );
}

function codeRowIntent(state: CodeWorkbookRowState): Intent {
  if (state === "blocked") return Intent.DANGER;
  if (state === "attention") return Intent.WARNING;
  return Intent.SUCCESS;
}

function codeRowLabel(state: CodeWorkbookRowState, i18n: ReturnType<typeof useI18n>): string {
  if (state === "blocked") return i18n.t("aipControl.codeWorkbook.state.blocked");
  if (state === "attention") return i18n.t("aipControl.codeWorkbook.state.attention");
  return i18n.t("aipControl.codeWorkbook.state.ready");
}

function rowStateRank(state: CodeWorkbookRowState): number {
  if (state === "blocked") return 0;
  if (state === "attention") return 1;
  return 2;
}
