import {
  Button,
  Callout,
  Checkbox,
  Classes,
  FormGroup,
  HTMLSelect,
  HTMLTable,
  InputGroup,
  Tag,
  TextArea
} from "@blueprintjs/core";
import type {
  ActionTestRunEvidenceRecord,
  ActionTestRunExecutionResponse,
  ActionTestRunPlanResponse
} from "#shared/action-test-runs";
import { useEffect, useMemo, useState } from "react";
import { LocalizedDialog } from "../../../components/LocalizedDialog";
import { useI18n } from "../../../i18n/context";
import type { ActionParameter, ActionType } from "../../../shared/types";
import {
  executeActionTestRun,
  listActionTestRunEvidence,
  planActionTestRun
} from "./actionTestRunClient";
import "./ActionTypeTestRunDialog.css";

type InputValues = Record<string, string | boolean>;

export function ActionTypeTestRunDialog({
  actionType,
  isOpen,
  onClose
}: {
  actionType: ActionType;
  isOpen: boolean;
  onClose: () => void;
}) {
  const i18n = useI18n();
  const parameters = useMemo(() => orderedParameters(actionType), [actionType]);
  const [values, setValues] = useState<InputValues>(() => initialValues(parameters));
  const [plan, setPlan] = useState<ActionTestRunPlanResponse | null>(null);
  const [execution, setExecution] = useState<ActionTestRunExecutionResponse | null>(null);
  const [evidence, setEvidence] = useState<ActionTestRunEvidenceRecord[]>([]);
  const [confirmed, setConfirmed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setValues(initialValues(parameters));
    setPlan(null);
    setExecution(null);
    setConfirmed(false);
    setError(null);
  }, [actionType.id, actionType.version, isOpen, parameters]);

  useEffect(() => {
    if (!isOpen) return;
    const controller = new AbortController();
    void listActionTestRunEvidence(actionType, controller.signal)
      .then(setEvidence)
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause));
      });
    return () => controller.abort();
  }, [actionType, isOpen]);

  async function submit(acknowledge = false) {
    setLoading(true);
    setError(null);
    try {
      const parametersPayload = parseParameters(parameters, values);
      setExecution(null);
      const result = await planActionTestRun(actionType, {
        definitionVersion: actionType.version,
        parameters: parametersPayload,
        ...(acknowledge && plan ? { acknowledgedExternalCallDigest: plan.externalCallDigest } : {})
      });
      setPlan(result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoading(false);
    }
  }

  async function execute() {
    if (!plan || plan.status !== "ready") return;
    setLoading(true);
    setError(null);
    try {
      const parametersPayload = parseParameters(parameters, values);
      const result = await executeActionTestRun(actionType, {
        definitionVersion: actionType.version,
        parameters: parametersPayload,
        acknowledgedExternalCallDigest: plan.externalCallDigest
      });
      setExecution(result);
      setEvidence(await listActionTestRunEvidence(actionType));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoading(false);
    }
  }

  const unsaved = actionType.localDraft === true && !actionType.draftId;
  return (
    <LocalizedDialog
      className="action-test-run-dialog"
      isOpen={isOpen}
      title={i18n.t("actionDetail.testRun.title")}
      onClose={() => !loading && onClose()}
    >
      <div className={`${Classes.DIALOG_BODY} action-test-run-dialog__body`}>
        <Callout icon="lab-test" intent="primary" title={i18n.t("actionDetail.testRun.scopeTitle")}>
          {i18n.t("actionDetail.testRun.scopeDescription")}
        </Callout>
        {unsaved ? (
          <Callout intent="warning" title={i18n.t("actionDetail.testRun.unsavedTitle")}>
            {i18n.t("actionDetail.testRun.unsavedDescription")}
          </Callout>
        ) : null}
        <TestRunEvidenceSummary actionType={actionType} plan={plan} records={evidence} />
        <section className="action-test-run-dialog__parameters">
          <h4>{i18n.t("actionDetail.testRun.parameters")}</h4>
          {parameters.length ? parameters.map((parameter) => (
            <TestRunParameterInput
              key={parameter.id}
              parameter={parameter}
              value={values[parameter.id]}
              onChange={(value) => {
                setValues((current) => ({ ...current, [parameter.id]: value }));
                setPlan(null);
                setExecution(null);
                setConfirmed(false);
              }}
            />
          )) : <p>{i18n.t("actionDetail.testRun.noParameters")}</p>}
        </section>
        {error ? <Callout intent="danger">{error}</Callout> : null}
        {plan ? <TestRunPlan plan={plan} /> : null}
        {execution ? <TestRunExecution execution={execution} /> : null}
        {plan?.status === "confirmation_required" ? (
          <Checkbox
            checked={confirmed}
            label={i18n.t("actionDetail.testRun.confirmExternalCalls", { count: i18n.number(plan.externalCalls.length) })}
            onChange={(event) => setConfirmed(event.currentTarget.checked)}
          />
        ) : null}
      </div>
      <div className={Classes.DIALOG_FOOTER}>
        <div className={Classes.DIALOG_FOOTER_ACTIONS}>
          <Button disabled={loading} text={i18n.t("common.close")} onClick={onClose} />
          <Button
            intent="primary"
            icon="lab-test"
            loading={loading}
            disabled={unsaved || (plan?.status === "confirmation_required" && !confirmed)}
            text={plan?.status === "ready"
              ? i18n.t("actionDetail.testRun.execute")
              : plan?.status === "confirmation_required"
                ? i18n.t("actionDetail.testRun.confirmAndRecheck")
                : i18n.t("actionDetail.testRun.check")}
            onClick={() => plan?.status === "ready"
              ? void execute()
              : void submit(plan?.status === "confirmation_required")}
          />
        </div>
      </div>
    </LocalizedDialog>
  );
}

