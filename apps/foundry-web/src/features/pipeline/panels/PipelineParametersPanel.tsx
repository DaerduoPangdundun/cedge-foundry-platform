import {
  Alert,
  Button,
  Callout,
  FormGroup,
  HTMLSelect,
  Icon,
  InputGroup,
  Tag,
  TextArea
} from "@blueprintjs/core";
import { useMemo, useState } from "react";
import type {
  PipelineLocalTransformRecord,
  PipelineParameterDefinition,
  PipelineTransformCastType
} from "#shared/pipeline";
import {
  normalizePipelineParameterDefinition,
  pipelineParameterValueText
} from "#shared/pipeline_parameters";
import type { I18nApi } from "../../../i18n";
import { pipelineParameterUsageCount } from "../domain/pipelineParameterUsageModel";
import "./PipelineParametersPanel.css";

type ParameterDraft = {
  id: string;
  name: string;
  description: string;
  kind: PipelineParameterDefinition["kind"];
  valueType: PipelineTransformCastType;
  value: string;
};

const PARAMETER_KINDS: PipelineParameterDefinition["kind"][] = [
  "constant",
  "regex",
  "struct_locator",
  "column",
  "expression"
];

const CONSTANT_VALUE_TYPES: PipelineTransformCastType[] = [
  "String",
  "Integer",
  "Long",
  "Double",
  "Boolean",
  "Date",
  "Timestamp"
];

