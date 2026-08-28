import {
  Button,
  Callout,
  Dialog,
  DialogBody,
  DialogFooter,
  FormGroup,
  HTMLSelect,
  InputGroup,
  NumericInput,
  TextArea
} from "@blueprintjs/core";
import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import type {
  LogicEvalCaseDefinition,
  LogicEvalBuiltInEvaluatorBinding,
  LogicEvalCustomEvaluatorBinding,
  LogicEvalEvaluatorDefinition,
  LogicEvalEvaluatorObjective,
  LogicEvalObjectSetCaseValueMapping,
  LogicEvalSuiteDefinition,
  LogicEvalSuiteUpdateRequest,
  LogicExecutionMode,
  LogicFunctionDefinition,
  LogicRunStatus
} from "#shared/logic";
import type {
  LocalizedText,
  OntologyLinkDefinition,
  OntologyObjectTypeDefinition
} from "#shared/ontology";
import { useI18n } from "../../../i18n/context";
import type { PlatformProjectResourceRecord } from "../../../shared/types";
import {
  builtInEvaluatorMetricIds,
  customEvaluatorMappingValue,
  customEvaluatorMetricIds,
  defaultBuiltInEvaluatorBinding,
  defaultCustomEvaluatorBinding,
  editableBuiltInEvaluators,
  emptyObjectSetMapping,
  isLinkedMapping,
  linkedSelectionPatch,
  linkSelectionValue,
  newEditableObjectSetSource,
  normalizedBuiltInEvaluators,
  normalizedCustomEvaluators,
  numericOutputType,
  objectSetSource,
  updateCase,
  updateCustomEvaluatorInput,
  updateObjectSetExpectedMapping,
  updateObjectSetSource,
  updateObjectSetSourceMapping,
  type EditableCase,
  type EditableExpectedMapping,
  type EditableObjectSetMapping,
  type EditableObjectSetSource
} from "./AgentEvaluationSuiteEditorModel";
import { AgentEvaluationBuiltInEvaluatorEditor } from "./AgentEvaluationBuiltInEvaluatorEditor";

function defaultEvaluatorObjective(
  definition: LogicEvalEvaluatorDefinition | undefined
): LogicEvalEvaluatorObjective {
  return definition?.metricType === "number"
    ? { kind: "number", operator: "greater_than_or_equal", target: 0 }
    : { kind: "boolean", expected: true };
}

