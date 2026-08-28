import { Button, HTMLTable, Icon, InputGroup, Tag } from "@blueprintjs/core";
import type { PipelinePreviewColumn } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import { formatFileSize } from "../local/pipelineLocalUploads";
import type { PipelinePreviewProfileModel } from "../preview/pipelinePreviewProfileModel";
import type { PipelineNode } from "../core/pipelineTypes";
import type { TransformPreviewTab } from "./pipelineTransformEditorPreviewModel";
import { TransformPreviewColumnMenu } from "./TransformPreviewColumnMenu";
import { TransformPreviewProfile } from "./TransformPreviewProfile";

type CellTooltip = { value: string; x: number; y: number };

function nodeEndpoint(node: PipelineNode): string {
  const payload = node.payload;
  if (payload && typeof payload === "object" && !Array.isArray(payload) && "endpoint" in payload && typeof payload.endpoint === "string") {
    return payload.endpoint;
  }
  return "";
}

export function TransformFilePreviewPanel({
  i18n,
  node,
  tableName
}: {
  i18n: I18nApi;
  node: PipelineNode;
  tableName: string;
}) {
  const sourceFilePreview = node.localPreview;
  const fileName = sourceFilePreview?.fileName ?? node.subtitle ?? node.label;
  const sizeLabel = sourceFilePreview ? formatFileSize(sourceFilePreview.sizeBytes) : "";
  const compactSizeLabel = sizeLabel.replace(" ", "");
  return (
    <div className="pipeline-transform-file-preview-body">
      <aside className="pipeline-transform-file-about">
        <strong>{tableName}</strong>
        <nav>
          <button className="active" type="button">{i18n.t("pipeline.preview.about")}</button>
          <button type="button">{i18n.t("pipeline.preview.columns")}</button>
          <button type="button">{i18n.t("pipeline.preview.schedules")}</button>
        </nav>
        <span>{i18n.t("pipeline.transform.enterDescription")}</span>
        <dl>
          <dt>{i18n.t("pipeline.preview.updated")}</dt>
          <dd>{i18n.t("pipeline.preview.updatedBy")}</dd>
          <dt>{i18n.t("pipeline.preview.created")}</dt>
          <dd>{i18n.t("pipeline.preview.updatedBy")}</dd>
          <dt>{i18n.t("pipeline.preview.location")}</dt>
          <dd>/Ontologize Public-33fd9b/{tableName}</dd>
          <dt>{i18n.t("pipeline.preview.type")}</dt>
          <dd>{i18n.t("pipeline.preview.rawDataset")}</dd>
          <dt>{i18n.t("pipeline.preview.rid")}</dt>
          <dd>ri.foundry.main.dataset.8601f50</dd>
          <dt>{i18n.t("pipeline.preview.size")}</dt>
          <dd>{i18n.t("pipeline.preview.fileCount", { count: i18n.number(1) })}{sizeLabel ? ` | ${sizeLabel}` : ""}</dd>
        </dl>
      </aside>
      <section className="pipeline-transform-file-list">
        <header>
          <strong>{tableName}</strong>
          <InputGroup leftIcon="search" placeholder={i18n.t("pipeline.preview.searchFiles")} />
          <label>
            <input type="checkbox" />
            <span>{i18n.t("pipeline.preview.showHiddenFiles")}</span>
          </label>
          <Button aria-label={i18n.t("pipeline.transform.tip")} icon="help" minimal small />
        </header>
        <button type="button">
          <Icon icon="document" />
          <span>{fileName}{compactSizeLabel ? ` (${compactSizeLabel})` : ""}</span>
        </button>
      </section>
    </div>
  );
}

