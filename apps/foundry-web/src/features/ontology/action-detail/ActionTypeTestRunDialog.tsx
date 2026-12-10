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
  ActionTestRunEvidenceListResponse,
  ActionTestRunExecutionResponse,
  ActionTestRunPlanResponse
} from "#shared/action-test-runs";
import { useEffect, useMemo, useRef, useState } from "react";
import { LocalizedDialog } from "../../../components/LocalizedDialog";
import { useI18n } from "../../../i18n/context";
import { ApiError } from "../../../shared/api";
import type { ActionParameter, ActionType } from "../../../shared/types";
import {
  actionTestRunPlanPath,
  executeActionTestRun,
  listActionTestRunEvidence,
  planActionTestRun
} from "./actionTestRunClient";
import "./ActionTypeTestRunDialog.css";

type InputValues = Record<string, string | boolean>;
type CheckedTestRun = { plan: ActionTestRunPlanResponse; parameters: Record<string, unknown> };

type ActionTypeTestRunDialogProps = {
  actionType: ActionType;
  branchId: string;
  projectId?: string | null;
  isOpen: boolean;
  onClose: () => void;
};

export function ActionTypeTestRunDialog({
  actionType,
  branchId,
  projectId,
  isOpen,
  onClose
}: ActionTypeTestRunDialogProps) {
  const anchor = useRef<HTMLSpanElement>(null);
  const scopedAction = useMemo(() => projectId && !actionType.projectId?.trim() && !actionType.projectBinding?.projectId?.trim()
    ? { ...actionType, projectId }
    : actionType, [actionType, projectId]);
  const parameters = useMemo(() => orderedParameters(actionType), [actionType]);
  const requestPath = actionTestRunPlanPath(scopedAction, branchId);
  const sessionKey = JSON.stringify([isOpen, actionType.id, actionType.version, requestPath, parameters]);
  return (
    <>
      <span ref={anchor} hidden />
      <ActionTypeTestRunSession
        key={sessionKey}
        actionType={scopedAction}
        isOpen={isOpen}
        onClose={onClose}
        parameters={parameters}
        portalContainer={anchor.current?.closest<HTMLElement>(".app-shell") ?? undefined}
        requestPath={requestPath}
      />
    </>
  );
}

