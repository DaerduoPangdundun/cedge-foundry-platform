import { AnchorButton, Button, Icon, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useRef, useState } from "react";
import type { SqlStudioBuildRecord, SqlStudioExecution, SqlStudioTable } from "#shared/sql-studio";
import { useI18n } from "../../../i18n/context";
import { formatDuration } from "../model/sqlStudioFormatters";
import {
  copyTextToClipboard,
  resultCsv,
  sqlStudioResultCanOpenDatasetPreview
} from "../model/sqlStudioResultData";
import type {
  SqlStudioRunPhase,
  SqlStudioRunningBuild,
  SqlStudioSourceMode
} from "../model/sqlStudioTypes";
import type { SqlStudioSqlContext } from "./SqlStudioAiPanel";
import { CopyField } from "./SqlStudioCopyField";
import { DataGrid } from "./SqlStudioDataGrid";
import { ResultChart } from "./SqlStudioResultChart";

type SqlStudioResultView = "query" | "table" | "chart";

function isSqlStudioObjectQuerySql(sql: string) {
  const normalized = sql.trim().toLowerCase();
  return normalized.includes("object_type(") || normalized.includes("ri.ontology");
}

function isSqlStudioObjectRunnableSql(sql: string) {
  const normalized = sql.trim().toLowerCase();
  return /^(select|with)\b/u.test(normalized) && isSqlStudioObjectQuerySql(normalized);
}

