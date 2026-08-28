import { useEffect, useMemo, useState } from "react";
import {
  Button,
  Callout,
  FormGroup,
  HTMLSelect,
  InputGroup,
  Intent,
  NumericInput,
  Tag
} from "@blueprintjs/core";
import type {
  PipelineEventReplaySourceDeclaration,
  PipelineEventReplaySourceGovernanceItem,
  PipelineEventReplaySourceLifecycleAction
} from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import { useVisibilityAwarePolling } from "../../../shared/useVisibilityAwarePolling";
import type { PipelineLocalOutputRecord } from "../core/pipelineTypes";

interface EventReplayFormState {
  action: PipelineEventReplaySourceLifecycleAction;
  mode: PipelineEventReplaySourceDeclaration["mode"];
  payloadMode: PipelineEventReplaySourceDeclaration["payloadMode"];
  eventTimeColumnKey: string;
  completenessWatermarkColumnKey: string;
  objectIdentityColumnKeys: string;
  sequenceColumnKey: string;
  operationColumnKey: string;
  allowedUse: PipelineEventReplaySourceDeclaration["allowedUse"];
  licencePolicyId: string;
  licenceGrantId: string;
  licenceValidFrom: string;
  licenceValidityMode: "fixed_term" | "perpetual";
  licenceValidUntil: string;
  retentionPolicyId: string;
  retentionMode: PipelineEventReplaySourceDeclaration["sourceContract"]["retention"]["mode"];
  retentionStartColumnKey: string;
  minimumRetentionDays: number;
}