export function AgentEvaluationSuiteEditor({
  suite,
  functionDefinition,
  ontologyObjectTypes,
  ontologyLinks,
  resultDatasets,
  evaluatorDefinitions,
  evaluatorFunctions,
  isOpen,
  saving,
  onClose,
  onSave
}: {
  suite: LogicEvalSuiteDefinition;
  functionDefinition: LogicFunctionDefinition | null;
  ontologyObjectTypes: OntologyObjectTypeDefinition[];
  ontologyLinks: OntologyLinkDefinition[];
  resultDatasets: PlatformProjectResourceRecord[];
  evaluatorDefinitions: LogicEvalEvaluatorDefinition[];
  evaluatorFunctions: LogicFunctionDefinition[];
  isOpen: boolean;
  saving: boolean;
  onClose: () => void;
  onSave: (request: LogicEvalSuiteUpdateRequest) => void;
}) {
  const i18n = useI18n();
  const [title, setTitle] = useState("");
  const [metrics, setMetrics] = useState<string[]>([]);
  const [evaluatorObjectives, setEvaluatorObjectives] = useState<Record<string, LogicEvalEvaluatorObjective>>({});
  const [evaluatorToAdd, setEvaluatorToAdd] = useState("");
  const [customEvaluatorToAdd, setCustomEvaluatorToAdd] = useState("");
  const [builtInEvaluators, setBuiltInEvaluators] = useState<LogicEvalBuiltInEvaluatorBinding[]>([]);
  const [customEvaluators, setCustomEvaluators] = useState<LogicEvalCustomEvaluatorBinding[]>([]);
  const [cases, setCases] = useState<EditableCase[]>([]);
  const [objectSetSources, setObjectSetSources] = useState<EditableObjectSetSource[]>([]);
  const [resultDatasetId, setResultDatasetId] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setTitle(localizedText(suite.title, suite.id));
    setMetrics(suite.metrics);
    setEvaluatorObjectives(Object.fromEntries(suite.metrics.map((metric) => [
      metric,
      suite.evaluatorObjectives?.[metric] ?? defaultEvaluatorObjective(
        evaluatorDefinitions.find((definition) => definition.id === metric)
      )
    ])));
    setEvaluatorToAdd("");
    setCustomEvaluatorToAdd("");
    setBuiltInEvaluators(editableBuiltInEvaluators(suite.builtInEvaluators ?? []));
    setCustomEvaluators(structuredClone(suite.customEvaluators ?? []));
    setCases((suite.caseDefinitions ?? []).map(toEditableCase));
    setObjectSetSources((suite.objectSetCaseSources ?? []).map((source) => ({
      id: source.id,
      objectTypeId: source.objectTypeId,
      limit: source.limit,
      filterJson: source.filterExpression ? JSON.stringify(source.filterExpression, null, 2) : "",
      mappings: Object.fromEntries((functionDefinition?.inputs ?? []).map((parameter) => {
        const mapping = source.inputMappings[parameter.id];
        return [parameter.id, mapping ? editableMapping(mapping) : { ...emptyObjectSetMapping }];
      })),
      expectedMappings: Object.entries(source.expectedMappings ?? {}).map(([id, mapping]) => ({
        id,
        mapping: editableMapping(mapping)
      }))
    })));
    setResultDatasetId(suite.resultDataset?.resourceId ?? "");
    setError(null);
  }, [evaluatorDefinitions, functionDefinition, isOpen, suite]);

  function submit() {
    try {
      const expectedUpdatedAt = suite.updatedAt?.trim();
      if (!expectedUpdatedAt) throw new Error(i18n.t("agentStudio.evaluation.editUnavailable"));
      const normalizedTitle = title.trim();
      if (!normalizedTitle) throw new Error(i18n.t("agentStudio.evaluation.suiteNameRequired"));
      if (!cases.length && !objectSetSources.length) throw new Error(i18n.t("agentStudio.evaluation.caseRequired"));
      const caseDefinitions = cases.map((testCase, index) => toCaseDefinition(testCase, index, i18n));
      const objectSetCaseSources = objectSetSources.map((source) => objectSetSource(source, functionDefinition, i18n));
      const projectScoped = functionDefinition?.execution.scope === "project_scoped";
      const resultDataset = projectScoped && resultDatasetId
        ? {
            projectId: suite.projectId ?? "",
            resourceId: resultDatasetId,
            schemaVersion: "1" as const
          }
        : null;
      if (resultDataset && !resultDataset.projectId) {
        throw new Error(i18n.t("agentStudio.evaluation.resultDatasetProjectRequired"));
      }
      setError(null);
      onSave({
        title: normalizedTitle,
        metrics,
        evaluatorObjectives: Object.fromEntries(metrics.map((metric) => [
          metric,
          evaluatorObjectives[metric] ?? defaultEvaluatorObjective(
            evaluatorDefinitions.find((definition) => definition.id === metric)
          )
        ])),
        builtInEvaluators: normalizedBuiltInEvaluators(builtInEvaluators, i18n),
        customEvaluators: normalizedCustomEvaluators(customEvaluators, i18n),
        caseDefinitions,
        objectSetCaseSources,
        resultDataset,
        expectedUpdatedAt
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : i18n.t("agentStudio.evaluation.updateFailed"));
    }
  }

  return (
    <Dialog isOpen={isOpen} onClose={onClose} title={i18n.t("agentStudio.evaluation.editSuite")}>
      <DialogBody className="agent-evaluation-editor">
        <FormGroup label={i18n.t("agentStudio.evaluation.suiteName")}>
          <InputGroup value={title} onChange={(event) => setTitle(event.currentTarget.value)} />
        </FormGroup>
        <section className="agent-evaluation-editor__evaluators">
          <header><strong>{i18n.t("agentStudio.evaluation.evaluators")}</strong></header>
          <div className="agent-evaluation-editor__evaluator-add">
            <HTMLSelect fill value={evaluatorToAdd} onChange={(event) => setEvaluatorToAdd(event.currentTarget.value)}
              options={[
                { value: "", label: i18n.t("agentStudio.evaluation.chooseEvaluator") },
                ...evaluatorDefinitions.filter((definition) => (
                  definition.configuration === "actual_expected" || !metrics.includes(definition.id)
                )).map((definition) => ({
                  value: definition.id,
                  label: localizedText(definition.label, definition.id)
                }))
              ]} />
            <Button icon="add" disabled={!evaluatorToAdd} onClick={() => {
              const definition = evaluatorDefinitions.find((candidate) => candidate.id === evaluatorToAdd);
              if (definition?.configuration === "actual_expected") {
                if (!functionDefinition) return;
                if (
                  definition.id !== "exact_match"
                  && definition.id !== "exact_boolean_match"
                  && definition.id !== "exact_boolean_array_match"
                  && definition.id !== "exact_string_match"
                  && definition.id !== "exact_string_array_match"
                  && definition.id !== "regex_match"
                  && definition.id !== "levenshtein_distance"
                  && definition.id !== "string_length"
                  && definition.id !== "keyword_checker"
                  && definition.id !== "exact_numeric_match"
                  && definition.id !== "exact_numeric_array_match"
                  && definition.id !== "exact_object_match"
                  && definition.id !== "integer_range"
                  && definition.id !== "floating_point_range"
                  && definition.id !== "temporal_range"
                  && definition.id !== "object_set_contains"
                  && definition.id !== "object_set_size_range"
                ) {
                  setError(i18n.t("agentStudio.evaluation.updateFailed"));
                  setEvaluatorToAdd("");
                  return;
                }
                try {
                  const binding = defaultBuiltInEvaluatorBinding(
                    definition.id,
                    functionDefinition,
                    new Set(metrics),
                    i18n,
                    objectSetSources.flatMap((source) => source.expectedMappings)
                      .find((expected) => expected.mapping.kind === "linked_object_set")?.id
                  );
                  const bindingMetricEntries = Object.entries(binding.outputMappings);
                  setBuiltInEvaluators((current) => [...current, binding]);
                  setMetrics((current) => [...current, ...bindingMetricEntries.map(([metricId]) => metricId)]);
                  setEvaluatorObjectives((current) => ({
                    ...current,
                    ...Object.fromEntries(bindingMetricEntries.map(([metricId, mapping]) => {
                      const metricType = definition.outputs?.find((output) => output.id === mapping.outputId)?.metricType
                        ?? definition.metricType;
                      return [metricId, metricType === "number"
                        ? {
                            kind: "number",
                            operator: definition.id === "levenshtein_distance"
                              ? "less_than_or_equal"
                              : "greater_than_or_equal",
                            target: 0
                          }
                        : { kind: "boolean", expected: true }];
                    }))
                  }));
                  setError(null);
                } catch (cause) {
                  setError(cause instanceof Error ? cause.message : i18n.t("agentStudio.evaluation.updateFailed"));
                }
                setEvaluatorToAdd("");
                return;
              }
              setMetrics((current) => [...current, evaluatorToAdd]);
              setEvaluatorObjectives((current) => ({
                ...current,
                [evaluatorToAdd]: defaultEvaluatorObjective(
                  evaluatorDefinitions.find((definition) => definition.id === evaluatorToAdd)
                )
              }));
              setEvaluatorToAdd("");
            }}>{i18n.t("agentStudio.evaluation.addEvaluator")}</Button>
          </div>
          {metrics.some((metric) => (
            !customEvaluatorMetricIds(customEvaluators).has(metric)
            && !builtInEvaluatorMetricIds(builtInEvaluators).has(metric)
          )) ? metrics
            .filter((metric) => (
              !customEvaluatorMetricIds(customEvaluators).has(metric)
              && !builtInEvaluatorMetricIds(builtInEvaluators).has(metric)
            )).map((metric) => {
            const definition = evaluatorDefinitions.find((candidate) => candidate.id === metric);
            return (
              <article className="agent-evaluation-editor__evaluator" key={metric}>
                <div>
                  <strong>{definition ? localizedText(definition.label, metric) : metric}</strong>
                  <small>{definition ? localizedText(definition.description, metric) : i18n.t("agentStudio.evaluation.legacyEvaluator")}</small>
                  <code>{metric}</code>
                </div>
                <label className="agent-evaluation-editor__objective">
                  <span>{i18n.t("agentStudio.evaluation.objective")}</span>
                  {(evaluatorObjectives[metric]?.kind === "number" || definition?.metricType === "number") ? (
                    <>
                      <HTMLSelect
                        value={evaluatorObjectives[metric]?.kind === "number"
                          ? evaluatorObjectives[metric].operator
                          : "greater_than_or_equal"}
                        onChange={(event) => setEvaluatorObjectives((current) => ({
                          ...current,
                          [metric]: {
                            kind: "number",
                            operator: event.currentTarget.value as Extract<LogicEvalEvaluatorObjective, { kind: "number" }>["operator"],
                            target: current[metric]?.kind === "number" ? current[metric].target : 0
                          }
                        }))}
                        options={["equal", "greater_than", "greater_than_or_equal", "less_than", "less_than_or_equal"]}
                      />
                      <NumericInput
                        value={evaluatorObjectives[metric]?.kind === "number" ? evaluatorObjectives[metric].target : 0}
                        onValueChange={(target) => setEvaluatorObjectives((current) => ({
                          ...current,
                          [metric]: {
                            kind: "number",
                            operator: current[metric]?.kind === "number"
                              ? current[metric].operator
                              : "greater_than_or_equal",
                            target
                          }
                        }))}
                      />
                    </>
                  ) : (
                    <HTMLSelect value={String(
                      evaluatorObjectives[metric]?.kind === "boolean"
                        ? evaluatorObjectives[metric].expected
                        : true
                    )} onChange={(event) => {
                      const expected = event.currentTarget.value === "true";
                      setEvaluatorObjectives((current) => ({
                        ...current,
                        [metric]: { kind: "boolean", expected }
                      }));
                    }} options={[
                      { value: "true", label: i18n.t("agentStudio.evaluation.booleanTrue") },
                      { value: "false", label: i18n.t("agentStudio.evaluation.booleanFalse") }
                    ]} />
                  )}
                </label>
                <Button minimal small icon="cross" aria-label={i18n.t("agentStudio.evaluation.removeEvaluator")}
                  onClick={() => {
                    setMetrics((current) => current.filter((candidate) => candidate !== metric));
                    setEvaluatorObjectives((current) => {
                      const next = { ...current };
                      delete next[metric];
                      return next;
                    });
                  }} />
              </article>
            );
          }) : !customEvaluators.length && !builtInEvaluators.length
            ? <Callout icon="eye-open">{i18n.t("agentStudio.evaluation.noEvaluatorsManualReview")}</Callout>
            : null}
          {builtInEvaluators.map((binding) => {
            const definition = evaluatorDefinitions.find((candidate) => candidate.id === binding.evaluatorId);
            const metricIds = Object.keys(binding.outputMappings);
            const metricTypes = Object.fromEntries(Object.entries(binding.outputMappings).map(([metricId, mapping]) => [
              metricId,
              definition?.outputs?.find((output) => output.id === mapping.outputId)?.metricType
                ?? definition?.metricType
                ?? "boolean"
            ]));
            return <AgentEvaluationBuiltInEvaluatorEditor
              binding={binding}
              metricTypes={metricTypes}
              functionDefinition={functionDefinition}
              key={binding.id}
              objectives={evaluatorObjectives}
              onChange={(nextBinding) => setBuiltInEvaluators((current) => current.map((candidate) => (
                candidate.id === binding.id ? nextBinding : candidate
              )))}
              onObjectiveChange={(metricId, objective) => setEvaluatorObjectives((current) => ({
                ...current,
                [metricId]: objective
              }))}
              onRemove={() => {
                setBuiltInEvaluators((current) => current.filter((candidate) => candidate.id !== binding.id));
                setMetrics((current) => current.filter((metric) => !metricIds.includes(metric)));
                setEvaluatorObjectives((current) => Object.fromEntries(
                  Object.entries(current).filter(([metric]) => !metricIds.includes(metric))
                ));
              }}
            />;
          })}
        </section>
        <section className="agent-evaluation-editor__evaluators">
          <header>
            <strong>{i18n.t("agentStudio.evaluation.customEvaluatorFunctions")}</strong>
            <small>{i18n.t("agentStudio.evaluation.customEvaluatorFunctionsHelp")}</small>
          </header>
          <div className="agent-evaluation-editor__evaluator-add">
            <HTMLSelect fill value={customEvaluatorToAdd}
              onChange={(event) => setCustomEvaluatorToAdd(event.currentTarget.value)}
              options={[
                { value: "", label: i18n.t("agentStudio.evaluation.chooseEvaluator") },
                ...evaluatorFunctions.filter((candidate) => !customEvaluators.some((binding) => (
                  binding.functionId === candidate.id
                ))).map((candidate) => ({ value: candidate.id, label: localizedText(candidate.title, candidate.id) }))
              ]} />
            <Button icon="add" disabled={!customEvaluatorToAdd} onClick={() => {
              const evaluator = evaluatorFunctions.find((candidate) => candidate.id === customEvaluatorToAdd);
              if (!evaluator) return;
              const binding = defaultCustomEvaluatorBinding(evaluator);
              const nextMetrics = Object.keys(binding.outputMappings).filter((metric) => !metrics.includes(metric));
              setCustomEvaluators((current) => [...current, binding]);
              setMetrics((current) => [...current, ...nextMetrics]);
              setEvaluatorObjectives((current) => ({
                ...current,
                ...Object.fromEntries(nextMetrics.map((metric) => {
                  const outputId = binding.outputMappings[metric]!.outputId;
                  const output = evaluator.outputs.find((candidate) => candidate.id === outputId);
                  return [metric, numericOutputType(output?.type)
                    ? { kind: "number" as const, operator: "greater_than_or_equal" as const, target: 0 }
                    : { kind: "boolean" as const, expected: true }];
                }))
              }));
              setCustomEvaluatorToAdd("");
            }}>{i18n.t("agentStudio.evaluation.addEvaluator")}</Button>
          </div>
          {customEvaluators.map((binding) => {
            const evaluator = evaluatorFunctions.find((candidate) => candidate.id === binding.functionId);
            const bindingMetrics = Object.keys(binding.outputMappings);
            return (
              <article className="agent-evaluation-editor__evaluator" key={binding.id}>
                <div>
                  <strong>{evaluator ? localizedText(evaluator.title, binding.functionId) : binding.functionId}</strong>
                  <code>{binding.functionId}</code>
                  <small>{bindingMetrics.join(", ")}</small>
                  {(evaluator?.inputs ?? []).map((input) => {
                    const mapping = binding.inputMappings[input.id] ?? { kind: "tested_input" as const, path: input.id };
                    return (
                      <label key={input.id} className="agent-evaluation-editor__objective">
                        <span>{localizedText(input.label, input.id)}</span>
                        <HTMLSelect value={mapping.kind} onChange={(event) => {
                          const kind = event.currentTarget.value as "tested_input" | "tested_output" | "expected" | "static";
                          updateCustomEvaluatorInput(setCustomEvaluators, binding.id, input.id,
                            kind === "static" ? { kind, value: "null" } : { kind, path: input.id });
                        }} options={["tested_input", "tested_output", "expected", "static"]} />
                        <InputGroup value={customEvaluatorMappingValue(mapping)} onChange={(event) => {
                          updateCustomEvaluatorInput(setCustomEvaluators, binding.id, input.id,
                            mapping.kind === "static"
                              ? { kind: "static", value: event.currentTarget.value }
                              : { ...mapping, path: event.currentTarget.value });
                        }} placeholder={i18n.t("agentStudio.evaluation.customEvaluatorInputPath")} />
                      </label>
                    );
                  })}
                </div>
                <Button minimal small icon="cross" aria-label={i18n.t("agentStudio.evaluation.removeEvaluator")}
                  onClick={() => {
                    setCustomEvaluators((current) => current.filter((candidate) => candidate.id !== binding.id));
                    setMetrics((current) => current.filter((metric) => !bindingMetrics.includes(metric)));
                    setEvaluatorObjectives((current) => Object.fromEntries(
                      Object.entries(current).filter(([metric]) => !bindingMetrics.includes(metric))
                    ));
                  }} />
              </article>
            );
          })}
        </section>
        <section className="agent-evaluation-editor__result-dataset">
          <header>
            <strong>{i18n.t("agentStudio.evaluation.resultDataset")}</strong>
            <small>{i18n.t("agentStudio.evaluation.resultDatasetHelp")}</small>
          </header>
          {functionDefinition?.execution.scope === "project_scoped" ? (
            <FormGroup label={i18n.t("agentStudio.evaluation.resultDatasetSelection")}>
              <HTMLSelect fill value={resultDatasetId} onChange={(event) => setResultDatasetId(event.currentTarget.value)}
                options={[
                  { value: "", label: i18n.t("agentStudio.evaluation.resultDatasetNone") },
                  ...resultDatasets.map((resource) => ({ value: resource.resourceId, label: resource.name }))
                ]} />
            </FormGroup>
          ) : (
            <Callout icon="lock">{i18n.t("agentStudio.evaluation.resultDatasetProjectScopeRequired")}</Callout>
          )}
        </section>
        <section className="agent-evaluation-editor__object-set">
          <header>
            <div>
              <strong>{i18n.t("agentStudio.evaluation.objectSetSource")}</strong>
              <small>{i18n.t("agentStudio.evaluation.objectSetSourceHelp")}</small>
            </div>
            <Button small icon="add" disabled={objectSetSources.length >= 20} onClick={() => setObjectSetSources((current) => [
              ...current,
              newEditableObjectSetSource(functionDefinition)
            ])}>{i18n.t("agentStudio.evaluation.addObjectSetSource")}</Button>
          </header>
          {objectSetSources.map((source, sourceIndex) => <article key={source.id} className="agent-evaluation-editor__case">
            <header>
              <strong>{i18n.t("agentStudio.evaluation.objectSetSourceNumber", { number: i18n.number(sourceIndex + 1) })}</strong>
              <Button minimal small icon="trash" intent="danger"
                aria-label={i18n.t("agentStudio.evaluation.removeObjectSetSource")}
                onClick={() => setObjectSetSources((current) => current.filter((item) => item.id !== source.id))} />
            </header>
            <div className="agent-evaluation-editor__object-set-controls">
              <FormGroup label={i18n.t("agentStudio.evaluation.objectType")}>
                <HTMLSelect fill value={source.objectTypeId} onChange={(event) => updateObjectSetSource(
                  setObjectSetSources, source.id, { objectTypeId: event.currentTarget.value }
                )} options={objectTypeOptions(functionDefinition, ontologyObjectTypes)} />
              </FormGroup>
              <FormGroup label={i18n.t("agentStudio.evaluation.objectSetLimit")}>
                <NumericInput fill min={1} max={50} value={source.limit} onValueChange={(value) => updateObjectSetSource(
                  setObjectSetSources, source.id, { limit: Number.isFinite(value) ? value : 10 }
                )} />
              </FormGroup>
            </div>
            <FormGroup label={i18n.t("agentStudio.evaluation.objectSetFilter")}
              helperText={i18n.t("agentStudio.evaluation.objectSetFilterHelp")}>
              <TextArea fill value={source.filterJson} onChange={(event) => updateObjectSetSource(
                setObjectSetSources, source.id, { filterJson: event.currentTarget.value }
              )} placeholder="{ }" />
            </FormGroup>
            <div className="agent-evaluation-editor__mappings">
              <strong>{i18n.t("agentStudio.evaluation.inputMappings")}</strong>
              {(functionDefinition?.inputs ?? []).map((parameter) => {
                const mapping = source.mappings[parameter.id] ?? emptyObjectSetMapping;
                const sourceType = ontologyObjectTypes.find((candidate) => candidate.id === source.objectTypeId);
                const links = compatibleLinks(
                  ontologyLinks,
                  ontologyObjectTypes,
                  functionDefinition,
                  source.objectTypeId,
                  parameter,
                  mapping.kind
                );
                const linkedType = ontologyObjectTypes.find((candidate) => candidate.id === mapping.linkedObjectTypeId);
                return <div key={parameter.id} className="agent-evaluation-editor__mapping">
                  <label><span>{localizedText(parameter.label, parameter.id)}{parameter.required ? " *" : ""}</span>
                    <code>{parameter.id}</code></label>
                  <HTMLSelect fill value={mapping.kind} onChange={(event) => updateObjectSetSourceMapping(
                    setObjectSetSources, source.id, parameter.id, {
                      ...emptyObjectSetMapping,
                      kind: event.currentTarget.value as EditableObjectSetMapping["kind"]
                    }
                  )} options={mappingKindOptions(
                    parameter,
                    source.objectTypeId,
                    ontologyLinks,
                    ontologyObjectTypes,
                    functionDefinition,
                    i18n
                  )} />
                  {mapping.kind === "property" ? <HTMLSelect fill value={mapping.value}
                    onChange={(event) => updateObjectSetSourceMapping(setObjectSetSources, source.id, parameter.id, {
                      value: event.currentTarget.value
                    })}
                    options={[
                      { value: "", label: i18n.t("agentStudio.evaluation.chooseProperty") },
                      ...(sourceType?.properties ?? []).map((property) => ({
                        value: property.id,
                        label: localizedText(property.label, property.id)
                      }))
                    ]} /> : null}
                  {isLinkedMapping(mapping.kind) ? <HTMLSelect fill value={linkSelectionValue(mapping)}
                    onChange={(event) => updateObjectSetSourceMapping(setObjectSetSources, source.id, parameter.id,
                      linkedSelectionPatch(event.currentTarget.value))}
                    options={[
                      { value: "", label: i18n.t("agentStudio.evaluation.chooseLink") },
                      ...links.map((candidate) => ({
                        value: linkSelectionValue(candidate),
                        label: `${localizedText(candidate.link.label, candidate.link.id)} · ${localizedText(candidate.target.label,
                          candidate.target.id)}`
                      }))
                    ]} /> : null}
                  {(mapping.kind === "linked_property" || mapping.kind === "linked_properties")
                    ? <HTMLSelect fill value={mapping.value}
                      onChange={(event) => updateObjectSetSourceMapping(setObjectSetSources, source.id, parameter.id, {
                        value: event.currentTarget.value
                      })}
                      options={[
                        { value: "", label: i18n.t("agentStudio.evaluation.chooseLinkedProperty") },
                        ...(linkedType?.properties ?? []).map((property) => ({
                          value: property.id,
                          label: localizedText(property.label, property.id)
                        }))
                      ]} />
                    : null}
                  {(mapping.kind === "linked_object_set" || mapping.kind === "linked_properties")
                    ? <NumericInput fill min={1} max={50} value={mapping.limit}
                      aria-label={i18n.t("agentStudio.evaluation.linkedLimit")}
                      onValueChange={(value) => updateObjectSetSourceMapping(setObjectSetSources, source.id, parameter.id, {
                        limit: Number.isFinite(value) ? value : 10
                      })} />
                    : null}
                  {mapping.kind === "static" ? <InputGroup value={mapping.value}
                    placeholder={i18n.t("agentStudio.evaluation.staticJson")}
                    onChange={(event) => updateObjectSetSourceMapping(setObjectSetSources, source.id, parameter.id, {
                      value: event.currentTarget.value
                    })} /> : null}
                </div>;
              })}
            </div>
            <ExpectedMappingsEditor
              source={source}
              sourceType={ontologyObjectTypes.find((candidate) => candidate.id === source.objectTypeId)}
              ontologyLinks={ontologyLinks}
              ontologyObjectTypes={ontologyObjectTypes}
              functionDefinition={functionDefinition}
              setSources={setObjectSetSources}
            />
          </article>)}
        </section>
        <div className="agent-evaluation-editor__cases">
          <header>
            <strong>{i18n.t("agentStudio.evaluation.testCases")}</strong>
            <Button small icon="add" onClick={() => setCases((current) => [...current, newEditableCase(suite.id)])}>
              {i18n.t("agentStudio.evaluation.addCase")}
            </Button>
          </header>
          {cases.map((testCase, index) => (
            <section key={testCase.id} className="agent-evaluation-editor__case">
              <header>
                <strong>{i18n.t("agentStudio.evaluation.caseNumber", { number: i18n.number(index + 1) })}</strong>
                <Button minimal small icon="trash" intent="danger"
                  aria-label={i18n.t("agentStudio.evaluation.removeCase")}
                  onClick={() => setCases((current) => current.filter((item) => item.id !== testCase.id))} />
              </header>
              <FormGroup label={i18n.t("agentStudio.evaluation.caseTitle")}>
                <InputGroup value={testCase.title} onChange={(event) => updateCase(setCases, testCase.id, {
                  title: event.currentTarget.value
                })} />
              </FormGroup>
              <FormGroup label={i18n.t("agentStudio.evaluation.inputJson")}>
                <TextArea fill value={testCase.inputJson} onChange={(event) => updateCase(setCases, testCase.id, {
                  inputJson: event.currentTarget.value
                })} />
              </FormGroup>
              <FormGroup label={i18n.t("agentStudio.evaluation.expectedValuesJson")}
                helperText={i18n.t("agentStudio.evaluation.expectedValuesHelp")}>
                <TextArea fill value={testCase.expectedJson} onChange={(event) => updateCase(setCases, testCase.id, {
                  expectedJson: event.currentTarget.value
                })} placeholder="{ }" />
              </FormGroup>
              <div className="agent-evaluation-editor__expectations">
                <FormGroup label={i18n.t("agentStudio.evaluation.mode")}>
                  <HTMLSelect fill value={testCase.mode} onChange={(event) => updateCase(setCases, testCase.id, {
                    mode: event.currentTarget.value as LogicExecutionMode
                  })} options={["read_only", "proposal", "auto_execute"]} />
                </FormGroup>
                <FormGroup label={i18n.t("agentStudio.evaluation.expectedStatus")}>
                  <HTMLSelect fill value={testCase.expectedStatus} onChange={(event) => updateCase(setCases, testCase.id, {
                    expectedStatus: event.currentTarget.value as LogicRunStatus
                  })} options={["completed", "blocked", "failed"]} />
                </FormGroup>
              </div>
              <FormGroup label={i18n.t("agentStudio.evaluation.requiredOutputKeys")}>
                <InputGroup value={testCase.requiredOutputs} onChange={(event) => updateCase(setCases, testCase.id, {
                  requiredOutputs: event.currentTarget.value
                })} />
              </FormGroup>
            </section>
          ))}
        </div>
        {error ? <Callout intent="danger">{error}</Callout> : null}
      </DialogBody>
      <DialogFooter actions={<>
        <Button onClick={onClose}>{i18n.t("agentStudio.evaluation.cancel")}</Button>
        <Button intent="primary" loading={saving} onClick={submit}>{i18n.t("agentStudio.evaluation.saveSuite")}</Button>
      </>} />
    </Dialog>
  );
}

