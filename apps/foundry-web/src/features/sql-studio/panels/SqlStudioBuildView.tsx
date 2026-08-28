import { Button, Icon, InputGroup, Popover, Tag } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import type { SqlStudioBuildRecord, SqlStudioTable } from "#shared/sql-studio";
import { useI18n } from "../../../i18n/context";
import { formatBuildTimestamp, formatDuration } from "../model/sqlStudioFormatters";
import { CopyField } from "./SqlStudioCopyField";
import { StatusFilterButton, type SqlStudioStatusFilter } from "./SqlStudioStatusFilterButton";

type SqlStudioBuildReportTab = "jobStatus" | "progressDetails" | "criticalPath";
type SqlStudioBuildStageDetail = "started" | "ran" | "succeeded";
type SqlStudioBuildSortColumn = "startTime" | "duration" | "status";
type SqlStudioBuildSort = { column: SqlStudioBuildSortColumn; direction: "asc" | "desc" };
export function BuildLoadingView({ build, table }: { build: SqlStudioBuildRecord; table: SqlStudioTable | null }) {
  const i18n = useI18n();
  return (
    <div className="sql-studio-build-view sql-studio-build-loading-view">
      <aside>
        <h3>{i18n.t("sqlStudio.build.info")}</h3>
        <dl>
          <dt>{i18n.t("sqlStudio.history.status")}</dt><dd><span className="sql-studio-skeleton is-short" /></dd>
          <dt>{i18n.t("sqlStudio.history.duration")}</dt><dd><span className="sql-studio-skeleton is-short" /></dd>
          <dt>{i18n.t("sqlStudio.build.estimated")}</dt><dd><span className="sql-studio-skeleton is-tiny" /></dd>
          <dt>{i18n.t("sqlStudio.build.started")}</dt><dd><span className="sql-studio-skeleton" /></dd>
          <dt>{i18n.t("sqlStudio.build.ended")}</dt><dd><span className="sql-studio-skeleton" /></dd>
          <dt>{i18n.t("sqlStudio.history.startedBy")}</dt><dd><span className="sql-studio-skeleton" /></dd>
          <dt>{i18n.t("sqlStudio.build.progress")}</dt><dd><span className="sql-studio-skeleton is-short" /></dd>
          <dt>{i18n.t("sqlStudio.history.buildId")}</dt><dd><CopyField value={build.id} /></dd>
        </dl>
      </aside>
      <main>
        <h3>{i18n.t("sqlStudio.build.loading")}</h3>
        <div className="sql-studio-build-report-skeleton" aria-label={i18n.t("sqlStudio.build.loadingReportFor", { name: table?.name ?? build.datasetName })} />
        <div className="sql-studio-build-table-skeleton">
          <span />
          <span />
          <span />
        </div>
      </main>
    </div>
  );
}