export function PipelineEventReplaySourcePanel({
  i18n,
  output,
  onApplyLifecycle,
  onRequestApproval,
  onReviewGovernance
}: {
  i18n: I18nApi;
  output: PipelineLocalOutputRecord;
  onApplyLifecycle: (
    outputId: string,
    action: PipelineEventReplaySourceLifecycleAction,
    declaration: PipelineEventReplaySourceDeclaration,
    approvalId: string
  ) => Promise<void>;
  onRequestApproval: (
    outputId: string,
    action: PipelineEventReplaySourceLifecycleAction,
    declaration: PipelineEventReplaySourceDeclaration
  ) => Promise<string>;
  onReviewGovernance: (
    outputId: string,
    signal?: AbortSignal
  ) => Promise<PipelineEventReplaySourceGovernanceItem | null>;
}) {
  const initialState = useMemo(() => eventReplayFormState(output), [output]);
  const [form, setForm] = useState(initialState);
  const [approvalId, setApprovalId] = useState("");
  const [requesting, setRequesting] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [governance, setGovernance] = useState<PipelineEventReplaySourceGovernanceItem | null>(null);
  const [reviewing, setReviewing] = useState(false);
  useEffect(() => {
    setForm(initialState);
    setApprovalId("");
    setError(null);
  }, [initialState]);

  useVisibilityAwarePolling({
    enabled: true,
    intervalMs: 60_000,
    requestKey: output.id,
    poll: async (signal) => {
      setReviewing(true);
      try {
        const result = await onReviewGovernance(output.id, signal);
        if (!signal.aborted) setGovernance(result);
      } catch (reason) {
        if (!signal.aborted) {
          setError(reason instanceof Error ? reason.message : i18n.t("pipeline.eventReplay.reviewFailed"));
        }
      } finally {
        if (!signal.aborted) setReviewing(false);
      }
    }
  });

  const currentDeclaration = output.governance?.eventReplay;
  const registration = output.governance?.eventReplayRegistration;
  const active = Boolean(registration && registration.lifecycleStatus !== "revoked");
  const declaration = form.action === "revoke" && currentDeclaration
    ? currentDeclaration
    : eventReplayDeclarationFromForm(form);
  const formReady = eventReplayFormReady(form, output) && (form.action === "onboard" ? !active : active);
  const actions: PipelineEventReplaySourceLifecycleAction[] = active
    ? ["renew", "supersede", "revoke"]
    : ["onboard"];

  function update(patch: Partial<EventReplayFormState>) {
    setForm((current) => ({ ...current, ...patch }));
    setError(null);
  }

  async function requestApproval() {
    setRequesting(true);
    setError(null);
    try {
      setApprovalId(await onRequestApproval(output.id, form.action, declaration));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : i18n.t("pipeline.eventReplay.requestFailed"));
    } finally {
      setRequesting(false);
    }
  }

  async function applyLifecycle() {
    setApplying(true);
    setError(null);
    try {
      await onApplyLifecycle(output.id, form.action, declaration, approvalId.trim());
      setApprovalId("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : i18n.t("pipeline.eventReplay.applyFailed"));
    } finally {
      setApplying(false);
    }
  }

  return (
    <section className="pipeline-event-replay-source" aria-label={i18n.t("pipeline.eventReplay.title")}>
      <header>
        <div>
          <strong>{i18n.t("pipeline.eventReplay.title")}</strong>
          <small>{i18n.t("pipeline.eventReplay.description")}</small>
        </div>
        <Tag intent={active ? Intent.SUCCESS : registration?.lifecycleStatus === "revoked" ? Intent.DANGER : Intent.NONE} minimal>
          {active
            ? i18n.t("pipeline.eventReplay.status.active")
            : registration?.lifecycleStatus === "revoked"
              ? i18n.t("pipeline.eventReplay.status.revoked")
              : i18n.t("pipeline.eventReplay.status.notOnboarded")}
        </Tag>
      </header>

      {registration ? (
        <dl className="pipeline-event-replay-evidence">
          <div><dt>{i18n.t("pipeline.eventReplay.approvalId")}</dt><dd>{registration.approvalId ?? i18n.t("common.notAvailable")}</dd></div>
          <div><dt>{i18n.t("pipeline.eventReplay.approvedBy")}</dt><dd>{registration.approvedBy ?? i18n.t("common.notAvailable")}</dd></div>
          <div><dt>{i18n.t("pipeline.eventReplay.contractDigest")}</dt><dd><code>{registration.contractDigest.slice(0, 16)}</code></dd></div>
          <div><dt>{i18n.t("pipeline.eventReplay.history")}</dt><dd>{i18n.number(output.governance?.eventReplayRegistrationHistory?.length ?? 0)}</dd></div>
        </dl>
      ) : null}

      {governance ? (
        <Callout intent={governance.severity === "critical" ? Intent.DANGER : governance.severity === "warning" ? Intent.WARNING : Intent.SUCCESS}>
          <strong>{i18n.t(`pipeline.eventReplay.governance.${governance.status}`)}</strong>
          <span>{i18n.t("pipeline.eventReplay.lastReviewed", { time: governance.evaluatedAt })}</span>
          {governance.blockers.length ? <ul>{governance.blockers.map((blocker) => <li key={blocker}>{blocker}</li>)}</ul> : null}
        </Callout>
      ) : registration && !reviewing ? (
        <Callout intent={Intent.WARNING}>{i18n.t("pipeline.eventReplay.governanceMissing")}</Callout>
      ) : null}

      {error ? <Callout intent={Intent.DANGER}>{error}</Callout> : null}

      <div className="pipeline-event-replay-form">
        <FormGroup label={i18n.t("pipeline.eventReplay.action")}>
          <HTMLSelect
            fill
            value={form.action}
            onChange={(event) => update({ action: event.currentTarget.value as PipelineEventReplaySourceLifecycleAction })}
          >
            {actions.map((action) => <option key={action} value={action}>{i18n.t(`pipeline.eventReplay.action.${action}`)}</option>)}
          </HTMLSelect>
        </FormGroup>
        <FormGroup label={i18n.t("pipeline.eventReplay.mode")}>
          <HTMLSelect fill disabled={form.action === "revoke"} value={form.mode} onChange={(event) => update({ mode: event.currentTarget.value as EventReplayFormState["mode"] })}>
            <option value="append_events">{i18n.t("pipeline.eventReplay.mode.appendEvents")}</option>
            <option value="change_log">{i18n.t("pipeline.eventReplay.mode.changeLog")}</option>
          </HTMLSelect>
        </FormGroup>
        <FormGroup label={i18n.t("pipeline.eventReplay.payloadMode")}>
          <HTMLSelect fill disabled={form.action === "revoke"} value={form.payloadMode} onChange={(event) => update({ payloadMode: event.currentTarget.value as EventReplayFormState["payloadMode"] })}>
            <option value="full_object_state">{i18n.t("pipeline.eventReplay.payload.fullState")}</option>
            <option value="domain_event">{i18n.t("pipeline.eventReplay.payload.domainEvent")}</option>
          </HTMLSelect>
        </FormGroup>
        <ColumnSelect i18n={i18n} labelKey="pipeline.eventReplay.eventTime" output={output} value={form.eventTimeColumnKey} onChange={(eventTimeColumnKey) => update({ eventTimeColumnKey })} disabled={form.action === "revoke"} />
        <ColumnSelect i18n={i18n} labelKey="pipeline.eventReplay.watermark" output={output} value={form.completenessWatermarkColumnKey} onChange={(completenessWatermarkColumnKey) => update({ completenessWatermarkColumnKey })} disabled={form.action === "revoke"} />
        <FormGroup label={i18n.t("pipeline.eventReplay.identityColumns")}>
          <InputGroup disabled={form.action === "revoke"} value={form.objectIdentityColumnKeys} onChange={(event) => update({ objectIdentityColumnKeys: event.currentTarget.value })} placeholder={i18n.t("pipeline.eventReplay.identityPlaceholder")} />
        </FormGroup>
        <ColumnSelect allowEmpty i18n={i18n} labelKey="pipeline.eventReplay.sequence" output={output} value={form.sequenceColumnKey} onChange={(sequenceColumnKey) => update({ sequenceColumnKey })} disabled={form.action === "revoke"} />
        <ColumnSelect allowEmpty i18n={i18n} labelKey="pipeline.eventReplay.operation" output={output} value={form.operationColumnKey} onChange={(operationColumnKey) => update({ operationColumnKey })} disabled={form.action === "revoke"} />
        <FormGroup label={i18n.t("pipeline.eventReplay.allowedUse")}>
          <HTMLSelect fill disabled={form.action === "revoke"} value={form.allowedUse} onChange={(event) => update({ allowedUse: event.currentTarget.value as EventReplayFormState["allowedUse"] })}>
            <option value="operational_replay">{i18n.t("pipeline.eventReplay.use.operational")}</option>
            <option value="analytics_only">{i18n.t("pipeline.eventReplay.use.analytics")}</option>
            <option value="prohibited">{i18n.t("pipeline.eventReplay.use.prohibited")}</option>
          </HTMLSelect>
        </FormGroup>
        <FormGroup label={i18n.t("pipeline.eventReplay.licencePolicy")}>
          <InputGroup disabled={form.action === "revoke"} value={form.licencePolicyId} onChange={(event) => update({ licencePolicyId: event.currentTarget.value })} />
        </FormGroup>
        <FormGroup label={i18n.t("pipeline.eventReplay.licenceGrant")}>
          <InputGroup disabled={form.action === "revoke"} value={form.licenceGrantId} onChange={(event) => update({ licenceGrantId: event.currentTarget.value })} />
        </FormGroup>
        <FormGroup label={i18n.t("pipeline.eventReplay.validFrom")}>
          <InputGroup disabled={form.action === "revoke"} value={form.licenceValidFrom} onChange={(event) => update({ licenceValidFrom: event.currentTarget.value })} placeholder="ISO 8601" />
        </FormGroup>
        <FormGroup label={i18n.t("pipeline.eventReplay.validityMode")}>
          <HTMLSelect
            fill
            disabled={form.action === "revoke"}
            value={form.licenceValidityMode}
            onChange={(event) => update({
              licenceValidityMode: event.currentTarget.value as EventReplayFormState["licenceValidityMode"],
              ...(event.currentTarget.value === "perpetual" ? { licenceValidUntil: "" } : {})
            })}
          >
            <option value="fixed_term">{i18n.t("pipeline.eventReplay.validity.fixedTerm")}</option>
            <option value="perpetual">{i18n.t("pipeline.eventReplay.validity.perpetual")}</option>
          </HTMLSelect>
        </FormGroup>
        <FormGroup label={i18n.t("pipeline.eventReplay.validUntil")}>
          <InputGroup disabled={form.action === "revoke" || form.licenceValidityMode === "perpetual"} value={form.licenceValidUntil} onChange={(event) => update({ licenceValidUntil: event.currentTarget.value })} placeholder={form.licenceValidityMode === "perpetual" ? i18n.t("pipeline.eventReplay.validity.perpetual") : "ISO 8601"} />
        </FormGroup>
        <FormGroup label={i18n.t("pipeline.eventReplay.retentionPolicy")}>
          <InputGroup disabled={form.action === "revoke"} value={form.retentionPolicyId} onChange={(event) => update({ retentionPolicyId: event.currentTarget.value })} />
        </FormGroup>
        <FormGroup label={i18n.t("pipeline.eventReplay.retentionMode")}>
          <HTMLSelect fill disabled={form.action === "revoke"} value={form.retentionMode} onChange={(event) => update({ retentionMode: event.currentTarget.value as EventReplayFormState["retentionMode"] })}>
            <option value="append_only">{i18n.t("pipeline.eventReplay.retention.appendOnly")}</option>
            <option value="compacted_with_replay_guarantee">{i18n.t("pipeline.eventReplay.retention.compacted")}</option>
          </HTMLSelect>
        </FormGroup>
        <ColumnSelect i18n={i18n} labelKey="pipeline.eventReplay.retentionStart" output={output} value={form.retentionStartColumnKey} onChange={(retentionStartColumnKey) => update({ retentionStartColumnKey })} disabled={form.action === "revoke"} />
        <FormGroup label={i18n.t("pipeline.eventReplay.minimumRetentionDays")}>
          <NumericInput fill disabled={form.action === "revoke"} min={1} value={form.minimumRetentionDays || ""} onValueChange={(minimumRetentionDays) => update({ minimumRetentionDays })} />
        </FormGroup>
      </div>

      <Callout intent={Intent.PRIMARY} icon="endorsed">
        {i18n.t("pipeline.eventReplay.approvalFlow")}
      </Callout>
      <div className="pipeline-event-replay-actions">
        <Button disabled={!formReady || applying} icon="send-message" loading={requesting} onClick={() => void requestApproval()}>
          {i18n.t("pipeline.eventReplay.requestApproval")}
        </Button>
        <InputGroup value={approvalId} onChange={(event) => setApprovalId(event.currentTarget.value)} placeholder={i18n.t("pipeline.eventReplay.approvalIdPlaceholder")} />
        <Button disabled={!formReady || !approvalId.trim() || requesting} icon="tick-circle" intent={Intent.SUCCESS} loading={applying} onClick={() => void applyLifecycle()}>
          {i18n.t("pipeline.eventReplay.applyApproved")}
        </Button>
      </div>
    </section>
  );
}

