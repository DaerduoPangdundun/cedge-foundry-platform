import {
  Alert,
  Button,
  Callout,
  Checkbox,
  FormGroup,
  HTMLSelect,
  InputGroup,
  Tag,
  TextArea
} from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import type {
  PipelineCustomFunctionArgument,
  PipelineCustomFunctionDefinition,
  PipelineLocalTransformRecord,
  PipelineTransformCastType,
  PipelineTransformStep
} from "#shared/pipeline";
import {
  normalizePipelineCustomFunctionDefinition,
  parameterizePipelineCustomTransformSteps,
  pipelineCustomTransformExternalColumnReferences
} from "#shared/pipeline_custom_functions";
import { tryParseCalculationExpression } from "#shared";
import type { I18nApi } from "../../../i18n";
import "./PipelineParametersPanel.css";
import "./PipelineCustomFunctionsPanel.css";

const VALUE_TYPES: PipelineTransformCastType[] = [
  "String",
  "Integer",
  "Long",
  "Double",
  "Boolean",
  "Date",
  "Timestamp"
];

export type PipelineCustomFunctionDraft = {
  id: string;
  kind: "expression" | "transform";
  name: string;
  description: string;
  arguments: PipelineCustomFunctionArgument[];
  expressionSource: string;
  sourceTransformIds: string[];
  selectedStepIds: string[];
  transformArgumentSources: Record<string, string>;
  steps: PipelineTransformStep[];
};

