import { Button, HTMLTable, Icon, InputGroup, Switch } from "@blueprintjs/core";
import { useState } from "react";
import type { I18nApi } from "../../../i18n";
import {
  formatFileSize,
  isImagePipelineUploadFile
} from "../local/pipelineLocalUploads";
import type { PreviewSort } from "../preview/pipelinePreviewDockModel";
import type { PipelinePreviewProfileModel } from "../preview/pipelinePreviewProfileModel";
import type { PipelineLocalFilePreview } from "../core/pipelineTypes";
import { PreviewColumnMenu } from "./PreviewColumnMenu";
import { PreviewProfilePanel } from "./PreviewProfilePanel";
import { PreviewRowCountControl } from "./PreviewRowCountControl";

type PreviewCellSelection = {
  column: { key: string; label: string; type: string };
  rowIndex: number;
  value: string;
} | null;

function shouldOfferCellViewer(value: string): boolean {
  return value.length > 80 || value.includes("<") || value.includes("{") || value.includes("\n");
}

export function PreviewTableContent({
  batchSchemaErrors,
  calculateRowCount,
  columnMenuKey,
  datasetName,
  i18n,
  isTrainedModelPreview,
  previewLoading,
  previewProfile,
  previewCanShowTotalCount,
  previewRowLabel,
  previewTotalRowCount,
  profileColumnKey,
  profileLoading,
  renderProfileBar,
  selectedProfileValues,
  tableColumns,
  unstructuredPreview,
  visibleRows,
  onApplySort,
  onCalculateRowCountChange,
  onCloseColumnMenu,
  onCopyColumnName,
  onOpenColumnProfile,
  onToggleColumnMenu,
  onToggleProfileValue
}: {
  batchSchemaErrors: string[];
  calculateRowCount: boolean;
  columnMenuKey: string | null;
  datasetName: string;
  i18n: I18nApi;
  isTrainedModelPreview: boolean;
  previewLoading: boolean;
  previewProfile: PipelinePreviewProfileModel;
  previewCanShowTotalCount: boolean;
  previewRowLabel: string;
  previewTotalRowCount: number;
  profileColumnKey: string | null;
  profileLoading: boolean;
  renderProfileBar: () => JSX.Element;
  selectedProfileValues: string[];
  tableColumns: Array<{ key: string; label: string; type: string }>;
  unstructuredPreview: PipelineLocalFilePreview | null;
  visibleRows: string[][];
  onApplySort: (columnKey: string, direction: PreviewSort["direction"]) => void;
  onCalculateRowCountChange: (calculated: boolean) => void;
  onCloseColumnMenu: () => void;
  onCopyColumnName: (column: { key: string; label: string; type: string }) => void;
  onOpenColumnProfile: (columnKey: string) => void;
  onToggleColumnMenu: (columnKey: string) => void;
  onToggleProfileValue: (value: string) => void;
}) {
  const profileColumn = previewProfile.column;
  const [cellSelection, setCellSelection] = useState<PreviewCellSelection>(null);
  const [cellSearch, setCellSearch] = useState("");
  const [cellWrapLines, setCellWrapLines] = useState(true);

  function openCellViewer(column: { key: string; label: string; type: string }, rowIndex: number, value: string) {
    setCellSelection({ column, rowIndex, value });
    setCellSearch("");
    setCellWrapLines(true);
  }

  if (unstructuredPreview) {
    const imageUpload = isImagePipelineUploadFile(unstructuredPreview.fileName, unstructuredPreview.mimeType);
    return (
      <div className="pipeline-preview-table pipeline-preview-file-browser">
        <div className="pipeline-preview-table-head">
          <strong>{datasetName}</strong>
          <InputGroup leftIcon="search" placeholder={i18n.t("pipeline.preview.searchFiles")} />
          <label className="pipeline-preview-hidden-toggle">
            <input type="checkbox" />
            <span>{i18n.t("pipeline.preview.showHiddenFiles")}</span>
          </label>
        </div>
        <div className="pipeline-preview-file-list">
          <div className={imageUpload ? "pipeline-preview-file-row image-source" : "pipeline-preview-file-row"}>
            <Icon icon={imageUpload ? "media" : "document"} />
            <span>{unstructuredPreview.fileName} ({formatFileSize(unstructuredPreview.sizeBytes).replace(" ", "")})</span>
            <small>{imageUpload ? i18n.t("pipeline.preview.imageTableReady") : ""}</small>
          </div>
          {imageUpload ? (
            <div className="pipeline-preview-image-source-card" aria-label={i18n.t("pipeline.preview.imageSource")}>
              <div className="pipeline-preview-image-source-card__thumbnail" aria-hidden>
                <span />
                <span />
                <span />
                <span />
              </div>
              <div>
                <strong>{i18n.t("pipeline.preview.imageSource")}</strong>
                <p>{i18n.t("pipeline.preview.imageSourceDescription")}</p>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  if (batchSchemaErrors.length) {
    return (
      <div className="pipeline-preview-table pipeline-preview-schema-error">
        <div className="pipeline-preview-schema-error__content">
          <Icon icon="error" />
          <strong>{i18n.t("pipeline.preview.schemaErrorTitle")}</strong>
          <ul>
            {batchSchemaErrors.map((parameterId) => (
              <li key={parameterId}>{i18n.t("pipeline.preview.missingParameterId", { id: parameterId })}</li>
            ))}
          </ul>
        </div>
      </div>
    );
  }

  if (isTrainedModelPreview) {
    return (
      <div className="pipeline-preview-table pipeline-preview-model-unavailable">
        <div className="pipeline-preview-filter-row">
          <span className="pipeline-preview-sampling-chip">
            <Icon icon="th" />
            {i18n.t("pipeline.preview.noInputsSampled")}
          </span>
        </div>
        <div className="pipeline-preview-unavailable-content">
          <Icon icon="error" />
          <strong>{i18n.t("pipeline.preview.modelUnavailableTitle")}</strong>
          <p>{i18n.t("pipeline.preview.modelUnavailableDescription")}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="pipeline-preview-table has-filter-row has-row-count-footer">
      <div className="pipeline-preview-table-head">
        <strong>{datasetName}</strong>
        <span>{previewRowLabel}</span>
        <span>{i18n.t("pipeline.preview.columnsCount", { count: i18n.number(tableColumns.length) })}</span>
        <InputGroup leftIcon="search" placeholder={i18n.t("pipeline.preview.searchColumns")} />
      </div>
      {renderProfileBar()}
      <div className="pipeline-preview-table-scroll">
        {previewLoading ? (
          <div className="pipeline-preview-inline-loading">
            <div className="pipeline-preview-loading-bar" />
            <span>
              <Icon icon="th" />
              {i18n.t("pipeline.preview.noInputSampling")}
            </span>
          </div>
        ) : profileColumn ? (
          <PreviewProfilePanel
            i18n={i18n}
            loading={profileLoading}
            profile={previewProfile}
            selectedValues={selectedProfileValues}
            onToggleValue={onToggleProfileValue}
          />
        ) : (
          <>
            <HTMLTable compact striped className="pipeline-sample-table">
              <thead>
                <tr>
                  <th />
                  {tableColumns.map((column) => (
                    <th className={profileColumnKey === column.key ? "profiled" : ""} key={column.key}>
                      <div className="pipeline-preview-column-header">
                        <button className="pipeline-preview-column-label" type="button" onClick={() => onOpenColumnProfile(column.key)}>
                          <span>{column.label}</span>
                          <small>{column.type}</small>
                        </button>
                        <button
                          aria-label={i18n.t("pipeline.preview.column.menu", { column: column.label })}
                          className="pipeline-preview-column-menu-trigger"
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            onToggleColumnMenu(column.key);
                          }}
                        >
                          <Icon icon="caret-down" />
                        </button>
                        <PreviewColumnMenu
                          column={column}
                          i18n={i18n}
                          open={columnMenuKey === column.key}
                          onApplySort={onApplySort}
                          onClose={onCloseColumnMenu}
                          onCopyColumnName={onCopyColumnName}
                          onOpenProfile={onOpenColumnProfile}
                        />
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row, rowIndex) => (
                  <tr key={`${row[0]}-${rowIndex}`}>
                    <td>{rowIndex + 1}</td>
                    {tableColumns.map((column, cellIndex) => {
                      const cellValue = row[cellIndex] ?? "";
                      return (
                        <td key={column.key}>
                          <div className="pipeline-preview-cell">
                            <span>{cellValue}</span>
                            {shouldOfferCellViewer(cellValue) ? (
                              <button
                                aria-label={i18n.t("pipeline.preview.column.viewCellContent")}
                                className="pipeline-preview-cell-view-trigger"
                                type="button"
                                onClick={() => openCellViewer(column, rowIndex, cellValue)}
                              >
                                <Icon icon="eye-open" />
                              </button>
                            ) : null}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </HTMLTable>
            {cellSelection ? (
              <aside className="pipeline-preview-cell-viewer" aria-label={i18n.t("pipeline.preview.column.viewCellContent")}>
                <header>
                  <div>
                    <strong>{i18n.t("pipeline.preview.cell.row", { row: i18n.number(cellSelection.rowIndex + 1) })}</strong>
                    <span>{cellSelection.column.label}</span>
                  </div>
                  <Button aria-label={i18n.t("common.close")} icon="cross" minimal small onClick={() => setCellSelection(null)} />
                </header>
                <div className="pipeline-preview-cell-viewer-tools">
                  <Switch
                    checked={cellWrapLines}
                    label={i18n.t("pipeline.preview.cell.wrapLines")}
                    onChange={() => setCellWrapLines((current) => !current)}
                  />
                  <InputGroup
                    leftIcon="search"
                    placeholder={i18n.t("pipeline.preview.cell.search")}
                    value={cellSearch}
                    onChange={(event) => setCellSearch(event.currentTarget.value)}
                  />
                </div>
                <pre className={cellWrapLines ? "wrap" : ""}>
                  {cellSearch.trim()
                    ? cellSelection.value.split("\n").filter((line) => line.toLowerCase().includes(cellSearch.trim().toLowerCase())).join("\n")
                    : cellSelection.value}
                </pre>
              </aside>
            ) : null}
          </>
        )}
      </div>
      <PreviewRowCountControl
        calculated={calculateRowCount}
        canShowTotal={previewCanShowTotalCount}
        i18n={i18n}
        rowCount={previewTotalRowCount}
        onCalculatedChange={onCalculateRowCountChange}
      />
    </div>
  );
}
