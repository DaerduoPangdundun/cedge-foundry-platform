import { Button, Icon, InputGroup, Tag } from "@blueprintjs/core";
import type { I18nApi } from "../../../i18n";
import type { PipelineLocalFilePreview, PipelineNode, PipelineTransformStep } from "../core/pipelineTypes";
import {
  modelBatchInferencePath,
  modelTypeGlyph,
} from "./modelBatchInferenceModel";
import { ModelMappingPickerBody } from "./ModelMappingPickerBody";
import { useModelBatchInferenceEditorController } from "./useModelBatchInferenceEditorController";
import "./ModelBatchInferenceEditor.css";

export type ModelBatchInferenceEditorProps = {
  i18n: I18nApi;
  node: PipelineNode;
  sourcePreview?: PipelineLocalFilePreview;
  step: PipelineTransformStep;
  onApply: () => void;
  onClose: () => void;
};

export function ModelBatchInferenceEditor({
  i18n,
  node,
  sourcePreview,
  step,
  onApply,
  onClose
}: ModelBatchInferenceEditorProps) {
  const {
    activeParameter,
    activeTab,
    applying,
    applyConfiguration,
    columns,
    dirty,
    filteredColumns,
    filteredExpressions,
    mappings,
    missingCount,
    modelInputParameters,
    openPicker,
    renameOutputParameterIds,
    renameOutputsOpen,
    searchQuery,
    selectColumn,
    setActiveTab,
    setSearchQuery,
    toggleRenameOutputs
  } = useModelBatchInferenceEditorController({
    i18n,
    sourcePreview,
    step,
    onApply
  });

  return (
    <section
      className={`pipeline-model-inference-editor${applying ? " is-applying" : ""}`}
      aria-label={i18n.t("pipeline.modelInference.editorAria")}
    >
      <header className="pipeline-model-inference-toolbar">
        <div className="pipeline-model-inference-name">
          <Icon icon="cube" />
          <input aria-label={i18n.t("pipeline.modelInference.transformName")} readOnly value={node.label || i18n.t("modelStudio.detail.model")} />
        </div>
        <span className="pipeline-model-inference-description">
          <span>{i18n.t("pipeline.modelInference.description")}</span>
          <Icon icon="edit" />
        </span>
        <div className="pipeline-model-inference-actions">
          <Button
            disabled={applying || !dirty}
            icon="floppy-disk"
            intent="primary"
            onClick={applyConfiguration}
            small
          >
            {applying || (!dirty && missingCount === 0) ? i18n.t("pipeline.modelInference.applied") : i18n.t("pipeline.modelInference.apply")}
          </Button>
          <Button icon="cross" onClick={onClose} small>{i18n.t("common.close")}</Button>
        </div>
      </header>

      <div className="pipeline-model-inference-main">
        <section className="pipeline-model-inference-content">
          <p className="pipeline-model-inference-info">
            <Icon icon="info-sign" />
            <span>
              {i18n.t("pipeline.modelInference.info")}
            </span>
          </p>

          <section className="pipeline-model-block">
            <header>{i18n.t("pipeline.modelInference.modelHeader")}</header>
            <div className="pipeline-model-card">
              <div className="pipeline-model-icon">
                <Icon icon="cube" />
              </div>
              <div className="pipeline-model-copy">
                <strong>{step.modelName ?? i18n.t("pipeline.modelInference.defaultModelName")}</strong>
                <span>{modelBatchInferencePath(step)}</span>
              </div>
              <Tag icon="cog" minimal>{i18n.t("pipeline.modelInference.runtimeResources")}</Tag>
            </div>
          </section>

          <section className="pipeline-model-inputs-block">
            <header>{i18n.t("pipeline.modelInference.defineInputs")}</header>
            <div className="pipeline-model-inputs">
              {modelInputParameters.map((parameter) => {
                const isOpen = parameter.id === activeParameter?.id;
                const mappedColumn = mappings[parameter.id];
                return (
                  <div className={`pipeline-model-input-row${isOpen ? " active" : ""}`} key={parameter.id}>
                    <div className="pipeline-model-input-label">
                      <span className="required">*</span>
                      <span className="pipeline-model-input-name">{parameter.id}</span>
                    </div>
                    <Icon className="pipeline-model-input-arrow" icon="arrow-right" />
                    <div className="pipeline-model-input-picker-cell">
                      <button
                        aria-expanded={isOpen}
                        aria-haspopup="listbox"
                        className="pipeline-model-input-picker"
                        type="button"
                        onClick={() => openPicker(parameter.id, isOpen)}
                      >
                        {mappedColumn ? (
                          <span className="pipeline-model-mapped-column"><b>{modelTypeGlyph(parameter.type)}</b>{mappedColumn}</span>
                        ) : (
                          <span>{i18n.t("pipeline.modelInference.mappingPlaceholder")}</span>
                        )}
                        <Icon icon="caret-down" />
                      </button>
                      {isOpen ? (
                        <div className="pipeline-model-expression-popover" role="listbox">
                          <InputGroup
                            aria-label={i18n.t("pipeline.modelInference.searchExpressions")}
                            leftIcon="search"
                            placeholder={i18n.t("common.search")}
                            value={searchQuery}
                            onChange={(event) => setSearchQuery(event.currentTarget.value)}
                          />
                          <nav className="pipeline-model-expression-tabs" aria-label={i18n.t("pipeline.modelInference.mappingTabs")}>
                            <button className={activeTab === "expressions" ? "active" : ""} type="button" onClick={() => setActiveTab("expressions")}>{i18n.t("pipeline.modelInference.expressions")}</button>
                            <button className={activeTab === "value" ? "active" : ""} type="button" onClick={() => setActiveTab("value")}>{i18n.t("pipeline.modelInference.value")}</button>
                            <button className={activeTab === "columns" ? "active" : ""} type="button" onClick={() => setActiveTab("columns")}>{i18n.t("pipeline.preview.columns")}</button>
                          </nav>
                          <ModelMappingPickerBody
                            activeParameter={activeParameter}
                            activeTab={activeTab}
                            filteredColumns={filteredColumns}
                            filteredExpressions={filteredExpressions}
                            i18n={i18n}
                            parameterId={parameter.id}
                            onSelectColumn={selectColumn}
                          />
                        </div>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <button
            aria-expanded={renameOutputsOpen}
            className="pipeline-model-rename-outputs"
            type="button"
            onClick={toggleRenameOutputs}
          >
            <span>{i18n.t("pipeline.modelInference.renameOutputs")}</span>
            <Icon icon={renameOutputsOpen ? "caret-up" : "caret-down"} />
          </button>
          {renameOutputsOpen ? (
            <section className="pipeline-model-rename-output-fields">
              {renameOutputParameterIds.map((parameter) => (
                <label key={parameter}>
                  <span>{i18n.t("pipeline.modelInference.columnNameFor", { parameter })} <b>*</b></span>
                  <div>
                    <input value={parameter} readOnly />
                  </div>
                </label>
              ))}
            </section>
          ) : null}
        </section>
      </div>

      <footer className="pipeline-model-inference-bottom">
        <nav aria-label={i18n.t("pipeline.modelInference.lowerPanel")}>
          <span className="active">
            <Icon icon="panel-table" />
            <span>{i18n.t("pipeline.modelInference.inputTable")}</span>
            {sourcePreview ? <Tag minimal>{sourcePreview.datasetName}</Tag> : null}
          </span>
          <span className="errors">
            <Icon icon="error" />
            <span>{i18n.t("pipeline.modelInference.errors")}</span>
            <Tag intent="danger" minimal>{missingCount}</Tag>
          </span>
        </nav>
        <div className="pipeline-model-column-strip" aria-label={i18n.t("pipeline.modelInference.inputTableColumns")}>
          {columns.slice(0, 8).map((column) => (
            <span key={column.key}>{column.label}</span>
          ))}
        </div>
      </footer>
    </section>
  );
}