function ExpectedMappingsEditor({
  source,
  sourceType,
  ontologyLinks,
  ontologyObjectTypes,
  functionDefinition,
  setSources
}: {
  source: EditableObjectSetSource;
  sourceType: OntologyObjectTypeDefinition | undefined;
  ontologyLinks: OntologyLinkDefinition[];
  ontologyObjectTypes: OntologyObjectTypeDefinition[];
  functionDefinition: LogicFunctionDefinition | null;
  setSources: Dispatch<SetStateAction<EditableObjectSetSource[]>>;
}) {
  const i18n = useI18n();
  return <div className="agent-evaluation-editor__mappings">
    <header>
      <div>
        <strong>{i18n.t("agentStudio.evaluation.expectedMappings")}</strong>
        <small>{i18n.t("agentStudio.evaluation.expectedMappingsHelp")}</small>
      </div>
      <Button small icon="add" disabled={source.expectedMappings.length >= 100} onClick={() => updateObjectSetSource(
        setSources,
        source.id,
        {
          expectedMappings: [
            ...source.expectedMappings,
            {
              id: `expected${source.expectedMappings.length + 1}`,
              mapping: { ...emptyObjectSetMapping, kind: "property" }
            }
          ]
        }
      )}>{i18n.t("agentStudio.evaluation.addExpectedMapping")}</Button>
    </header>
    {source.expectedMappings.map((expected, index) => {
      const mapping = expected.mapping;
      const links = compatibleExpectedLinks(
        ontologyLinks,
        ontologyObjectTypes,
        functionDefinition,
        source.objectTypeId
      );
      const linkedType = ontologyObjectTypes.find((candidate) => candidate.id === mapping.linkedObjectTypeId);
      const patchExpected = (patch: Partial<EditableExpectedMapping>) => updateObjectSetExpectedMapping(
        setSources, source.id, index, patch
      );
      const patchMapping = (patch: Partial<EditableObjectSetMapping>) => patchExpected({
        mapping: { ...mapping, ...patch }
      });
      return <div key={`${index}:${expected.id}`} className="agent-evaluation-editor__mapping">
        <label>
          <span>{i18n.t("agentStudio.evaluation.expectedColumn")}</span>
          <InputGroup value={expected.id} onChange={(event) => patchExpected({ id: event.currentTarget.value })}
            placeholder={i18n.t("agentStudio.evaluation.expectedColumnPlaceholder")} />
        </label>
        <HTMLSelect fill value={mapping.kind} onChange={(event) => patchExpected({
          mapping: {
            ...emptyObjectSetMapping,
            kind: event.currentTarget.value as EditableObjectSetMapping["kind"]
          }
        })} options={expectedMappingKindOptions(i18n)} />
        {mapping.kind === "property" ? <HTMLSelect fill value={mapping.value}
          onChange={(event) => patchMapping({ value: event.currentTarget.value })}
          options={[
            { value: "", label: i18n.t("agentStudio.evaluation.chooseProperty") },
            ...(sourceType?.properties ?? []).map((property) => ({
              value: property.id,
              label: localizedText(property.label, property.id)
            }))
          ]} /> : null}
        {isLinkedMapping(mapping.kind) ? <HTMLSelect fill value={linkSelectionValue(mapping)}
          onChange={(event) => patchMapping(linkedSelectionPatch(event.currentTarget.value))}
          options={[
            { value: "", label: i18n.t("agentStudio.evaluation.chooseLink") },
            ...links.map((candidate) => ({
              value: linkSelectionValue(candidate),
              label: `${localizedText(candidate.link.label, candidate.link.id)} → ${localizedText(candidate.target.label,
                candidate.target.id)}`
            }))
          ]} /> : null}
        {(mapping.kind === "linked_property" || mapping.kind === "linked_properties")
          ? <HTMLSelect fill value={mapping.value}
            onChange={(event) => patchMapping({ value: event.currentTarget.value })}
            options={[
              { value: "", label: i18n.t("agentStudio.evaluation.chooseLinkedProperty") },
              ...(linkedType?.properties ?? []).map((property) => ({
                value: property.id,
                label: localizedText(property.label, property.id)
              }))
            ]} />
          : null}
        {(mapping.kind === "linked_object_set" || mapping.kind === "linked_properties")
          ? <NumericInput fill min={1} max={50} value={mapping.limit}
            aria-label={i18n.t("agentStudio.evaluation.linkedLimit")}
            onValueChange={(value) => patchMapping({ limit: Number.isFinite(value) ? value : 10 })} />
          : null}
        {mapping.kind === "static" ? <InputGroup value={mapping.value}
          placeholder={i18n.t("agentStudio.evaluation.staticJson")}
          onChange={(event) => patchMapping({ value: event.currentTarget.value })} /> : null}
        <Button minimal small icon="trash" intent="danger"
          aria-label={i18n.t("agentStudio.evaluation.removeExpectedMapping")}
          onClick={() => updateObjectSetSource(setSources, source.id, {
            expectedMappings: source.expectedMappings.filter((_, candidateIndex) => candidateIndex !== index)
          })} />
      </div>;
    })}
  </div>;
}