function ColumnSelect({
  allowEmpty = false,
  disabled,
  i18n,
  labelKey,
  onChange,
  output,
  value
}: {
  allowEmpty?: boolean;
  disabled: boolean;
  i18n: I18nApi;
  labelKey: Parameters<I18nApi["t"]>[0];
  onChange: (value: string) => void;
  output: PipelineLocalOutputRecord;
  value: string;
}) {
  return (
    <FormGroup label={i18n.t(labelKey)}>
      <HTMLSelect fill disabled={disabled} value={value} onChange={(event) => onChange(event.currentTarget.value)}>
        {allowEmpty ? <option value="">{i18n.t("common.notAvailable")}</option> : null}
        {output.preview.columns.map((column) => <option key={column.key} value={column.key}>{column.label} · {column.key}</option>)}
      </HTMLSelect>
    </FormGroup>
  );
}

export function eventReplayFormState(output: PipelineLocalOutputRecord): EventReplayFormState {
  const declaration = output.governance?.eventReplay;
  const columns = output.preview.columns;
  const temporal = columns.filter((column) => /date|time|timestamp/i.test(column.type));
  const identity = columns.find((column) => !/date|time|timestamp/i.test(column.type)) ?? columns[0];
  return {
    action: output.governance?.eventReplayRegistration?.lifecycleStatus === "revoked" || !output.governance?.eventReplayRegistration ? "onboard" : "renew",
    mode: declaration?.mode ?? "change_log",
    payloadMode: declaration?.payloadMode ?? "full_object_state",
    eventTimeColumnKey: declaration?.eventTimeColumnKey ?? temporal[0]?.key ?? columns[0]?.key ?? "",
    completenessWatermarkColumnKey: declaration?.completenessWatermarkColumnKey ?? temporal[1]?.key ?? "",
    objectIdentityColumnKeys: declaration?.objectIdentityColumnKeys.join(", ") ?? identity?.key ?? "",
    sequenceColumnKey: declaration?.sequenceColumnKey ?? "",
    operationColumnKey: declaration?.operationColumnKey ?? "",
    allowedUse: declaration?.allowedUse ?? "operational_replay",
    licencePolicyId: declaration?.sourceContract.licence.policyId ?? "",
    licenceGrantId: declaration?.sourceContract.licence.grantId ?? "",
    licenceValidFrom: declaration?.sourceContract.licence.validFrom ?? "",
    licenceValidityMode: declaration?.sourceContract.licence.validityMode ?? "fixed_term",
    licenceValidUntil: declaration?.sourceContract.licence.validUntil ?? "",
    retentionPolicyId: declaration?.sourceContract.retention.policyId ?? "",
    retentionMode: declaration?.sourceContract.retention.mode ?? "append_only",
    retentionStartColumnKey: declaration?.sourceContract.retention.retentionStartColumnKey ?? temporal[2]?.key ?? "",
    minimumRetentionDays: declaration?.sourceContract.retention.minimumRetentionDays ?? 0
  };
}