function newId(prefix: string): string {
  return `${prefix}-${typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`}`;
}

function emptyDraft(): PipelineCustomFunctionDraft {
  return {
    id: newId("custom-function"),
    kind: "expression",
    name: "",
    description: "",
    arguments: [{ id: newId("argument"), name: "value", valueType: "String" }],
    expressionSource: "value",
    sourceTransformIds: [],
    selectedStepIds: [],
    transformArgumentSources: {},
    steps: []
  };
}

export function pipelineCustomFunctionDraftFromDefinition(
  definition: PipelineCustomFunctionDefinition
): PipelineCustomFunctionDraft {
  return {
    id: definition.id,
    kind: definition.kind,
    name: definition.name,
    description: definition.description ?? "",
    arguments: definition.arguments,
    expressionSource: definition.kind === "expression" ? definition.definition.source : "",
    sourceTransformIds: [],
    selectedStepIds: definition.kind === "transform" ? definition.steps.map((step) => step.id) : [],
    transformArgumentSources: {},
    steps: definition.kind === "transform" ? definition.steps : []
  };
}

export function pipelineCustomFunctionDefinitionFromDraft(
  draft: PipelineCustomFunctionDraft,
  sourceSteps?: PipelineTransformStep[]
): PipelineCustomFunctionDefinition | null {
  const parsedExpression = tryParseCalculationExpression(draft.expressionSource);
  const candidate = draft.kind === "expression"
    ? {
        id: draft.id,
        kind: "expression",
        name: draft.name,
        description: draft.description,
        arguments: draft.arguments,
        definition: {
          language: "calculation",
          source: draft.expressionSource,
          expression: parsedExpression.ok ? parsedExpression.expression : null
        }
      }
    : {
        id: draft.id,
        kind: "transform",
        name: draft.name,
        description: draft.description,
        arguments: draft.arguments,
        steps: sourceSteps
          ? parameterizePipelineCustomTransformSteps(
              sourceSteps.filter((step) => draft.selectedStepIds.includes(step.id)),
              draft.transformArgumentSources
            )
          : draft.steps
      };
  return normalizePipelineCustomFunctionDefinition(candidate);
}

export function pipelineCustomFunctionDraftFromTransformSelection(
  transforms: PipelineLocalTransformRecord[]
): PipelineCustomFunctionDraft {
  const steps = transforms.flatMap((transform) => transform.steps);
  return {
    ...emptyDraft(),
    kind: "transform",
    arguments: [],
    expressionSource: "",
    sourceTransformIds: transforms.map((transform) => transform.id),
    selectedStepIds: steps.map((step) => step.id),
    steps: []
  };
}

export function PipelineCustomFunctionsPanel({
  customFunctions,
  customTransformDraftRequest,
  i18n,
  localTransforms,
  onBackToOutputs,
  onCollapsedChange,
  onCustomFunctionsChange,
  onCustomTransformDraftRequestConsumed
}: {
  customFunctions: PipelineCustomFunctionDefinition[];
  customTransformDraftRequest?: {
    requestId: number;
    transformIds: string[];
  } | null;
  i18n: I18nApi;
  localTransforms: PipelineLocalTransformRecord[];
  onBackToOutputs: () => void;
  onCollapsedChange: (collapsed: boolean) => void;
  onCustomFunctionsChange: (definitions: PipelineCustomFunctionDefinition[]) => void;
  onCustomTransformDraftRequestConsumed?: () => void;
}) {
  const [draft, setDraft] = useState<PipelineCustomFunctionDraft | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PipelineCustomFunctionDefinition | null>(null);
  const [error, setError] = useState("");
  const sourceTransforms = useMemo(
    () => (draft?.sourceTransformIds ?? []).flatMap((transformId) => {
      const transform = localTransforms.find((candidate) => candidate.id === transformId);
      return transform ? [transform] : [];
    }),
    [draft?.sourceTransformIds, localTransforms]
  );
  const sourceSteps = useMemo(
    () => sourceTransforms.flatMap((transform) => transform.steps),
    [sourceTransforms]
  );
  const sourceColumnReferences = useMemo(
    () => pipelineCustomTransformExternalColumnReferences(
      sourceSteps.filter((step) => draft?.selectedStepIds.includes(step.id))
    ),
    [draft?.selectedStepIds, sourceSteps]
  );

  useEffect(() => {
    if (!customTransformDraftRequest) return;
    const selectedTransforms = customTransformDraftRequest.transformIds.flatMap((transformId) => {
      const transform = localTransforms.find((candidate) => candidate.id === transformId);
      return transform ? [transform] : [];
    });
    if (selectedTransforms.length) {
      setDraft(pipelineCustomFunctionDraftFromTransformSelection(selectedTransforms));
      setError("");
    }
    onCustomTransformDraftRequestConsumed?.();
  }, [
    customTransformDraftRequest?.requestId,
    localTransforms,
    onCustomTransformDraftRequestConsumed
  ]);

  function saveDraft() {
    if (!draft) return;
    if (
      draft.kind === "transform"
      && sourceSteps.length
      && draft.arguments.some((argument) => !draft.transformArgumentSources[argument.id])
    ) {
      setError(i18n.t("pipeline.customFunctions.transformArgumentSourceRequired"));
      return;
    }
    const normalized = pipelineCustomFunctionDefinitionFromDraft(
      draft,
      sourceSteps.length ? sourceSteps : undefined
    );
    if (!normalized) {
      setError(i18n.t("pipeline.customFunctions.invalid"));
      return;
    }
    const duplicate = customFunctions.some((definition) =>
      definition.id !== normalized.id
      && definition.name.toLocaleLowerCase() === normalized.name.toLocaleLowerCase());
    if (duplicate) {
      setError(i18n.t("pipeline.customFunctions.duplicateName"));
      return;
    }
    onCustomFunctionsChange([
      ...customFunctions.filter((definition) => definition.id !== normalized.id),
      normalized
    ]);
    setDraft(null);
    setError("");
  }

  return (
    <aside className="pipeline-outputs-panel pipeline-parameters-panel">
      <header>
        <Button icon="arrow-left" minimal onClick={onBackToOutputs} small />
        <strong>{i18n.t("pipeline.customFunctions.title")}</strong>
        <Button
          aria-label={i18n.t("pipeline.output.collapse")}
          icon="chevron-right"
          minimal
          onClick={() => onCollapsedChange(true)}
          small
        />
      </header>
      <div className="pipeline-parameters-content">
        <Callout icon="function" intent="primary">
          {i18n.t("pipeline.customFunctions.description")}
        </Callout>
        <Button icon="add" intent="primary" onClick={() => setDraft(emptyDraft())} small>
          {i18n.t("pipeline.customFunctions.add")}
        </Button>
        <div className="pipeline-parameters-list">
          {customFunctions.map((definition) => (
            <button
              key={definition.id}
              type="button"
              onClick={() => setDraft(pipelineCustomFunctionDraftFromDefinition(definition))}
            >
              <span>
                <strong>{definition.name}</strong>
                <small>{definition.description || i18n.t("pipeline.customFunctions.noDescription")}</small>
              </span>
              <Tag minimal>{i18n.t(`pipeline.customFunctions.kind.${definition.kind}` as never)}</Tag>
              <Button
                aria-label={i18n.t("common.delete")}
                icon="trash"
                minimal
                onClick={(event) => {
                  event.stopPropagation();
                  setDeleteTarget(definition);
                }}
                small
              />
            </button>
          ))}
        </div>
        {!customFunctions.length && !draft ? (
          <Callout icon="layers">{i18n.t("pipeline.customFunctions.empty")}</Callout>
        ) : null}
        {draft ? (
          <section className="pipeline-parameter-editor">
            <h3>{i18n.t("pipeline.customFunctions.editor")}</h3>
            <FormGroup label={i18n.t("pipeline.customFunctions.name")} labelFor="custom-function-name">
              <InputGroup
                id="custom-function-name"
                value={draft.name}
                onChange={(event) => setDraft({ ...draft, name: event.currentTarget.value })}
              />
            </FormGroup>
            <FormGroup label={i18n.t("pipeline.customFunctions.kindLabel")}>
              <HTMLSelect
                fill
                value={draft.kind}
                onChange={(event) => {
                  const kind = event.currentTarget.value as PipelineCustomFunctionDraft["kind"];
                  setDraft({
                    ...draft,
                    kind,
                    arguments: kind === "transform"
                      ? []
                      : draft.arguments.length
                        ? draft.arguments
                        : [{ id: newId("argument"), name: "value", valueType: "String" }]
                  });
                }}
              >
                <option value="expression">{i18n.t("pipeline.customFunctions.kind.expression")}</option>
                <option value="transform">{i18n.t("pipeline.customFunctions.kind.transform")}</option>
              </HTMLSelect>
            </FormGroup>
            <FormGroup label={i18n.t("pipeline.customFunctions.descriptionLabel")}>
              <TextArea
                fill
                value={draft.description}
                onChange={(event) => setDraft({ ...draft, description: event.currentTarget.value })}
              />
            </FormGroup>
            {draft.kind === "expression" ? (
              <>
                <FormGroup
                  helperText={i18n.t("pipeline.customFunctions.expressionHelp")}
                  label={i18n.t("pipeline.customFunctions.operator")}
                >
                  <TextArea
                    fill
                    value={draft.expressionSource}
                    onChange={(event) => setDraft({ ...draft, expressionSource: event.currentTarget.value })}
                  />
                </FormGroup>
                <div className="pipeline-custom-function-arguments">
                  <strong>{i18n.t("pipeline.customFunctions.arguments")}</strong>
                  {draft.arguments.map((argument) => (
                    <div key={argument.id}>
                      <InputGroup
                        placeholder={i18n.t("pipeline.customFunctions.argumentName")}
                        value={argument.name}
                        onChange={(event) => setDraft({
                          ...draft,
                          arguments: draft.arguments.map((candidate) => candidate.id === argument.id
                            ? { ...candidate, name: event.currentTarget.value }
                            : candidate)
                        })}
                      />
                      <HTMLSelect
                        value={argument.valueType}
                        onChange={(event) => setDraft({
                          ...draft,
                          arguments: draft.arguments.map((candidate) => candidate.id === argument.id
                            ? { ...candidate, valueType: event.currentTarget.value as PipelineTransformCastType }
                            : candidate)
                        })}
                      >
                        {VALUE_TYPES.map((valueType) => <option key={valueType}>{valueType}</option>)}
                      </HTMLSelect>
                      <Button
                        icon="cross"
                        minimal
                        onClick={() => setDraft({
                          ...draft,
                          arguments: draft.arguments.filter((candidate) => candidate.id !== argument.id)
                        })}
                      />
                    </div>
                  ))}
                  <Button
                    icon="add"
                    minimal
                    onClick={() => setDraft({
                      ...draft,
                      arguments: [
                        ...draft.arguments,
                        { id: newId("argument"), name: "", valueType: "String" }
                      ]
                    })}
                    small
                  >
                    {i18n.t("pipeline.customFunctions.addArgument")}
                  </Button>
                </div>
              </>
            ) : (
              <>
              <FormGroup
                helperText={i18n.t("pipeline.customFunctions.sourceTransformHelp")}
                label={i18n.t("pipeline.customFunctions.sourceTransform")}
              >
                <HTMLSelect
                  fill
                  value={draft.sourceTransformIds.length === 1 ? draft.sourceTransformIds[0] : ""}
                  onChange={(event) => {
                    const sourceTransformId = event.currentTarget.value;
                    const selected = localTransforms.find((transform) => transform.id === sourceTransformId);
                    setDraft({
                      ...draft,
                      sourceTransformIds: sourceTransformId ? [sourceTransformId] : [],
                      selectedStepIds: selected?.steps.map((step) => step.id) ?? [],
                      transformArgumentSources: {}
                    });
                  }}
                >
                  <option value="">{i18n.t("pipeline.customFunctions.selectTransform")}</option>
                  {localTransforms.map((transform) => (
                    <option key={transform.id} value={transform.id}>{transform.label}</option>
                  ))}
                </HTMLSelect>
                {sourceTransforms.length ? (
                  <div className="pipeline-custom-function-step-selection">
                    <strong>{i18n.t("pipeline.customFunctions.selectBoards")}</strong>
                    {sourceTransforms.flatMap((transform) => transform.steps.map((step, index) => (
                      <Checkbox
                        checked={draft.selectedStepIds.includes(step.id)}
                        key={`${transform.id}:${step.id}`}
                        label={`${transform.label} · ${index + 1}. ${step.kind} · ${step.outputColumnKey || step.columnKey || i18n.t("pipeline.customFunctions.board")}`}
                        onChange={() => setDraft({
                          ...draft,
                          selectedStepIds: draft.selectedStepIds.includes(step.id)
                            ? draft.selectedStepIds.filter((stepId) => stepId !== step.id)
                            : [...draft.selectedStepIds, step.id]
                        })}
                      />
                    )))}
                  </div>
                ) : null}
              </FormGroup>
              {sourceColumnReferences.length ? (
                <Callout icon="variable" title={i18n.t("pipeline.customFunctions.genericInputs")}>
                  <div className="pipeline-custom-function-source-columns">
                    {sourceColumnReferences.map((columnKey) => (
                      <Tag key={columnKey} minimal><s>{columnKey}</s></Tag>
                    ))}
                  </div>
                  <small>{i18n.t("pipeline.customFunctions.genericInputsHelp")}</small>
                </Callout>
              ) : null}
              <div className="pipeline-custom-function-arguments">
                <strong>{i18n.t("pipeline.customFunctions.arguments")}</strong>
                <small>{i18n.t("pipeline.customFunctions.transformArgumentsHelp")}</small>
                {draft.arguments.map((argument) => (
                  <div key={argument.id}>
                    <InputGroup
                      placeholder={i18n.t("pipeline.customFunctions.argumentName")}
                      value={argument.name}
                      onChange={(event) => setDraft({
                        ...draft,
                        arguments: draft.arguments.map((candidate) => candidate.id === argument.id
                          ? { ...candidate, name: event.currentTarget.value }
                          : candidate)
                      })}
                    />
                    <HTMLSelect
                      value={argument.valueType}
                      onChange={(event) => setDraft({
                        ...draft,
                        arguments: draft.arguments.map((candidate) => candidate.id === argument.id
                          ? { ...candidate, valueType: event.currentTarget.value as PipelineTransformCastType }
                          : candidate)
                      })}
                    >
                      {VALUE_TYPES.map((valueType) => <option key={valueType}>{valueType}</option>)}
                    </HTMLSelect>
                    <HTMLSelect
                      value={draft.transformArgumentSources[argument.id] ?? ""}
                      onChange={(event) => setDraft({
                        ...draft,
                        transformArgumentSources: {
                          ...draft.transformArgumentSources,
                          [argument.id]: event.currentTarget.value
                        }
                      })}
                    >
                      <option value="">{i18n.t("pipeline.customFunctions.selectSourceColumn")}</option>
                      {sourceColumnReferences.map((columnKey) => (
                        <option key={columnKey} value={columnKey}>{columnKey}</option>
                      ))}
                    </HTMLSelect>
                    <Button
                      icon="cross"
                      minimal
                      onClick={() => setDraft({
                        ...draft,
                        arguments: draft.arguments.filter((candidate) => candidate.id !== argument.id),
                        transformArgumentSources: Object.fromEntries(
                          Object.entries(draft.transformArgumentSources)
                            .filter(([argumentId]) => argumentId !== argument.id)
                        )
                      })}
                    />
                  </div>
                ))}
                <Button
                  icon="add"
                  minimal
                  onClick={() => setDraft({
                    ...draft,
                    arguments: [
                      ...draft.arguments,
                      {
                        id: newId("argument"),
                        name: "",
                        valueType: "String",
                        bindingMode: "column"
                      }
                    ]
                  })}
                  small
                >
                  {i18n.t("pipeline.customFunctions.addArgument")}
                </Button>
              </div>
              </>
            )}
            {error ? <Callout intent="danger">{error}</Callout> : null}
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
        intent="danger"
        isOpen={Boolean(deleteTarget)}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) onCustomFunctionsChange(customFunctions.filter((definition) => definition.id !== deleteTarget.id));
          setDeleteTarget(null);
        }}
      >
        {i18n.t("pipeline.customFunctions.deleteWarning")}
      </Alert>
    </aside>
  );
}