function newParameterId(): string {
  const generated = globalThis.crypto?.randomUUID?.();
  return `parameter-${generated ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`}`;
}

export function pipelineParameterDraft(
  parameter?: PipelineParameterDefinition
): ParameterDraft {
  return {
    id: parameter?.id ?? newParameterId(),
    name: parameter?.name ?? "",
    description: parameter?.description ?? "",
    kind: parameter?.kind ?? "constant",
    valueType: parameter?.kind === "constant" ? parameter.valueType : "String",
    value: parameter ? pipelineParameterValueText(parameter) ?? "" : ""
  };
}

export function pipelineParameterFromDraft(
  draft: ParameterDraft
): PipelineParameterDefinition | null {
  return normalizePipelineParameterDefinition({
    id: draft.id,
    name: draft.name,
    description: draft.description,
    kind: draft.kind,
    ...(draft.kind === "constant" ? { valueType: draft.valueType } : {}),
    ...(draft.value.length ? { value: draft.value } : {})
  });
}

export function PipelineParametersPanel({
  i18n,
  localTransforms,
  parameters,
  onBackToOutputs,
  onCollapsedChange,
  onParametersChange
}: {
  i18n: I18nApi;
  localTransforms: PipelineLocalTransformRecord[];
  parameters: PipelineParameterDefinition[];
  onBackToOutputs: () => void;
  onCollapsedChange: (collapsed: boolean) => void;
  onParametersChange: (parameters: PipelineParameterDefinition[]) => void;
}) {
  const [draft, setDraft] = useState<ParameterDraft | null>(null);
  const [error, setError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<PipelineParameterDefinition | null>(null);
  const usageById = useMemo(() => new Map(parameters.map((parameter) => [
    parameter.id,
    pipelineParameterUsageCount(parameter.id, localTransforms)
  ])), [localTransforms, parameters]);

  function beginEdit(parameter?: PipelineParameterDefinition) {
    setDraft(pipelineParameterDraft(parameter));
    setError("");
  }

  function saveDraft() {
    if (!draft) return;
    const normalized = pipelineParameterFromDraft(draft);
    if (!normalized) {
      setError(i18n.t("pipeline.parameters.invalid"));
      return;
    }
    const duplicate = parameters.some((parameter) =>
      parameter.id !== normalized.id
      && parameter.name.toLocaleLowerCase() === normalized.name.toLocaleLowerCase());
    if (duplicate) {
      setError(i18n.t("pipeline.parameters.duplicateName"));
      return;
    }
    if (draft.value.length && pipelineParameterValueText(normalized) === undefined) {
      setError(i18n.t("pipeline.parameters.invalidValue"));
      return;
    }
    onParametersChange([
      ...parameters.filter((parameter) => parameter.id !== normalized.id),
      normalized
    ]);
    setDraft(null);
    setError("");
  }

  return (
    <aside className="pipeline-outputs-panel pipeline-parameters-panel">
      <header>
        <Button icon="arrow-left" minimal onClick={onBackToOutputs} small />
        <Icon icon="variable" />
        <strong>{i18n.t("pipeline.tool.parameters")}</strong>
        <Button
          aria-label={i18n.t("pipeline.output.collapse")}
          icon="chevron-right"
          minimal
          onClick={() => onCollapsedChange(true)}
          small
          title={i18n.t("pipeline.output.collapse")}
        />
      </header>

      <div className="pipeline-parameters-content">
        <Callout icon="info-sign">
          {i18n.t("pipeline.parameters.description")}
        </Callout>
        <Button
          fill
          icon="add"
          intent="primary"
          onClick={() => beginEdit()}
          small
        >
          {i18n.t("pipeline.parameters.add")}
        </Button>

        {parameters.length ? (
          <div className="pipeline-parameters-list">
            {parameters.map((parameter) => {
              const usageCount = usageById.get(parameter.id) ?? 0;
              const value = pipelineParameterValueText(parameter);
              return (
                <section key={parameter.id}>
                  <button type="button" onClick={() => beginEdit(parameter)}>
                    <Icon icon={parameter.kind === "column" ? "panel-table" : "variable"} />
                    <span>
                      <strong>{parameter.name}</strong>
                      <small>{value ?? i18n.t("pipeline.parameters.placeholder")}</small>
                    </span>
                    <Tag minimal>{i18n.t(`pipeline.parameters.kind.${parameter.kind}` as never)}</Tag>
                  </button>
                  <footer>
                    <span>{i18n.t("pipeline.parameters.usageCount", { count: i18n.number(usageCount) })}</span>
                    <Button
                      aria-label={i18n.t("common.delete")}
                      icon="trash"
                      intent={usageCount ? "warning" : "none"}
                      minimal
                      onClick={() => setDeleteTarget(parameter)}
                      small
                    />
                  </footer>
                </section>
              );
            })}
          </div>
        ) : (
          <div className="pipeline-output-empty">
            <Icon icon="variable" />
            <strong>{i18n.t("pipeline.parameters.empty")}</strong>
            <p>{i18n.t("pipeline.parameters.emptyDescription")}</p>
          </div>
        )}

        {draft ? (
          <section className="pipeline-parameter-editor" aria-label={i18n.t("pipeline.parameters.editor")}>
            <h3>{parameters.some((parameter) => parameter.id === draft.id)
              ? i18n.t("pipeline.parameters.edit")
              : i18n.t("pipeline.parameters.add")}</h3>
            {error ? <Callout intent="danger">{error}</Callout> : null}
            <FormGroup label={i18n.t("pipeline.parameters.name")} labelFor="pipeline-parameter-name">
              <InputGroup
                id="pipeline-parameter-name"
                value={draft.name}
                onChange={(event) => setDraft((current) => current
                  ? { ...current, name: event.currentTarget.value }
                  : current)}
              />
            </FormGroup>
            <FormGroup label={i18n.t("pipeline.parameters.type")} labelFor="pipeline-parameter-kind">
              <HTMLSelect
                fill
                id="pipeline-parameter-kind"
                value={draft.kind}
                onChange={(event) => setDraft((current) => current
                  ? {
                      ...current,
                      kind: event.currentTarget.value as PipelineParameterDefinition["kind"],
                      value: ""
                    }
                  : current)}
              >
                {PARAMETER_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {i18n.t(`pipeline.parameters.kind.${kind}` as never)}
                  </option>
                ))}
              </HTMLSelect>
            </FormGroup>
            {draft.kind === "constant" ? (
              <FormGroup label={i18n.t("pipeline.parameters.valueType")} labelFor="pipeline-parameter-value-type">
                <HTMLSelect
                  fill
                  id="pipeline-parameter-value-type"
                  value={draft.valueType}
                  onChange={(event) => setDraft((current) => current
                    ? {
                        ...current,
                        valueType: event.currentTarget.value as PipelineTransformCastType,
                        value: ""
                      }
                    : current)}
                >
                  {CONSTANT_VALUE_TYPES.map((valueType) => (
                    <option key={valueType} value={valueType}>{valueType}</option>
                  ))}
                </HTMLSelect>
              </FormGroup>
            ) : null}
            <FormGroup
              helperText={i18n.t("pipeline.parameters.valueHelp")}
              label={i18n.t("pipeline.parameters.value")}
              labelFor="pipeline-parameter-value"
            >
              {draft.kind === "constant" && draft.valueType === "Boolean" ? (
                <HTMLSelect
                  fill
                  id="pipeline-parameter-value"
                  value={draft.value}
                  onChange={(event) => setDraft((current) => current
                    ? { ...current, value: event.currentTarget.value }
                    : current)}
                >
                  <option value="">{i18n.t("pipeline.parameters.placeholder")}</option>
                  <option value="true">true</option>
                  <option value="false">false</option>
                </HTMLSelect>
              ) : (
                <InputGroup
                  id="pipeline-parameter-value"
                  value={draft.value}
                  onChange={(event) => setDraft((current) => current
                    ? { ...current, value: event.currentTarget.value }
                    : current)}
                />
              )}
            </FormGroup>
            <FormGroup label={i18n.t("pipeline.parameters.descriptionLabel")}>
              <TextArea
                fill
                value={draft.description}
                onChange={(event) => setDraft((current) => current
                  ? { ...current, description: event.currentTarget.value }
                  : current)}
              />
            </FormGroup>
            <div className="pipeline-parameter-editor-actions">
              <Button onClick={() => setDraft(null)}>{i18n.t("common.cancel")}</Button>
              <Button intent="primary" onClick={saveDraft}>{i18n.t("common.save")}</Button>
            </div>
          </section>
        ) : null}
      </div>

      <Alert
        cancelButtonText={i18n.t("common.cancel")}
        confirmButtonText={i18n.t("common.delete")}
        icon="trash"
        intent="danger"
        isOpen={Boolean(deleteTarget)}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (!deleteTarget) return;
          onParametersChange(parameters.filter((parameter) => parameter.id !== deleteTarget.id));
          setDraft((current) => current?.id === deleteTarget.id ? null : current);
          setDeleteTarget(null);
        }}
      >
        <p>{i18n.t(
          (deleteTarget && (usageById.get(deleteTarget.id) ?? 0) > 0)
            ? "pipeline.parameters.deleteUsedWarning"
            : "pipeline.parameters.deleteWarning",
          { name: deleteTarget?.name ?? "" }
        )}</p>
      </Alert>
    </aside>
  );
}
