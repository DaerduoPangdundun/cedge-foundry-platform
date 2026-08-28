import type { WriteProposalRequest } from "#shared/actions";
import type { PlatformObjectRecord } from "#shared/objects";
import { Button, Callout, Dialog, FormGroup, HTMLSelect, InputGroup, Spinner, Tag } from "@blueprintjs/core";
import "../../../styles/vendor/blueprint-deferred-forms.scss";
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../../../i18n/context";
import type { ActionParameter, ActionType } from "../../../shared/types";
import {
  loadObjectExplorerActionTypes,
  submitObjectExplorerProposal
} from "../client/objectExplorerClient";

type ActionLoadState =
  | { status: "idle"; actions: ActionType[] }
  | { status: "loading"; actions: ActionType[] }
  | { status: "ready"; actions: ActionType[] }
  | { status: "error"; actions: ActionType[]; message: string };

export function ObjectRecordActions({
  projectId,
  record
}: {
  projectId: string | null | undefined;
  record: PlatformObjectRecord;
}) {
  const i18n = useI18n();
  const [state, setState] = useState<ActionLoadState>({ status: "idle", actions: [] });
  const [action, setAction] = useState<ActionType | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [proposalId, setProposalId] = useState<string | null>(null);

  useEffect(() => {
    if (!projectId) {
      setState({ status: "idle", actions: [] });
      return;
    }
    const controller = new AbortController();
    setState({ status: "loading", actions: [] });
    void loadObjectExplorerActionTypes(projectId, controller.signal).then((response) => {
      const actions = objectExplorerActionsForRecord(response.actionTypes, record);
      setState({ status: "ready", actions });
    }).catch((loadError: unknown) => {
      if (controller.signal.aborted) return;
      setState({
        status: "error",
        actions: [],
        message: loadError instanceof Error ? loadError.message : String(loadError)
      });
    });
    return () => controller.abort();
  }, [projectId, record.objectTypeId]);

  const visibleParameters = useMemo(
    () => (action?.parameters ?? []).filter((parameter) => parameter.visibility !== "hidden"),
    [action]
  );

  function openAction(selected: ActionType) {
    setAction(selected);
    setError(null);
    setProposalId(null);
    setValues(Object.fromEntries((selected.parameters ?? []).flatMap((parameter) =>
      parameter.defaultValue?.kind === "static"
        ? [[parameter.id, String(parameter.defaultValue.value ?? "")]]
        : []
    )));
  }

  async function submit() {
    if (!action || !projectId) return;
    setSubmitting(true);
    setError(null);
    setProposalId(null);
    try {
      const parameters = objectExplorerActionParameters(visibleParameters, values);
      const request: WriteProposalRequest = {
        question: `${action.title || action.id}: ${record.displayName || record.objectId}`,
        actionTypeId: action.id,
        projectId,
        resourceId: action.resourceId,
        resourceType: action.resourceType,
        target: `${record.objectTypeId}/${record.objectId}`,
        parameters,
        rationale: action.description || `Apply ${action.title || action.id} from Object Explorer`,
        persist: true
      };
      const response = await submitObjectExplorerProposal(projectId, request);
      setProposalId(response.proposal.proposalId);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : String(submitError));
    } finally {
      setSubmitting(false);
    }
  }

  if (!projectId) return null;
  return (
    <section className="object-explorer-record-actions">
      <h3>{i18n.t("detail.actions")}</h3>
      {state.status === "loading" ? <Spinner size={18} /> : null}
      {state.status === "error" ? <Callout intent="danger">{state.message}</Callout> : null}
      {state.status === "ready" && !state.actions.length ? (
        <Callout icon="info-sign">{i18n.t("objectExplorer.actions.empty")}</Callout>
      ) : null}
      <div className="object-explorer-record-actions__list">
        {state.actions.map((candidate) => (
          <Button
            fill
            key={candidate.id}
            rightIcon="chevron-right"
            text={candidate.title || candidate.id}
            onClick={() => openAction(candidate)}
          />
        ))}
      </div>

      <Dialog
        isOpen={Boolean(action)}
        title={action?.title || action?.id}
        onClose={() => !submitting && setAction(null)}
      >
        <div className="bp6-dialog-body">
          <Callout icon="cube">
            {record.displayName || record.objectId} <Tag minimal>{record.objectTypeId}</Tag>
          </Callout>
          {visibleParameters.map((parameter) => (
            <ActionParameterField
              key={parameter.id}
              parameter={parameter}
              value={values[parameter.id] ?? ""}
              onChange={(value) => setValues((current) => ({ ...current, [parameter.id]: value }))}
            />
          ))}
          {error ? <Callout intent="danger">{error}</Callout> : null}
          {proposalId ? (
            <Callout intent="success" icon="endorsed">
              {i18n.t("actionDetail.actionLog.id")}: <code>{proposalId}</code>
            </Callout>
          ) : null}
        </div>
        <div className="bp6-dialog-footer">
          <div className="bp6-dialog-footer-actions">
            <Button disabled={submitting} text={i18n.t("common.cancel")} onClick={() => setAction(null)} />
            <Button
              intent="primary"
              loading={submitting}
              text={i18n.t("detail.submitAction")}
              onClick={() => void submit()}
            />
          </div>
        </div>
      </Dialog>
    </section>
  );
}

function ActionParameterField({
  parameter,
  value,
  onChange
}: {
  parameter: ActionParameter;
  value: string;
  onChange: (value: string) => void;
}) {
  const disabled = parameter.inputMode === "read_only";
  const label = parameter.label || parameter.id;
  if (parameter.enumValues?.length) {
    return (
      <FormGroup label={label} labelInfo={parameter.required ? "(required)" : undefined}>
        <HTMLSelect disabled={disabled} fill value={value} onChange={(event) => onChange(event.currentTarget.value)}>
          <option value="">Select</option>
          {parameter.enumValues.map((option) => <option key={option} value={option}>{option}</option>)}
        </HTMLSelect>
      </FormGroup>
    );
  }
  return (
    <FormGroup label={label} labelInfo={parameter.required ? "(required)" : undefined}>
      <InputGroup
        disabled={disabled}
        placeholder={parameter.defaultValue?.kind === "current_object" ? "Current object" : undefined}
        type={parameter.type === "number" ? "number" : undefined}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
    </FormGroup>
  );
}

export function objectExplorerActionParameters(
  parameters: ActionParameter[],
  values: Record<string, string>
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const parameter of parameters) {
    if (parameter.inputMode === "read_only") continue;
    const raw = values[parameter.id]?.trim() ?? "";
    if (!raw) {
      if (parameter.required && !parameter.defaultValue) {
        throw new Error(`${parameter.label || parameter.id} is required.`);
      }
      continue;
    }
    result[parameter.id] = parameter.type === "number"
      ? Number(raw)
      : parameter.type === "boolean"
        ? raw === "true"
        : parseStructuredValue(parameter, raw);
  }
  return result;
}

export function objectExplorerActionsForRecord(
  actions: ActionType[],
  record: Pick<PlatformObjectRecord, "objectTypeId">
): ActionType[] {
  return actions.filter((candidate) =>
    candidate.ontology.primaryObjectType === record.objectTypeId
    || candidate.objectTypes?.includes(record.objectTypeId)
  );
}

function parseStructuredValue(parameter: ActionParameter, value: string): unknown {
  if (parameter.type !== "object_ref" && parameter.type !== "array") return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}
