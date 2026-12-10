import { AnchorButton, Callout, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import type { CodeBuildSourceFileResponse } from "#shared/code";
import { useI18n } from "../../../i18n/context";
import { apiGet } from "../../../shared/api";
import { codeRepositoryResourcePath, type CodeRepositoryRouteTarget } from "../../../shared/code-repository-route";
import type { CodeRepositoriesResponse, FileExplorerRecord, ThemeMode } from "../../../shared/types";
import { CodeMonacoSurface } from "../ide/editor/CodeMonacoSurface";
import "../ide/editor/CodeEditorWorkspace.css";
import "./CodeRepositoryPublishedSource.css";

type Props = {
  route: CodeRepositoryRouteTarget;
  projectContext: FileExplorerRecord | null;
  theme: ThemeMode;
};

export function CodeRepositoryPublishedSource({ route, projectContext, theme }: Props) {
  const i18n = useI18n();
  const { projectId, repoId, resourceId, buildId, filePath, artifactSha256, entrypoint } = route;
  const projectMatches = projectContext?.id === projectId;
  const [result, setResult] = useState<CodeBuildSourceFileResponse | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!projectMatches || !buildId || (!filePath && !entrypoint)) return;
    const controller = new AbortController();
    const options = { signal: controller.signal };
    void (async () => {
      try {
        let targetRepoId = repoId;
        if (!targetRepoId) {
          const { repos } = await apiGet<CodeRepositoriesResponse>(`/api/code/repos?${new URLSearchParams({ projectId })}`, options);
          targetRepoId = repos.find(repository => repository.resourceId === resourceId || repository.projectBinding?.resourceId === resourceId)?.repoId;
        }
        if (!targetRepoId) throw new Error("Repository binding is unavailable");
        const params = new URLSearchParams({ projectId, buildId });
        if (filePath) params.set("path", filePath);
        if (entrypoint) params.set("entrypoint", entrypoint);
        if (artifactSha256) params.set("artifactSha256", artifactSha256);
        const snapshot = await apiGet<CodeBuildSourceFileResponse>(`/api/code/repos/${encodeURIComponent(targetRepoId)}/file?${params}`, options);
        if (!snapshot.source?.commitHash || !snapshot.source.branch || snapshot.file?.repoId !== targetRepoId) {
          throw new Error("Published source response has no verified revision");
        }
        if (!controller.signal.aborted) setResult(snapshot);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    })();
    return () => controller.abort();
  }, [artifactSha256, buildId, entrypoint, filePath, projectId, projectMatches, repoId, resourceId]);

  const snapshot = projectMatches ? result : null;
  const unavailable = failed || Boolean(projectContext && !projectMatches) || (!filePath && !entrypoint);
  return <section className="code-app code-published-source" data-theme={theme} aria-labelledby="code-published-source-title">
    <header className="code-published-source__header">
      <div className="code-published-source__title">
        <h1 id="code-published-source-title">{i18n.t("code.publishedSource.title")}</h1>
        <Tag>{i18n.t("code.publishedSource.readOnly")}</Tag>
        {(snapshot?.file.path ?? filePath) && <code>{snapshot?.file.path ?? filePath}</code>}
      </div>
      {snapshot && <div className="code-published-source__revision">
        <Tag icon="git-branch">{snapshot.source.branch}</Tag>
        <span>{i18n.t("code.commit")} <code>{snapshot.source.commitHash}</code></span>
        <AnchorButton icon="code" href={codeRepositoryResourcePath({ projectId, repoId: snapshot.file.repoId, resourceId })}>
          {i18n.t("code.publishedSource.openRepository")}
        </AnchorButton>
      </div>}
    </header>
    {snapshot ? <CodeMonacoSurface activeFile={snapshot.file} editorContent={snapshot.file.content}
      i18n={i18n} repoId={snapshot.file.repoId} modelRoot={`published/${buildId}`} theme={theme} readOnly
      onEditorChange={() => {}} onMount={() => {}} />
      : <div className="code-published-source__status">
        {unavailable ? <Callout intent="warning">{i18n.t("code.publishedSource.unavailable")}</Callout>
          : <div role="status" aria-label={i18n.t("status.loading")}><Spinner size={24} /></div>}
      </div>}
  </section>;
}