export function ResultPane({
  build,
  downloadAllowed = false,
  draftSql,
  execution,
  result,
  runningBuild,
  runPhase,
  runAllowed = true,
  sourceMode,
  sqlContext,
  onBuildOpen,
  onDatasetOpen,
  onEditQuerySql,
  onResultDatasetOpen,
  onRunSql,
  onSourceModeChange,
  onSqlAiOpen
}: {
  build: SqlStudioBuildRecord | null;
  downloadAllowed?: boolean;
  draftSql: string;
  execution: SqlStudioExecution | null;
  result: SqlStudioTable | null;
  runningBuild: SqlStudioRunningBuild | null;
  runPhase: SqlStudioRunPhase;
  runAllowed?: boolean;
  sourceMode: SqlStudioSourceMode;
  sqlContext: SqlStudioSqlContext;
  onBuildOpen: () => void;
  onDatasetOpen: () => void;
  onEditQuerySql: (sql: string) => void;
  onResultDatasetOpen: (table: SqlStudioTable) => void;
  onRunSql: () => void | Promise<void>;
  onSourceModeChange: (mode: SqlStudioSourceMode) => void;
  onSqlAiOpen: () => void;
}) {
  const i18n = useI18n();
  const [resultView, setResultView] = useState<SqlStudioResultView>("table");
  const running = runPhase !== "idle";
  const savedTableResult = Boolean(execution?.savedTable && result?.id === execution.savedTable.id);
  const querySql = execution?.sql?.trim() || draftSql.trim();
  const queryActive = resultView === "query" && Boolean(querySql);
  const modeMismatchNotice = querySql && sourceMode === "objectTypes" && !isSqlStudioObjectRunnableSql(querySql)
    ? i18n.t("sqlStudio.result.objectModeDraftNotice")
    : querySql && sourceMode === "datasources" && isSqlStudioObjectQuerySql(querySql)
      ? i18n.t("sqlStudio.result.dataModeDraftNotice")
      : null;
  const modeMismatchTarget = modeMismatchNotice
    ? sourceMode === "objectTypes" ? "datasources" : "objectTypes"
    : null;
  const modeMismatchActionLabel = modeMismatchTarget === "datasources"
    ? i18n.t("sqlStudio.result.switchToDataMode")
    : modeMismatchTarget === "objectTypes"
      ? i18n.t("sqlStudio.result.switchToObjectMode")
      : null;
  const modeMismatchAction = modeMismatchTarget && modeMismatchActionLabel
    ? {
        icon: modeMismatchTarget === "datasources" ? "panel-table" as const : "cube" as const,
        label: modeMismatchActionLabel,
        onClick: () => onSourceModeChange(modeMismatchTarget)
      }
    : null;
  const chartActive = resultView === "chart" && Boolean(result);
  const resultPreviewLimit = result
    ? result.id === "monthly_visits_summary"
      ? result.rows.length
      : execution?.rowLimit ?? 36
    : 0;
  const previewRowCount = result ? Math.min(result.rows.length, resultPreviewLimit) : 0;
  const sourceModeLabel = sourceMode === "datasources" ? i18n.t("sqlStudio.mode.data") : i18n.t("sqlStudio.mode.object");
  const emptyRunWorksheetLabel = sourceMode === "objectTypes"
    ? i18n.t("sqlStudio.result.emptyRunObjectQuery")
    : i18n.t("sqlStudio.result.emptyRunWorksheet");
  const contextLabel = sqlContext === "selection"
    ? i18n.t("sqlStudio.result.context.selection")
    : sqlContext === "scratchpad"
      ? i18n.t("sqlStudio.result.context.scratchpad")
      : i18n.t("sqlStudio.result.context.worksheet");
  const [resultDownload, setResultDownload] = useState<{ fileName: string; href: string } | null>(null);
  const executionTimeLabel = execution && !execution.cached
    ? i18n.t("sqlStudio.result.executionTime", { duration: formatDuration(execution.durationMs) })
    : null;
  const resultStatusLabel = execution?.transaction
      ? i18n.t("sqlStudio.result.transactionCommitted", {
          count: execution.transaction.statementCount
        } as never)
      : execution?.savedTable
      ? executionTimeLabel ?? ""
      : execution?.cached
        ? i18n.t("sqlStudio.result.cached")
        : executionTimeLabel ?? i18n.t("sqlStudio.result.queryResult");
  const resultStatusIcon = execution?.transaction ? "tick-circle" : "info-sign";
  useEffect(() => {
    if (!downloadAllowed || !result) {
      setResultDownload(null);
      return undefined;
    }
    const csv = resultCsv(result);
    const href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    setResultDownload({
      fileName: `${safeDownloadName(result.name)}-${safeDownloadName(execution?.id ?? "result")}.csv`,
      href
    });
    return () => URL.revokeObjectURL(href);
  }, [downloadAllowed, execution?.id, result]);

  return (
    <section className="sql-studio-result-pane">
      <div className="sql-studio-result-tabs">
        <button className={queryActive ? "is-active" : ""} disabled={!querySql} type="button" onClick={() => setResultView("query")}><Icon icon="code" /> {i18n.t("sqlStudio.result.tab.query")}</button>
        <button className={!queryActive && !chartActive ? "is-active" : ""} type="button" onClick={() => setResultView("table")}><Icon icon="panel-table" /> {i18n.t("sqlStudio.result.tab.table")}</button>
        <button className={chartActive ? "is-active" : ""} disabled={!result} type="button" onClick={() => setResultView("chart")}><Icon icon="timeline-bar-chart" /> {i18n.t("sqlStudio.result.tab.chart")}</button>
      </div>
      {running ? (
        runningBuild ? (
          <RunningBuildPane build={runningBuild} onBuildOpen={onBuildOpen} />
        ) : (
          <div className="sql-studio-result-empty" aria-live="polite" role="status">
            <Spinner size={22} />
            <strong>{runPhase === "preparing" ? i18n.t("sqlStudio.result.preparing") : i18n.t("sqlStudio.result.executing")}</strong>
            <div className="sql-studio-result-empty-context" aria-label={i18n.t("sqlStudio.result.emptyContext")}>
              <Tag minimal icon={sourceMode === "datasources" ? "panel-table" : "cube"}>{sourceModeLabel}</Tag>
              <Tag minimal icon={sqlContext === "selection" ? "selection" : sqlContext === "scratchpad" ? "edit" : "document"}>{contextLabel}</Tag>
            </div>
          </div>
        )
      ) : result ? (
        queryActive && querySql ? (
          <QueryResultPane notice={modeMismatchNotice} noticeAction={modeMismatchAction} sql={querySql} onEditQuerySql={onEditQuerySql} />
        ) : savedTableResult ? (
          <SavedTableResultPane
            build={build}
            contextLabel={contextLabel}
            download={resultDownload}
            execution={execution}
            sourceModeLabel={sourceModeLabel}
            table={result}
            view={chartActive ? "chart" : "table"}
            onBuildOpen={onBuildOpen}
            onDatasetOpen={onDatasetOpen}
          />
        ) : (
        <div className="sql-studio-preview-result">
          <div className="sql-studio-preview-result-resource">
            <span>
              <Icon icon={sourceMode === "datasources" ? "panel-table" : "cube"} />
              <strong>{result.name}</strong>
              <small>{result.path}</small>
            </span>
            {sourceMode === "datasources" && sqlStudioResultCanOpenDatasetPreview(result) ? (
              <Button
                aria-label={`${i18n.t("sqlStudio.result.openDatasetPreview")} ${result.name}`}
                icon="document-open"
                minimal
                small
                title={`${i18n.t("sqlStudio.result.openDatasetPreview")} ${result.name}`}
                onClick={() => onResultDatasetOpen(result)}
              >
                {i18n.t("sqlStudio.result.openDatasetPreview")}
              </Button>
            ) : sourceMode === "objectTypes" ? (
              <Tag minimal icon="cube">{i18n.t("sqlStudio.datasourceMode.objectTypes")}</Tag>
            ) : (
              <Tag minimal icon="code">{i18n.t("sqlStudio.result.tab.query")}</Tag>
            )}
          </div>
          <div className="sql-studio-result-meta">
            <span className="sql-studio-result-run-context">
              <Icon icon={sourceMode === "datasources" ? "panel-table" : "cube"} />
              {i18n.t("sqlStudio.result.runContext", { source: sourceModeLabel, context: contextLabel })}
            </span>
            <span className={execution?.rowLimit && !execution?.savedTable ? "sql-studio-result-limit" : undefined}>
              <Icon icon={resultStatusIcon} />
              {resultStatusLabel}
            </span>
            {executionTimeLabel && resultStatusLabel !== executionTimeLabel ? <span>{executionTimeLabel}</span> : null}
            <span className="sql-studio-result-preview-count">
              <Icon icon="eye-open" />
              {i18n.t("sqlStudio.result.previewRows", {
                shown: previewRowCount.toLocaleString(),
                total: result.rowCount.toLocaleString()
              })}
            </span>
            {execution?.rowLimit ? (
              <span>{i18n.t("sqlStudio.result.queryLimit", { count: execution.rowLimit.toLocaleString() })}</span>
            ) : null}
            <ResultDownloadButton download={resultDownload} />
          </div>
          <div className="sql-studio-result-view" hidden={!chartActive}>
            <ResultChart table={result} maxRows={resultPreviewLimit} />
          </div>
          <div className="sql-studio-result-view" hidden={chartActive}>
            <DataGrid
              key={execution?.id ?? result.id}
              table={result}
              maxRows={resultPreviewLimit}
            />
          </div>
        </div>
        )
      ) : queryActive && querySql ? (
        <QueryResultPane notice={modeMismatchNotice} noticeAction={modeMismatchAction} sql={querySql} onEditQuerySql={onEditQuerySql} />
      ) : (
        <div className="sql-studio-result-empty sql-studio-result-empty--console">
          <Icon icon="database" size={50} />
          <strong>{i18n.t("sqlStudio.result.emptyTitle")}</strong>
          <span>{i18n.t("sqlStudio.result.emptyDescription")}</span>
          {modeMismatchNotice ? (
            <ModeMismatchNotice action={modeMismatchAction} className="sql-studio-result-empty-notice" notice={modeMismatchNotice} />
          ) : null}
          <div className="sql-studio-result-empty-context" aria-label={i18n.t("sqlStudio.result.emptyContext")}>
            <Tag minimal icon={sourceMode === "datasources" ? "panel-table" : "cube"}>{sourceModeLabel}</Tag>
            <Tag minimal icon={sqlContext === "selection" ? "selection" : sqlContext === "scratchpad" ? "edit" : "document"}>{contextLabel}</Tag>
          </div>
          <div className="sql-studio-result-empty-actions">
            <Button disabled={!runAllowed || Boolean(modeMismatchNotice)} icon="play" intent="primary" onClick={() => void onRunSql()}>
              {sqlContext === "selection"
                ? i18n.t("sqlStudio.result.emptyRunSelection")
                : sqlContext === "scratchpad"
                  ? i18n.t("sqlStudio.result.emptyRunScratchpad")
                  : emptyRunWorksheetLabel}
            </Button>
            <Button icon="chat" onClick={onSqlAiOpen}>{i18n.t("sqlStudio.result.emptyAskAi")}</Button>
          </div>
        </div>
      )}
    </section>
  );
}

