import { Icon, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import type { SqlStudioTable } from "#shared/sql-studio";
import { useI18n } from "../../../../i18n/context";
import type { DataConnectionSyncRunRecord, PlatformProjectResourceFileRecord, PlatformProjectResourceRecord } from "../../../../shared/types";
import {
  compareDatasetPreviewTables,
  datasetPreviewHealthSummary,
  type DatasetPreviewTable
} from "../../domain/datasetPreviewModel";
import { dataConnectionSyncDetails, datasetDisplayRid, metadataString } from "../../domain/datasetPreviewMetadata";
import { sqlStudioTablePreviewTable } from "../../../sql-studio/model/sqlStudioFormatters";
import { CopyDatasetValueButton, formatBytes, formatRelativeTime } from "../../shared/datasetPreviewPresentation";
import { DatasetPipelineChecks } from "./DatasetPipelineChecks";
export function DatasetMainTabPanel({
  activeTab,
  comparisonError,
  comparisonLoading,
  comparisonTables,
  initialComparisonTargetId,
  files,
  historyError,
  historyLoading,
  historyRuns,
  i18n,
  location,
  resource,
  sizeBytes,
  table,
  onComparisonTargetChange,
  updatedDisplay
}: {
  activeTab: "history" | "details" | "health" | "compare";
  comparisonError: string | null;
  comparisonLoading: boolean;
  comparisonTables: SqlStudioTable[];
  initialComparisonTargetId: string;
  files: PlatformProjectResourceFileRecord[];
  historyError: string | null;
  historyLoading: boolean;
  historyRuns: DataConnectionSyncRunRecord[];
  i18n: ReturnType<typeof useI18n>;
  location: string;
  resource: PlatformProjectResourceRecord;
  sizeBytes: number;
  table: DatasetPreviewTable;
  onComparisonTargetChange: (targetId: string) => void;
  updatedDisplay: string;
}) {
  const [comparisonTargetId, setComparisonTargetId] = useState(initialComparisonTargetId);
  const fileCount = files.length || resource.fileCount || 0;
  const displayRid = datasetDisplayRid(resource);
  const syncDetails = dataConnectionSyncDetails(resource, i18n);
  const comparisonTarget = comparisonTables.find((candidate) => candidate.id === comparisonTargetId) ?? null;
  const comparison = useMemo(() => comparisonTarget
    ? compareDatasetPreviewTables(table, sqlStudioTablePreviewTable(comparisonTarget))
    : null, [comparisonTarget, table]);

  useEffect(() => {
    setComparisonTargetId(initialComparisonTargetId);
  }, [initialComparisonTargetId, resource.resourceId]);

  useEffect(() => {
    if (comparisonTables.length && comparisonTargetId && !comparisonTables.some((candidate) => candidate.id === comparisonTargetId)) {
      setComparisonTargetId("");
      onComparisonTargetChange("");
    }
  }, [comparisonTables, comparisonTargetId, onComparisonTargetChange]);
  if (activeTab === "history") {
    return (
      <section className="dataset-preview-main-panel">
        <header>
          <Icon icon="history" />
          <span>
            <strong>{i18n.t("datasetPreview.tab.history")}</strong>
            <small>{i18n.t("datasetPreview.historyDescription")}</small>
          </span>
        </header>
        {historyLoading && !historyRuns.length ? (
          <div className="dataset-preview-empty-panel" role="status">
            <Icon icon="refresh" />
            <strong>{i18n.t("datasetPreview.historyLoading" as never)}</strong>
          </div>
        ) : historyError ? (
          <div className="dataset-preview-empty-panel is-error" role="alert">
            <Icon icon="error" />
            <strong>{historyError}</strong>
          </div>
        ) : historyRuns.length ? (
          <div className="dataset-preview-timeline">
            {historyRuns.map((run) => (
            <div className="dataset-preview-timeline-item" key={run.runId}>
              <Icon icon={run.status === "blocked" ? "error" : run.status === "queued" ? "time" : "database"} />
              <span>
                <strong>{run.syncName}</strong>
                <small>{[
                  i18n.t(`status.${run.status}` as never),
                  run.detail,
                  run.rows != null ? i18n.t("datasetPreview.mirroredRowsValue", { count: i18n.number(run.rows) } as never) : null,
                  formatRelativeTime(run.finishedAt, i18n.locale),
                  `${i18n.t("datasetPreview.syncRunId")}: ${run.runId}`
                ].filter(Boolean).join(" | ")}</small>
              </span>
            </div>
            ))}
          </div>
        ) : (
          <div className="dataset-preview-empty-panel">
            <Icon icon="history" />
            <strong>{i18n.t("datasetPreview.historyEmpty" as never)}</strong>
          </div>
        )}
      </section>
    );
  }
  if (activeTab === "details") {
    const sqlWriteOrder = metadataString(resource.metadata, "sqlStudioWriteOrderDisplay");
    const sqlIdentifierFields = metadataString(resource.metadata, "sqlStudioIdentifierFieldsDisplay");
    const details = [
      { copyable: true, label: i18n.t("datasetPreview.location"), value: location || resource.projectId },
      { copyable: true, label: i18n.t("datasetPreview.rid"), value: displayRid },
      { label: i18n.t("datasetPreview.size"), value: metadataString(resource.metadata, "sizeDisplay") ?? i18n.t("datasetPreview.sizeValue", {
        columns: i18n.number(table.columns.length),
        rows: i18n.number(table.totalRows),
        files: i18n.number(fileCount),
        size: formatBytes(sizeBytes)
      }) },
      { label: i18n.t("datasetPreview.updated"), value: updatedDisplay },
      ...(sqlWriteOrder
        ? [{ label: i18n.t("sqlStudio.dataset.writeOrder"), value: sqlWriteOrder }]
        : []),
      ...(sqlIdentifierFields
        ? [{ label: i18n.t("sqlStudio.dataset.identifierFields"), value: sqlIdentifierFields }]
        : [])
    ];
    return (
      <section className="dataset-preview-main-panel">
        <header>
          <Icon icon="panel-table" />
          <span>
            <strong>{i18n.t("datasetPreview.tab.details")}</strong>
            <small>{i18n.t("datasetPreview.detailsDescription")}</small>
          </span>
        </header>
        <dl className="dataset-preview-detail-grid">
          {details.map((detail) => (
            <DatasetDetailItem copyable={detail.copyable} key={detail.label} label={detail.label} value={detail.value} />
          ))}
        </dl>
        {syncDetails.length ? (
          <section className="dataset-preview-detail-section">
            <header>
              <Icon icon="database" />
              <strong>{i18n.t("datasetPreview.dataConnectionSync")}</strong>
            </header>
            <dl className="dataset-preview-detail-grid">
              {syncDetails.map((detail) => (
                <DatasetDetailItem copyable={detail.copyable} key={detail.label} label={detail.label} value={detail.value} />
              ))}
            </dl>
          </section>
        ) : null}
      </section>
    );
  }
  if (activeTab === "health") {
    const requiresFiles = resource.resourceType === "upload-files";
    const health = datasetPreviewHealthSummary(table, { requiresFiles, sourceArtifacts: fileCount });
    const checks = [
      {
        intent: health.previewReady ? "success" : "warning",
        title: i18n.t("datasetPreview.health.previewReady"),
        detail: health.emptyCellCoverage === "unavailable"
          ? i18n.t("datasetPreview.health.noRowsInspected")
          : i18n.t("datasetPreview.health.previewCoverage", {
            shown: i18n.number(table.rows.length), total: i18n.number(table.totalRows)
          })
      },
      {
        intent: health.emptyCells ? "warning" : health.emptyCellCoverage === "full" ? "success" : "neutral",
        title: i18n.t("datasetPreview.health.emptyCells"),
        detail: health.emptyCellCoverage === "unavailable"
          ? i18n.t("datasetPreview.health.noRowsInspected")
          : i18n.t("datasetPreview.health.emptyCellCoverage", {
            count: i18n.number(health.emptyCells), rows: i18n.number(table.rows.length)
          })
      },
      {
        intent: health.sourceReady ? "success" : "warning",
        title: requiresFiles ? i18n.t("datasetPreview.health.files") : i18n.t("datasetPreview.health.dataPlane" as never),
        detail: requiresFiles
          ? i18n.t("datasetPreview.fileCount", { count: i18n.number(fileCount) } as never)
          : i18n.t("datasetPreview.mirroredRowsValue", { count: i18n.number(table.totalRows) } as never)
      }
    ];
    return (
      <section className="dataset-preview-main-panel">
        <header>
          <Icon icon="tick-circle" />
          <span>
            <strong>{i18n.t("datasetPreview.tab.health")}</strong>
            <small>{i18n.t("datasetPreview.healthDescription")}</small>
          </span>
        </header>
        <div className="dataset-preview-health-grid">
          {checks.map((check) => (
            <article className={`dataset-preview-health-card is-${check.intent}`} key={check.title}>
              <Icon icon={check.intent === "success" ? "tick-circle" : check.intent === "warning" ? "warning-sign" : "info-sign"} />
              <span>
                <strong>{check.title}</strong>
                <small>{check.detail}</small>
              </span>
            </article>
          ))}
        </div>
        <DatasetPipelineChecks resource={resource} i18n={i18n} />
      </section>
    );
  }
  const schemaChangeCount = comparison
    ? comparison.addedColumns.length + comparison.removedColumns.length + comparison.changedTypeColumns.length
    : 0;
  return (
    <section className="dataset-preview-main-panel">
      <header>
        <Icon icon="panel-table" />
        <span>
          <strong>{i18n.t("datasetPreview.tab.compare")}</strong>
          <small>{i18n.t("datasetPreview.compareDescription")}</small>
        </span>
      </header>
      {comparisonLoading && !comparisonTables.length ? (
        <div className="dataset-preview-empty-panel" role="status">
          <Spinner size={22} />
          <strong>{i18n.t("datasetPreview.compareLoading" as never)}</strong>
        </div>
      ) : comparisonError ? (
        <div className="dataset-preview-empty-panel is-error" role="alert">
          <Icon icon="error" />
          <strong>{comparisonError}</strong>
        </div>
      ) : !comparisonTables.length ? (
        <div className="dataset-preview-empty-panel">
          <Icon icon="panel-table" />
          <strong>{i18n.t("datasetPreview.compareNoCandidates" as never)}</strong>
          <span>{i18n.t("datasetPreview.compareNoCandidatesDescription" as never)}</span>
        </div>
      ) : (
        <>
          <label className="dataset-preview-compare-picker">
            <span>{i18n.t("datasetPreview.compareSelectDataset" as never)}</span>
            <select
              aria-label={i18n.t("datasetPreview.compareSelectDataset" as never)}
              onChange={(event) => {
                const targetId = event.currentTarget.value;
                setComparisonTargetId(targetId);
                onComparisonTargetChange(targetId);
              }}
              value={comparisonTargetId}
            >
              <option value="">{i18n.t("datasetPreview.compareSelectPlaceholder" as never)}</option>
              {comparisonTables.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>{candidate.name} ({candidate.rowCount})</option>
              ))}
            </select>
          </label>
          {comparison && comparisonTarget ? (
            <section className="dataset-preview-compare-results" aria-live="polite">
              <header>
                <span>
                  <small>{i18n.t("datasetPreview.compareCurrent" as never)}</small>
                  <strong>{resource.name.replace(/\.[^.]+$/, "")}</strong>
                  <code>{location}</code>
                </span>
                <Icon icon="arrow-right" />
                <span>
                  <small>{i18n.t("datasetPreview.compareTarget" as never)}</small>
                  <strong>{comparisonTarget.name}</strong>
                  <code>{comparisonTarget.path}</code>
                </span>
              </header>
              <div className="dataset-preview-compare-metrics">
                <article>
                  <small>{i18n.t("datasetPreview.compareRows" as never)}</small>
                  <strong>{i18n.number(comparisonTarget.rowCount)}</strong>
                  <span>{i18n.t("datasetPreview.compareRowDelta" as never, {
                    delta: `${comparison.rowDelta > 0 ? "+" : ""}${i18n.number(comparison.rowDelta)}`
                  } as never)}</span>
                </article>
                <article>
                  <small>{i18n.t("datasetPreview.compareSchema" as never)}</small>
                  <strong>{i18n.number(schemaChangeCount)}</strong>
                  <span>{i18n.t("datasetPreview.compareSchemaSummary" as never, {
                    added: i18n.number(comparison.addedColumns.length),
                    removed: i18n.number(comparison.removedColumns.length),
                    changed: i18n.number(comparison.changedTypeColumns.length)
                  } as never)}</span>
                </article>
                <article>
                  <small>{i18n.t("datasetPreview.comparePreviewRows" as never)}</small>
                  <strong>{comparison.rowComparison === "available" ? i18n.number(comparison.changedPreviewRows) : "-"}</strong>
                  <span>{comparison.rowComparison === "available"
                    ? i18n.t("datasetPreview.comparePreviewSummary" as never, {
                      compared: i18n.number(comparison.comparedPreviewRows),
                      shared: i18n.number(comparison.sharedColumns.length)
                    } as never)
                    : i18n.t("datasetPreview.compareRowsUnavailable" as never)}</span>
                </article>
              </div>
              {comparison.rowComparison === "unavailable" ? (
                <div className="dataset-preview-compare-no-differences is-unavailable" role="status">
                  <Icon icon="info-sign" />
                  <span>{i18n.t("datasetPreview.compareRowsUnavailableDescription" as never)}</span>
                </div>
              ) : comparison.rowDifferences.length ? (
                <section className="dataset-preview-compare-differences">
                  <header>
                    <span>
                      <strong>{i18n.t("datasetPreview.compareDifferences" as never)}</strong>
                      <small>{i18n.t("datasetPreview.compareDifferencesSummary" as never, {
                        shown: i18n.number(comparison.rowDifferences.length),
                        total: i18n.number(comparison.changedPreviewRows)
                      } as never)}</small>
                    </span>
                  </header>
                  <div className="dataset-preview-compare-difference-table-wrap">
                    <table className="dataset-preview-compare-difference-table">
                      <thead>
                        <tr>
                          <th>{i18n.t("datasetPreview.compareChange" as never)}</th>
                          <th>{i18n.t("datasetPreview.compareRowIdentity" as never)}</th>
                          <th>{i18n.t("datasetPreview.compareChangedFields" as never)}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {comparison.rowDifferences.map((difference) => (
                          <tr key={`${difference.status}:${difference.identity}`}>
                            <td>
                              <Tag intent={difference.status === "added" ? "success" : difference.status === "removed" ? "danger" : "warning"} minimal>
                                {i18n.t(`datasetPreview.compareStatus.${difference.status}` as never)}
                              </Tag>
                            </td>
                            <td><code title={difference.identity}>{difference.identity}</code></td>
                            <td>
                              <div className="dataset-preview-compare-cell-list">
                                {difference.cells.length ? difference.cells.map((cell) => (
                                  <span key={cell.column.id}>
                                    <strong>{cell.column.label || cell.column.id}</strong>
                                    <code title={cell.currentValue}>{cell.currentValue || "-"}</code>
                                    <Icon icon="arrow-right" size={11} />
                                    <code title={cell.targetValue}>{cell.targetValue || "-"}</code>
                                  </span>
                                )) : (
                                  <small>{i18n.t(`datasetPreview.compareStatusDescription.${difference.status}` as never)}</small>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              ) : (
                <div className="dataset-preview-compare-no-differences">
                  <Icon icon="tick-circle" />
                  <span>{i18n.t("datasetPreview.compareNoRowDifferences" as never)}</span>
                </div>
              )}
            </section>
          ) : (
            <div className="dataset-preview-empty-panel">
              <Icon icon="panel-table" />
              <strong>{i18n.t("datasetPreview.compareEmpty")}</strong>
              <span>{i18n.t("datasetPreview.compareEmptyDescription")}</span>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function DatasetDetailItem({ copyable = false, label, value }: { copyable?: boolean; label: string; value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd className={copyable ? "has-copy-action" : undefined}>
        <span>{value}</span>
        {copyable ? <CopyDatasetValueButton label={label} value={value} /> : null}
      </dd>
    </div>
  );
}
