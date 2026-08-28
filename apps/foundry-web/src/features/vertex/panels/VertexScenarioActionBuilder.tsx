import type { ActionTypeDefinition, ActionTypeValidationResponse } from "#shared/actions";
import type { SimulationScenario } from "#shared/simulation";
import type { VertexGraphLayer, VertexGraphScenarioActionStep, VertexGraphScenarioParameter } from "#shared/vertex";
import { Button, Callout, FormGroup, HTMLSelect, Tag } from "@blueprintjs/core";
import { VertexScenarioParameterInput } from "./VertexScenarioParameterInput";
import { useI18n } from "../../../i18n/context";

export function VertexScenarioActionBuilder({
  scenario,
  steps,
  layers,
  actionTypes,
  validations,
  projectId,
  resourceId,
  canWrite,
  onAdd,
  onRemove,
  onSetTarget,
  onSetParameter
}: {
  scenario: SimulationScenario | undefined;
  steps: VertexGraphScenarioActionStep[];
  layers: VertexGraphLayer[];
  actionTypes: ActionTypeDefinition[];
  validations: ActionTypeValidationResponse[];
  projectId: string;
  resourceId: string;
  canWrite: boolean;
  onAdd: (actionTypeId: string) => void;
  onRemove: (stepId: string) => void;
  onSetTarget: (stepId: string, layerId: string) => void;
  onSetParameter: (stepId: string, name: string, value: VertexGraphScenarioParameter) => void;
}) {
  const i18n = useI18n();
  const allowed = new Set(scenario?.allowedActionTypeIds ?? []);
  const available = actionTypes.filter((action) => !allowed.size || allowed.has(action.id));
  const readyValidations = validations.filter((validation) => validation.ok).length;
  return (
    <div className="vertex-action-builder">
      <header><strong>{i18n.t("vertex.actionChain")}</strong><Tag minimal>{steps.length}</Tag></header>
      <p className="vertex-muted">{i18n.t("vertex.actionChainDescription")}</p>
      {available.length ? (
        <form
          className="vertex-action-builder__add"
          onSubmit={(event) => {
            event.preventDefault();
            const actionTypeId = new FormData(event.currentTarget).get("actionTypeId");
            if (typeof actionTypeId === "string" && actionTypeId) onAdd(actionTypeId);
          }}
        >
          <HTMLSelect fill disabled={!canWrite} defaultValue={available[0]?.id ?? ""} name="actionTypeId">
            {available.map((action) => <option key={action.id} value={action.id}>{action.title}</option>)}
          </HTMLSelect>
          <Button icon="add" disabled={!canWrite || !layers.length} type="submit">{i18n.t("vertex.addAction")}</Button>
        </form>
      ) : <Callout intent="warning">{i18n.t("vertex.noAvailableAction")}</Callout>}
      {steps.map((step, index) => {
        const action = actionTypes.find((candidate) => candidate.id === step.actionTypeId);
        return (
          <article className="vertex-action-step" key={step.id}>
            <header>
              <Tag intent="primary" minimal>{index + 1}</Tag>
              <div><strong>{step.label}</strong><small>{step.actionTypeId}</small></div>
              <Button small minimal icon="trash" aria-label={i18n.t("vertex.removeAction", { name: step.label })} disabled={!canWrite} onClick={() => onRemove(step.id)} />
            </header>
            {step.dependsOnStepIds.length ? <p className="vertex-action-step__dependency">{i18n.t("vertex.chainedAfter", { step: index })}</p> : null}
            <FormGroup label={i18n.t("vertex.governedTargetLayer")}>
              <HTMLSelect fill disabled={!canWrite} value={step.targetLayerId} onChange={(event) => onSetTarget(step.id, event.currentTarget.value)}>
                {layers.map((layer) => <option key={layer.id} value={layer.id}>{layer.name}</option>)}
              </HTMLSelect>
            </FormGroup>
            {action?.parameters.filter((parameter) => parameter.visibility !== "hidden").map((parameter) => {
              const value = step.parameters[parameter.id];
              const disabled = !canWrite || parameter.inputMode === "read_only";
              return (
                <FormGroup key={parameter.id} label={parameter.label} labelInfo={parameter.required ? i18n.t("vertex.required") : undefined} helperText={parameter.description}>
                  <VertexScenarioParameterInput
                    action={action}
                    parameter={parameter}
                    parameters={step.parameters}
                    value={value}
                    projectId={projectId}
                    resourceId={resourceId}
                    disabled={disabled}
                    onChange={(next) => onSetParameter(step.id, parameter.id, next)}
                  />
                </FormGroup>
              );
            })}
          </article>
        );
      })}
      {validations.length ? (
        <Callout intent={readyValidations === validations.length ? "success" : "warning"} icon="shield">
          {i18n.t("vertex.actionPreflight", { ready: readyValidations, total: validations.length })}
        </Callout>
      ) : null}
    </div>
  );
}
