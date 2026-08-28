import { Icon, Popover, Tag } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import type { SqlStudioBuildRecord, SqlStudioHistoryItem, SqlStudioTable } from "#shared/sql-studio";
import { useI18n } from "../../../i18n/context";
import { formatBuildTimestamp, formatDuration } from "../model/sqlStudioFormatters";
import { historyItemLabel } from "../model/sqlStudioHistoryDisplay";
import { copyTextToClipboard } from "../model/sqlStudioResultData";
import { CopyField } from "./SqlStudioCopyField";
import { StatusFilterButton, type SqlStudioStatusFilter } from "./SqlStudioStatusFilterButton";

function associatedBuildForHistory(
  item: SqlStudioHistoryItem,
  build: SqlStudioBuildRecord | null
): SqlStudioBuildRecord | null {
  if (!build || build.datasetId !== item.resultTableId) return null;
  if (item.buildId) return item.buildId === build.id ? build : null;
  return item.startedAt === build.startedAt ? build : null;
}

export function DatasetHistoryJobDetailsView({
  build,
  item,
  table,
  onBack,
  onBuildOpen
}: {
  build: SqlStudioBuildRecord | null;
  item: SqlStudioHistoryItem;
  table: SqlStudioTable;
  onBack: () => void;
  onBuildOpen: () => void;
}) {
  const i18n = useI18n();
  const [detailsMenuOpen, setDetailsMenuOpen] = useState(false);
  const [jobRidCopyStatus, setJobRidCopyStatus] = useState<"idle" | "copied" | "failed">("idle");
  const [selectedStatuses, setSelectedStatuses] = useState<Set<SqlStudioStatusFilter>>(
    () => new Set(["succeeded", "failed", "running"])
  );
  const status = item.status;
  const statusVisible = selectedStatuses.has(status);
  const associatedBuild = associatedBuildForHistory(item, build);
  const historyBuildId = item.buildId ?? associatedBuild?.id;
  const comparison = associatedBuild?.comparison ?? null;
  const completedAt = item.completedAt ?? item.startedAt;
  const startMs = new Date(item.startedAt).getTime();
  const endMs = new Date(completedAt).getTime();
  const validRange = Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs;
  const timeFormatter = new Intl.DateTimeFormat(i18n.locale, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  });
  const axisLabels = Array.from({ length: 11 }, (_, index) => validRange
    ? timeFormatter.format(new Date(startMs + ((endMs - startMs) * index) / 10))
    : index === 0
      ? item.startedAt
      : index === 10
        ? completedAt
        : "");
  const eventType = item.resultTableId
    ? i18n.t("sqlStudio.history.snapshot")
    : i18n.t("sqlStudio.history.queryExecuted");
  const durationDelta = comparison
    ? `${comparison.durationDeltaMs > 0 ? "+" : comparison.durationDeltaMs < 0 ? "-" : ""}${formatDuration(Math.abs(comparison.durationDeltaMs))}`
    : null;

  useEffect(() => {
    if (jobRidCopyStatus === "idle") return undefined;
    const timer = window.setTimeout(() => setJobRidCopyStatus("idle"), 1400);
    return () => window.clearTimeout(timer);
  }, [jobRidCopyStatus]);

  async function copyJobRid() {
    try {
      await copyTextToClipboard(item.id);
      setJobRidCopyStatus("copied");
    } catch {
      setJobRidCopyStatus("failed");
    }
  }

  const jobRidCopyLabel = jobRidCopyStatus === "copied"
    ? i18n.t("sqlStudio.copiedToClipboard")
    : jobRidCopyStatus === "failed"
      ? i18n.t("sqlStudio.copyFailed")
      : i18n.t("sqlStudio.history.copyJobRid");
  const jobRidCopyIcon = jobRidCopyStatus === "copied"
    ? "tick"
    : jobRidCopyStatus === "failed"
      ? "error"
      : "clipboard";

  return (
    <div className="sql-studio-history-view sql-studio-history-detail-view">
      <aside>
        <div className="sql-studio-history-panel-head">
          <h3>{i18n.t("sqlStudio.dataset.tab.history")}</h3>
          <StatusFilterButton
            label={i18n.t("sqlStudio.history.filter")}
            selected={selectedStatuses}
            onChange={setSelectedStatuses}
          />
        </div>
        {statusVisible ? (
          <button className="sql-studio-history-event is-active" type="button">
            <Icon icon={status === "succeeded" ? "tick-circle" : status === "failed" ? "error" : "time"} />
            <span>{formatBuildTimestamp(item.startedAt, i18n.locale)}</span>
            <small>{historyItemLabel(item.label, i18n)} &bull; {formatDuration(item.durationMs)}</small>
            {historyBuildId ? <small>{i18n.t("sqlStudio.history.partOfBuild")} &bull; {historyBuildId}</small> : null}
            <em>{i18n.t(`sqlStudio.history.${status}` as never)}</em>
          </button>
        ) : (
          <div className="sql-studio-history-empty-filter">
            <Icon icon="filter-remove" />
            <strong>{i18n.t("sqlStudio.history.noMatchingStatuses")}</strong>
            <span>{i18n.t("sqlStudio.history.noMatchingStatusesDescription")}</span>
          </div>
        )}
      </aside>
      <main>
        <div className="sql-studio-history-detail-toolbar">
          <button type="button" onClick={onBack}>
            <Icon icon="arrow-left" /> {i18n.t("sqlStudio.history.overview")}
          </button>
          <span>{i18n.t("sqlStudio.history.detailsAt", { time: formatBuildTimestamp(item.startedAt, i18n.locale) })}</span>
          <Popover
            content={(
              <div className="sql-studio-history-action-menu is-compact" role="menu">
                {associatedBuild ? (
                  <button role="menuitem" type="button" onClick={() => { setDetailsMenuOpen(false); onBuildOpen(); }}>
                    <Icon icon="build" />
                    <span>{i18n.t("sqlStudio.history.viewBuildReport")}</span>
                  </button>
                ) : null}
                <button role="menuitem" type="button" onClick={() => void copyJobRid()}>
                  <Icon icon={jobRidCopyIcon} />
                  <span>{jobRidCopyLabel}</span>
                </button>
              </div>
            )}
            isOpen={detailsMenuOpen}
            placement="bottom-end"
            onInteraction={setDetailsMenuOpen}
          >
            <button
              aria-expanded={detailsMenuOpen}
              className="is-muted"
              type="button"
              aria-label={i18n.t("sqlStudio.history.moreDetailsActions")}
              onClick={() => setDetailsMenuOpen((open) => !open)}
            >
              <Icon icon="properties" />
            </button>
          </Popover>
        </div>
        <div className="sql-studio-history-detail-scroll">
          {comparison ? (
            <section className="sql-studio-history-compare-card">
              <header>
                <Icon icon="comparison" />
                <span>
                  <strong>{i18n.t("sqlStudio.history.compareSummary")}</strong>
                  <small>{i18n.t("sqlStudio.history.compare.previousBuildDescription")}</small>
                </span>
                <Tag minimal title={comparison.baselineBuildId}>{i18n.t("sqlStudio.history.compare.previousBuild")}</Tag>
              </header>
              <div>
                <span><small>{i18n.t("sqlStudio.history.compare.rowsChanged")}</small><strong>{i18n.number(comparison.rowsChanged)}</strong></span>
                <span><small>{i18n.t("sqlStudio.history.compare.schemaChanges")}</small><strong>{comparison.schemaChanges ? i18n.number(comparison.schemaChanges) : i18n.t("sqlStudio.history.compare.none")}</strong></span>
                <span><small>{i18n.t("sqlStudio.history.compare.durationDelta")}</small><strong>{durationDelta}</strong></span>
              </div>
            </section>
          ) : null}

          <section className="sql-studio-job-progress-card">
            <header><strong>{i18n.t("sqlStudio.history.jobProgress")}</strong></header>
            <div className="sql-studio-job-progress-legend">
              <span className="is-running"><i /> {i18n.t("sqlStudio.history.running")}</span>
              <span className={status === "failed" ? "is-failed" : "is-finishing"}><i /> {i18n.t(`sqlStudio.history.${status}` as never)}</span>
            </div>
            <div className="sql-studio-job-timeline">
              <span>{table.name}</span>
              <div className="sql-studio-job-track">
                <i className="is-running" />
                <i className={status === "failed" ? "is-failed" : "is-finishing"} />
              </div>
              <div className="sql-studio-job-time-axis">
                {axisLabels.map((label, index) => <span key={`${label}-${index}`}>{label}</span>)}
                <em>{new Intl.DateTimeFormat(i18n.locale, { dateStyle: "medium" }).format(new Date(item.startedAt))}</em>
              </div>
            </div>
          </section>

          <section className="sql-studio-job-io-card">
            <header><strong>{i18n.t("sqlStudio.history.inputsAndOutputs")}</strong></header>
            <div>
              <section>
                <h4>{i18n.t("sqlStudio.dataset.inputs")}</h4>
                {(table.inputs ?? []).map((input) => (
                  <p className="sql-studio-details-resource-line" key={input}><Icon icon="panel-table" /> {input}</p>
                ))}
              </section>
              <section>
                <h4>{i18n.t("sqlStudio.dataset.outputs")}</h4>
                <p className="sql-studio-details-resource-line"><Icon icon="panel-table" /> {table.name} ({i18n.t("sqlStudio.history.thisDataset")})</p>
              </section>
            </div>
          </section>

          <section className="sql-studio-job-detail-card">
            <header>
              <strong>{i18n.t("sqlStudio.history.jobDetails")}</strong>
              {associatedBuild ? <button type="button" onClick={onBuildOpen}><Icon icon="build" /> {i18n.t("sqlStudio.history.viewBuildReport")}</button> : null}
            </header>
            <dl>
              <dt>{i18n.t("sqlStudio.history.status")}</dt><dd><Icon icon={status === "succeeded" ? "tick-circle" : status === "failed" ? "error" : "time"} /> {i18n.t(`sqlStudio.history.${status}` as never)}</dd>
              <dt>{i18n.t("sqlStudio.history.type")}</dt><dd>{eventType}</dd>
              <dt>{i18n.t("sqlStudio.history.duration")}</dt><dd>{formatDuration(item.durationMs)}</dd>
              <dt>{i18n.t("sqlStudio.history.startTime")}</dt><dd>{formatBuildTimestamp(item.startedAt, i18n.locale)}</dd>
              <dt>{i18n.t("sqlStudio.history.endTime")}</dt><dd>{formatBuildTimestamp(completedAt, i18n.locale)}</dd>
              <dt>{i18n.t("sqlStudio.history.startedBy")}</dt><dd>{i18n.t("section.sqlStudio.label" as never)}</dd>
              <dt>{i18n.t("sqlStudio.history.jobRid")}</dt><dd><CopyField value={item.id} /></dd>
              {historyBuildId ? <><dt>{i18n.t("sqlStudio.history.buildId")}</dt><dd><CopyField value={historyBuildId} /></dd></> : null}
            </dl>
          </section>

          <section className="sql-studio-job-detail-card">
            <header><strong>{i18n.t("sqlStudio.history.transactionDetails")}</strong></header>
            <dl>
              <dt>{i18n.t("sqlStudio.history.status")}</dt><dd>{i18n.t(`sqlStudio.history.${status}` as never)}</dd>
              <dt>{i18n.t("sqlStudio.history.type")}</dt><dd>{eventType}</dd>
              <dt>{i18n.t("sqlStudio.history.duration")}</dt><dd>{formatDuration(item.durationMs)}</dd>
              <dt>{i18n.t("sqlStudio.history.startTime")}</dt><dd>{formatBuildTimestamp(item.startedAt, i18n.locale)}</dd>
            </dl>
          </section>
        </div>
      </main>
    </div>
  );
}