function toEditableCase(testCase: LogicEvalCaseDefinition): EditableCase {
  return {
    id: testCase.id,
    title: localizedText(testCase.title, testCase.id),
    inputJson: JSON.stringify(testCase.input, null, 2),
    expectedJson: testCase.expected ? JSON.stringify(testCase.expected, null, 2) : "",
    mode: testCase.mode ?? "read_only",
    expectedStatus: testCase.expectedStatus ?? "completed",
    requiredOutputs: (testCase.requiredOutputKeys ?? []).join(", ")
  };
}

function newEditableCase(suiteId: string): EditableCase {
  const id = `${suiteId}.case-${globalThis.crypto?.randomUUID?.() ?? Date.now()}`;
  return {
    id,
    title: "",
    inputJson: "{\n  \"userInput\": \"\",\n  \"sessionRid\": null\n}",
    expectedJson: "",
    mode: "read_only",
    expectedStatus: "completed",
    requiredOutputs: "markdownResponse, sessionRid"
  };
}

function toCaseDefinition(testCase: EditableCase, index: number, i18n: ReturnType<typeof useI18n>): LogicEvalCaseDefinition {
  const title = testCase.title.trim();
  if (!title) throw new Error(i18n.t("agentStudio.evaluation.caseTitleRequired", { number: i18n.number(index + 1) }));
  let input: unknown;
  try {
    input = JSON.parse(testCase.inputJson);
  } catch {
    throw new Error(i18n.t("agentStudio.evaluation.invalidInputJson", { number: i18n.number(index + 1) }));
  }
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error(i18n.t("agentStudio.evaluation.inputObjectRequired", { number: i18n.number(index + 1) }));
  }
  let expected: unknown;
  if (testCase.expectedJson.trim()) {
    try {
      expected = JSON.parse(testCase.expectedJson);
    } catch {
      throw new Error(i18n.t("agentStudio.evaluation.invalidExpectedJson", { number: i18n.number(index + 1) }));
    }
    if (!expected || typeof expected !== "object" || Array.isArray(expected)) {
      throw new Error(i18n.t("agentStudio.evaluation.expectedObjectRequired", { number: i18n.number(index + 1) }));
    }
  }
  return {
    id: testCase.id,
    title,
    input: input as Record<string, unknown>,
    ...(expected ? { expected: expected as Record<string, unknown> } : {}),
    mode: testCase.mode,
    expectedStatus: testCase.expectedStatus,
    requiredOutputKeys: commaValues(testCase.requiredOutputs)
  };
}

