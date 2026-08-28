import { Button, Icon, Menu, MenuItem, Popover, Tag } from "@blueprintjs/core";
import type { SqlStudioTable, SqlStudioWorksheet } from "#shared/sql-studio";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  useProductContextActions,
  useProductContextCrumb,
  useProductContextMode
} from "../../../components/layout/ProductContextActions";
import type { I18nApi } from "../../../i18n/core";
import { copySqlStudioTextToClipboard } from "../model/sqlStudioClipboard";
import { sqlStudioWorksheetSharingMode } from "../model/sqlStudioSession";
import type {
  SqlStudioDatasetTab,
  SqlStudioRouteView,
  SqlStudioRunPhase,
  SqlStudioRunRowLimit,
  SqlStudioSourceMode,
  SqlStudioWorksheetScope
} from "../model/sqlStudioTypes";

type SqlStudioContextHandlers = {
  onBuildOpen: () => void;
  onDatasetConsoleToggle: () => void;
  onDatasetTabChange: (tab: SqlStudioDatasetTab) => void;
  onLineageOpen: () => void;
  onCancelRun: () => void;
  onRunSql: () => void | Promise<void>;
  onRunWorksheetSql: () => void | Promise<void>;
  onSaveOpen: (targetScope?: SqlStudioWorksheetScope) => void;
  onViewChange: (view: SqlStudioRouteView) => void;
};

