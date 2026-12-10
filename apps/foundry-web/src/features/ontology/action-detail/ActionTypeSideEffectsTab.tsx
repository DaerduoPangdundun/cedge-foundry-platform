import type {
  ActionReminderDefinition,
  ActionEffectDefinition,
  ActionNotificationRecipientDefinition,
  ActionWebhookOutputDefinition
} from "#shared/actions";
import {ActionReminderFields} from "./ActionReminderFields";
import type { DataConnectionWebhook } from "#shared/data-connection";
import {
  Button,
  Callout,
  Checkbox,
  Classes,
  FormGroup,
  HTMLSelect,
  Icon,
  InputGroup,
  Tag,
  TextArea
} from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import { LocalizedDialog } from "../../../components/LocalizedDialog";
import { useI18n } from "../../../i18n/context";
import type { ActionParameter, ActionType, LogicFunctionDefinition } from "../../../shared/types";
import { apiGet } from "../../../shared/api";
import { withProjectIdQuery } from "../../../shared/project-query";
import { actionTypeFunctionLabel, actionTypeSelectableFunctions } from "./ActionTypeRuleModel";
import {
  actionSideEffects,
  actionTypeSideEffectRevisionPayload,
  removeActionTypeSideEffectRevisionPayload,
  type ActionSideEffectMappingInput,
  type ActionSideEffectOutputInput
} from "./ActionTypeSideEffectsModel";
import "./ActionTypeSideEffectsTab.css";

type SideEffectKind = "webhook" | "notify";

const WEBHOOK_OUTPUT_TYPES: ActionWebhookOutputDefinition["type"][] = [
  "string", "integer", "long", "double", "boolean", "date", "timestamp", "json"
];