export function eventReplayDeclarationFromForm(form: EventReplayFormState): PipelineEventReplaySourceDeclaration {
  return {
    mode: form.mode,
    payloadMode: form.payloadMode,
    eventTimeColumnKey: form.eventTimeColumnKey.trim(),
    completenessWatermarkColumnKey: form.completenessWatermarkColumnKey.trim(),
    objectIdentityColumnKeys: Array.from(new Set(form.objectIdentityColumnKeys.split(",").map((key) => key.trim()).filter(Boolean))),
    ...(form.sequenceColumnKey.trim() ? { sequenceColumnKey: form.sequenceColumnKey.trim() } : {}),
    ...(form.operationColumnKey.trim() ? { operationColumnKey: form.operationColumnKey.trim() } : {}),
    allowedUse: form.allowedUse,
    sourceContract: {
      version: 1,
      licence: {
        policyId: form.licencePolicyId.trim(),
        grantId: form.licenceGrantId.trim(),
        validFrom: form.licenceValidFrom.trim(),
        validityMode: form.licenceValidityMode,
        validUntil: form.licenceValidUntil.trim()
      },
      retention: {
        policyId: form.retentionPolicyId.trim(),
        mode: form.retentionMode,
        retentionStartColumnKey: form.retentionStartColumnKey.trim(),
        minimumRetentionDays: Math.trunc(form.minimumRetentionDays)
      }
    }
  };
}