function commaValues(value: string): string[] {
  return [...new Set(value.split(",").map((item) => item.trim()).filter(Boolean))];
}

function localizedText(value: LocalizedText, fallback: string): string {
  return typeof value === "string" ? value : value.default || fallback;
}

function editableMapping(mapping: LogicEvalObjectSetCaseValueMapping): EditableObjectSetMapping {
  if (mapping.kind === "object") return { ...emptyObjectSetMapping, kind: "object" };
  if (mapping.kind === "property") return { ...emptyObjectSetMapping, kind: "property", value: mapping.propertyId };
  if (mapping.kind === "static") {
    return { ...emptyObjectSetMapping, kind: "static", value: JSON.stringify(mapping.value) };
  }
  return {
    ...emptyObjectSetMapping,
    kind: mapping.kind,
    value: mapping.kind === "linked_property" || mapping.kind === "linked_properties" ? mapping.propertyId : "",
    linkTypeId: mapping.linkTypeId,
    direction: mapping.direction,
    linkedObjectTypeId: mapping.linkedObjectTypeId,
    limit: mapping.kind === "linked_object_set" || mapping.kind === "linked_properties" ? mapping.limit : 10
  };
}

function objectTypeOptions(
  definition: LogicFunctionDefinition | null,
  objectTypes: OntologyObjectTypeDefinition[]
): Array<{ value: string; label: string }> {
  const imported = new Set(definition?.ontologyBinding.objectTypeIds ?? []);
  return [
    { value: "", label: "—" },
    ...objectTypes.filter((objectType) => imported.has(objectType.id)).map((objectType) => ({
      value: objectType.id,
      label: localizedText(objectType.label, objectType.id)
    }))
  ];
}