export function TransformTablePreviewPanel({
  activeColumns,
  activeRows,
  columnMenuKey,
  displayColumns,
  i18n,
  node,
  previewProfile,
  previewProfileLoading,
  previewRecomputing,
  previewTab,
  rowCount,
  selectedColumnKey,
  tableName,
  onCellTooltipChange,
  onCloseColumnMenu,
  onCloseProfile,
  onCopyColumnName,
  onOpenColumnMenu,
  onOpenProfile,
  onSelectColumn
}: {
  activeColumns: PipelinePreviewColumn[];
  activeRows: string[][];
  columnMenuKey: string | null;
  displayColumns: PipelinePreviewColumn[];
  i18n: I18nApi;
  node: PipelineNode;
  previewProfile: PipelinePreviewProfileModel;
  previewProfileLoading: boolean;
  previewRecomputing: boolean;
  previewTab: TransformPreviewTab;
  rowCount: number;
  selectedColumnKey: string;
  tableName: string;
  onCellTooltipChange: (tooltip: CellTooltip | null) => void;
  onCloseColumnMenu: () => void;
  onCloseProfile: () => void;
  onCopyColumnName: (column: PipelinePreviewColumn) => void;
  onOpenColumnMenu: (columnKey: string) => void;
  onOpenProfile: (columnKey: string) => void;
  onSelectColumn: (columnKey: string) => void;
}) {
  if (!activeColumns.length) {
    return (
      <div className="pipeline-transform-preview-empty">
        <Icon icon="panel-table" />
        <span>{i18n.t("pipeline.transform.previewEmpty")}</span>
      </div>
    );
  }

  const datasetLocation = node.localPreview?.datasetReference?.path || nodeEndpoint(node) || `/Ontologize Public-33fd9b/${tableName}`;
  const sizeLabel = node.localPreview
    ? formatFileSize(node.localPreview.sizeBytes)
    : formatFileSize(Math.max(1, activeRows.length) * Math.max(1, activeColumns.length) * 64);
  const previewProfileColumn = previewProfile.column;

  return (
    <div className="pipeline-transform-preview-body">
      <aside className="pipeline-transform-file-about pipeline-transform-table-about">
        <strong>
          <Icon icon="panel-table" />
          <span>{tableName}</span>
        </strong>
        <nav>
          <button className="active" type="button">{i18n.t("pipeline.preview.about")}</button>
          <button type="button">{i18n.t("pipeline.preview.columns")}</button>
          <button type="button">{i18n.t("pipeline.preview.schedules")}</button>
        </nav>
        <span>{i18n.t("datasetPreview.noSchedules")}</span>
        <dl>
          <dt>{i18n.t("pipeline.preview.updated")}</dt>
          <dd>{i18n.t("pipeline.preview.updatedBy")}</dd>
          <dt>{i18n.t("pipeline.preview.created")}</dt>
          <dd>{i18n.t("pipeline.preview.updatedBy")}</dd>
          <dt>{i18n.t("pipeline.preview.location")}</dt>
          <dd>{datasetLocation}</dd>
          <dt>{i18n.t("pipeline.preview.type")}</dt>
          <dd>{i18n.t("pipeline.preview.rawDataset")}</dd>
          <dt>{i18n.t("datasetPreview.size")}</dt>
          <dd>{i18n.t("datasetPreview.sizeValue", {
            columns: i18n.number(activeColumns.length),
            rows: i18n.number(rowCount),
            files: i18n.number(1),
            size: sizeLabel
          })}</dd>
        </dl>
      </aside>
      <div className="pipeline-transform-preview-scroll">
        <div className="pipeline-transform-preview-status-row">
          <span className="pipeline-transform-sampling-chip">
            <Icon icon="panel-table" />
            {i18n.t("pipeline.preview.noInputSampling")}
          </span>
          {previewProfileColumn ? (
            <>
              <div className="pipeline-preview-profile-title">
                <strong>{previewProfileColumn.label}</strong>
                <Tag minimal>{previewProfileColumn.type}</Tag>
                <span>{i18n.t("pipeline.preview.rowsCount", { count: i18n.number(activeRows.length) })}</span>
              </div>
              <Button aria-label={i18n.t("common.close")} icon="cross" minimal onClick={onCloseProfile} small />
            </>
          ) : null}
        </div>
        {previewRecomputing && previewTab === "output" ? (
          <div className="pipeline-transform-preview-recomputing">
            <div className="pipeline-preview-loading-bar" />
          </div>
        ) : previewProfileColumn ? (
          <TransformPreviewProfile i18n={i18n} loading={previewProfileLoading} profile={previewProfile} />
        ) : (
          <HTMLTable compact striped className="pipeline-sample-table pipeline-transform-sample-table">
            <thead>
              <tr>
                <th />
                {displayColumns.map((column) => (
                  <th key={column.key}>
                    <div className="pipeline-preview-column-header pipeline-transform-column-header">
                      <button
                        className={`pipeline-preview-column-label${selectedColumnKey === column.key ? " active" : ""}`}
                        type="button"
                        onClick={() => onSelectColumn(column.key)}
                      >
                        <span>{column.label}</span>
                        <small>{column.type}</small>
                      </button>
                      <button
                        aria-label={i18n.t("pipeline.preview.column.menu", { column: column.label })}
                        className="pipeline-preview-column-menu-trigger"
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          onOpenColumnMenu(column.key);
                        }}
                      >
                        <Icon icon="caret-down" />
                      </button>
                      <TransformPreviewColumnMenu
                        column={column}
                        i18n={i18n}
                        menuOpen={columnMenuKey === column.key}
                        onClose={onCloseColumnMenu}
                        onCopyColumnName={onCopyColumnName}
                        onOpenProfile={onOpenProfile}
                      />
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {activeRows.map((row, rowIndex) => (
                <tr key={`${rowIndex}-${row.join("|")}`}>
                  <td>{rowIndex + 1}</td>
                  {displayColumns.map((column, cellIndex) => {
                    const cellValue = row[cellIndex] ?? "";
                    return (
                      <td
                        className="pipeline-transform-sample-cell"
                        key={column.key}
                        onMouseEnter={(event) => {
                          if (cellValue.length > 24) onCellTooltipChange({ value: cellValue, x: event.clientX, y: event.clientY });
                        }}
                        onMouseMove={(event) => {
                          if (cellValue.length > 24) onCellTooltipChange({ value: cellValue, x: event.clientX, y: event.clientY });
                        }}
                        onMouseLeave={() => onCellTooltipChange(null)}
                      >
                        {cellValue}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </HTMLTable>
        )}
      </div>
    </div>
  );
}