type ModeMismatchAction = {
  icon: "cube" | "panel-table";
  label: string;
  onClick: () => void;
};

function ModeMismatchNotice({
  action,
  className,
  notice
}: {
  action: ModeMismatchAction | null;
  className: string;
  notice: string;
}) {
  return (
    <span className={className}>
      <Icon icon="warning-sign" size={13} />
      <span>{notice}</span>
      {action ? (
        <Button icon={action.icon} small onClick={action.onClick}>
          {action.label}
        </Button>
      ) : null}
    </span>
  );
}

export function QueryResultPane({
  notice,
  noticeAction,
  sql,
  onEditQuerySql
}: {
  notice: string | null;
  noticeAction?: ModeMismatchAction | null;
  sql: string;
  onEditQuerySql: (sql: string) => void;
}) {
  const i18n = useI18n();
  const sqlPreviewRef = useRef<HTMLPreElement | null>(null);
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "selected" | "failed">("idle");
  const lineCount = sql ? sql.split(/\r\n|\r|\n/u).length : 0;

  useEffect(() => {
    if (copyStatus === "idle") return undefined;
    const timer = window.setTimeout(() => setCopyStatus("idle"), 1800);
    return () => window.clearTimeout(timer);
  }, [copyStatus]);

  async function copySql() {
    try {
      await copyTextToClipboard(sql);
      setCopyStatus("copied");
    } catch {
      setCopyStatus(selectQuerySql(sqlPreviewRef.current) ? "selected" : "failed");
    }
  }

  const copyButtonText = copyStatus === "copied"
    ? i18n.t("sqlStudio.copiedToClipboard")
    : copyStatus === "selected"
      ? i18n.t("sqlStudio.result.querySelectedForCopy")
      : copyStatus === "failed"
        ? i18n.t("sqlStudio.copyFailed")
        : i18n.t("sqlStudio.result.copyQuerySql");
  const copyButtonIcon = copyStatus === "copied" ? "tick" : copyStatus === "failed" ? "error" : "clipboard";

  return (
    <div className="sql-studio-result-query">
      <div className="sql-studio-result-query-toolbar">
        <span>
          <Icon icon="code" size={13} />
          {i18n.t("sqlStudio.result.queryLineCount", { count: lineCount.toLocaleString() })}
        </span>
        <Button icon={copyButtonIcon} minimal small onClick={() => void copySql()}>
          {copyButtonText}
        </Button>
        <Button icon="edit" minimal small onClick={() => onEditQuerySql(sql)}>
          {i18n.t("sqlStudio.result.editQuerySql")}
        </Button>
      </div>
      {notice ? (
        <ModeMismatchNotice action={noticeAction ?? null} className="sql-studio-result-query-notice" notice={notice} />
      ) : null}
      <pre ref={sqlPreviewRef}>{sql}</pre>
    </div>
  );
}

