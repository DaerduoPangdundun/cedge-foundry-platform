import { Icon, InputGroup } from "@blueprintjs/core";
import type { ReactNode } from "react";
import type { I18nApi } from "../../../i18n";
import type { TransformPreviewTab } from "./pipelineTransformEditorPreviewModel";

export function TransformPreviewFooter({
  activeColumnCount,
  activeRowCount,
  children,
  fileOutputTableMode,
  fileTransformMode,
  i18n,
  previewTab,
  rowCount,
  stepCount,
  tableName,
  onPreviewTabChange
}: {
  activeColumnCount: number;
  activeRowCount: number;
  children: ReactNode;
  fileOutputTableMode: boolean;
  fileTransformMode: boolean;
  i18n: I18nApi;
  previewTab: TransformPreviewTab;
  rowCount: number;
  stepCount: number;
  tableName: string;
  onPreviewTabChange: (tab: TransformPreviewTab) => void;
}) {
  return (
    <footer className="pipeline-transform-preview">
      <nav>
        <button className={previewTab === "input" ? "active" : ""} type="button" onClick={() => onPreviewTabChange("input")}>
          <Icon icon="panel-table" />
          {i18n.t("pipeline.transform.inputTable")}
        </button>
        <button className={previewTab === "output" ? "active" : ""} type="button" onClick={() => onPreviewTabChange("output")}>
          <Icon icon="flow-linear" />
          {i18n.t("pipeline.transform.outputTable")}
        </button>
        {!fileTransformMode || fileOutputTableMode ? (
          <>
            <span>{tableName}</span>
            <small>{previewTab === "output" && stepCount ? i18n.t("pipeline.transform.previewingRows", { count: i18n.number(activeRowCount) }) : i18n.t("pipeline.preview.showingRows", { count: i18n.number(rowCount) })}</small>
            <small>{i18n.t("pipeline.preview.columnsCount", { count: i18n.number(activeColumnCount) })}</small>
            <InputGroup leftIcon="search" placeholder={i18n.t("pipeline.preview.searchColumns")} />
          </>
        ) : null}
      </nav>
      {children}
    </footer>
  );
}