function ActionTypeTestRunSession({
  actionType,
  isOpen,
  onClose,
  parameters,
  portalContainer,
  requestPath
}: Omit<ActionTypeTestRunDialogProps, "branchId" | "projectId"> & {
  parameters: ActionParameter[];
  portalContainer?: HTMLElement;
  requestPath: string | null;
}) {
  const i18n = useI18n();
  const [values, setValues] = useState<InputValues>(() => initialValues(parameters));
  const [checkedRun, setCheckedRun] = useState<CheckedTestRun | null>(null);
  const [execution, setExecution] = useState<ActionTestRunExecutionResponse | null>(null);
  const [evidence, setEvidence] = useState<ActionTestRunEvidenceListResponse | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const operation = useRef<AbortController | null>(null);
  const plan = checkedRun?.plan ?? null;

  useEffect(() => () => operation.current?.abort(), []);

  useEffect(() => {
    if (!isOpen || !requestPath) return;
    const controller = new AbortController();
    void listActionTestRunEvidence(requestPath, controller.signal)
      .then((response) => {
        if (!controller.signal.aborted) setEvidence(response);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause));
      });
    return () => controller.abort();
  }, [actionType, isOpen, requestPath]);

  function startOperation() {
    if (operation.current) return null;
    const controller = new AbortController();
    operation.current = controller;
    setLoading(true);
    setError(null);
    return controller;
  }

  function finishOperation(controller: AbortController) {
    if (controller.signal.aborted) return;
    operation.current = null;
    setLoading(false);
  }

  async function refreshAfterDefinitionChange(path: string, signal: AbortSignal) {
    setCheckedRun(null);
    setConfirmed(false);
    setError(i18n.t("actionDetail.testRun.definitionChanged"));
    setEvidence(null);
    const updatedEvidence = await listActionTestRunEvidence(path, signal).catch(() => null);
    if (!signal.aborted) setEvidence(updatedEvidence);
  }

  async function submit(acknowledge = false) {
    if (!requestPath) return;
    const controller = startOperation();
    if (!controller) return;
    try {
      const previous = acknowledge ? checkedRun : null;
      const parametersPayload = previous?.parameters ?? parseParameters(parameters, values);
      setExecution(null);
      setConfirmed(false);
      const result = await planActionTestRun(requestPath, {
        definitionVersion: actionType.version,
        parameters: parametersPayload,
        ...(previous ? {
          ...(previous.plan.supportsDefinitionDigestPin ? { expectedDefinitionDigest: previous.plan.definitionDigest } : {}),
          acknowledgedExternalCallDigest: previous.plan.externalCallDigest
        } : {})
      }, controller.signal);
      if (controller.signal.aborted) return;
      if (previous && previous.plan.definitionDigest !== result.definitionDigest) {
        await refreshAfterDefinitionChange(requestPath, controller.signal);
        return;
      }
      setCheckedRun({ plan: result, parameters: parametersPayload });
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      finishOperation(controller);
    }
  }

  async function execute() {
    if (!requestPath || !checkedRun || checkedRun.plan.status !== "ready") return;
    const controller = startOperation();
    if (!controller) return;
    try {
      const request = {
        definitionVersion: checkedRun.plan.actionTypeVersion,
        parameters: checkedRun.parameters,
        acknowledgedExternalCallDigest: checkedRun.plan.externalCallDigest
      };
      // Older API instances still support the eligibility check, but reject an unknown request field.
      const verified = checkedRun.plan.supportsDefinitionDigestPin
        ? checkedRun.plan
        : await planActionTestRun(requestPath, request, controller.signal);
      if (controller.signal.aborted) return;
      if (verified.definitionDigest !== checkedRun.plan.definitionDigest) {
        await refreshAfterDefinitionChange(requestPath, controller.signal);
        return;
      }
      if (verified.status !== "ready") {
        setCheckedRun({ ...checkedRun, plan: verified });
        setConfirmed(false);
        return;
      }
      const result = await executeActionTestRun(requestPath, {
        ...request,
        ...(verified.supportsDefinitionDigestPin ? { expectedDefinitionDigest: verified.definitionDigest } : {})
      }, controller.signal);
      if (controller.signal.aborted) return;
      setExecution(result);
      const refreshedEvidence = await listActionTestRunEvidence(requestPath, controller.signal);
      if (!controller.signal.aborted) setEvidence(refreshedEvidence);
    } catch (cause) {
      if (controller.signal.aborted) return;
      if (isDefinitionChange(cause)) {
        await refreshAfterDefinitionChange(requestPath, controller.signal);
      } else {
        setCheckedRun(null);
        setConfirmed(false);
        setError(cause instanceof Error ? cause.message : String(cause));
      }
    } finally {
      finishOperation(controller);
    }
  }

  const unsaved = actionType.localDraft === true && !actionType.draftId;
  return (
    <LocalizedDialog
      className="action-test-run-dialog"
      isOpen={isOpen}
      portalClassName="action-test-run-portal"
      portalContainer={portalContainer}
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
        ) : !requestPath ? <Callout intent="warning">{i18n.t("actionDetail.testRun.projectScopeRequired")}</Callout> : null}
        {evidence ? (
          <TestRunEvidenceSummary actionType={actionType} plan={plan} evidence={evidence} />
        ) : null}
        <section className="action-test-run-dialog__parameters" aria-busy={loading}>
          <h4>{i18n.t("actionDetail.testRun.parameters")}</h4>
          {parameters.length ? parameters.map((parameter) => (
            <TestRunParameterInput
              key={parameter.id}
              parameter={parameter}
              value={values[parameter.id]}
              busy={loading || !requestPath}
              onChange={(value) => {
                if (operation.current) return;
                setValues((current) => ({ ...current, [parameter.id]: value }));
                setCheckedRun(null);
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
            disabled={loading}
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
            disabled={!requestPath || (plan?.status === "confirmation_required" && !confirmed)}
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

function isDefinitionChange(cause: unknown): boolean {
  return cause instanceof ApiError && cause.status === 409
    && Boolean(cause.body && typeof cause.body === "object" && "code" in cause.body
      && cause.body.code === "action_test_run_definition_changed");
}

function TestRunEvidenceSummary({
  actionType,
  plan,
  evidence
}: {
  actionType: ActionType;
  plan: ActionTestRunPlanResponse | null;
  evidence: ActionTestRunEvidenceListResponse;
}) {
  const i18n = useI18n();
  const definitionDigest = plan?.definitionDigest ?? evidence.definitionDigest;
  const latest = definitionDigest ? evidence.records.find((record) =>
    record.status === "completed"
    && record.actionTypeVersion === actionType.version
    && record.definitionDigest === definitionDigest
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
  busy,
  onChange
}: {
  parameter: ActionParameter;
  value: string | boolean | undefined;
  busy: boolean;
  onChange: (value: string | boolean) => void;
}) {
  if (parameter.visibility === "hidden") return null;
  const disabled = busy || parameter.inputMode === "read_only";
  const label = `${parameter.label ?? parameter.id}${parameter.required ? " *" : ""}`;
  if (parameter.type === "boolean") {
    return <Checkbox checked={value === true} disabled={disabled} label={label} onChange={(event) => onChange(event.currentTarget.checked)} />;
  }
  const choices = testRunParameterChoices(parameter);
  if (choices) {
    return (
      <FormGroup label={label} labelFor={`test-run-${parameter.id}`} helperText={parameter.description}>
        <HTMLSelect fill id={`test-run-${parameter.id}`} disabled={disabled} value={String(value ?? "")} onChange={(event) => onChange(event.currentTarget.value)}>
          <option value="" />
          {choices.map((entry) => <option key={entry} value={entry}>{entry}</option>)}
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
          disabled={disabled}
          placeholder="JSON"
          rows={2}
          value={String(value ?? "")}
          onChange={(event) => onChange(event.currentTarget.value)}
        />
      ) : (
        <InputGroup
          id={`test-run-${parameter.id}`}
          disabled={disabled}
          type={parameter.type === "number" ? "number" : "text"}
          value={String(value ?? "")}
          onChange={(event) => onChange(event.currentTarget.value)}
        />
      )}
    </FormGroup>
  );
}

function testRunParameterChoices(parameter: ActionParameter): string[] | undefined {
  const enumValues = parameter.enumValues?.length ? parameter.enumValues : undefined;
  if (parameter.type === "enum") return enumValues;
  if (parameter.type !== "object_type") return undefined;
  const allowedTypes = parameter.allowedObjectTypeIds?.length ? parameter.allowedObjectTypeIds : undefined;
  if (!enumValues || !allowedTypes) return enumValues ?? allowedTypes;
  return enumValues.filter((value) => allowedTypes.includes(value));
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
    if (parameter.visibility === "hidden" || parameter.inputMode === "read_only") return [];
    const value = values[parameter.id];
    if (typeof value === "boolean") return [[parameter.id, value]];
    const text = String(value ?? "").trim();
    if (!text) return [];
    if (parameter.type === "number") {
      const number = Number(text);
      if (!Number.isFinite(number)) throw new Error(`${parameter.label ?? parameter.id} must be a number.`);
      return [[parameter.id, number]];
    }
    if (parameter.type === "object_type" && testRunParameterChoices(parameter)) return [[parameter.id, text]];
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