function mappingKindOptions(
  parameter: LogicFunctionDefinition["inputs"][number],
  objectTypeId: string,
  ontologyLinks: OntologyLinkDefinition[],
  ontologyObjectTypes: OntologyObjectTypeDefinition[],
  definition: LogicFunctionDefinition | null,
  i18n: ReturnType<typeof useI18n>
): Array<{ value: EditableObjectSetMapping["kind"]; label: string }> {
  const availableLinks = compatibleLinks(
    ontologyLinks,
    ontologyObjectTypes,
    definition,
    objectTypeId,
    parameter,
    "linked_property"
  );
  const hasLinkedTarget = (targetTypeId?: string) => availableLinks.some((candidate) =>
    !targetTypeId || candidate.target.id === targetTypeId
  );
  return [
    { value: "none", label: i18n.t("agentStudio.evaluation.mappingNone") },
    ...(parameter.type === "object" && parameter.objectTypeId === objectTypeId
      ? [{ value: "object" as const, label: i18n.t("agentStudio.evaluation.mappingObject") }]
      : []),
    { value: "property", label: i18n.t("agentStudio.evaluation.mappingProperty") },
    ...(parameter.type === "object" && hasLinkedTarget(parameter.objectTypeId)
      ? [{ value: "linked_object" as const, label: i18n.t("agentStudio.evaluation.mappingLinkedObject") }]
      : []),
    ...(parameter.type === "object_set" && hasLinkedTarget(parameter.objectTypeId)
      ? [{ value: "linked_object_set" as const, label: i18n.t("agentStudio.evaluation.mappingLinkedObjectSet") }]
      : []),
    ...(!["object", "object_set", "array", "list", "set"].includes(parameter.type) && hasLinkedTarget()
      ? [{ value: "linked_property" as const, label: i18n.t("agentStudio.evaluation.mappingLinkedProperty") }]
      : []),
    ...(["array", "list", "set"].includes(parameter.type) && hasLinkedTarget()
      ? [{ value: "linked_properties" as const, label: i18n.t("agentStudio.evaluation.mappingLinkedProperties") }]
      : []),
    { value: "static", label: i18n.t("agentStudio.evaluation.mappingStatic") }
  ];
}