export function SavedTableResultPane({
  build,
  contextLabel,
  download,
  execution,
  sourceModeLabel,
  table,
  view,
  onBuildOpen,
  onDatasetOpen
}: {
  build: SqlStudioBuildRecord | null;
  contextLabel: string;
  download: { fileName: string; href: string } | null;
  execution: SqlStudioExecution | null;
  sourceModeLabel: string;
  table: SqlStudioTable;
  view: SqlStudioResultView;
  onBuildOpen: () => void;
  onDatasetOpen: () => void;
}) {
  const i18n = useI18n();
  return (
    <div className="sql-studio-saved-result">
      <div className="sql-studio-saved-result-head">
        <button
          className="sql-studio-saved-result-title"
          type="button"
          onClick={onDatasetOpen}
        >
          <Icon icon="panel-table" size={15} />
          <span>{table.name}</span>
        </button>
        {build ? (
          <Button className="sql-studio-open-build-button" minimal onClick={onBuildOpen} rightIcon="share" small>
            {i18n.t("sqlStudio.result.openBuild")}
          </Button>
        ) : null}
        <Button
          aria-label={`${i18n.t("sqlStudio.result.openDatasetPreview")} ${table.name}`}
          icon="document-open"
          minimal
          small
          title={`${i18n.t("sqlStudio.result.openDatasetPreview")} ${table.name}`}
          onClick={onDatasetOpen}
        >
          {i18n.t("sqlStudio.result.openDatasetPreview")}
        </Button>
      </div>
      <div className="sql-studio-result-meta sql-studio-result-meta--saved">
        <span className="sql-studio-result-run-context">
          <Icon icon="panel-table" />
          {i18n.t("sqlStudio.result.runContext", { source: sourceModeLabel, context: contextLabel })}
        </span>
        {execution?.cached ? (
          <span><Icon icon="info-sign" /> {i18n.t("sqlStudio.result.cached")}</span>
        ) : execution ? (
          <span><Icon icon="time" /> {i18n.t("sqlStudio.result.executionTime", { duration: formatDuration(execution.durationMs) })}</span>
        ) : null}
        <span className="sql-studio-result-preview-count">
          <Icon icon="eye-open" />
          {i18n.t("sqlStudio.result.previewRows", {
            shown: table.rows.length.toLocaleString(),
            total: table.rowCount.toLocaleString()
          })}
        </span>
        <ResultDownloadButton download={download} />
      </div>
      <div className="sql-studio-result-view" hidden={view !== "chart"}>
        <ResultChart table={table} maxRows={table.rows.length} />
      </div>
      <div className="sql-studio-result-view" hidden={view === "chart"}>
        <DataGrid table={table} maxRows={table.rows.length} />
      </div>
    </div>
  );
}