export function BuildView({
  build,
  table,
  onDatasetOpen,
  onLineageOpen
}: {
  build: SqlStudioBuildRecord;
  table: SqlStudioTable | null;
  onDatasetOpen: () => void;
  onLineageOpen: () => void;
}) {
  const i18n = useI18n();
  const datasetName = table?.name ?? build.datasetName;
  const datasetPath = table?.path ?? build.datasetId;
  const buildStartedAt = formatBuildTimestamp(build.startedAt, i18n.locale);
  const buildCompletedAt = formatBuildTimestamp(build.completedAt, i18n.locale);
  const estimatedDurationMs = build.stages.reduce((total, stage) => total + stage.durationMs, 0);
  const succeededStageCount = build.stages.filter((stage) => stage.status === "succeeded").length;
  const buildComparison = build.comparison;
  const durationDelta = buildComparison
    ? `${buildComparison.durationDeltaMs > 0 ? "+" : buildComparison.durationDeltaMs < 0 ? "-" : ""}${formatDuration(Math.abs(buildComparison.durationDeltaMs))}`
    : null;
  const [activeBuildTab, setActiveBuildTab] = useState<SqlStudioBuildReportTab>("jobStatus");
  const [activeStageDetail, setActiveStageDetail] = useState<SqlStudioBuildStageDetail | null>(null);
  const [buildSort, setBuildSort] = useState<SqlStudioBuildSort>({ column: "startTime", direction: "desc" });
  const [buildSearchText, setBuildSearchText] = useState("");
  const buildStatus: SqlStudioStatusFilter = build.status === "failed" ? "failed" : build.status === "running" ? "running" : "succeeded";
  const [selectedBuildStatuses, setSelectedBuildStatuses] = useState<Set<SqlStudioStatusFilter>>(() => new Set([buildStatus]));
  const [ganttVisible, setGanttVisible] = useState(true);
  const [telemetryOpen, setTelemetryOpen] = useState(false);
  const [sparkUiNoticeOpen, setSparkUiNoticeOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const buildVisibleByStatus = selectedBuildStatuses.has(buildStatus);
  const buildStatusLabel = i18n.t(`sqlStudio.history.${buildStatus}`);
  const buildStatusIntent = buildStatus === "succeeded" ? "success" : buildStatus === "failed" ? "danger" : "primary";
  const buildStatusIcon = buildStatus === "succeeded" ? "tick" : buildStatus === "failed" ? "cross" : "time";
  const buildTabs: Array<{ id: SqlStudioBuildReportTab; label: string; icon?: "info-sign" }> = [
    { id: "jobStatus", label: i18n.t("sqlStudio.build.jobStatus") },
    { id: "progressDetails", label: i18n.t("sqlStudio.history.progressDetails") },
    { id: "criticalPath", label: i18n.t("sqlStudio.build.criticalPath"), icon: "info-sign" }
  ];
  const buildSortLabels: Record<SqlStudioBuildSortColumn, string> = {
    duration: i18n.t("sqlStudio.history.duration"),
    startTime: i18n.t("sqlStudio.history.startTime"),
    status: i18n.t("sqlStudio.history.status")
  };
  const buildStartedAtMs = new Date(build.startedAt).getTime();
  const stageDurationTotal = Math.max(build.stages.reduce((total, stage) => total + stage.durationMs, 0), 1);
  let stageDurationElapsed = 0;
  const buildStageItems: Array<{
    duration?: string;
    id: SqlStudioBuildStageDetail;
    secondaryAction?: "dataset" | "spark";
    summary: string;
    time?: string;
    title: string;
  }> = build.stages.map((stage, index) => {
    const id: SqlStudioBuildStageDetail = index === 0
      ? "started"
      : index === build.stages.length - 1
        ? "succeeded"
        : "ran";
    const stageStartedAt = Number.isFinite(buildStartedAtMs)
      ? new Date(buildStartedAtMs + Math.round((stageDurationElapsed / stageDurationTotal) * build.durationMs)).toISOString()
      : build.startedAt;
    stageDurationElapsed += stage.durationMs;
    return {
      duration: formatDuration(stage.durationMs),
      id,
      ...(id === "ran" ? { secondaryAction: "dataset" as const } : {}),
      ...(id === "succeeded" ? { secondaryAction: "spark" as const } : {}),
      summary: id === "started"
        ? i18n.t("sqlStudio.build.stageLog.started", { name: datasetName })
        : id === "ran"
          ? i18n.t("sqlStudio.build.stageLog.ran", { rows: i18n.number(table?.rowCount ?? 0) })
          : i18n.t("sqlStudio.build.stageLog.finished"),
      time: formatBuildTimestamp(stageStartedAt, i18n.locale),
      title: id === "started"
        ? i18n.t("sqlStudio.build.startedJob")
        : id === "ran"
          ? i18n.t("sqlStudio.build.ran")
          : i18n.t("sqlStudio.history.succeeded")
    };
  });
  const normalizedBuildSearch = buildSearchText.trim().toLowerCase();
  const buildSearchMatchesDataset = normalizedBuildSearch
    ? [datasetName, datasetPath].some((value) => value.toLowerCase().includes(normalizedBuildSearch))
    : true;
  const visibleBuildStageItems = normalizedBuildSearch
    ? buildStageItems.filter((item) => (
      [item.title, item.summary, item.time, item.duration].some((value) => value?.toLowerCase().includes(normalizedBuildSearch))
        || buildSearchMatchesDataset
    ))
    : buildStageItems;
  const visibleFilteredBuildStageItems = buildVisibleByStatus ? visibleBuildStageItems : [];

  useEffect(() => {
    setSelectedBuildStatuses((current) => current.has(buildStatus) ? current : new Set([buildStatus]));
  }, [buildStatus]);

  useEffect(() => {
    if (!activeStageDetail) return;
    if (visibleFilteredBuildStageItems.some((item) => item.id === activeStageDetail)) return;
    setActiveStageDetail(null);
  }, [activeStageDetail, visibleFilteredBuildStageItems]);

  function toggleBuildSort(column: SqlStudioBuildSortColumn) {
    setBuildSort((current) => (
      current.column === column
        ? { column, direction: current.direction === "asc" ? "desc" : "asc" }
        : { column, direction: column === "startTime" ? "desc" : "asc" }
    ));
  }

  function renderBuildSortButton(column: SqlStudioBuildSortColumn) {
    const active = buildSort.column === column;
    return (
      <button
        aria-pressed={active}
        className={active ? "is-active" : ""}
        data-sort-direction={active ? buildSort.direction : undefined}
        type="button"
        onClick={() => toggleBuildSort(column)}
      >
        {buildSortLabels[column]} <Icon icon={active && buildSort.direction === "asc" ? "caret-up" : "caret-down"} />
      </button>
    );
  }

  function toggleGanttChart(nextVisible: boolean) {
    setGanttVisible(nextVisible);
    if (!nextVisible) {
      setActiveStageDetail(null);
    }
  }

  return (
    <div className="sql-studio-build-view">
      <aside>
        <h3>{i18n.t("sqlStudio.build.info")}</h3>
        <dl>
          <dt>{i18n.t("sqlStudio.history.status")}</dt><dd><Tag intent={buildStatusIntent} icon={buildStatusIcon}>{buildStatusLabel}</Tag></dd>
          <dt>{i18n.t("sqlStudio.history.duration")}</dt><dd>{formatDuration(build.durationMs)}</dd>
          <dt>{i18n.t("sqlStudio.build.estimated")}</dt><dd>{formatDuration(estimatedDurationMs)}</dd>
          <dt>{i18n.t("sqlStudio.build.started")}</dt><dd>{buildStartedAt}</dd>
          <dt>{i18n.t("sqlStudio.build.ended")}</dt><dd>{buildCompletedAt}</dd>
          <dt>{i18n.t("sqlStudio.history.startedBy")}</dt><dd>{i18n.t("section.sqlStudio.label" as never)}</dd>
          <dt>{i18n.t("sqlStudio.build.progress")}</dt><dd>{i18n.t("sqlStudio.build.jobsSucceeded", { done: 1, total: 1 })}</dd>
          <dt>{i18n.t("sqlStudio.history.buildId")}</dt><dd><CopyField value={build.id} /></dd>
        </dl>
      </aside>
      <main>
        <section className="sql-studio-build-progress">
          <div className="sql-studio-build-progress-header">
            <h3>{i18n.t("sqlStudio.build.progressTitle")}</h3>
            <label>
              <input checked={ganttVisible} type="checkbox" onChange={(event) => toggleGanttChart(event.currentTarget.checked)} />
              <span>{i18n.t("sqlStudio.build.ganttChart")}</span>
            </label>
            <StatusFilterButton
              label={i18n.t("sqlStudio.build.jobStatus")}
              selected={selectedBuildStatuses}
              variant="blueprint"
              onChange={setSelectedBuildStatuses}
            />
            <InputGroup
              leftIcon="search"
              placeholder={i18n.t("sqlStudio.build.searchPlaceholder")}
              rightElement={<span className="sql-studio-command-hint">Ctrl K</span>}
              value={buildSearchText}
              onChange={(event) => setBuildSearchText(event.currentTarget.value)}
            />
          </div>
          <div className="sql-studio-build-status-tabs">
            {buildTabs.map((tab) => (
              <button
                className={activeBuildTab === tab.id ? "is-active" : ""}
                key={tab.id}
                type="button"
                onClick={() => setActiveBuildTab(tab.id)}
              >
                {tab.label} {tab.icon ? <Icon icon={tab.icon} /> : null}
              </button>
            ))}
          </div>
          {activeBuildTab === "jobStatus" ? (
            <BuildJobStatusPanel build={build} datasetName={datasetName} />
          ) : activeBuildTab === "progressDetails" ? (
            <BuildProgressDetailsPanel build={build} />
          ) : (
            <BuildCriticalPathPanel build={build} datasetName={datasetName} />
          )}
        </section>

        <div className="sql-studio-build-table-head">
          <span>{i18n.t("sqlStudio.build.datasets")}</span>
          {renderBuildSortButton("startTime")}
          {renderBuildSortButton("duration")}
          {renderBuildSortButton("status")}
          <span />
        </div>
        {buildVisibleByStatus ? (
          <section className="sql-studio-build-job">
            <div>
              <strong>{datasetName}</strong>
              <small>{datasetPath}</small>
            </div>
            <span>{buildStartedAt}</span>
            <span><strong>{formatDuration(build.durationMs)}</strong><small>{i18n.t("sqlStudio.build.typicallyDuration", { duration: formatDuration(estimatedDurationMs) })}</small></span>
            <span className="sql-studio-build-job-status"><Icon icon={buildStatus === "succeeded" ? "tick-circle" : buildStatus === "failed" ? "cross" : "time"} /> {buildStatusLabel} <small>{i18n.t("sqlStudio.build.stagesSucceeded", { done: succeededStageCount, total: build.stages.length, time: buildCompletedAt })}</small></span>
            <div className="sql-studio-build-job-actions">
              <Button
                active={compareOpen}
                disabled={!buildComparison}
                icon="comparison"
                minimal
                title={!buildComparison ? i18n.t("sqlStudio.build.compareUnavailable" as never) : undefined}
                onClick={() => setCompareOpen((open) => !open)}
              >
                {i18n.t("sqlStudio.build.compare")}
              </Button>
              <Button
                active={telemetryOpen}
                icon="timeline-events"
                minimal
                onClick={() => setTelemetryOpen((open) => !open)}
              >
                {i18n.t("sqlStudio.build.telemetry")}
              </Button>
              <Popover
                content={(
                  <div className="sql-studio-build-row-action-menu" role="menu">
                    <button role="menuitem" type="button" onClick={onDatasetOpen}>
                      <Icon icon="panel-table" />
                      <span>{i18n.t("sqlStudio.build.openDataset")}</span>
                    </button>
                    <button role="menuitem" type="button" onClick={onLineageOpen}>
                      <Icon icon="data-lineage" />
                      <span>{i18n.t("sqlStudio.dataset.exploreLineage")}</span>
                    </button>
                    <CopyField className="sql-studio-build-row-copy" displayValue={i18n.t("sqlStudio.build.copyBuildId")} value={build.id} />
                  </div>
                )}
                placement="bottom-end"
              >
                <Button minimal rightIcon="caret-down">{i18n.t("sqlStudio.actions")}</Button>
              </Popover>
            </div>
          </section>
        ) : (
          <div className="sql-studio-build-empty-filter">
            <Icon icon="filter-remove" />
            <strong>{i18n.t("sqlStudio.build.noMatchingJobs")}</strong>
            <span>{i18n.t("sqlStudio.build.noMatchingJobsDescription")}</span>
          </div>
        )}
        {buildVisibleByStatus && telemetryOpen ? (
          <section className="sql-studio-build-telemetry-panel">
            <Icon icon="timeline-events" />
            <strong>{i18n.t("sqlStudio.build.telemetry")}</strong>
            <span>{i18n.t("sqlStudio.build.telemetrySummary")}</span>
          </section>
        ) : null}
        {buildVisibleByStatus && compareOpen && buildComparison ? (
          <section className="sql-studio-history-compare-card sql-studio-build-compare-card">
            <header>
              <Icon icon="comparison" />
              <span>
                <strong>{i18n.t("sqlStudio.history.compareSummary")}</strong>
                <small>{i18n.t("sqlStudio.history.compare.previousBuildDescription")}</small>
              </span>
              <Tag minimal title={buildComparison.baselineBuildId}>{i18n.t("sqlStudio.history.compare.previousBuild")}</Tag>
            </header>
            <div>
              <span>
                <small>{i18n.t("sqlStudio.history.compare.rowsChanged")}</small>
                <strong>{i18n.number(buildComparison.rowsChanged)}</strong>
              </span>
              <span>
                <small>{i18n.t("sqlStudio.history.compare.schemaChanges")}</small>
                <strong>{buildComparison.schemaChanges
                  ? i18n.number(buildComparison.schemaChanges)
                  : i18n.t("sqlStudio.history.compare.none")}</strong>
              </span>
              <span>
                <small>{i18n.t("sqlStudio.history.compare.durationDelta")}</small>
                <strong>{durationDelta}</strong>
              </span>
            </div>
          </section>
        ) : null}

        {ganttVisible && visibleFilteredBuildStageItems.length ? (
          <div className="sql-studio-stage-row">
            <strong>{i18n.t("sqlStudio.build.jobTypePrefix")} <span>{i18n.t("sqlStudio.build.jobTypeValue")}</span></strong>
            {visibleFilteredBuildStageItems.map((item) => (
              <div key={item.id}>
                <Icon icon="tick-circle" />
                <strong>{item.title}</strong>
                {item.time ? <small>{item.time}</small> : null}
                {item.duration ? <small>({item.duration})</small> : null}
                <Button active={activeStageDetail === item.id} small onClick={() => setActiveStageDetail(item.id)}>{i18n.t("sqlStudio.build.details")}</Button>
                {item.secondaryAction === "dataset" ? <Button small onClick={onDatasetOpen}>{i18n.t("sqlStudio.history.jobDetails")}</Button> : null}
                {item.secondaryAction === "spark" ? (
                  <Button
                    active={sparkUiNoticeOpen}
                    icon="console"
                    small
                    onClick={() => setSparkUiNoticeOpen((open) => !open)}
                  >
                    {i18n.t("sqlStudio.build.sparkUi")}
                  </Button>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
        {ganttVisible && sparkUiNoticeOpen ? (
          <section className="sql-studio-build-spark-notice">
            <Icon icon="console" />
            <strong>{i18n.t("sqlStudio.build.sparkUiUnavailableTitle")}</strong>
            <span>{i18n.t("sqlStudio.build.sparkUiUnavailableDescription")}</span>
          </section>
        ) : null}
        {ganttVisible && !visibleFilteredBuildStageItems.length ? (
          <div className="sql-studio-build-empty-filter">
            <Icon icon="search" />
            <strong>{i18n.t(buildVisibleByStatus ? "sqlStudio.build.noMatchingStages" : "sqlStudio.build.noMatchingJobs")}</strong>
            <span>{i18n.t(buildVisibleByStatus ? "sqlStudio.build.noMatchingStagesDescription" : "sqlStudio.build.noMatchingJobsDescription")}</span>
          </div>
        ) : null}
        {ganttVisible && activeStageDetail ? (
          <BuildStageDetailPanel build={build} datasetName={datasetName} stage={activeStageDetail} />
        ) : null}
      </main>
    </div>
  );
}

function BuildStageDetailPanel({ build, datasetName, stage }: { build: SqlStudioBuildRecord; datasetName: string; stage: SqlStudioBuildStageDetail }) {
  const i18n = useI18n();
  const stageLabel = stage === "started"
    ? i18n.t("sqlStudio.build.startedJob")
    : stage === "ran"
      ? i18n.t("sqlStudio.build.ran")
      : i18n.t("sqlStudio.history.succeeded");
  const stageIndex = stage === "started" ? 0 : stage === "ran" ? 1 : build.stages.length - 1;
  const stageRecord = build.stages[Math.max(0, Math.min(stageIndex, build.stages.length - 1))];
  const duration = formatDuration(stageRecord?.durationMs ?? 0);
  const timestamp = stage === "succeeded" ? build.completedAt : build.startedAt;
  const summaryKey = stage === "started"
    ? "sqlStudio.build.stageDetails.startedSummary"
    : stage === "ran"
      ? "sqlStudio.build.stageDetails.ranSummary"
      : "sqlStudio.build.stageDetails.succeededSummary";

  return (
    <section className="sql-studio-build-stage-detail-panel">
      <header>
        <Icon icon="properties" />
        <span>
          <strong>{i18n.t("sqlStudio.build.stageDetailsTitle", { stage: stageLabel })}</strong>
          <small>{i18n.t(summaryKey, { name: datasetName })}</small>
        </span>
      </header>
      <dl>
        <div><dt>{i18n.t("sqlStudio.history.duration")}</dt><dd>{duration}</dd></div>
      </dl>
      <pre>[{timestamp}] {stageRecord?.label ?? stageLabel}</pre>
    </section>
  );
}

function BuildJobStatusPanel({ build, datasetName }: { build: SqlStudioBuildRecord; datasetName: string }) {
  const i18n = useI18n();
  const startTime = new Date(build.startedAt).getTime();
  const endTime = new Date(build.completedAt).getTime();
  const validRange = Number.isFinite(startTime) && Number.isFinite(endTime) && endTime >= startTime;
  const timeFormatter = new Intl.DateTimeFormat(i18n.locale, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  });
  const axisLabels = Array.from({ length: 11 }, (_, index) => {
    if (!validRange) return index === 0 ? build.startedAt : index === 10 ? build.completedAt : "";
    return timeFormatter.format(new Date(startTime + ((endTime - startTime) * index) / 10));
  });
  const buildDate = validRange
    ? new Intl.DateTimeFormat(i18n.locale, { dateStyle: "medium" }).format(new Date(startTime))
    : build.startedAt;
  return (
    <>
      <div className="sql-studio-build-legend">
        {[
          [i18n.t("sqlStudio.build.queued"), "is-queued"],
          [i18n.t("sqlStudio.history.starting"), "is-starting"],
          [i18n.t("sqlStudio.history.waiting"), "is-waiting"],
          [i18n.t("sqlStudio.history.running"), "is-running"],
          [i18n.t("sqlStudio.history.succeeded"), "is-succeeded"],
          [i18n.t("sqlStudio.history.failed"), "is-failed"],
          [i18n.t("sqlStudio.history.canceled"), "is-canceled"],
          [i18n.t("sqlStudio.history.didNotRun"), "is-did-not-run"]
        ].map(([label, className]) => (
          <span className={className} key={label}><i /> {label}</span>
        ))}
      </div>
      <div className="sql-studio-build-gantt">
        <span>{datasetName}</span>
        <div className="sql-studio-build-track"><i /></div>
        <div className="sql-studio-build-time-axis">
          {axisLabels.map((label, index) => <span key={`${label}-${index}`}>{label}</span>)}
          <em>{buildDate}</em>
        </div>
      </div>
    </>
  );
}

function BuildProgressDetailsPanel({ build }: { build: SqlStudioBuildRecord }) {
  const i18n = useI18n();
  const stageLabels = [
    i18n.t("sqlStudio.history.starting"),
    i18n.t("sqlStudio.history.running"),
    i18n.t("sqlStudio.history.finishing")
  ];
  const stages = build.stages.map((stage, index) => [
    stageLabels[Math.min(index, stageLabels.length - 1)],
    formatDuration(stage.durationMs),
    index === 0 ? "is-starting" : index === build.stages.length - 1 ? "is-succeeded" : "is-running"
  ] as const);
  return (
    <div className="sql-studio-build-progress-details-panel">
      {stages.map(([label, duration, className], index) => (
        <section className={className} key={label}>
          <span>{index + 1}</span>
          <div>
            <strong>{label}</strong>
            <small>{duration}</small>
          </div>
        </section>
      ))}
    </div>
  );
}

function BuildCriticalPathPanel({ build, datasetName }: { build: SqlStudioBuildRecord; datasetName: string }) {
  const i18n = useI18n();
  const stageLabels = [
    i18n.t("sqlStudio.history.starting"),
    i18n.t("sqlStudio.history.running"),
    i18n.t("sqlStudio.history.finishing")
  ];
  return (
    <div className="sql-studio-build-critical-path-panel">
      <div>
        <Icon icon="timeline-line-chart" />
        <strong>{datasetName}</strong>
        <small>{i18n.t("sqlStudio.build.criticalPathSummary")}</small>
      </div>
      <ol>
        {build.stages.map((stage, index) => (
          <li key={stage.id}>
            {stageLabels[Math.min(index, stageLabels.length - 1)]} <span>{formatDuration(stage.durationMs)}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

