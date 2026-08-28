import { Button, Icon, InputGroup, Tag } from "@blueprintjs/core";
import type { PipelinePreviewResponse } from "#shared/pipeline";
import { useEffect, useState } from "react";
import type { I18nApi } from "../../../i18n";
import {
  formatFileSize,
  isImagePipelineUploadFile
} from "../local/pipelineLocalUploads";
import { nodeIcon } from "../graph/pipelineGraphUtils";
import { columnTypeIcon } from "../preview/pipelinePreviewDockModel";
import type { PipelineLocalFilePreview, PipelineNode, PipelineTransformStep } from "../core/pipelineTypes";

type PreviewSidebarDetailTab = "about" | "columns" | "schedules";

export function PreviewSidebar({
  activeNode,
  batchInferenceStep,
  displayName,
  i18n,
  isBatchInferencePreview,
  isTrainedModelDownstreamPreview,
  location,
  scheduleCount,
  profileColumnKey,
  showColumnSidebar,
  tableColumns,
  unstructuredPreview,
  onOpenColumnProfile,
  onManageSchedules
}: {
  activeNode: PipelineNode | null;
  batchInferenceStep: PipelineTransformStep | null;
  displayName: string;
  i18n: I18nApi;
  isBatchInferencePreview: boolean;
  isTrainedModelDownstreamPreview: boolean;
  location: string;
  scheduleCount: number;
  profileColumnKey: string | null;
  showColumnSidebar: boolean;
  tableColumns: PipelinePreviewResponse["columns"];
  unstructuredPreview: PipelineLocalFilePreview | null;
  onOpenColumnProfile: (columnKey: string) => void;
  onManageSchedules: () => void;
}) {
  const [detailTab, setDetailTab] = useState<PreviewSidebarDetailTab>("about");

  useEffect(() => {
    setDetailTab("about");
  }, [activeNode?.id]);

  function renderColumnList() {
    return (
      <ul className="pipeline-preview-column-list">
        {tableColumns.map((column) => (
          <li key={column.key}>
            <button
              className={profileColumnKey === column.key ? "active" : ""}
              title={`${column.label} | ${column.type}`}
              type="button"
              onClick={() => onOpenColumnProfile(column.key)}
            >
              <Icon className="pipeline-preview-column-type-icon" icon={columnTypeIcon(column.type) as never} />
              <span>{column.label}</span>
              <Icon className="pipeline-preview-column-filter-icon" icon="filter" />
            </button>
          </li>
        ))}
      </ul>
    );
  }

  function renderDetailNav() {
    return (
      <nav>
        <button className={detailTab === "about" ? "active" : ""} type="button" onClick={() => setDetailTab("about")}>
          {i18n.t("pipeline.preview.about")}
        </button>
        <button className={detailTab === "columns" ? "active" : ""} type="button" onClick={() => setDetailTab("columns")}>
          {i18n.t("pipeline.preview.columns")}
        </button>
        <button className={detailTab === "schedules" ? "active" : ""} type="button" onClick={() => setDetailTab("schedules")}>
          {i18n.t("pipeline.preview.schedules")}
        </button>
      </nav>
    );
  }

  function renderColumnsDetail() {
    return (
      <aside className="pipeline-preview-about pipeline-preview-columns-sidebar">
        <header className="pipeline-preview-columns-title">
          <strong>
            <Icon icon={(activeNode ? nodeIcon(activeNode.kind) : "panel-table") as never} />
            <span>{displayName}</span>
          </strong>
          <Tag minimal>{i18n.number(tableColumns.length)}</Tag>
        </header>
        {renderDetailNav()}
        <div className="pipeline-preview-columns-search">
          <InputGroup
            leftIcon="search"
            placeholder={i18n.t("pipeline.preview.searchColumnsCount", { count: i18n.number(tableColumns.length) })}
          />
        </div>
        {renderColumnList()}
      </aside>
    );
  }

  function renderSchedulesDetail() {
    const canSchedule = activeNode?.kind === "output";
    return (
      <aside className="pipeline-preview-about">
        <strong>{displayName}</strong>
        {renderDetailNav()}
        <div className="pipeline-preview-schedules-summary">
          <Icon icon="calendar" />
          <strong>{scheduleCount
            ? i18n.t("pipeline.preview.scheduleCount", { count: i18n.number(scheduleCount) })
            : i18n.t("pipeline.schedule.emptyTitle")}</strong>
          <p>{canSchedule
            ? i18n.t("pipeline.schedule.description")
            : i18n.t("pipeline.preview.scheduleOutputRequired")}</p>
          <Button disabled={!canSchedule} icon="add" intent="primary" onClick={onManageSchedules} small>
            {scheduleCount ? i18n.t("pipeline.preview.manageSchedules") : i18n.t("pipeline.schedule.add")}
          </Button>
        </div>
      </aside>
    );
  }

  if (isBatchInferencePreview && batchInferenceStep) {
    const modelName = batchInferenceStep.modelName ?? displayName;
    return (
      <aside className="pipeline-preview-about pipeline-preview-columns-sidebar pipeline-preview-model-sidebar">
        <header className="pipeline-preview-model-source">
          <Icon icon="cube" />
          <strong>{modelName}</strong>
        </header>
        <button className="pipeline-preview-model-selected" type="button">
          <Icon icon="cube" />
          <span>{displayName}</span>
          <Icon icon="clean" />
        </button>
        <div className="pipeline-preview-columns-search pipeline-preview-model-column-search">
          <InputGroup
            leftIcon="search"
            placeholder={i18n.t("pipeline.preview.searchColumnsCount", { count: i18n.number(tableColumns.length) })}
          />
          <Button aria-label={i18n.t("pipeline.preview.modelInfo")} icon="info-sign" minimal small />
        </div>
        {renderColumnList()}
      </aside>
    );
  }

  if (isTrainedModelDownstreamPreview) {
    return (
      <aside className="pipeline-preview-about pipeline-preview-output-sidebar">
        <strong>
          <Icon icon="panel-table" />
          <span>{displayName}</span>
        </strong>
      </aside>
    );
  }

  if (showColumnSidebar) {
    return (
      <aside className="pipeline-preview-about pipeline-preview-columns-sidebar">
        <header className="pipeline-preview-columns-title">
          <strong>
            <Icon icon={(activeNode ? nodeIcon(activeNode.kind) : "panel-table") as never} />
            <span>{displayName}</span>
          </strong>
          <Tag minimal>{i18n.number(tableColumns.length)}</Tag>
        </header>
        <div className="pipeline-preview-columns-search">
          <InputGroup
            leftIcon="search"
            placeholder={i18n.t("pipeline.preview.searchColumnsCount", { count: i18n.number(tableColumns.length) })}
          />
        </div>
        {renderColumnList()}
      </aside>
    );
  }

  if (detailTab === "columns") {
    return renderColumnsDetail();
  }

  if (detailTab === "schedules") {
    return renderSchedulesDetail();
  }

  return (
    <aside className="pipeline-preview-about">
      <strong>{displayName}</strong>
      {renderDetailNav()}
      <dl>
        <dt>{i18n.t("pipeline.preview.updated")}</dt>
        <dd>{i18n.t("pipeline.preview.updatedBy")}</dd>
        <dt>{i18n.t("pipeline.preview.created")}</dt>
        <dd>{i18n.t("pipeline.preview.updatedBy")}</dd>
        <dt>{i18n.t("pipeline.preview.location")}</dt>
        <dd>{location}</dd>
        <dt>{i18n.t("pipeline.preview.type")}</dt>
        <dd>
          {activeNode?.kind === "output"
            ? i18n.t("pipeline.preview.outputDataset")
            : activeNode?.kind === "join"
              ? i18n.t("pipeline.preview.joinedDataset")
              : i18n.t("pipeline.preview.rawDataset")}
        </dd>
        {unstructuredPreview ? (
          <>
            <dt>{i18n.t("pipeline.preview.originalFile")}</dt>
            <dd>{unstructuredPreview.fileName}</dd>
            {isImagePipelineUploadFile(unstructuredPreview.fileName, unstructuredPreview.mimeType) ? (
              <>
                <dt>{i18n.t("pipeline.preview.mediaType")}</dt>
                <dd>{unstructuredPreview.mimeType ?? i18n.t("pipeline.preview.imageSource")}</dd>
              </>
            ) : null}
            <dt>{i18n.t("pipeline.preview.rid")}</dt>
            <dd>ri.foundry.main.dataset.8601f50</dd>
            <dt>{i18n.t("pipeline.preview.size")}</dt>
            <dd>{i18n.t("pipeline.preview.fileCount", { count: i18n.number(1) })} | {formatFileSize(unstructuredPreview.sizeBytes).replace(" ", "")}</dd>
            <dt>{i18n.t("pipeline.preview.updatedVia")}</dt>
            <dd>{i18n.t("pipeline.preview.fileImportsImport")}</dd>
          </>
        ) : null}
      </dl>
    </aside>
  );
}
