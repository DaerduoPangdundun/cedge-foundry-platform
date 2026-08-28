import { Button, HTMLSelect, HTMLTable, Icon, InputGroup, Tag, TextArea } from "@blueprintjs/core";
import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import type { WriteProposalRequest, WriteProposalResponse } from "#shared/actions";
import { EmptyState } from "../../../components/common";
import type { I18nApi } from "../../../i18n";
import type { ActionParameter, ActionType, Selection } from "../../../shared/types";
import { boolText, statusIntent } from "../../../shared/utils";
import type { ObjectActionRow } from "../../../shared/ontology-model";
import { apiPost } from "../../../shared/api";
import { withProjectResourceQuery } from "../../../shared/project-query";

type ActionPreviewStatus = "idle" | "proposed" | "blocked";

export type ObjectActionPreviewField = {
  id: string;
  label: string;
  value: string;
};

export type ObjectActionPreviewModel = {
  actionId: string;
  actionTitle: string;
  executorFunctionId: string | null;
  fields: ObjectActionPreviewField[];
  input: Record<string, unknown>;
  proposalRequired: boolean;
  status: ActionPreviewStatus;
  proposalId?: string;
};

export function ObjectActionsTab({
  canEdit = true,
  actionRows,
  approvalActionCount,
  generatedActionCount,
  i18n,
  saving,
  onCreateAction,
  onSelect
}: {
  canEdit?: boolean;
  actionRows: ObjectActionRow[];
  approvalActionCount: number;
  generatedActionCount: number;
  i18n: I18nApi;
  saving?: boolean;
  onCreateAction: () => void;
  onSelect: (selection: Selection) => void;
}) {
  const [activeActionId, setActiveActionId] = useState(actionRows[0]?.id ?? "");
  const activeAction = useMemo(
    () => actionRows.find((action) => action.id === activeActionId) ?? actionRows[0] ?? null,
    [actionRows, activeActionId]
  );
  const activeParameters = activeActionParameters(activeAction);
  const [inputDrafts, setInputDrafts] = useState<Record<string, string>>(() => defaultActionInputDrafts(activeAction));
  const [inputError, setInputError] = useState<string | null>(null);
  const [previewModel, setPreviewModel] = useState<ObjectActionPreviewModel | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState("");
  const normalizedSearch = search.trim().toLocaleLowerCase();
  const visibleActionRows = normalizedSearch
    ? actionRows.filter((action) =>
        `${action.title} ${action.description} ${action.id}`.toLocaleLowerCase().includes(normalizedSearch)
      )
    : actionRows;

  useEffect(() => {
    if (!actionRows.length) {
      setActiveActionId("");
      return;
    }
    if (!actionRows.some((action) => action.id === activeActionId)) {
      setActiveActionId(actionRows[0].id);
    }
  }, [actionRows, activeActionId]);

  useEffect(() => {
    setInputDrafts(defaultActionInputDrafts(activeAction));
    setInputError(null);
    setPreviewModel(null);
  }, [activeAction?.id]);

  function updateInputDraft(parameterId: string, value: string) {
    setInputDrafts((current) => ({ ...current, [parameterId]: value }));
    setInputError(null);
  }

  async function submitAction() {
    if (!activeAction) return;
    const parsed = parseActionInput(activeParameters, inputDrafts, i18n);
    if (parsed.error) {
      setInputError(parsed.error);
      setPreviewModel(null);
      return;
    }
    setSubmitting(true);
    try {
      const input = normalizedObjectActionInput(activeAction.payload, parsed.input);
      const response = await createObjectActionProposal(
        activeAction,
        input,
        i18n.t("actionDetail.actionLog.projectRequired")
      );
      setPreviewModel({
        ...buildObjectActionPreviewModel(activeAction, response.proposal.parameters ?? input, i18n),
        proposalId: response.proposal.proposalId
      });
    } catch (error) {
      setPreviewModel(null);
      setInputError(error instanceof Error ? error.message : String(error));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="detail-body detail-body--table">
      <div className="detail-table-toolbar">
        <span>
          <strong>{i18n.t("detail.actions")}</strong>
          <Tag minimal>{i18n.number(actionRows.length)}</Tag>
          {generatedActionCount ? <Tag minimal>{i18n.t("detail.generated")}: {i18n.number(generatedActionCount)}</Tag> : null}
        </span>
        <div>
          {approvalActionCount ? <Tag minimal icon="endorsed">{i18n.t("common.approvals", { count: i18n.number(approvalActionCount) })}</Tag> : null}
          {searchOpen ? (
            <InputGroup
              aria-label={i18n.t("common.search")}
              autoFocus
              leftIcon="search"
              placeholder={i18n.t("common.search")}
              small
              value={search}
              onChange={(event) => setSearch(event.currentTarget.value)}
            />
          ) : null}
          <Button
            active={searchOpen}
            small
            minimal
            icon="search"
            aria-label={i18n.t("common.search")}
            onClick={() => {
              setSearchOpen((open) => !open);
              if (searchOpen) setSearch("");
            }}
          />
          {canEdit ? <Button disabled={saving} small minimal icon="add" text={i18n.t("common.new")} onClick={onCreateAction} /> : null}
        </div>
      </div>
      {visibleActionRows.length ? (
        <>
          <HTMLTable compact interactive striped className="data-table detail-table object-actions-table">
            <thead>
              <tr>
                <th>{i18n.t("table.action")}</th>
                <th>{i18n.t("table.risk")}</th>
                <th>{i18n.t("table.approval")}</th>
                <th>{i18n.t("table.toolboxes")}</th>
                <th aria-label={i18n.t("table.operations")}></th>
              </tr>
            </thead>
            <tbody>
              {visibleActionRows.map((action) => (
                <tr
                  className={action.id === activeAction?.id ? "is-selected" : undefined}
                  key={action.id}
                  onClick={() => setActiveActionId(action.id)}
                >
                  <td>
                    <strong>{action.title}</strong>
                    <small>{action.id}</small>
                  </td>
                  <td>
                    <Tag minimal intent={statusIntent(action.riskLevel)}>
                      {action.generated ? i18n.t("detail.generated") : i18n.status(action.riskLevel ?? "unknown")}
                    </Tag>
                  </td>
                  <td>{boolText(action.approvalRequired, i18n)}</td>
                  <td>
                    {action.toolboxes.length ? (
                      <div className="tag-row action-toolbox-list">
                        {action.toolboxes.map((toolbox) => <Tag key={toolbox} minimal>{toolbox}</Tag>)}
                      </div>
                    ) : i18n.t("common.notAvailable")}
                  </td>
                  <td>
                    <Button
                      small
                      minimal
                      icon="share"
                      aria-label={i18n.t("detail.openActionType")}
                      disabled={!action.payload}
                      onClick={(event) => {
                        event.stopPropagation();
                        if (action.payload) onSelect({ type: "actionType", id: action.id, payload: action.payload });
                      }}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </HTMLTable>
          <ObjectActionPreviewPanel
            action={activeAction}
            inputDrafts={inputDrafts}
            inputError={inputError}
            i18n={i18n}
            parameters={activeParameters}
            preview={previewModel}
            submitting={submitting}
            onInputDraftChange={updateInputDraft}
            onRunPreview={() => { void submitAction(); }}
          />
        </>
      ) : (
        <EmptyState
          title={normalizedSearch ? i18n.t("launch.noResults") : i18n.t("detail.noRelatedActions")}
          description={normalizedSearch ? search : i18n.t("detail.noRelatedActionsDescription")}
        />
      )}
    </div>
  );
}

function ObjectActionPreviewPanel({
  action,
  inputDrafts,
  inputError,
  i18n,
  parameters,
  preview,
  submitting,
  onInputDraftChange,
  onRunPreview
}: {
  action: ObjectActionRow | null;
  inputDrafts: Record<string, string>;
  inputError: string | null;
  i18n: I18nApi;
  parameters: ActionParameter[];
  preview: ObjectActionPreviewModel | null;
  submitting: boolean;
  onInputDraftChange: (parameterId: string, value: string) => void;
  onRunPreview: () => void;
}) {
  if (!action) return null;
  const executorFunctionId = executorFunctionIdForAction(action.payload);
  return (
    <section className="object-action-preview-panel" aria-label={i18n.t("detail.actionRuntimePreview")}>
      <header>
        <div>
          <span className="object-action-preview-panel__eyebrow">{i18n.t("detail.actionRuntimePreview")}</span>
          <h4>{action.title}</h4>
          <p>{i18n.t("detail.actionRuntimePreviewDescription")}</p>
        </div>
        <div className="object-action-preview-panel__badges">
          <Tag minimal icon="endorsed">{action.approvalRequired ? i18n.t("status.proposal") : i18n.t("detail.actionPreviewStatusReady")}</Tag>
          {executorFunctionId ? <Tag minimal icon="function">{executorFunctionId}</Tag> : null}
        </div>
      </header>
      <div className="object-action-preview-grid">
        <div className="object-action-preview-card object-action-preview-card--input">
          <div className="object-action-preview-card__heading">
            <span>
              <Icon icon="form" />
              <strong>{i18n.t("detail.actionInput")}</strong>
            </span>
            <Tag minimal>{i18n.number(parameters.length)}</Tag>
          </div>
          {parameters.length ? (
            <div className="object-action-preview-form">
              {parameters.map((parameter) => (
                <label className="object-action-preview-field" key={parameter.id}>
                  <span>{actionParameterLabel(parameter)}{parameter.required ? <sup>*</sup> : null}</span>
                  {parameter.inputMode === "multiple_choice" || parameter.enumValues?.length ? (
                    <HTMLSelect
                      fill
                      disabled={submitting || parameter.inputMode === "read_only"}
                      value={inputDrafts[parameter.id] ?? ""}
                      onChange={(event: ChangeEvent<HTMLSelectElement>) => onInputDraftChange(parameter.id, event.currentTarget.value)}
                    >
                      <option value="" />
                      {(parameter.enumValues ?? []).map((option) => (
                        <option key={option} value={option}>{option}</option>
                      ))}
                    </HTMLSelect>
                  ) : actionParameterMultiline(parameter) ? (
                    <TextArea
                      fill
                      disabled={submitting || parameter.inputMode === "read_only"}
                      value={inputDrafts[parameter.id] ?? ""}
                      placeholder={i18n.t("detail.actionInputPlaceholder")}
                      onChange={(event: ChangeEvent<HTMLTextAreaElement>) => onInputDraftChange(parameter.id, event.currentTarget.value)}
                    />
                  ) : (
                    <InputGroup
                      fill
                      disabled={submitting || parameter.inputMode === "read_only"}
                      value={inputDrafts[parameter.id] ?? ""}
                      placeholder={i18n.t("detail.actionInputPlaceholder")}
                      onChange={(event: ChangeEvent<HTMLInputElement>) => onInputDraftChange(parameter.id, event.currentTarget.value)}
                    />
                  )}
                </label>
              ))}
            </div>
          ) : (
            <p className="object-action-preview-empty">{i18n.t("actionDetail.noParametersDescription")}</p>
          )}
          {inputError ? <p className="object-action-preview-error">{inputError}</p> : null}
          <Button disabled={submitting} icon="document" intent="primary" loading={submitting} onClick={onRunPreview}>
            {i18n.t("detail.submitAction")}
          </Button>
        </div>
        <div className="object-action-preview-card object-action-preview-card--proposal">
          <div className="object-action-preview-card__heading">
            <span>
              <Icon icon="document" />
              <strong>{i18n.t("detail.actionProposal")}</strong>
            </span>
            <Tag minimal intent={preview ? "primary" : "none"}>
              {preview ? i18n.t("detail.actionPreviewStatusProposal") : i18n.t("detail.proposalNotRun")}
            </Tag>
          </div>
          {preview ? (
            <>
              <dl className="object-action-proposal-fields">
                {preview.fields.map((field) => (
                  <div key={field.id}>
                    <dt>{field.label}</dt>
                    <dd>{field.value}</dd>
                  </div>
                ))}
              </dl>
              <div className="object-action-proposal-footer">
                <Tag minimal icon="lock">{preview.proposalRequired ? i18n.t("status.proposalOnly") : i18n.t("detail.actionPreviewStatusReady")}</Tag>
                <small>{preview.proposalId ?? preview.executorFunctionId ?? preview.actionId}</small>
              </div>
            </>
          ) : (
            <p className="object-action-preview-empty">{i18n.t("detail.actionProposalEmpty")}</p>
          )}
        </div>
      </div>
    </section>
  );
}

export function buildObjectActionPreviewModel(
  action: ObjectActionRow,
  input: Record<string, unknown>,
  i18n?: I18nApi
): ObjectActionPreviewModel {
  return {
    actionId: action.id,
    actionTitle: action.title,
    executorFunctionId: executorFunctionIdForAction(action.payload),
    fields: objectActionProposalFields(action, input, i18n),
    input,
    proposalRequired: action.approvalRequired !== false,
    status: "proposed"
  };
}

export function createObjectActionProposal(
  action: ObjectActionRow,
  input: Record<string, unknown>,
  projectRequiredMessage = "Action proposal requires a project-scoped Action type."
): Promise<WriteProposalResponse> {
  const definition = action.payload;
  const projectId = definition?.projectId ?? definition?.projectBinding?.projectId;
  if (!definition || !projectId) {
    return Promise.reject(new Error(projectRequiredMessage));
  }
  const path = withProjectResourceQuery(
    "/api/proposals",
    projectId,
    definition.resourceId,
    definition.resourceType
  );
  const request: WriteProposalRequest = {
    question: action.title,
    actionTypeId: action.id,
    projectId,
    resourceId: definition.resourceId,
    resourceType: definition.resourceType,
    target: actionTarget(definition, input),
    parameters: input,
    rationale: action.description,
    persist: true
  };
  return apiPost<WriteProposalResponse>(path, request);
}

export function defaultActionInputDrafts(action: ObjectActionRow | null): Record<string, string> {
  if (!action) return {};
  return Object.fromEntries(activeActionParameters(action).map((parameter) => [
    parameter.id,
    parameter.defaultValue?.kind === "static"
      ? formatActionFieldValue(parameter.defaultValue.value)
      : ""
  ]));
}

function parseActionInput(
  parameters: ActionParameter[],
  drafts: Record<string, string>,
  i18n: I18nApi
): { input: Record<string, unknown>; error?: string } {
  const input: Record<string, unknown> = {};
  for (const parameter of parameters) {
    const raw = drafts[parameter.id] ?? "";
    const trimmed = raw.trim();
    if (!trimmed) {
      if (parameter.required) {
        return { input: {}, error: i18n.t("detail.actionInputRequired", { field: actionParameterLabel(parameter) }) };
      }
      continue;
    }
    input[parameter.id] = parseActionParameterValue(parameter, trimmed);
  }
  return { input };
}

function parseActionParameterValue(parameter: ActionParameter, raw: string): unknown {
  if (parameter.type === "number") {
    const numeric = Number(raw);
    return Number.isFinite(numeric) ? numeric : raw;
  }
  if (parameter.type === "boolean") {
    return ["true", "1", "yes", "y"].includes(raw.toLowerCase());
  }
  if (parameter.type === "array" || parameter.type === "object_ref") {
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      return raw;
    }
  }
  return raw;
}

function activeActionParameters(action: ObjectActionRow | null): ActionParameter[] {
  return action?.payload?.parameters?.filter((parameter) => parameter.visibility !== "hidden") ?? [];
}

function objectActionProposalFields(
  action: ObjectActionRow,
  input: Record<string, unknown>,
  i18n?: I18nApi
): ObjectActionPreviewField[] {
  const fields = Object.entries(input).map(([key, value]) => ({
    id: key,
    label: formatActionFieldLabel(key),
    value: formatActionFieldValue(value)
  }));
  return fields.length ? fields : [
    {
      id: "status",
      label: i18n?.t("table.status") ?? "Status",
      value: i18n?.t(action.approvalRequired
        ? "detail.actionPreviewStatusProposal"
        : "detail.actionPreviewStatusReady")
        ?? (action.approvalRequired ? "Proposal prepared" : "Ready")
    }
  ];
}

function actionParameterLabel(parameter: ActionParameter): string {
  return parameter.label || formatActionFieldLabel(parameter.id);
}

function actionParameterMultiline(parameter: ActionParameter): boolean {
  const haystack = `${parameter.id} ${parameter.label ?? ""} ${parameter.description ?? ""}`.toLowerCase();
  return haystack.includes("report") || haystack.includes("text") || haystack.includes("description");
}

function executorFunctionIdForAction(action: ActionType | undefined): string | null {
  const executor = action?.executor as { function?: { functionId?: unknown } } | undefined;
  const functionId = executor?.function?.functionId;
  return typeof functionId === "string" && functionId.trim() ? functionId.trim() : null;
}

function formatActionFieldLabel(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^./, (char) => char.toUpperCase());
}

function formatActionFieldValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

function actionTarget(action: ActionType, input: Record<string, unknown>): string {
  const objectParameter = (action.parameters ?? []).find((parameter) => parameter.type === "object_ref");
  const value = objectParameter ? input[objectParameter.id] : undefined;
  if (typeof value === "string" && value.trim()) return value.trim();
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const id = (value as Record<string, unknown>).id;
    if (typeof id === "string" && id.trim()) return id.trim();
  }
  return action.ontology.primaryObjectType;
}

function normalizedObjectActionInput(
  action: ActionType | undefined,
  visibleInput: Record<string, unknown>
): Record<string, unknown> {
  if (!action) return visibleInput;
  const input = { ...visibleInput };
  for (const parameter of action.parameters ?? []) {
    if (parameter.defaultValue?.kind !== "static") continue;
    if (parameter.visibility === "hidden"
      || parameter.inputMode === "read_only"
      || !Object.prototype.hasOwnProperty.call(input, parameter.id)) {
      input[parameter.id] = parameter.defaultValue.value;
    }
  }
  return input;
}
