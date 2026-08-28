import { Button, Checkbox, HTMLSelect, InputGroup, NumericInput } from "@blueprintjs/core";
import type {
  LogicEvalBuiltInEvaluatorBinding,
  LogicEvalEvaluatorObjective,
  LogicFunctionDefinition
} from "#shared/logic";
import { useI18n } from "../../../i18n/context";
import {
  builtInEvaluatorLabelKey,
  builtInEvaluatorAllowedActualTypes,
  builtInEvaluatorActualParameterSupported,
  builtInEvaluatorDefaultStaticExpected,
  builtInExpectedMappingValue
} from "./AgentEvaluationSuiteEditorModel";

export function AgentEvaluationBuiltInEvaluatorEditor({
  binding,
  metricTypes,
  functionDefinition,
  objectives,
  onChange,
  onObjectiveChange,
  onRemove
}: {
  binding: LogicEvalBuiltInEvaluatorBinding;
  metricTypes: Record<string, "boolean" | "number">;
  functionDefinition: LogicFunctionDefinition | null;
  objectives: Record<string, LogicEvalEvaluatorObjective>;
  onChange: (binding: LogicEvalBuiltInEvaluatorBinding) => void;
  onObjectiveChange: (metricId: string, objective: LogicEvalEvaluatorObjective) => void;
  onRemove: () => void;
}) {
  const i18n = useI18n();
  const supportsStringOptions = binding.evaluatorId === "exact_string_match"
    || binding.evaluatorId === "exact_string_array_match";
  const supportsOrderOption = binding.evaluatorId === "exact_boolean_array_match"
    || binding.evaluatorId === "exact_string_array_match"
    || binding.evaluatorId === "exact_numeric_array_match";
  const mappedMetrics = Object.keys(binding.outputMappings);
  return (
    <article className="agent-evaluation-editor__evaluator">
      <div>
        <strong>{i18n.t(builtInEvaluatorLabelKey(binding.evaluatorId))}</strong>
        <code>{mappedMetrics.join(", ")}</code>
        <label className="agent-evaluation-editor__objective">
          <span>{i18n.t("agentStudio.evaluation.actualValue")}</span>
          <HTMLSelect value={binding.actual.kind} onChange={(event) => {
            const kind = event.currentTarget.value as LogicEvalBuiltInEvaluatorBinding["actual"]["kind"];
            const parameters = kind === "tested_output" ? functionDefinition?.outputs : functionDefinition?.inputs;
            const allowedTypes = builtInEvaluatorAllowedActualTypes(binding.evaluatorId);
            const path = (allowedTypes
              ? parameters?.find((parameter) => builtInEvaluatorActualParameterSupported(binding.evaluatorId, parameter))
              : parameters?.[0])?.id ?? binding.actual.path;
            const actualType = parameters?.find((parameter) => parameter.id === path)?.type;
            onChange({
              ...binding,
              actual: { kind, path },
              expected: binding.evaluatorId === "temporal_range" && binding.expected.kind === "static"
                ? { kind: "static", value: builtInEvaluatorDefaultStaticExpected(binding.evaluatorId, actualType) }
                : binding.expected
            });
          }} options={[
            { value: "tested_output", label: i18n.t("agentStudio.evaluation.testedOutput") },
            { value: "tested_input", label: i18n.t("agentStudio.evaluation.testedInput") }
          ]} />
          <InputGroup value={binding.actual.path} onChange={(event) => {
            const path = event.currentTarget.value;
            const parameters = binding.actual.kind === "tested_output"
              ? functionDefinition?.outputs
              : functionDefinition?.inputs;
            const actualType = parameters?.find((parameter) => parameter.id === path.split(".")[0])?.type;
            onChange({
              ...binding,
              actual: { ...binding.actual, path },
              expected: binding.evaluatorId === "temporal_range" && binding.expected.kind === "static" && actualType
                ? { kind: "static", value: builtInEvaluatorDefaultStaticExpected(binding.evaluatorId, actualType) }
                : binding.expected
            });
          }} placeholder={i18n.t("agentStudio.evaluation.builtInEvaluatorPath")} />
        </label>
        <label className="agent-evaluation-editor__objective">
          <span>{i18n.t("agentStudio.evaluation.expectedValue")}</span>
          <HTMLSelect value={binding.expected.kind} onChange={(event) => {
            const kind = event.currentTarget.value as LogicEvalBuiltInEvaluatorBinding["expected"]["kind"];
            const parameters = binding.actual.kind === "tested_output"
              ? functionDefinition?.outputs
              : functionDefinition?.inputs;
            const actualType = parameters?.find((parameter) => parameter.id === binding.actual.path.split(".")[0])?.type;
            onChange({
              ...binding,
              expected: kind === "static"
                ? {
                    kind,
                    value: builtInEvaluatorDefaultStaticExpected(binding.evaluatorId, actualType)
                  }
                : {
                    kind,
                    path: binding.evaluatorId === "object_set_contains"
                      ? "targetObjectSet"
                      : binding.evaluatorId === "object_set_size_range"
                        ? "sizeRange"
                        : binding.actual.path
                  }
            });
          }} options={[
            { value: "expected", label: i18n.t("agentStudio.evaluation.expectedColumn") },
            { value: "static", label: i18n.t("agentStudio.evaluation.staticJson") }
          ]} />
          <InputGroup value={builtInExpectedMappingValue(binding.expected)} onChange={(event) => onChange({
            ...binding,
            expected: binding.expected.kind === "static"
              ? { kind: "static", value: event.currentTarget.value }
              : { kind: "expected", path: event.currentTarget.value }
          })} placeholder={binding.evaluatorId === "object_set_size_range"
            ? '{"min":1,"max":10}'
            : binding.evaluatorId === "integer_range" || binding.evaluatorId === "floating_point_range"
              ? '{"min":0,"max":100}'
            : binding.evaluatorId === "string_length"
              ? '{"min":0,"max":500}'
            : binding.evaluatorId === "temporal_range"
              ? '{"min":"2026-01-01","max":"2026-12-31"}'
            : i18n.t("agentStudio.evaluation.builtInEvaluatorExpectedPath")} />
        </label>
        {supportsStringOptions || supportsOrderOption ? <div className="agent-evaluation-editor__objective">
          <span>{i18n.t("agentStudio.evaluation.matchOptions")}</span>
          {supportsStringOptions ? <Checkbox checked={binding.options?.ignoreCase ?? false}
            label={i18n.t("agentStudio.evaluation.ignoreCase")}
            onChange={(event) => onChange({
              ...binding,
              options: { ...binding.options, ignoreCase: event.currentTarget.checked }
            })} /> : null}
          {supportsStringOptions ? <Checkbox checked={binding.options?.trimWhitespace ?? false}
            label={i18n.t("agentStudio.evaluation.trimWhitespace")}
            onChange={(event) => onChange({
              ...binding,
              options: { ...binding.options, trimWhitespace: event.currentTarget.checked }
            })} /> : null}
          {supportsOrderOption ? <Checkbox checked={binding.options?.orderIndependent ?? false}
            label={i18n.t("agentStudio.evaluation.orderIndependent")}
            onChange={(event) => onChange({
              ...binding,
              options: { ...binding.options, orderIndependent: event.currentTarget.checked }
            })} /> : null}
        </div> : null}
      </div>
      {mappedMetrics.map((metricId) => {
        const objective = objectives[metricId];
        return <label className="agent-evaluation-editor__objective" key={metricId}>
          <span>{i18n.t("agentStudio.evaluation.objective")}: {metricId}</span>
          {metricTypes[metricId] === "number" ? <>
            <HTMLSelect value={objective?.kind === "number" ? objective.operator : "less_than_or_equal"}
              onChange={(event) => onObjectiveChange(metricId, {
                kind: "number",
                operator: event.currentTarget.value as Extract<LogicEvalEvaluatorObjective, { kind: "number" }>["operator"],
                target: objective?.kind === "number" ? objective.target : 0
              })}
              options={["equal", "greater_than", "greater_than_or_equal", "less_than", "less_than_or_equal"]} />
            <NumericInput value={objective?.kind === "number" ? objective.target : 0}
              onValueChange={(target) => onObjectiveChange(metricId, {
                kind: "number",
                operator: objective?.kind === "number" ? objective.operator : "less_than_or_equal",
                target
              })} />
          </> : <HTMLSelect value={String(objective?.kind === "boolean" ? objective.expected : true)}
            onChange={(event) => onObjectiveChange(metricId, {
              kind: "boolean",
              expected: event.currentTarget.value === "true"
            })} options={[
              { value: "true", label: i18n.t("agentStudio.evaluation.booleanTrue") },
              { value: "false", label: i18n.t("agentStudio.evaluation.booleanFalse") }
            ]} />}
        </label>;
      })}
      <Button minimal small icon="cross" aria-label={i18n.t("agentStudio.evaluation.removeEvaluator")}
        onClick={onRemove} />
    </article>
  );
}