type CompatibleOntologyLink = {
  link: OntologyLinkDefinition;
  target: OntologyObjectTypeDefinition;
  linkTypeId: string;
  direction: "incoming" | "outgoing";
  linkedObjectTypeId: string;
};

function compatibleLinks(
  links: OntologyLinkDefinition[],
  objectTypes: OntologyObjectTypeDefinition[],
  definition: LogicFunctionDefinition | null,
  sourceObjectTypeId: string,
  parameter: LogicFunctionDefinition["inputs"][number],
  mappingKind: EditableObjectSetMapping["kind"]
): CompatibleOntologyLink[] {
  const importedLinks = new Set(definition?.ontologyBinding.linkTypeIds ?? []);
  const importedTypes = new Set(definition?.ontologyBinding.objectTypeIds ?? []);
  const objectTypeById = new Map(objectTypes.map((objectType) => [objectType.id, objectType]));
  const requiredTarget = mappingKind === "linked_object" || mappingKind === "linked_object_set"
    ? parameter.objectTypeId
    : undefined;
  return links.flatMap((link) => {
    if (!link.implemented || !importedLinks.has(link.id)) return [];
    const direction = link.from === sourceObjectTypeId
      ? "outgoing"
      : link.to === sourceObjectTypeId
        ? "incoming"
        : null;
    if (!direction) return [];
    const linkedObjectTypeId = direction === "outgoing" ? link.to : link.from;
    if (!importedTypes.has(linkedObjectTypeId) || (requiredTarget && linkedObjectTypeId !== requiredTarget)) return [];
    const target = objectTypeById.get(linkedObjectTypeId);
    if (!target) return [];
    return [{ link, target, linkTypeId: link.id, direction, linkedObjectTypeId }];
  });
}

