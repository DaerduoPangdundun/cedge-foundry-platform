import { AnchorButton, Callout, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import type { LogicFunctionVersionsResponse } from "#shared/logic";
import { useI18n } from "../../../i18n/context";
import { apiGet } from "../../../shared/api";
import { localizedText } from "../../../shared/localized-text";
import { withProjectResourceQuery } from "../../../shared/project-query";
import type { ThemeMode } from "../../../shared/types";
import { FoundryMonacoEditor } from "../../../vendor/FoundryMonacoEditor";
import { sqlStudioWorksheetPath, type SqlStudioPublishedFunctionRouteTarget } from "../model/sqlStudioRoute";
import { worksheetDisplayVersion } from "../SqlStudioPanels";

type PublishedSql = {
  title: LogicFunctionVersionsResponse["versions"][number]["definition"]["title"];
  sql: string;
  worksheetVersion?: number;
};

export function SqlStudioPublishedFunctionSource({ route, projectId, theme }: {
  route: SqlStudioPublishedFunctionRouteTarget | null;
  projectId?: string;
  theme: ThemeMode;
}) {
  const i18n = useI18n();
  const [source, setSource] = useState<PublishedSql | null>(null);
  const [failed, setFailed] = useState(false);
  const projectMatches = Boolean(route && route.projectId === projectId);
  const routeProjectId = route?.projectId;
  const worksheetId = route?.worksheetId;
  const functionId = route?.functionId;
  const version = route?.version;
  const resourceId = route?.functionResourceId;

  useEffect(() => {
    if (!projectMatches || !routeProjectId || !worksheetId || !functionId || !version) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ version });
    const path = withProjectResourceQuery(`/api/logic/functions/${encodeURIComponent(functionId)}/versions?${query}`, routeProjectId, resourceId, null);
    void apiGet<LogicFunctionVersionsResponse>(path, { signal: controller.signal }).then(response => {
      if (controller.signal.aborted) return;
      const record = response.versions.find(candidate => candidate.functionId === functionId && candidate.version === version);
      const definition = record?.definition;
      const binding = definition?.projectBinding;
      const reference = definition?.source;
      const publishedQuery = definition?.blocks.find(block => block.id === "ontology-sql-query" && block.kind === "query_objects")?.objectQuery?.ontologySql;
      if (response.functionId !== functionId || definition?.id !== functionId || definition.version !== version || binding?.projectId !== routeProjectId
        || (resourceId && binding.resourceId !== resourceId) || reference?.kind !== "sql_studio" || reference.resourceId !== worksheetId
        || (reference.projectId && reference.projectId !== routeProjectId) || !publishedQuery?.statement.trim()) {
        setFailed(true);
        return;
      }
      setSource({ title: definition.title, sql: publishedQuery.statement, worksheetVersion: reference.worksheetVersion });
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [functionId, projectMatches, resourceId, routeProjectId, version, worksheetId]);

  const published = projectMatches ? source : null;
  const unavailable = !route || failed || Boolean(projectId && !projectMatches);
  return <section className="sql-studio-app sql-studio-published-source" aria-labelledby="sql-studio-published-source-title">
    <header className="sql-studio-published-source__header">
      <div className="sql-studio-published-source__identity">
        <h1 id="sql-studio-published-source-title">{i18n.t("sqlStudio.publishedSource.title")}</h1>
        {published && <strong>{localizedText(published.title, i18n.locale) ?? functionId}</strong>}
      </div>
      {published && route && <div className="sql-studio-published-source__controls">
        <Tag icon="lock">{i18n.t("status.readOnly")}</Tag>
        <Tag minimal>{i18n.t("ontology.functionVersionLabel")} {route.version}</Tag>
        {published.worksheetVersion !== undefined && <Tag minimal>{i18n.t("sqlStudio.publishedSource.worksheetVersion", {
          version: i18n.number(worksheetDisplayVersion({ version: published.worksheetVersion }))
        })}</Tag>}
        <AnchorButton icon="document" href={sqlStudioWorksheetPath(route.projectId, route.worksheetId)}>
          {i18n.t("sqlStudio.publishedSource.openWorksheet")}
        </AnchorButton>
      </div>}
    </header>
    {published && route ? <div className="sql-studio-editor">
      <FoundryMonacoEditor height="100%" language="sql" theme={theme === "dark" ? "vs-dark" : "vs"}
        path={`/sql-studio/published/${[route.projectId, route.functionId, route.version].map(encodeURIComponent).join("/")}.sql`}
        value={published.sql} options={{ automaticLayout: true, readOnly: true, domReadOnly: true, minimap: { enabled: false } }} />
    </div> : <div className="sql-studio-published-source__notice">
      {unavailable ? <Callout intent="warning">{i18n.t("sqlStudio.publishedSource.unavailable")}</Callout>
        : <div aria-label={i18n.t("status.loading")} role="status"><Spinner size={24} /></div>}
    </div>}
  </section>;
}