function TestRunEvidenceSummary({
  actionType,
  plan,
  records
}: {
  actionType: ActionType;
  plan: ActionTestRunPlanResponse | null;
  records: ActionTestRunEvidenceRecord[];
}) {
  const i18n = useI18n();
  const latest = plan ? records.find((record) =>
    record.status === "completed"
    && record.actionTypeVersion === actionType.version
    && record.definitionDigest === plan.definitionDigest
    && record.resultComputed
    && !record.ontologyEditsApplied
    && !record.postEffectsExecuted
  ) : undefined;
  return (
    <Callout
      icon="history"
      intent={latest ? "success" : "warning"}
      title={latest
        ? i18n.t("actionDetail.testRun.evidenceCurrentTitle")
        : i18n.t("actionDetail.testRun.evidenceMissingTitle")}
    >
      {latest
        ? i18n.t("actionDetail.testRun.evidenceCurrentDescription", {
            value: new Date(latest.completedAt).toLocaleString(i18n.locale)
          })
        : i18n.t("actionDetail.testRun.evidenceMissingDescription")}
    </Callout>
  );
}

function TestRunExecution({ execution }: { execution: ActionTestRunExecutionResponse }) {
  const i18n = useI18n();
  const intent = execution.status === "completed" ? "success" : "danger";
  return (
    <section className="action-test-run-dialog__execution">
      <Callout intent={intent} title={i18n.t(`actionDetail.testRun.execution.${execution.status}`)}>
        {execution.status === "completed"
          ? i18n.t("actionDetail.testRun.executionCompletedDescription")
          : execution.blockers.join(" ")}
      </Callout>
      {execution.result ? (
        <>
          <div className="action-test-run-dialog__facts">
            <Tag minimal intent="success">
              {i18n.t("actionDetail.testRun.resultEdits", {
                count: i18n.number(execution.result.resultKind === "function_ontology_edit_plan"
                  ? execution.result.ontologyEditPlan.edits.length
                  : execution.result.proposedChanges.changeCount)
              })}
            </Tag>
            <Tag minimal>{execution.result.executorName}</Tag>
            {execution.result.resultKind === "function_ontology_edit_plan" ? (
              <>
                <Tag minimal>{execution.result.resolvedFunctionVersion}</Tag>
                <Tag minimal>{execution.result.functionRunId}</Tag>
              </>
            ) : <Tag minimal>{execution.result.proposedChanges.kind}</Tag>}
          </div>
          {execution.result.writebackCalls.length ? (
            <div className="action-test-run-dialog__writebacks">
              <h4>{i18n.t("actionDetail.testRun.writebackResults")}</h4>
              {execution.result.writebackCalls.map((call) => (
                <Callout
                  key={call.effectId}
                  icon="exchange"
                  intent="success"
                  title={i18n.t("actionDetail.testRun.writebackResultTitle", { value: call.webhookId })}
                >
                  <div className="action-test-run-dialog__facts">
                    <Tag minimal>{call.statusCode ?? "—"}</Tag>
                    <Tag minimal>{call.operationId}</Tag>
                    <Tag minimal>{call.responseDigest.slice(0, 20)}</Tag>
                  </div>
                  {call.responseBody !== undefined ? <pre>{JSON.stringify(call.responseBody, null, 2)}</pre> : null}
                </Callout>
              ))}
            </div>
          ) : null}
          <pre>{JSON.stringify(
            execution.result.resultKind === "function_ontology_edit_plan"
              ? execution.result.ontologyEditPlan
              : execution.result.proposedChanges.payload,
            null,
            2
          )}</pre>
        </>
      ) : null}
      {execution.warnings.length ? <ul>{execution.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul> : null}
    </section>
  );
}

function TestRunPlan({ plan }: { plan: ActionTestRunPlanResponse }) {
  const i18n = useI18n();
  const intent = plan.status === "ready" ? "success" : plan.status === "blocked" ? "danger" : "warning";
  return (
    <section className="action-test-run-dialog__plan">
      <Callout intent={intent} title={i18n.t(`actionDetail.testRun.status.${plan.status}`)}>
        {plan.status === "ready"
          ? i18n.t("actionDetail.testRun.readyNotExecuted")
          : plan.status === "confirmation_required"
            ? i18n.t("actionDetail.testRun.confirmationRequired")
            : i18n.t("actionDetail.testRun.blocked")}
      </Callout>
      {plan.blockers.length ? (
        <ul>{plan.blockers.map((blocker) => <li key={blocker}>{blocker}</li>)}</ul>
      ) : null}
      <div className="action-test-run-dialog__facts">
        <Tag minimal intent="success">{i18n.t("actionDetail.testRun.noOntologyWrites")}</Tag>
        <Tag minimal>{i18n.t("actionDetail.testRun.currentUser", { value: plan.currentPrincipalId ?? "—" })}</Tag>
        <Tag minimal>{i18n.t("actionDetail.testRun.digest", { value: plan.externalCallDigest.slice(0, 20) })}</Tag>
      </div>
      <h4>{i18n.t("actionDetail.testRun.externalCalls")}</h4>
      {plan.externalCalls.length ? (
        <HTMLTable compact striped>
          <thead><tr><th>{i18n.t("actionDetail.testRun.callType")}</th><th>{i18n.t("actionDetail.testRun.callSource")}</th><th>{i18n.t("detail.description")}</th></tr></thead>
          <tbody>{plan.externalCalls.map((call) => (
            <tr key={call.id}><td>{call.kind}</td><td><code>{call.sourceId}</code></td><td>{call.purpose}</td></tr>
          ))}</tbody>
        </HTMLTable>
      ) : <p>{i18n.t("actionDetail.testRun.noExternalCalls")}</p>}
      <h4>{i18n.t("actionDetail.testRun.skippedEffects")}</h4>
      {plan.skippedPostEffects.length ? (
        <ul>{plan.skippedPostEffects.map((effect) => (
          <li key={effect.effectId}><code>{effect.effectId}</code> · {effect.kind} — {effect.reason}</li>
        ))}</ul>
      ) : <p>{i18n.t("actionDetail.testRun.noSkippedEffects")}</p>}
    </section>
  );
}

function TestRunParameterInput({
  parameter,
  value,
  onChange
}: {
  parameter: ActionParameter;
  value: string | boolean | undefined;
  onChange: (value: string | boolean) => void;
}) {
  if (parameter.visibility === "hidden") return null;
  const label = `${parameter.label ?? parameter.id}${parameter.required ? " *" : ""}`;
  if (parameter.type === "boolean") {
    return <Checkbox checked={value === true} label={label} onChange={(event) => onChange(event.currentTarget.checked)} />;
  }
  if (parameter.type === "enum" && parameter.enumValues?.length) {
    return (
      <FormGroup label={label} labelFor={`test-run-${parameter.id}`} helperText={parameter.description}>
        <HTMLSelect fill id={`test-run-${parameter.id}`} value={String(value ?? "")} onChange={(event) => onChange(event.currentTarget.value)}>
          <option value="" />
          {parameter.enumValues.map((entry) => <option key={entry} value={entry}>{entry}</option>)}
        </HTMLSelect>
      </FormGroup>
    );
  }
  const complex = ["array", "struct", "object_ref", "interface_ref", "object_type", "attachment", "media_reference", "file"].includes(parameter.type ?? "string");
  return (
    <FormGroup label={label} labelFor={`test-run-${parameter.id}`} helperText={parameter.description}>
      {complex ? (
        <TextArea
          fill
          id={`test-run-${parameter.id}`}
          placeholder="JSON"
          rows={2}
          value={String(value ?? "")}
          onChange={(event) => onChange(event.currentTarget.value)}
        />
      ) : (
        <InputGroup
          id={`test-run-${parameter.id}`}
          type={parameter.type === "number" ? "number" : "text"}
          value={String(value ?? "")}
          onChange={(event) => onChange(event.currentTarget.value)}
        />
      )}
    </FormGroup>
  );
}

function orderedParameters(actionType: ActionType): ActionParameter[] {
  const parameters = actionType.parameters ?? [];
  const order = actionType.form?.contentOrder ?? actionType.formContentOrder ?? [];
  const index = new Map(order.map((id, position) => [id, position]));
  return [...parameters].sort((left, right) =>
    (index.get(left.id) ?? Number.MAX_SAFE_INTEGER) - (index.get(right.id) ?? Number.MAX_SAFE_INTEGER)
    || left.id.localeCompare(right.id)
  );
}

function initialValues(parameters: ActionParameter[]): InputValues {
  return Object.fromEntries(parameters.map((parameter) => {
    const initial = parameter.defaultValue?.kind === "static" ? parameter.defaultValue.value : undefined;
    if (parameter.type === "boolean") return [parameter.id, initial === true];
    if (initial === undefined || initial === null) return [parameter.id, ""];
    if (typeof initial === "object") return [parameter.id, JSON.stringify(initial)];
    return [parameter.id, String(initial)];
  }));
}

function parseParameters(parameters: ActionParameter[], values: InputValues): Record<string, unknown> {
  return Object.fromEntries(parameters.flatMap((parameter): Array<[string, unknown]> => {
    const value = values[parameter.id];
    if (typeof value === "boolean") return [[parameter.id, value]];
    const text = String(value ?? "").trim();
    if (!text) return [];
    if (parameter.type === "number") {
      const number = Number(text);
      if (!Number.isFinite(number)) throw new Error(`${parameter.label ?? parameter.id} must be a number.`);
      return [[parameter.id, number]];
    }
    if (["array", "struct", "object_ref", "interface_ref", "object_type", "attachment", "media_reference", "file"].includes(parameter.type ?? "string")) {
      try {
        return [[parameter.id, JSON.parse(text) as unknown]];
      } catch {
        throw new Error(`${parameter.label ?? parameter.id} must contain valid JSON.`);
      }
    }
    return [[parameter.id, text]];
  }));
}