export function ActionTypeSideEffectsTab({
  actionType,
  canEdit = true,
  functions,
  projectId,
  onCreateActionTypeDraft
}: {
  actionType: ActionType;
  canEdit?: boolean;
  functions: LogicFunctionDefinition[];
  projectId?: string | null;
  onCreateActionTypeDraft: (payload: Record<string, unknown>) => Promise<void>;
}) {
  const i18n = useI18n();
  const effects = useMemo(() => actionSideEffects(actionType), [actionType]);
  const selectableFunctions = useMemo(() => actionTypeSelectableFunctions(functions), [functions]);
  const [webhooks, setWebhooks] = useState<DataConnectionWebhook[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState(effects[0]?.id ?? "");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string>();
  const [kind, setKind] = useState<SideEffectKind>("webhook");
  const [description, setDescription] = useState("");
  const [webhookId, setWebhookId] = useState("");
  const [webhookMode, setWebhookMode] = useState<"writeback" | "side_effect">("side_effect");
  const [inputFunctionId, setInputFunctionId] = useState("");
  const [inputFunctionVersion, setInputFunctionVersion] = useState("");
  const [inputFunctionExternalCalls, setInputFunctionExternalCalls] = useState(false);
  const [inputMappings, setInputMappings] = useState<ActionSideEffectMappingInput[]>([]);
  const [outputSchema, setOutputSchema] = useState<ActionSideEffectOutputInput[]>([]);
  const [recipients, setRecipients] = useState<ActionNotificationRecipientDefinition[]>([
    { source: "current_user" }
  ]);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [reminder,setReminder] = useState<ActionReminderDefinition|null>(null);
  const [link, setLink] = useState("");
  const [linkLabel, setLinkLabel] = useState("");
  const [contentFunctionId, setContentFunctionId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const selected = effects.find((effect) => effect.id === selectedId) ?? effects[0];
  const selectedWebhook = webhooks.find((webhook) => webhook.id === webhookId);
  const governedWebhookIds = [...new Set([
    ...webhooks.map((webhook) => webhook.id),
    ...(editingId && webhookId ? [webhookId] : [])
  ])];
  const governedFunctionIds = [...new Set([
    ...selectableFunctions.map((definition) => definition.id),
    ...(editingId && inputFunctionId ? [inputFunctionId] : []),
    ...(editingId && contentFunctionId ? [contentFunctionId] : [])
  ])];

  useEffect(() => {
    if (!projectId) {
      setWebhooks([]);
      setCatalogError(null);
      return;
    }
    const controller = new AbortController();
    setCatalogLoading(true);
    setCatalogError(null);
    void apiGet<{ webhooks: DataConnectionWebhook[] }>(
      withProjectIdQuery("/api/data-connection/webhooks", projectId),
      { signal: controller.signal }
    ).then((response) => {
      setWebhooks(response.webhooks.filter((webhook) =>
        webhook.direction === "outbound"
        && Boolean(webhook.execution)
        && webhook.status !== "blocked"
        && webhook.status !== "planned"
      ));
    }).catch((loadError: unknown) => {
      if (controller.signal.aborted) return;
      setCatalogError(loadError instanceof Error ? loadError.message : String(loadError));
      setWebhooks([]);
    }).finally(() => {
      if (!controller.signal.aborted) setCatalogLoading(false);
    });
    return () => controller.abort();
  }, [projectId]);

  function openEditor(effect?: ActionEffectDefinition) {
    setEditingId(effect?.id);
    setKind(effect?.kind === "notify" ? "notify" : "webhook");
    setDescription(effect?.description ?? "");
    setWebhookId(effect?.webhook?.webhookId ?? "");
    setWebhookMode(effect?.webhook?.mode ?? "side_effect");
    setInputFunctionId(effect?.webhook?.inputFunctionId ?? "");
    setInputFunctionVersion(effect?.webhook?.inputFunctionVersion ?? "");
    setInputFunctionExternalCalls(effect?.webhook?.inputFunctionExternalCalls ?? false);
    setInputMappings((effect?.webhook?.inputMappings ?? []).map((mapping) => ({
      inputId: mapping.inputId,
      source: mapping.value.source,
      parameterId: mapping.value.parameterId,
      objectParameterId: mapping.value.objectParameterId,
      objectPropertyId: mapping.value.objectPropertyId,
      value: mapping.value.value
    })));
    setOutputSchema((effect?.webhook?.outputSchema ?? []).map((output) => ({
      id: output.id,
      path: output.path.join("."),
      type: output.type,
      required: output.required
    })));
    setRecipients(effect?.notification?.recipients.length
      ? effect.notification.recipients
      : [{ source: "current_user" }]);
    setSubject(effect?.notification?.subject ?? "");
    setBody(effect?.notification?.body ?? "");
    setReminder(effect?.notification?.reminder ? structuredClone(effect.notification.reminder) : null);
    setLink(effect?.notification?.link ?? "");
    setLinkLabel(effect?.notification?.linkLabel ?? "");
    setContentFunctionId(effect?.notification?.contentFunctionId ?? "");
    setError(null);
    setDialogOpen(true);
  }

  function selectWebhook(nextWebhookId: string) {
    const webhook = webhooks.find((candidate) => candidate.id === nextWebhookId);
    setWebhookId(nextWebhookId);
    if (!webhook) return;
    setDescription((current) => current.trim() ? current : webhook.name);
    const requiredFields = webhook.execution?.payloadSchema?.requiredFields ?? [];
    setInputMappings((current) => requiredFields.map((inputId) =>
      current.find((mapping) => mapping.inputId === inputId)
      ?? {
        inputId,
        source: "parameter" as const,
        parameterId: (actionType.parameters ?? []).some((parameter) => parameter.id === inputId)
          ? inputId
          : undefined
      }
    ));
  }

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const payload = kind === "webhook"
        ? actionTypeSideEffectRevisionPayload(actionType, {
            id: editingId,
            kind,
            description,
            webhookId,
            mode: webhookMode,
            inputMappings,
            inputFunctionId,
            inputFunctionVersion,
            inputFunctionExternalCalls,
            outputSchema,
            requiredWebhookInputIds: selectedWebhook?.execution?.payloadSchema?.requiredFields ?? [],
            governedWebhookIds,
            governedFunctionIds
          })
        : actionTypeSideEffectRevisionPayload(actionType, {
            id: editingId,
            kind,
            description,
            recipients,
            reminder,
            subject,
            body,
            link,
            linkLabel,
            contentFunctionId,
            governedFunctionIds
          });
      await onCreateActionTypeDraft(payload);
      setDialogOpen(false);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : String(saveError));
    } finally {
      setSaving(false);
    }
  }

  async function removeSelected() {
    if (!selected) return;
    setSaving(true);
    setError(null);
    try {
      await onCreateActionTypeDraft(removeActionTypeSideEffectRevisionPayload(actionType, selected.id));
    } catch (removeError) {
      setError(removeError instanceof Error ? removeError.message : String(removeError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div className={`detail-body action-side-effects-layout${effects.length ? "" : " is-empty"}`}>
        <section className="datasource-config-card action-side-effects-list">
          <header>
            <span>
              <Icon icon="exchange" />
              <strong>{i18n.t("actionDetail.sideEffects.title")}</strong>
              <Tag minimal>{i18n.number(effects.length)}</Tag>
            </span>
            {canEdit ? <Button
              disabled={saving}
              icon="add"
              minimal
              small
              text={i18n.t("actionDetail.sideEffects.add")}
              onClick={() => openEditor()}
            /> : null}
          </header>
          <Callout icon="info-sign">
            {i18n.t("actionDetail.sideEffects.executionOrder")}
          </Callout>
          <div className="action-side-effects-list__items">
            {effects.map((effect) => (
              <Button
                alignText="left"
                className={effect.id === selected?.id ? "action-type-builder-row is-selected" : "action-type-builder-row"}
                fill
                key={effect.id}
                minimal
                onClick={() => setSelectedId(effect.id)}
                disabled={saving}
              >
                <span className="action-type-builder-row__icon">
                  <Icon icon={effect.kind === "notify" ? "notifications" : "exchange"} />
                </span>
                <span className="action-type-builder-row__copy">
                  <strong>{effect.description}</strong>
                  <small>{sideEffectMode(effect, i18n)}</small>
                </span>
              </Button>
            ))}
            {!effects.length ? (
              <div className="action-type-builder-empty">
                <span className="action-type-builder-empty__icon"><Icon icon="exchange" size={34} /></span>
                <h4>{i18n.t("actionDetail.sideEffects.empty")}</h4>
                <p>{i18n.t("actionDetail.sideEffects.emptyDescription")}</p>
                {canEdit ? <Button
                  disabled={saving}
                  icon="add"
                  intent="primary"
                  text={i18n.t("actionDetail.sideEffects.add")}
                  onClick={() => openEditor()}
                /> : null}
              </div>
            ) : null}
          </div>
        </section>

        {effects.length ? <aside className="datasource-config-card action-type-builder-inspector">
          <header>
            <span>
              <Icon icon={selected?.kind === "notify" ? "notifications" : "exchange"} />
              <strong>{selected?.description ?? i18n.t("actionDetail.sideEffects.title")}</strong>
            </span>
            {canEdit && selected ? (
              <Button disabled={saving} icon="edit" minimal small onClick={() => openEditor(selected)} />
            ) : null}
          </header>
          {selected ? (
            <div className="action-type-builder-inspector__body">
              <FormGroup label={i18n.t("table.kind")}>
                <InputGroup disabled value={sideEffectMode(selected, i18n)} />
              </FormGroup>
              {selected.webhook ? (
                <>
                  <FormGroup label={i18n.t("actionDetail.sideEffects.webhookId")}>
                    <InputGroup disabled value={selected.webhook.webhookId} />
                  </FormGroup>
                  {selected.webhook.mode === "writeback" ? (
                    <FormGroup label={i18n.t("actionDetail.sideEffects.outputs")}>
                      <InputGroup
                        disabled
                        value={(selected.webhook.outputSchema ?? []).map((output) =>
                          `${output.id}: ${output.path.join(".")} (${output.type})`
                        ).join(", ") || i18n.t("actionDetail.sideEffects.noOutputs")}
                      />
                    </FormGroup>
                  ) : null}
                </>
              ) : null}
              {selected.notification ? (
                <>
                  <FormGroup label={i18n.t("actionDetail.sideEffects.recipients")}>
                    <InputGroup disabled value={selected.notification.recipients.map(recipientSummary).join(", ")} />
                  </FormGroup>
                  <FormGroup label={i18n.t("actionDetail.sideEffects.content")}>
                    <TextArea
                      disabled
                      fill
                      value={selected.notification.contentFunctionId
                        ? selected.notification.contentFunctionId
                        : `${selected.notification.subject ?? ""}\n${selected.notification.body ?? ""}`}
                    />
                  </FormGroup>
                </>
              ) : null}
              {error && !dialogOpen ? <Callout intent="danger">{error}</Callout> : null}
              {canEdit ? <Button
                disabled={saving}
                icon="trash"
                intent="danger"
                loading={saving}
                outlined
                text={i18n.t("actionDetail.sideEffects.remove")}
                onClick={() => void removeSelected()}
              /> : null}
            </div>
          ) : null}
        </aside> : null}
      </div>

      <LocalizedDialog
        className="action-type-side-effect-dialog"
        isOpen={canEdit && dialogOpen}
        title={editingId
          ? i18n.t("actionDetail.sideEffects.edit")
          : i18n.t("actionDetail.sideEffects.add")}
        onClose={() => !saving && setDialogOpen(false)}
      >
        <div className={Classes.DIALOG_BODY}>
          <FormGroup label={i18n.t("table.kind")}>
            <HTMLSelect
              disabled={saving || Boolean(editingId)}
              fill
              value={kind}
              onChange={(event) => setKind(event.currentTarget.value as SideEffectKind)}
            >
              <option value="webhook">{i18n.t("actionDetail.sideEffects.webhook")}</option>
              <option value="notify">{i18n.t("actionDetail.sideEffects.notification")}</option>
            </HTMLSelect>
          </FormGroup>
          <FormGroup label={i18n.t("detail.description")}>
            <InputGroup disabled={saving} value={description} onChange={(event) => setDescription(event.currentTarget.value)} />
          </FormGroup>
          {kind === "webhook" ? (
            <>
              <FormGroup
                label={i18n.t("actionDetail.sideEffects.webhookId")}
                helperText={i18n.t("actionDetail.sideEffects.webhookIdHelp")}
              >
                <HTMLSelect
                  disabled={saving || catalogLoading || (!webhooks.length && !webhookId)}
                  fill
                  value={webhookId}
                  onChange={(event) => selectWebhook(event.currentTarget.value)}
                >
                  <option value="">{i18n.t("actionDetail.sideEffects.selectWebhook")}</option>
                  {webhookId && !webhooks.some((webhook) => webhook.id === webhookId) ? (
                    <option value={webhookId}>{webhookId}</option>
                  ) : null}
                  {webhooks.map((webhook) => (
                    <option key={webhook.id} value={webhook.id}>
                      {webhook.name} · {webhook.status} · {webhook.execution?.method}
                    </option>
                  ))}
                </HTMLSelect>
              </FormGroup>
              {catalogLoading ? <Callout icon="refresh">{i18n.t("actionDetail.sideEffects.catalogLoading")}</Callout> : null}
              {catalogError ? <Callout icon="warning-sign" intent="danger">{i18n.t("actionDetail.sideEffects.catalogFailed", { value: catalogError })}</Callout> : null}
              {!catalogLoading && !catalogError && !webhooks.length ? (
                <Callout icon="warning-sign" intent="warning">{i18n.t("actionDetail.sideEffects.catalogEmpty")}</Callout>
              ) : null}
              {selectedWebhook?.execution?.payloadSchema?.requiredFields?.length ? (
                <Callout icon="properties" intent="primary">
                  {i18n.t("actionDetail.sideEffects.requiredInputs", {
                    value: selectedWebhook.execution.payloadSchema.requiredFields.join(", ")
                  })}
                </Callout>
              ) : null}
              <FormGroup label={i18n.t("actionDetail.sideEffects.mode")}>
                <HTMLSelect
                  disabled={saving}
                  fill
                  value={webhookMode}
                  onChange={(event) => setWebhookMode(event.currentTarget.value as typeof webhookMode)}
                >
                  <option value="writeback">{i18n.t("actionDetail.sideEffects.writeback")}</option>
                  <option value="side_effect">{i18n.t("actionDetail.sideEffects.bestEffort")}</option>
                </HTMLSelect>
              </FormGroup>
              <FormGroup label={i18n.t("actionDetail.sideEffects.inputFunction")}>
                <HTMLSelect
                  disabled={saving}
                  fill
                  value={inputFunctionId}
                  onChange={(event) => {
                    const nextId = event.currentTarget.value;
                    const definition = selectableFunctions.find((candidate) => candidate.id === nextId);
                    setInputFunctionId(nextId);
                    setInputFunctionVersion(definition?.version ?? "");
                  }}
                >
                  <option value="">{i18n.t("actionDetail.sideEffects.noInputFunction")}</option>
                  {inputFunctionId && !selectableFunctions.some((definition) => definition.id === inputFunctionId) ? (
                    <option value={inputFunctionId}>{inputFunctionId}</option>
                  ) : null}
                  {selectableFunctions.map((definition) => (
                    <option key={definition.id} value={definition.id}>
                      {actionTypeFunctionLabel(definition)} ({definition.version})
                    </option>
                  ))}
                </HTMLSelect>
              </FormGroup>
              {inputFunctionId.trim() ? (
                <>
                  <FormGroup
                    label={i18n.t("actionDetail.sideEffects.inputFunctionVersion")}
                    helperText={i18n.t("actionDetail.sideEffects.inputFunctionVersionHelp")}
                  >
                    <InputGroup
                      disabled={saving}
                      value={inputFunctionVersion}
                      onChange={(event) => setInputFunctionVersion(event.currentTarget.value)}
                    />
                  </FormGroup>
                  <Checkbox
                    checked={inputFunctionExternalCalls}
                    disabled={saving}
                    label={i18n.t("actionDetail.sideEffects.inputFunctionExternalCalls")}
                    onChange={(event) => setInputFunctionExternalCalls(event.currentTarget.checked)}
                  />
                </>
              ) : null}
              {!inputFunctionId.trim() ? (
                <FormGroup label={i18n.t("actionDetail.sideEffects.inputMappings")}>
                  <div className="action-side-effect-recipients">
                    {inputMappings.map((mapping, index) => (
                      <WebhookInputMappingEditor
                        key={`${index}-${mapping.inputId}`}
                        mapping={mapping}
                        parameters={actionType.parameters ?? []}
                        disabled={saving}
                        onChange={(next) => setInputMappings((current) =>
                          current.map((candidate, candidateIndex) => candidateIndex === index ? next : candidate)
                        )}
                        onRemove={() => setInputMappings((current) =>
                          current.filter((_, candidateIndex) => candidateIndex !== index)
                        )}
                      />
                    ))}
                    <Button
                      disabled={saving}
                      icon="add"
                      minimal
                      small
                      text={i18n.t("actionDetail.sideEffects.addInputMapping")}
                      onClick={() => setInputMappings((current) => [
                        ...current,
                        { inputId: "", source: "parameter" }
                      ])}
                    />
                  </div>
                </FormGroup>
              ) : null}
              {webhookMode === "writeback" ? (
                <FormGroup
                  label={i18n.t("actionDetail.sideEffects.outputs")}
                  helperText={i18n.t("actionDetail.sideEffects.outputsHelp")}
                >
                  <div className="action-side-effect-outputs">
                    {outputSchema.map((output, index) => (
                      <WebhookOutputEditor
                        key={`${index}-${output.id}`}
                        output={output}
                        disabled={saving}
                        onChange={(next) => setOutputSchema((current) =>
                          current.map((candidate, candidateIndex) => candidateIndex === index ? next : candidate)
                        )}
                        onRemove={() => setOutputSchema((current) =>
                          current.filter((_, candidateIndex) => candidateIndex !== index)
                        )}
                      />
                    ))}
                    <Button
                      disabled={saving}
                      icon="add"
                      minimal
                      small
                      text={i18n.t("actionDetail.sideEffects.addOutput")}
                      onClick={() => setOutputSchema((current) => [
                        ...current,
                        { id: "", path: "", type: "string", required: true }
                      ])}
                    />
                  </div>
                </FormGroup>
              ) : null}
            </>
          ) : (
            <>
              <FormGroup label={i18n.t("actionDetail.sideEffects.recipients")}>
                <div className="action-side-effect-recipients">
                  {recipients.map((recipient, index) => (
                    <RecipientEditor
                      key={`${index}-${recipient.source}`}
                      recipient={recipient}
                      functions={selectableFunctions}
                      parameters={actionType.parameters ?? []}
                      disabled={saving}
                      onChange={(next) => setRecipients((current) =>
                        current.map((candidate, candidateIndex) => candidateIndex === index ? next : candidate)
                      )}
                      onRemove={() => setRecipients((current) => current.filter((_, candidateIndex) => candidateIndex !== index))}
                    />
                  ))}
                  <Button
                    disabled={saving}
                    icon="add"
                    minimal
                    small
                    text={i18n.t("actionDetail.sideEffects.addRecipient")}
                    onClick={() => setRecipients((current) => [...current, { source: "current_user" }])}
                  />
                </div>
              </FormGroup>
              <ActionReminderFields value={reminder} onChange={setReminder} parameters={actionType.parameters ?? []} disabled={saving}/>
              <FormGroup label={i18n.t("actionDetail.sideEffects.contentFunction")}>
                <HTMLSelect
                  disabled={saving}
                  fill
                  value={contentFunctionId}
                  onChange={(event) => setContentFunctionId(event.currentTarget.value)}
                >
                  <option value="">{i18n.t("actionDetail.sideEffects.noContentFunction")}</option>
                  {contentFunctionId && !selectableFunctions.some((definition) => definition.id === contentFunctionId) ? (
                    <option value={contentFunctionId}>{contentFunctionId}</option>
                  ) : null}
                  {selectableFunctions.map((definition) => (
                    <option key={definition.id} value={definition.id}>
                      {actionTypeFunctionLabel(definition)} ({definition.version})
                    </option>
                  ))}
                </HTMLSelect>
              </FormGroup>
              {!contentFunctionId.trim() ? (
                <>
                  <FormGroup label={i18n.t("actionDetail.sideEffects.subject")}>
                    <InputGroup disabled={saving} value={subject} onChange={(event) => setSubject(event.currentTarget.value)} />
                  </FormGroup>
                  <FormGroup label={i18n.t("actionDetail.sideEffects.body")}>
                    <TextArea disabled={saving} fill value={body} onChange={(event) => setBody(event.currentTarget.value)} />
                  </FormGroup>
                  <FormGroup label={i18n.t("actionDetail.sideEffects.link")}>
                    <InputGroup disabled={saving} value={link} onChange={(event) => setLink(event.currentTarget.value)} />
                  </FormGroup>
                  <FormGroup label={i18n.t("actionDetail.sideEffects.linkLabel")}>
                    <InputGroup disabled={saving} value={linkLabel} onChange={(event) => setLinkLabel(event.currentTarget.value)} />
                  </FormGroup>
                </>
              ) : null}
            </>
          )}
          {error ? <Callout intent="danger">{error}</Callout> : null}
        </div>
        <div className={Classes.DIALOG_FOOTER}>
          <div className={Classes.DIALOG_FOOTER_ACTIONS}>
            <Button disabled={saving} text={i18n.t("common.cancel")} onClick={() => setDialogOpen(false)} />
            <Button
              disabled={saving || (kind === "webhook" && (!webhookId || Boolean(catalogError)))}
              intent="primary"
              loading={saving}
              text={i18n.t("common.save")}
              onClick={() => void save()}
            />
          </div>
        </div>
      </LocalizedDialog>
    </>
  );
}

function WebhookOutputEditor({
  output,
  disabled,
  onChange,
  onRemove
}: {
  output: ActionSideEffectOutputInput;
  disabled?: boolean;
  onChange: (output: ActionSideEffectOutputInput) => void;
  onRemove: () => void;
}) {
  const i18n = useI18n();
  return (
    <div className="action-side-effect-output">
      <InputGroup
        disabled={disabled}
        placeholder={i18n.t("actionDetail.sideEffects.outputId")}
        value={output.id}
        onChange={(event) => onChange({ ...output, id: event.currentTarget.value })}
      />
      <InputGroup
        disabled={disabled}
        placeholder={i18n.t("actionDetail.sideEffects.outputPath")}
        value={output.path}
        onChange={(event) => onChange({ ...output, path: event.currentTarget.value })}
      />
      <HTMLSelect
        aria-label={i18n.t("actionDetail.sideEffects.outputType")}
        disabled={disabled}
        value={output.type}
        onChange={(event) => onChange({
          ...output,
          type: event.currentTarget.value as ActionWebhookOutputDefinition["type"]
        })}
      >
        {WEBHOOK_OUTPUT_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
      </HTMLSelect>
      <Checkbox
        checked={output.required}
        disabled={disabled}
        label={i18n.t("actionDetail.sideEffects.outputRequired")}
        onChange={(event) => onChange({ ...output, required: event.currentTarget.checked })}
      />
      <Button disabled={disabled} icon="cross" minimal small onClick={onRemove} />
    </div>
  );
}

function WebhookInputMappingEditor({
  mapping,
  parameters,
  disabled,
  onChange,
  onRemove
}: {
  mapping: ActionSideEffectMappingInput;
  parameters: ActionParameter[];
  disabled?: boolean;
  onChange: (mapping: ActionSideEffectMappingInput) => void;
  onRemove: () => void;
}) {
  const i18n = useI18n();
  return (
    <div className="action-side-effect-recipient">
      <InputGroup
        disabled={disabled}
        placeholder={i18n.t("actionDetail.sideEffects.inputId")}
        value={mapping.inputId}
        onChange={(event) => onChange({ ...mapping, inputId: event.currentTarget.value })}
      />
      <HTMLSelect
        disabled={disabled}
        value={mapping.source}
        onChange={(event) => onChange({
          inputId: mapping.inputId,
          source: event.currentTarget.value as ActionSideEffectMappingInput["source"]
        })}
      >
        <option value="parameter">{i18n.t("actionDetail.sideEffects.parameterValue")}</option>
        <option value="object_parameter_property">{i18n.t("actionDetail.sideEffects.objectPropertyValue")}</option>
        <option value="static">{i18n.t("actionDetail.sideEffects.staticValue")}</option>
        <option value="current_user">{i18n.t("actionDetail.sideEffects.currentUser")}</option>
        <option value="current_time">{i18n.t("actionDetail.sideEffects.currentTime")}</option>
      </HTMLSelect>
      {mapping.source === "parameter" ? (
        <HTMLSelect
          disabled={disabled}
          fill
          value={mapping.parameterId ?? ""}
          onChange={(event) => onChange({ ...mapping, parameterId: event.currentTarget.value })}
        >
          <option value="">{i18n.t("actionDetail.rules.selectActionParameter")}</option>
          {parameters.map((parameter) => <option key={parameter.id} value={parameter.id}>{parameter.label ?? parameter.id}</option>)}
        </HTMLSelect>
      ) : mapping.source === "object_parameter_property" ? (
        <>
          <HTMLSelect
            disabled={disabled}
            fill
            value={mapping.objectParameterId ?? ""}
            onChange={(event) => onChange({ ...mapping, objectParameterId: event.currentTarget.value })}
          >
            <option value="">{i18n.t("actionDetail.sideEffects.objectParameterId")}</option>
            {parameters.filter((parameter) => parameter.type === "object_ref" || parameter.type === "interface_ref")
              .map((parameter) => <option key={parameter.id} value={parameter.id}>{parameter.label ?? parameter.id}</option>)}
          </HTMLSelect>
          <InputGroup
            disabled={disabled}
            placeholder={i18n.t("actionDetail.sideEffects.propertyId")}
            value={mapping.objectPropertyId ?? ""}
            onChange={(event) => onChange({ ...mapping, objectPropertyId: event.currentTarget.value })}
          />
        </>
      ) : mapping.source === "static" ? (
        <InputGroup
          disabled={disabled}
          placeholder={i18n.t("actionDetail.sideEffects.staticValue")}
          value={String(mapping.value ?? "")}
          onChange={(event) => onChange({ ...mapping, value: event.currentTarget.value })}
        />
      ) : null}
      <Button disabled={disabled} icon="cross" minimal small onClick={onRemove} />
    </div>
  );
}

function RecipientEditor({
  recipient,
  functions,
  parameters,
  disabled,
  onChange,
  onRemove
}: {
  recipient: ActionNotificationRecipientDefinition;
  functions: LogicFunctionDefinition[];
  parameters: ActionParameter[];
  disabled?: boolean;
  onChange: (recipient: ActionNotificationRecipientDefinition) => void;
  onRemove: () => void;
}) {
  const i18n = useI18n();
  return (
    <div className="action-side-effect-recipient">
      <HTMLSelect
        disabled={disabled}
        value={recipient.source}
        onChange={(event) => onChange({ source: event.currentTarget.value as ActionNotificationRecipientDefinition["source"] })}
      >
        <option value="current_user">{i18n.t("actionDetail.sideEffects.currentUser")}</option>
        <option value="static">{i18n.t("actionDetail.sideEffects.staticRecipients")}</option>
        <option value="parameter">{i18n.t("actionDetail.sideEffects.parameterRecipient")}</option>
        <option value="object_parameter_property">{i18n.t("actionDetail.sideEffects.objectPropertyRecipient")}</option>
        <option value="function">{i18n.t("actionDetail.sideEffects.functionRecipient")}</option>
      </HTMLSelect>
      {recipient.source === "static" ? (
        <InputGroup
          disabled={disabled}
          placeholder={i18n.t("actionDetail.sideEffects.staticRecipientPlaceholder")}
          value={[...(recipient.userIds ?? []), ...(recipient.groupIds ?? []).map((id) => `group:${id}`)].join(", ")}
          onChange={(event) => {
            const values = csv(event.currentTarget.value);
            onChange({
              source: "static",
              userIds: values.filter((value) => !value.startsWith("group:")),
              groupIds: values.filter((value) => value.startsWith("group:")).map((value) => value.slice(6))
            });
          }}
        />
      ) : recipient.source === "parameter" ? (
        <HTMLSelect disabled={disabled} value={recipient.parameterId ?? ""} onChange={(event) => onChange({ source: "parameter", parameterId: event.currentTarget.value })}>
          <option value="">{i18n.t("actionDetail.rules.selectActionParameter")}</option>
          {parameters.map((parameter) => <option key={parameter.id} value={parameter.id}>{parameter.label ?? parameter.id}</option>)}
        </HTMLSelect>
      ) : recipient.source === "object_parameter_property" ? (
        <>
          <HTMLSelect disabled={disabled} value={recipient.objectParameterId ?? ""} onChange={(event) => onChange({ ...recipient, objectParameterId: event.currentTarget.value })}>
            <option value="">{i18n.t("actionDetail.sideEffects.objectParameterId")}</option>
            {parameters.filter((parameter) => parameter.type === "object_ref" || parameter.type === "interface_ref")
              .map((parameter) => <option key={parameter.id} value={parameter.id}>{parameter.label ?? parameter.id}</option>)}
          </HTMLSelect>
          <InputGroup disabled={disabled} value={recipient.objectPropertyId ?? ""} onChange={(event) => onChange({ ...recipient, objectPropertyId: event.currentTarget.value })} />
        </>
      ) : recipient.source === "function" ? (
        <HTMLSelect disabled={disabled} value={recipient.functionId ?? ""} onChange={(event) => onChange({ source: "function", functionId: event.currentTarget.value })}>
          <option value="">{i18n.t("actionTypeWizard.selectFunction")}</option>
          {recipient.functionId && !functions.some((definition) => definition.id === recipient.functionId) ? (
            <option value={recipient.functionId}>{recipient.functionId}</option>
          ) : null}
          {functions.map((definition) => (
            <option key={definition.id} value={definition.id}>{actionTypeFunctionLabel(definition)} ({definition.version})</option>
          ))}
        </HTMLSelect>
      ) : null}
      <Button disabled={disabled} icon="cross" minimal small onClick={onRemove} />
    </div>
  );
}

function sideEffectMode(effect: ActionEffectDefinition, i18n: ReturnType<typeof useI18n>): string {
  if (effect.kind === "notify") return i18n.t("actionDetail.sideEffects.notification");
  return effect.webhook?.mode === "writeback"
    ? i18n.t("actionDetail.sideEffects.writeback")
    : i18n.t("actionDetail.sideEffects.bestEffort");
}

function recipientSummary(recipient: ActionNotificationRecipientDefinition): string {
  if (recipient.source === "static") return [...(recipient.userIds ?? []), ...(recipient.groupIds ?? [])].join(", ");
  return recipient.parameterId
    || recipient.functionId
    || [recipient.objectParameterId, recipient.objectPropertyId].filter(Boolean).join(".")
    || recipient.source;
}

function csv(value: string): string[] {
  return [...new Set(value.split(",").map((item) => item.trim()).filter(Boolean))];
}
