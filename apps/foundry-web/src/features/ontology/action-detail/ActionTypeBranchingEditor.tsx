import { Button, Callout, Checkbox, HTMLSelect, Icon, Switch, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../../../i18n/context";
import type { ActionType } from "../../../shared/types";
import {
  actionBranchingCapabilities,
  actionBranchingHasExternalRisk,
  editableActionBranchingPolicy,
  type GovernedActionBranchingPolicy
} from "./ActionTypeBranchingModel";
import { actionTypeBranchingRevisionPayload } from "./ActionTypeRevisionModel";
import "./ActionTypeBranchingEditor.css";

export function ActionTypeBranchingEditor({
  actionType,
  canEdit = true,
  onCreateActionTypeDraft
}: {
  actionType: ActionType;
  canEdit?: boolean;
  onCreateActionTypeDraft: (payload: Record<string, unknown>) => Promise<void>;
}) {
  const i18n = useI18n();
  const [policy, setPolicy] = useState(() => editableActionBranchingPolicy(actionType));
  const [acknowledged, setAcknowledged] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editsDisabled = saving || !canEdit;
  const capabilities = useMemo(() => actionBranchingCapabilities(actionType), [actionType]);
  const externalRisk = actionBranchingHasExternalRisk(policy);

  useEffect(() => {
    setPolicy(editableActionBranchingPolicy(actionType));
    setAcknowledged(false);
    setError(null);
  }, [actionType.id, actionType.version, actionType.draftId, actionType.branching]);

  function patchPolicy(patch: Partial<GovernedActionBranchingPolicy>) {
    setPolicy((current) => ({ ...current, ...patch }));
    setAcknowledged(false);
  }

  async function save() {
    if (externalRisk && !acknowledged) return;
    setSaving(true);
    setError(null);
    try {
      await onCreateActionTypeDraft(actionTypeBranchingRevisionPayload(actionType, policy));
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : String(saveError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="datasource-config-card action-type-branching-editor">
      <header>
        <span>
          <Icon icon="git-branch" />
          <strong>{i18n.t("actionDetail.branching.title")}</strong>
          <Tag intent={externalRisk ? "warning" : "success"} minimal>
            {i18n.t(externalRisk ? "actionDetail.branching.overridesEnabled" : "actionDetail.branching.failClosed")}
          </Tag>
        </span>
      </header>
      <Callout icon="git-branch" intent="primary">
        {i18n.t("actionDetail.branching.description")}
      </Callout>
      <div className="action-type-branching-editor__body">
        <div className="action-type-branching-editor__control">
          <span>
            <strong>{i18n.t("actionDetail.branching.webhooks")}</strong>
            <small>{i18n.t("actionDetail.branching.webhooksHelp")}</small>
          </span>
          <Tag minimal>{i18n.number(capabilities.webhooks)}</Tag>
          <Switch
            checked={policy.webhooks === "enabled"}
            disabled={editsDisabled}
            innerLabel={i18n.t("actionDetail.branching.disabled")}
            innerLabelChecked={i18n.t("actionDetail.branching.enabled")}
            onChange={(event) => patchPolicy({ webhooks: event.currentTarget.checked ? "enabled" : "disabled" })}
          />
        </div>

        <div className="action-type-branching-editor__control">
          <span>
            <strong>{i18n.t("actionDetail.branching.externalFunctions")}</strong>
            <small>{i18n.t("actionDetail.branching.externalFunctionsHelp")}</small>
          </span>
          <Tag minimal>
            {i18n.number(capabilities.functionsWithExternalCalls + capabilities.functionsWithUnknownExternalCalls)}
          </Tag>
          <Switch
            checked={policy.functionsWithExternalCalls === "enabled"}
            disabled={editsDisabled}
            innerLabel={i18n.t("actionDetail.branching.blocked")}
            innerLabelChecked={i18n.t("actionDetail.branching.enabled")}
            onChange={(event) => patchPolicy({
              functionsWithExternalCalls: event.currentTarget.checked ? "enabled" : "blocked"
            })}
          />
        </div>
        {capabilities.functionsWithUnknownExternalCalls ? (
          <Callout icon="shield" intent="warning">
            {i18n.t("actionDetail.branching.unknownFunctionCapability", {
              count: i18n.number(capabilities.functionsWithUnknownExternalCalls)
            })}
          </Callout>
        ) : null}

        <div className="action-type-branching-editor__control">
          <span>
            <strong>{i18n.t("actionDetail.branching.notifications")}</strong>
            <small>{i18n.t("actionDetail.branching.notificationsHelp")}</small>
          </span>
          <Tag minimal>{i18n.number(capabilities.notifications)}</Tag>
          <HTMLSelect
            disabled={editsDisabled}
            value={policy.notifications}
            onChange={(event) => patchPolicy({
              notifications: event.currentTarget.value as GovernedActionBranchingPolicy["notifications"]
            })}
          >
            <option value="disabled">{i18n.t("actionDetail.branching.notificationsDisabled")}</option>
            <option value="branch_owner">{i18n.t("actionDetail.branching.notificationsBranchOwner")}</option>
            <option value="default_recipients">{i18n.t("actionDetail.branching.notificationsDefaultRecipients")}</option>
          </HTMLSelect>
        </div>

        {capabilities.schedules ? (
          <Callout icon="time" intent="warning">
            {i18n.t("actionDetail.branching.schedulesBlocked", { count: i18n.number(capabilities.schedules) })}
          </Callout>
        ) : null}
        {externalRisk ? (
          <Callout icon="warning-sign" intent="danger" title={i18n.t("actionDetail.branching.externalRiskTitle")}>
            <p>{i18n.t("actionDetail.branching.externalRiskDescription")}</p>
            <Checkbox
              checked={acknowledged}
              disabled={editsDisabled}
              label={i18n.t("actionDetail.branching.acknowledgeExternalRisk")}
              onChange={(event) => setAcknowledged(event.currentTarget.checked)}
            />
          </Callout>
        ) : null}
        {error ? <Callout intent="danger">{error}</Callout> : null}
        <Button
          disabled={editsDisabled || (externalRisk && !acknowledged)}
          intent="primary"
          loading={saving}
          text={i18n.t("actionDetail.metadata.createDraft")}
          onClick={() => void save()}
        />
      </div>
    </section>
  );
}
