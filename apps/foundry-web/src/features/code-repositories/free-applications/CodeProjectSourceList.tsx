import { useEffect, useState } from "react";
import { Callout, Icon, Spinner, Tag } from "@blueprintjs/core";
import type { I18nApi, MessageKey } from "../../../i18n";
import type { FileExplorerRecord, FoundryCodeRepo, PlatformProjectResourceRecord } from "../../../shared/types";
import { projectDisplayName } from "../../../shared/project-records";
import { freeApplicationEditorPath } from "../../free-application/editor/freeApplicationStarter";
import { formatTime } from "../domain/codeUtils";
import { codeFreeApplicationPublication, codeFreeApplicationSourceFiles, loadCodeFreeApplications } from "./codeFreeApplicationClient";
import "./CodeProjectSourceList.css";

const repositoryKindKeys: Record<NonNullable<FoundryCodeRepo["kind"]>, MessageKey> = {
  pipeline: "code.sourceList.kind.pipeline", function: "code.sourceList.kind.function", analysis: "code.sourceList.kind.analysis",
  model: "code.sourceList.kind.model", application: "code.sourceList.kind.application", general: "code.sourceList.kind.general"
};

export function CodeProjectSourceList({ i18n, projectContext, repos, loading, query, onQueryChange, onOpenRepository }: {
  i18n: I18nApi;
  projectContext: FileExplorerRecord | null;
  repos: FoundryCodeRepo[];
  loading: boolean;
  query: string;
  onQueryChange: (query: string) => void;
  onOpenRepository: (repoId: string) => void;
}) {
  const projectId = projectContext?.kind === "project" ? projectContext.id : "";
  const [applications, setApplications] = useState<PlatformProjectResourceRecord[]>([]);
  const [loadingApplications, setLoadingApplications] = useState(false), [error, setError] = useState("");
  useEffect(() => {
    const abort = new AbortController();
    setApplications([]); setError(""); setLoadingApplications(Boolean(projectId));
    if (projectId) void loadCodeFreeApplications(projectId, abort.signal)
      .then(value => { if (!abort.signal.aborted) setApplications(value); })
      .catch(err => { if (!abort.signal.aborted) setError(err instanceof Error ? err.message : i18n.t("code.freeApplication.loadFailed")); })
      .finally(() => { if (!abort.signal.aborted) setLoadingApplications(false); });
    return () => abort.abort();
  }, [projectId]);

  const scopedRepos = projectId ? repos.filter(repo => {
    const boundProject = repo.projectId ?? repo.projectBinding?.projectId ?? repo.projectContext?.projectId;
    // Legacy repositories from the project-scoped API may not have a persisted binding.
    return !boundProject || boundProject === projectId;
  }) : [];
  const entries = [
    ...scopedRepos.map(repo => ({ id: `repo:${repo.repoId}`, name: repo.name, updatedAt: repo.updatedAt, repo, application: null })),
    ...applications.filter(resource => resource.projectId === projectId).map(application => ({ id: `app:${application.resourceId}`, name: application.name, updatedAt: application.updatedAt, repo: null, application }))
  ].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  const search = query.trim().toLocaleLowerCase(i18n.locale);
  const visibleEntries = entries.filter(entry => !search || [entry.name, entry.repo?.description ?? "", ...(entry.application ? codeFreeApplicationSourceFiles(entry.application) : [])]
    .some(value => value.toLocaleLowerCase(i18n.locale).includes(search)));
  const projectName = projectDisplayName(projectContext, projectId);

  return <section className="code-project-sources" aria-labelledby="code-project-sources-title">
    <header><div><div className="code-project-sources__title"><h2 id="code-project-sources-title">{i18n.t("code.sourceList.title")}</h2><Tag minimal>{i18n.t("code.sourceList.count", { count: entries.length })}</Tag></div><p>{i18n.t("code.sourceList.description")}</p></div>
      <label><Icon icon="search" /><input aria-label={i18n.t("code.sourceList.search")} placeholder={i18n.t("code.sourceList.search")} type="search" value={query} onChange={event => onQueryChange(event.target.value)} /></label>
    </header>
    {error ? <Callout intent="danger" role="alert">{error}</Callout> : null}
    {!projectId ? <p className="code-project-sources__empty">{i18n.t("code.freeApplication.selectProject")}</p> : null}
    {projectId && (loading || loadingApplications) ? <div className="code-project-sources__empty" role="status"><Spinner size={18} />{i18n.t("status.loading")}</div> : null}
    {projectId && !loading && !loadingApplications && !visibleEntries.length ? <p className="code-project-sources__empty">{i18n.t(search ? "code.sourceList.noMatches" : "code.sourceList.empty")}</p> : null}
    {visibleEntries.length ? <div className="code-project-sources__scroll"><table>
      <thead><tr>{(["name", "project", "kind", "status", "updatedAt"] as const).map(column => <th key={column}>{i18n.t(`code.sourceList.${column}`)}</th>)}</tr></thead>
      <tbody>{visibleEntries.map(entry => {
        const publication = entry.application ? codeFreeApplicationPublication(entry.application) : null;
        const files = entry.application ? codeFreeApplicationSourceFiles(entry.application) : [];
        return <tr key={entry.id}>
          <td>{entry.application ? <a href={freeApplicationEditorPath(projectId, entry.application.resourceId)}><Icon icon="code" />{entry.name}</a>
            : <button type="button" disabled={loading} onClick={() => onOpenRepository(entry.repo!.repoId)}><Icon icon="code" />{entry.name}</button>}
            {entry.application ? <small>{files.join(" · ")}</small> : null}
          </td>
          <td data-label={i18n.t("code.sourceList.project")}>{projectName}</td>
          <td data-label={i18n.t("code.sourceList.kind")}>{i18n.t(entry.application ? "code.freeApplication.title" : repositoryKindKeys[entry.repo?.kind ?? "general"])}</td>
          <td data-label={i18n.t("code.sourceList.status")}><Tag minimal>{entry.application ? i18n.t(publication ? "code.freeApplication.publishedVersion" : "code.freeApplication.draft", { version: publication?.version ?? 0 })
            : i18n.t(entry.repo?.status === "archived" ? "code.sourceList.status.archived" : "code.sourceList.status.active")}</Tag></td>
          <td data-label={i18n.t("code.sourceList.updatedAt")}>{formatTime(i18n.locale, entry.updatedAt)}</td>
        </tr>;
      })}</tbody>
    </table></div> : null}
  </section>;
}