function compatibleExpectedLinks(
  links: OntologyLinkDefinition[],
  objectTypes: OntologyObjectTypeDefinition[],
  definition: LogicFunctionDefinition | null,
  sourceObjectTypeId: string
): CompatibleOntologyLink[] {
  const importedLinks = new Set(definition?.ontologyBinding.linkTypeIds ?? []);
  const importedTypes = new Set(definition?.ontologyBinding.objectTypeIds ?? []);
  const objectTypeById = new Map(objectTypes.map((objectType) => [objectType.id, objectType]));
  return links.flatMap((link) => {
    if (!link.implemented || !importedLinks.has(link.id)) return [];
    const direction = link.from === sourceObjectTypeId
      ? "outgoing"
      : link.to === sourceObjectTypeId
        ? "incoming"
        : null;
    if (!direction) return [];
    const linkedObjectTypeId = direction === "outgoing" ? link.to : link.from;
    const target = objectTypeById.get(linkedObjectTypeId);
    if (!target || !importedTypes.has(linkedObjectTypeId)) return [];
    return [{ link, target, linkTypeId: link.id, direction, linkedObjectTypeId }];
  });
}

function expectedMappingKindOptions(
  i18n: ReturnType<typeof useI18n>
): Array<{ value: EditableObjectSetMapping["kind"]; label: string }> {
  return [
    { value: "property", label: i18n.t("agentStudio.evaluation.mappingProperty") },
    { value: "object", label: i18n.t("agentStudio.evaluation.mappingObject") },
    { value: "linked_property", label: i18n.t("agentStudio.evaluation.mappingLinkedProperty") },
    { value: "linked_properties", label: i18n.t("agentStudio.evaluation.mappingLinkedProperties") },
    { value: "linked_object", label: i18n.t("agentStudio.evaluation.mappingLinkedObject") },
    { value: "linked_object_set", label: i18n.t("agentStudio.evaluation.mappingLinkedObjectSet") },
    { value: "static", label: i18n.t("agentStudio.evaluation.mappingStatic") }
  ];
}
