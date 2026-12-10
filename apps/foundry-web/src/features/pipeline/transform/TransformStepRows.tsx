import { Icon } from "@blueprintjs/core";
import type { PipelinePreviewColumn } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import type { PipelineTransformStep } from "../core/pipelineTypes";
import {
  formattedTransformColumnList,
  transformSchemaSummary,
  transformStepTargetLabel,
  transformStepTitle
} from "./pipelineTransformEditorLabels";

export function TransformStepRows({
  activeColumns,
  i18n,
  steps,
  tableName
}: {
  activeColumns: PipelinePreviewColumn[];
  i18n: I18nApi;
  steps: PipelineTransformStep[];
  tableName: string;
}) {
  return (
    <>
      {steps.map((step) => step.kind === "extractJsonRows" ? (
        <div className="pipeline-transform-step-row pipeline-transform-struct-step-row pipeline-transform-json-file-step-row" key={step.id}>
          <header>
            <strong>{i18n.t("pipeline.transform.function.extractJsonRows").toUpperCase()}</strong>
          </header>
          <div className="pipeline-transform-json-file-step-summary">
            <span>{i18n.t("pipeline.transform.schema")}: {transformSchemaSummary(step)}</span>
            <span>{i18n.t("pipeline.transform.allowJsonMultiline")}: {String(step.allowJsonMultiline ?? true)}</span>
          </div>
        </div>
      ) : step.kind === "flattenStruct" ? (
        <div className="pipeline-transform-step-row pipeline-transform-struct-step-row" key={step.id}>
          <header>
            <strong>{i18n.t("pipeline.transform.function.flattenStruct").toUpperCase()}</strong>
          </header>
          <dl>
            <div><dt>{i18n.t("pipeline.transform.expression")}:</dt><dd>{i18n.t("pipeline.transform.function.parseJsonString")}</dd></div>
            <div><dt>{i18n.t("pipeline.transform.maxDepth")}:</dt><dd>{step.maxDepth ?? 1}</dd></div>
            <div><dt>{i18n.t("pipeline.transform.columnPrefix")}:</dt><dd>"{step.columnPrefix ?? ""}"</dd></div>
            <div><dt>{i18n.t("pipeline.transform.separator")}:</dt><dd>"{step.separator ?? "_"}"</dd></div>
          </dl>
        </div>
      ) : step.kind === "aggregate" ? (
        <div className="pipeline-transform-step-row pipeline-transform-aggregate-step-row" key={step.id}>
          <header>
            <strong>{i18n.t("pipeline.transform.function.aggregate").toUpperCase()}</strong>
          </header>
          <div className="pipeline-transform-aggregate-step-summary">
            <span>
              {i18n.t("pipeline.transform.groupByColumns")}:
              {" "}
              {formattedTransformColumnList(step.groupColumnKeys ?? [step.columnKey], activeColumns, i18n)}
            </span>
            <span>{i18n.t("pipeline.transform.aggregations")}: {i18n.t("pipeline.transform.valuesCount", { count: i18n.number(1) })}</span>
          </div>
        </div>
      ) : (
        <div className="pipeline-transform-step-row" key={step.id}>
          <div className="pipeline-transform-step-summary">
            {step.kind === "dropColumns" ? (
              <span>{i18n.t("pipeline.transform.dropColumnsSummary", { columns: formattedTransformColumnList(step.dropColumnKeys ?? [step.columnKey], activeColumns, i18n) })}</span>
            ) : step.kind === "selectColumns" ? (
              <span>{i18n.t("pipeline.transform.selectColumnsSummary", { columns: formattedTransformColumnList(step.dropColumnKeys ?? [step.columnKey], activeColumns, i18n) })}</span>
            ) : step.kind === "applyToMultipleColumns" ? (
              <span>{i18n.t("pipeline.transform.applyToMultipleColumnsSummary", {
                columns: formattedTransformColumnList(step.multiColumnKeys ?? [step.columnKey], activeColumns, i18n),
                type: step.multiColumnCastType ?? step.castType ?? "String"
              })}</span>
            ) : (
              <>
                <span>{transformStepTitle(step, i18n)}</span>
                {step.kind === "filterRows" ? null : (
                  <>
                    <Icon icon="arrow-right" />
                    <strong>{transformStepTargetLabel(step, activeColumns, tableName)}</strong>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      ))}
    </>
  );
}