function ResultDownloadButton({ download }: { download: { fileName: string; href: string } | null }) {
  const i18n = useI18n();
  const [downloadStatus, setDownloadStatus] = useState<"idle" | "started">("idle");

  useEffect(() => {
    setDownloadStatus("idle");
  }, [download?.href]);

  useEffect(() => {
    if (downloadStatus === "idle") return undefined;
    const timer = window.setTimeout(() => setDownloadStatus("idle"), 1600);
    return () => window.clearTimeout(timer);
  }, [downloadStatus]);

  const ready = Boolean(download);
  const label = !ready
    ? i18n.t("sqlStudio.result.preparingDownload")
    : downloadStatus === "started"
      ? i18n.t("sqlStudio.result.downloadStarted")
      : i18n.t("sqlStudio.result.downloadData");

  return (
    <AnchorButton
      aria-disabled={!ready}
      className="sql-studio-download-button"
      disabled={!ready}
      download={download?.fileName}
      href={download?.href}
      icon={downloadStatus === "started" ? "tick" : "download"}
      minimal
      small
      title={label}
      onClick={(event) => {
        event.preventDefault();
        if (!download) {
          return;
        }
        setDownloadStatus("started");
        const downloadLink = document.createElement("a");
        downloadLink.href = download.href;
        downloadLink.download = download.fileName;
        downloadLink.style.display = "none";
        document.body.appendChild(downloadLink);
        downloadLink.click();
        downloadLink.remove();
      }}
    >
      {label}
    </AnchorButton>
  );
}

export function RunningBuildPane({ build, onBuildOpen }: { build: SqlStudioRunningBuild; onBuildOpen: () => void }) {
  const i18n = useI18n();
  return (
    <div className="sql-studio-running-build">
      <div className="sql-studio-running-build-status">
        <Spinner size={20} />
        <strong>{i18n.t("sqlStudio.result.executingQuery")}</strong>
      </div>
      {build.showDetails ? (
        <>
          <div className="sql-studio-running-build-details">
            <span>
              <small>{i18n.t("sqlStudio.result.duration")}</small>
              <strong>{build.durationSeconds}s</strong>
            </span>
            <span>
              <small>{i18n.t("sqlStudio.result.startTime")}</small>
              <strong>{build.startedAtLabel}</strong>
            </span>
          </div>
          <div className="sql-studio-running-build-actions">
            <CopyField className="sql-studio-running-build-rid" iconSize={13} value={build.buildRid} />
            <Button icon="build" rightIcon="share" small onClick={onBuildOpen}>{i18n.t("sqlStudio.result.viewBuild")}</Button>
          </div>
        </>
      ) : (
        <span className="sql-studio-running-build-triggered">{i18n.t("sqlStudio.result.buildTriggeredForResources", { count: 1 })}</span>
      )}
    </div>
  );
}

function selectQuerySql(element: HTMLElement | null) {
  if (!element) return false;
  const selection = window.getSelection();
  if (!selection) return false;
  const range = document.createRange();
  range.selectNodeContents(element);
  selection.removeAllRanges();
  selection.addRange(range);
  return selection.toString().length > 0;
}

function safeDownloadName(value: string): string {
  return value.trim().replace(/[^a-z0-9._-]+/giu, "-").replace(/^-+|-+$/gu, "").slice(0, 80) || "sql-studio-result";
}