export function eventReplayFormReady(form: EventReplayFormState, output: PipelineLocalOutputRecord): boolean {
  if (form.action === "revoke") return Boolean(output.governance?.eventReplay && output.governance?.eventReplayRegistration);
  const declaration = eventReplayDeclarationFromForm(form);
  const columnKeys = new Set(output.preview.columns.map((column) => column.key));
  const validFrom = Date.parse(declaration.sourceContract.licence.validFrom);
  const validUntil = Date.parse(declaration.sourceContract.licence.validUntil);
  const validityReady = declaration.sourceContract.licence.validityMode === "perpetual"
    ? !declaration.sourceContract.licence.validUntil
    : Number.isFinite(validUntil) && validUntil > validFrom;
  return declaration.allowedUse === "operational_replay" &&
    columnKeys.has(declaration.eventTimeColumnKey) &&
    columnKeys.has(declaration.completenessWatermarkColumnKey) &&
    declaration.objectIdentityColumnKeys.length > 0 &&
    declaration.objectIdentityColumnKeys.every((key) => columnKeys.has(key)) &&
    (declaration.mode !== "change_log" || Boolean(declaration.operationColumnKey && columnKeys.has(declaration.operationColumnKey))) &&
    (!declaration.sequenceColumnKey || columnKeys.has(declaration.sequenceColumnKey)) &&
    Boolean(declaration.sourceContract.licence.policyId && declaration.sourceContract.licence.grantId) &&
    Number.isFinite(validFrom) && validityReady &&
    Boolean(declaration.sourceContract.retention.policyId) &&
    columnKeys.has(declaration.sourceContract.retention.retentionStartColumnKey) &&
    declaration.sourceContract.retention.minimumRetentionDays > 0;
}
