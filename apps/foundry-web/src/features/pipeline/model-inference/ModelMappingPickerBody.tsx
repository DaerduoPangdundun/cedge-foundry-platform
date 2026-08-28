import { InputGroup } from "@blueprintjs/core";
import type { I18nApi } from "../../../i18n";
import {
  columnMatchesParameter,
  columnTypeGlyph,
  type ModelInputColumn,
  type ModelInputParameter
} from "./modelBatchInferenceModel";
import type { ModelExpressionOption } from "./modelBatchInferenceExpressions";
import type { MappingPickerTab } from "./useModelBatchInferenceEditorController";

export function ModelMappingPickerBody({
  activeParameter,
  activeTab,
  filteredColumns,
  filteredExpressions,
  i18n,
  parameterId,
  onSelectColumn
}: {
  activeParameter: ModelInputParameter | null;
  activeTab: MappingPickerTab;
  filteredColumns: ModelInputColumn[];
  filteredExpressions: ModelExpressionOption[];
  i18n: I18nApi;
  parameterId: string;
  onSelectColumn: (parameterId: string, columnKey: string) => void;
}) {
  if (activeTab === "columns") {
    return (
      <div className="pipeline-model-column-list">
        {filteredColumns.map((column) => {
          const compatible = activeParameter ? columnMatchesParameter(column.type, activeParameter.type) : true;
          return (
            <button key={column.key} type="button" onClick={() => onSelectColumn(parameterId, column.key)}>
              <span className="pipeline-model-column-type">{columnTypeGlyph(column.type)}</span>
              <span>{column.label}</span>
              {!compatible ? <em>{i18n.t("pipeline.modelInference.cast")}</em> : null}
            </button>
          );
        })}
        {!filteredColumns.length ? (
          <div className="pipeline-model-expression-empty">{i18n.t("pipeline.modelInference.noColumnsFound")}</div>
        ) : null}
      </div>
    );
  }

  if (activeTab === "value") {
    return (
      <div className="pipeline-model-value-picker">
        <InputGroup placeholder={i18n.t("pipeline.modelInference.enterValue")} />
      </div>
    );
  }

  return (
    <div className="pipeline-model-expression-list">
      {filteredExpressions.map((option) => (
        <button key={option.id} type="button">
          <span>{i18n.t(option.labelKey)}</span>
        </button>
      ))}
      {!filteredExpressions.length ? (
        <div className="pipeline-model-expression-empty">{i18n.t("pipeline.modelInference.noExpressionsFound")}</div>
      ) : null}
    </div>
  );
}