export function SqlStudioContextSlots({
  activeDatasetTable,
  canQueryExtended,
  canRunSql,
  canWriteWorksheet,
  datasetConsoleOpen,
  datasetTab,
  hasActiveBuild,
  hasSelectedSql,
  i18n,
  projectName,
  primaryRunDisabledReason,
  resultTable,
  runPhase,
  runRowLimit,
  selectedWorksheet,
  selectedRunDisabledReason,
  sourceMode,
  view,
  worksheetRunDisabledReason,
  onBuildOpen,
  onDatasetConsoleToggle,
  onDatasetTabChange,
  onLineageOpen,
  onCancelRun,
  onRunSql,
  onRunWorksheetSql,
  onRunRowLimitChange,
  onSaveOpen,
  onViewChange
}: {
  activeDatasetTable: SqlStudioTable | null;
  canQueryExtended: boolean;
  canRunSql: boolean;
  canWriteWorksheet: boolean;
  datasetConsoleOpen: boolean;
  datasetTab: SqlStudioDatasetTab;
  hasActiveBuild: boolean;
  hasSelectedSql: boolean;
  i18n: I18nApi;
  projectName: string;
  primaryRunDisabledReason: string | null;
  resultTable: SqlStudioTable | null;
  runPhase: SqlStudioRunPhase;
  runRowLimit: SqlStudioRunRowLimit;
  selectedWorksheet: SqlStudioWorksheet | null;
  selectedRunDisabledReason: string | null;
  sourceMode: SqlStudioSourceMode;
  view: SqlStudioRouteView;
  worksheetRunDisabledReason: string | null;
  onBuildOpen: () => void;
  onDatasetConsoleToggle: () => void;
  onDatasetTabChange: (tab: SqlStudioDatasetTab) => void;
  onLineageOpen: () => void;
  onCancelRun: () => void;
  onRunSql: () => void | Promise<void>;
  onRunWorksheetSql: () => void | Promise<void>;
  onRunRowLimitChange: (rowLimit: SqlStudioRunRowLimit) => void;
  onSaveOpen: (targetScope?: SqlStudioWorksheetScope) => void;
  onViewChange: (view: SqlStudioRouteView) => void;
}) {
  const [runMenuOpen, setRunMenuOpen] = useState(false);
  const [copiedHeaderAction, setCopiedHeaderAction] = useState<"rid" | "path" | "share" | "failed" | null>(null);
  const handlersRef = useRef<SqlStudioContextHandlers>({
    onBuildOpen,
    onDatasetConsoleToggle,
    onDatasetTabChange,
    onLineageOpen,
    onCancelRun,
    onRunSql,
    onRunWorksheetSql,
    onSaveOpen,
    onViewChange
  });
  handlersRef.current = {
    onBuildOpen,
    onDatasetConsoleToggle,
    onDatasetTabChange,
    onLineageOpen,
    onCancelRun,
    onRunSql,
    onRunWorksheetSql,
    onSaveOpen,
    onViewChange
  };

  const runTargetLabel = sourceMode === "datasources"
    ? i18n.t("sqlStudio.mode.data")
    : i18n.t("sqlStudio.mode.object");
  const runEngineLabel = sourceMode === "datasources"
    ? projectName
    : i18n.t("sqlStudio.mode.engine.ontology");
  const runTargetDescription = sourceMode === "datasources"
    ? i18n.t("sqlStudio.mode.dataDescription")
    : i18n.t("sqlStudio.mode.objectDescription");
  const runTargetIcon = sourceMode === "datasources" ? "panel-table" : "cube";
  const running = runPhase !== "idle";
  const runButtonLabel = running
    ? i18n.t("sqlStudio.cancelRun")
    : hasSelectedSql
      ? i18n.t("sqlStudio.runSelectedSql")
      : i18n.t("sqlStudio.run");
  const runButtonDisabled = !running && (!canRunSql || Boolean(primaryRunDisabledReason));
  const runButtonTitle = running
    ? i18n.t("sqlStudio.cancelRun")
    : !canRunSql
      ? i18n.t("sqlStudio.permission.queryRequired")
      : primaryRunDisabledReason ?? (hasSelectedSql ? i18n.t("sqlStudio.runSelectedSql") : i18n.t("sqlStudio.runWorksheet"));
  const runMenuNotice = selectedRunDisabledReason ?? worksheetRunDisabledReason;
  const shareWorksheetName = selectedWorksheet?.name ?? i18n.t("sqlStudio.scratchpad");
  const worksheetSharingMode = sqlStudioWorksheetSharingMode(selectedWorksheet);
  const runRowLimitOptions: SqlStudioRunRowLimit[] = [100, 1000, 10000];
  const buildUnavailableTitle = hasActiveBuild ? undefined : i18n.t("sqlStudio.build.unavailableForDataset");

  useEffect(() => {
    if (runPhase !== "idle") setRunMenuOpen(false);
  }, [runPhase]);

  useEffect(() => {
    if (!copiedHeaderAction) return undefined;
    const timer = window.setTimeout(() => setCopiedHeaderAction(null), 1400);
    return () => window.clearTimeout(timer);
  }, [copiedHeaderAction]);

  async function copyHeaderText(value: string, kind: "rid" | "path" | "share") {
    try {
      await copySqlStudioTextToClipboard(value);
      setCopiedHeaderAction(kind);
    } catch {
      setCopiedHeaderAction("failed");
    }
  }

  const title = view === "lineage"
    ? i18n.t("sqlStudio.title.dataLineage")
    : view === "build"
      ? i18n.t("sqlStudio.title.buildOf", { name: activeDatasetTable?.name ?? resultTable?.name ?? i18n.t("sqlStudio.title") })
      : view === "dataset"
        ? activeDatasetTable?.name ?? i18n.t("sqlStudio.title")
        : i18n.t("sqlStudio.title");

  const crumb = useMemo(() => (
    <div className={view === "dataset" ? "sql-studio-title is-resource-context" : "sql-studio-title"}>
      {view === "dataset" && activeDatasetTable ? (
        <>
          <button className="sql-studio-context-home" type="button" onClick={() => handlersRef.current.onViewChange("studio")}>
            <Icon icon="home" size={15} />
            {i18n.t("files.home" as never)}
          </button>
          <Icon icon="chevron-right" size={12} />
          <strong>{activeDatasetTable.name}</strong>
        </>
      ) : <strong>{title}</strong>}
    </div>
  ), [activeDatasetTable, i18n, title, view]);

  const actions = useMemo(() => (
    <div className="sql-studio-header-actions">
      {view === "dataset" ? (
        <>
          {datasetTab === "preview" ? (
            <Button
              data-testid="sql-studio-dataset-console-open"
              icon="console"
              minimal
              onClick={() => handlersRef.current.onDatasetConsoleToggle()}
            >
              {datasetConsoleOpen ? i18n.t("sqlStudio.dataset.consoleCollapse") : i18n.t("sqlStudio.dataset.consoleExpand")}
            </Button>
          ) : null}
          <Popover
            content={(
              <Menu className="sql-studio-context-menu">
                <MenuItem icon="panel-table" text={i18n.t("sqlStudio.dataset.tab.preview")} onClick={() => handlersRef.current.onDatasetTabChange("preview")} />
                <MenuItem icon="comparison" text={i18n.t("sqlStudio.dataset.tab.compare")} onClick={() => handlersRef.current.onDatasetTabChange("compare")} />
              </Menu>
            )}
            placement="bottom-end"
          >
            <Button icon="timeline-line-chart" minimal rightIcon="caret-down">{i18n.t("sqlStudio.analyzeData")}</Button>
          </Popover>
          <Button icon="data-lineage" minimal onClick={() => handlersRef.current.onLineageOpen()} rightIcon="caret-down">{i18n.t("sqlStudio.explorePipeline")}</Button>
          {datasetTab !== "preview" ? (
            <Popover
              content={(
                <Menu className="sql-studio-context-menu">
                  <MenuItem icon="console" text={i18n.t("sqlStudio.dataset.consoleExpand")} onClick={() => handlersRef.current.onDatasetConsoleToggle()} />
                  <MenuItem icon="data-lineage" text={i18n.t("sqlStudio.exploreLineage")} onClick={() => handlersRef.current.onLineageOpen()} />
                  <MenuItem disabled={!hasActiveBuild} icon="build" label={buildUnavailableTitle} text={i18n.t("sqlStudio.build")} onClick={() => handlersRef.current.onBuildOpen()} />
                </Menu>
              )}
              placement="bottom-end"
            >
              <Button minimal rightIcon="caret-down">{i18n.t("sqlStudio.allActions")}</Button>
            </Popover>
          ) : null}
          <Button disabled={!hasActiveBuild} icon="build" minimal onClick={() => handlersRef.current.onBuildOpen()} rightIcon="caret-down" title={buildUnavailableTitle}>{i18n.t("sqlStudio.build")}</Button>
          <Popover
            content={(
              <Menu className="sql-studio-context-menu">
                <MenuItem
                  disabled={!activeDatasetTable?.rid}
                  icon={copiedHeaderAction === "rid" ? "tick" : copiedHeaderAction === "failed" ? "error" : "clipboard"}
                  text={copiedHeaderAction === "rid" ? i18n.t("sqlStudio.copiedToClipboard") : copiedHeaderAction === "failed" ? i18n.t("sqlStudio.copyFailed") : i18n.t("sqlStudio.copyRid")}
                  onClick={() => {
                    if (activeDatasetTable?.rid) void copyHeaderText(activeDatasetTable.rid, "rid");
                  }}
                />
                <MenuItem
                  disabled={!activeDatasetTable?.path}
                  icon={copiedHeaderAction === "path" ? "tick" : copiedHeaderAction === "failed" ? "error" : "clipboard"}
                  text={copiedHeaderAction === "path" ? i18n.t("sqlStudio.copiedToClipboard") : copiedHeaderAction === "failed" ? i18n.t("sqlStudio.copyFailed") : i18n.t("sqlStudio.copyPath")}
                  onClick={() => {
                    if (activeDatasetTable?.path) void copyHeaderText(activeDatasetTable.path, "path");
                  }}
                />
              </Menu>
            )}
            placement="bottom-end"
          >
            <Button aria-label={i18n.t("sqlStudio.moreResourceActions")} icon="properties" minimal />
          </Popover>
        </>
      ) : view === "build" ? (
        <>
          <Button className="sql-studio-build-lineage-button" data-tooltip={i18n.t("sqlStudio.viewBuildLineageTooltip")} icon="data-lineage" minimal onClick={() => handlersRef.current.onLineageOpen()}>{i18n.t("sqlStudio.exploreLineage")}</Button>
          <Popover
            content={(
              <Menu className="sql-studio-context-menu">
                <MenuItem icon="panel-table" text={i18n.t("sqlStudio.build.openDataset")} onClick={() => handlersRef.current.onViewChange("dataset")} />
                <MenuItem icon="console" text={i18n.t("sqlStudio.console")} onClick={() => handlersRef.current.onViewChange("studio")} />
                <MenuItem icon="data-lineage" text={i18n.t("sqlStudio.exploreLineage")} onClick={() => handlersRef.current.onLineageOpen()} />
              </Menu>
            )}
            placement="bottom-end"
          >
            <Button minimal rightIcon="caret-down">{i18n.t("sqlStudio.actions")}</Button>
          </Popover>
        </>
      ) : view === "lineage" ? null : (
        <>
          <span
            className="sql-studio-run-target"
            title={i18n.t("sqlStudio.runTargetTooltip", {
              description: runTargetDescription,
              engine: runEngineLabel,
              target: runTargetLabel
            })}
          >
            <Icon icon={runTargetIcon} />
            <strong>{runTargetLabel}</strong>
            <small>{runEngineLabel}</small>
            <em>{runTargetDescription}</em>
          </span>
          {selectedWorksheet && selectedWorksheet.scope !== "project" ? (
            <Button
              aria-label={i18n.t("sqlStudio.moveToProject")}
              className="sql-studio-move-project-button"
              data-tooltip={i18n.t("sqlStudio.moveToProject")}
              icon="briefcase"
              minimal
              disabled={!canWriteWorksheet}
              title={!canWriteWorksheet ? i18n.t("sqlStudio.permission.worksheetWriteRequired") : undefined}
              onClick={() => handlersRef.current.onSaveOpen("project")}
            />
          ) : null}
          <div className="sql-studio-run-split">
            <Button
              aria-label={runButtonTitle}
              className={hasSelectedSql && !running ? "sql-studio-run-primary is-selection" : "sql-studio-run-primary"}
              disabled={runButtonDisabled}
              icon={running ? "stop" : hasSelectedSql ? "selection" : "play"}
              intent={running ? "danger" : "primary"}
              title={runButtonTitle}
              onClick={() => {
                if (running) {
                  handlersRef.current.onCancelRun();
                } else if (canRunSql && !primaryRunDisabledReason) {
                  void handlersRef.current.onRunSql();
                }
              }}
            >
              {runButtonLabel}
            </Button>
            {runPhase === "idle" ? (
              <Popover
                content={(
                  <Menu className="sql-studio-run-menu">
                    <MenuItem
                      disabled={!canRunSql || !hasSelectedSql || Boolean(selectedRunDisabledReason)}
                      icon="selection"
                      text={i18n.t("sqlStudio.runSelectedSql")}
                      onClick={() => {
                        setRunMenuOpen(false);
                        void handlersRef.current.onRunSql();
                      }}
                    />
                    <MenuItem
                      disabled={!canRunSql || Boolean(worksheetRunDisabledReason)}
                      icon="document"
                      text={i18n.t("sqlStudio.runWorksheet")}
                      onClick={() => {
                        setRunMenuOpen(false);
                        void handlersRef.current.onRunWorksheetSql();
                      }}
                    />
                    <div className="sql-studio-run-menu-section" role="group" aria-label={i18n.t("sqlStudio.runRowLimit")}>
                      <span>{i18n.t("sqlStudio.runRowLimit")}</span>
                      {runRowLimitOptions.map((option) => (
                        <MenuItem
                          disabled={option > 1000 && !canQueryExtended}
                          icon={runRowLimit === option ? "tick" : undefined}
                          key={option}
                          text={i18n.t("sqlStudio.runRowLimitOption", { count: option.toLocaleString() })}
                          onClick={() => onRunRowLimitChange(option)}
                        />
                      ))}
                    </div>
                    {runMenuNotice ? (
                      <div className="sql-studio-run-menu-notice" role="note">
                        <Icon icon="info-sign" size={14} />
                        <span>{runMenuNotice}</span>
                      </div>
                    ) : null}
                  </Menu>
                )}
                isOpen={runMenuOpen}
                placement="bottom-end"
                onInteraction={setRunMenuOpen}
              >
                <Button
                  aria-expanded={runMenuOpen}
                  aria-haspopup="menu"
                  aria-label={i18n.t("sqlStudio.runMenu")}
                  className="sql-studio-run-menu-button"
                  disabled={!canRunSql}
                  icon="caret-down"
                  intent="primary"
                  onClick={() => setRunMenuOpen((open) => !open)}
                />
              </Popover>
            ) : null}
          </div>
          <Popover
            content={(
              <div className="sql-studio-share-panel">
                <header>
                  <Icon icon="document-share" />
                  <span>
                    <strong>{i18n.t(worksheetSharingMode === "scratchpad" ? "sqlStudio.sharePanel.saveScratchpadTitle" : "sqlStudio.sharePanel.worksheetTitle")}</strong>
                    <small>{shareWorksheetName}</small>
                  </span>
                </header>
                <section>
                  <div>
                    <strong>{i18n.t(
                      worksheetSharingMode === "project"
                        ? "sqlStudio.sharePanel.linkSharing"
                        : worksheetSharingMode === "private"
                          ? "sqlStudio.sharePanel.privateWorksheet"
                          : "sqlStudio.sharePanel.saveScratchpad"
                    )}</strong>
                    <small>{i18n.t(
                      worksheetSharingMode === "project"
                        ? "sqlStudio.sharePanel.worksheetLinkSharingDescription"
                        : worksheetSharingMode === "private"
                          ? "sqlStudio.sharePanel.privateWorksheetDescription"
                          : "sqlStudio.sharePanel.saveScratchpadDescription"
                    )}</small>
                  </div>
                  <Tag intent={worksheetSharingMode === "project" ? "success" : "warning"} minimal>
                    {i18n.t(worksheetSharingMode === "project" ? "sqlStudio.sharePanel.projectAccess" : "sqlStudio.sharePanel.notShared")}
                  </Tag>
                </section>
                <footer>
                  {worksheetSharingMode === "project" && selectedWorksheet ? (
                    <Button
                      icon={copiedHeaderAction === "share" ? "tick" : "link"}
                      small
                      onClick={() => {
                        const shareTarget = `${window.location.origin}${window.location.pathname}${window.location.search}#worksheet=${selectedWorksheet.id}`;
                        void copyHeaderText(shareTarget, "share");
                      }}
                    >
                      {copiedHeaderAction === "share" ? i18n.t("sqlStudio.sharePanel.linkCopied") : i18n.t("sqlStudio.sharePanel.copyLink")}
                    </Button>
                  ) : (
                    <Button
                      disabled={!canWriteWorksheet}
                      icon={worksheetSharingMode === "private" ? "briefcase" : "floppy-disk"}
                      small
                      title={!canWriteWorksheet ? i18n.t("sqlStudio.permission.worksheetWriteRequired") : undefined}
                      onClick={() => handlersRef.current.onSaveOpen(worksheetSharingMode === "private" ? "project" : "private")}
                    >
                      {i18n.t(worksheetSharingMode === "private" ? "sqlStudio.moveToProject" : "sqlStudio.sharePanel.saveWorksheet")}
                    </Button>
                  )}
                </footer>
              </div>
            )}
            placement="bottom-end"
          >
            <Button icon="link">{i18n.t("sqlStudio.share")}</Button>
          </Popover>
        </>
      )}
    </div>
  ), [
    activeDatasetTable,
    buildUnavailableTitle,
    copiedHeaderAction,
    datasetConsoleOpen,
    datasetTab,
    hasActiveBuild,
    hasSelectedSql,
    i18n,
    primaryRunDisabledReason,
    runButtonDisabled,
    runButtonLabel,
    runButtonTitle,
    runMenuNotice,
    runMenuOpen,
    runPhase,
    runRowLimit,
    running,
    selectedRunDisabledReason,
    selectedWorksheet,
    shareWorksheetName,
    sourceMode,
    view,
    worksheetRunDisabledReason,
    worksheetSharingMode
  ]);

  useProductContextCrumb(crumb);
  useProductContextActions(actions);
  useProductContextMode(view === "dataset" ? "resource" : "default");

  return null;
}
