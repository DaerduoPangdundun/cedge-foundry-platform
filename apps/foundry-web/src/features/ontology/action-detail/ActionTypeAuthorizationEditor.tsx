import {
  Button,
  Callout,
  Checkbox,
  FormGroup,
  HTMLSelect,
  Icon,
  InputGroup,
  Tag
} from "@blueprintjs/core";
import type { ActionSecurityBoundaryDefinition } from "#shared/actions";
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../../../i18n/context";
import type { ActionType } from "../../../shared/types";
import {
  actionAuthorizationConfiguredCount,
  actionAuthorizationHasRetiredConfiguration,
  actionAuthorizationIssues,
  editableActionAuthorization,
  emptyActionSecurityBoundary,
  parseActionAuthorizationIdentifiers,
  type GovernedActionAuthorization
} from "./ActionTypeAuthorizationModel";
import { actionTypeAuthorizationRevisionPayload } from "./ActionTypeRevisionModel";

interface SecurityBoundaryDraft {
  classificationMode: "all" | "any";
  classificationMarkingIds: string;
  mandatoryMarkingIds: string;
  organizationIds: string;
}

interface AuthorizationDrafts {
  allowedGroups: string;
  approvalGroups: string;
  accessConstraintsEnabled: boolean;
  read: SecurityBoundaryDraft;
  write: SecurityBoundaryDraft;
}

export function ActionTypeAuthorizationEditor({
  actionType,
  canEdit = true,
  onCreateActionTypeDraft
}: {
  actionType: ActionType;
  canEdit?: boolean;
  onCreateActionTypeDraft: (payload: Record<string, unknown>) => Promise<void>;
}) {
  const i18n = useI18n();
  const [drafts, setDrafts] = useState(() => authorizationDrafts(editableActionAuthorization(actionType)));
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const editsDisabled = saving || !canEdit;
  const authorization = useMemo(() => authorizationFromDrafts(drafts), [drafts]);
  const issues = useMemo(() => actionAuthorizationIssues(authorization), [authorization]);
  const blockingIssues = issues.filter((issue) => issue.severity === "error");
  const configuredCount = actionAuthorizationConfiguredCount(authorization);

  useEffect(() => {
    setDrafts(authorizationDrafts(editableActionAuthorization(actionType)));
    setSaveError(null);
  }, [actionType.id, actionType.version, actionType.draftId]);

  async function saveAuthorization() {
    setSaving(true);
    setSaveError(null);
    try {
      await onCreateActionTypeDraft(actionTypeAuthorizationRevisionPayload(actionType, authorization));
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="datasource-config-card action-type-authorization-editor">
      <header>
        <span>
          <Icon icon="lock" />
          <strong>{i18n.t("actionDetail.authorization.title")}</strong>
          <Tag minimal>{i18n.number(configuredCount)}</Tag>
        </span>
      </header>
      <Callout icon="endorsed" intent="primary">
        {i18n.t("actionDetail.authorization.descriptionV2")}
      </Callout>
      {actionAuthorizationHasRetiredConfiguration(actionType) ? (
        <Callout icon="automatic-updates" intent="danger">
          {i18n.t("actionDetail.authorization.retiredConfigurationV2")}
        </Callout>
      ) : null}
      <div className="action-type-authorization-editor__body">
        <div className="action-type-authorization-editor__grid">
          <IdentifierField
            disabled={editsDisabled}
            id="action-authorization-allowedGroups"
            label={i18n.t("actionDetail.authorization.allowedGroups")}
            value={drafts.allowedGroups}
            onChange={(value) => setDrafts((current) => ({ ...current, allowedGroups: value }))}
          />
          <IdentifierField
            disabled={editsDisabled}
            id="action-authorization-approvalGroups"
            label={i18n.t("actionDetail.authorization.approvalGroups")}
            value={drafts.approvalGroups}
            onChange={(value) => setDrafts((current) => ({ ...current, approvalGroups: value }))}
          />
        </div>

        <div className="action-type-authorization-editor__access-toggle">
          <Checkbox
            checked={drafts.accessConstraintsEnabled}
            disabled={editsDisabled}
            label={i18n.t("actionDetail.authorization.accessConstraints")}
            onChange={(event) => setDrafts((current) => ({
              ...current,
              accessConstraintsEnabled: event.currentTarget.checked
            }))}
          />
          <small>{i18n.t("actionDetail.authorization.accessConstraintsHelp")}</small>
        </div>

        {drafts.accessConstraintsEnabled ? (
          <div className="action-type-authorization-editor__boundaries">
            <SecurityBoundaryEditor
              disabled={editsDisabled}
              kind="read"
              value={drafts.read}
              onChange={(read) => setDrafts((current) => ({ ...current, read }))}
            />
            <SecurityBoundaryEditor
              disabled={editsDisabled}
              kind="write"
              value={drafts.write}
              onChange={(write) => setDrafts((current) => ({ ...current, write }))}
            />
          </div>
        ) : null}

        {issues.map((issue) => (
          <Callout intent={issue.severity === "error" ? "danger" : "warning"} key={issue.code}>
            {i18n.t(
              issue.code === "read_write_declassification"
                ? "actionDetail.authorization.readWriteDeclassification"
                : "actionDetail.authorization.approvalGroupOutsideAllowed",
              { value: issue.values.join(", ") }
            )}
          </Callout>
        ))}
        {saveError ? <Callout intent="danger">{saveError}</Callout> : null}
        <Button
          disabled={editsDisabled || blockingIssues.length > 0}
          intent="primary"
          loading={saving}
          text={i18n.t("actionDetail.metadata.createDraft")}
          onClick={() => void saveAuthorization()}
        />
      </div>
    </section>
  );
}

function SecurityBoundaryEditor({
  disabled,
  kind,
  value,
  onChange
}: {
  disabled: boolean;
  kind: "read" | "write";
  value: SecurityBoundaryDraft;
  onChange: (value: SecurityBoundaryDraft) => void;
}) {
  const i18n = useI18n();
  return (
    <section className={`action-type-authorization-boundary action-type-authorization-boundary--${kind}`}>
      <header>
        <Icon icon={kind === "read" ? "eye-open" : "shield"} />
        <span>
          <strong>{i18n.t(kind === "read"
            ? "actionDetail.authorization.readSecurity"
            : "actionDetail.authorization.writeSecurity")}</strong>
          <small>{i18n.t(kind === "read"
            ? "actionDetail.authorization.readSecurityHelp"
            : "actionDetail.authorization.writeSecurityHelp")}</small>
        </span>
      </header>
      <FormGroup label={i18n.t("actionDetail.authorization.classificationMode")}>
        <HTMLSelect
          disabled={disabled}
          fill
          value={value.classificationMode}
          onChange={(event) => onChange({
            ...value,
            classificationMode: event.currentTarget.value as "all" | "any"
          })}
        >
          <option value="all">{i18n.t("actionDetail.authorization.classificationAll")}</option>
          <option value="any">{i18n.t("actionDetail.authorization.classificationAny")}</option>
        </HTMLSelect>
      </FormGroup>
      <IdentifierField
        disabled={disabled}
        id={`action-authorization-${kind}-classifications`}
        label={i18n.t("actionDetail.authorization.classificationMarkings")}
        value={value.classificationMarkingIds}
        onChange={(classificationMarkingIds) => onChange({ ...value, classificationMarkingIds })}
      />
      <IdentifierField
        disabled={disabled}
        id={`action-authorization-${kind}-mandatory`}
        label={i18n.t("actionDetail.authorization.mandatoryMarkings")}
        value={value.mandatoryMarkingIds}
        onChange={(mandatoryMarkingIds) => onChange({ ...value, mandatoryMarkingIds })}
      />
      <IdentifierField
        disabled={disabled}
        id={`action-authorization-${kind}-organizations`}
        label={i18n.t("actionDetail.authorization.organizations")}
        value={value.organizationIds}
        onChange={(organizationIds) => onChange({ ...value, organizationIds })}
      />
    </section>
  );
}

function IdentifierField({
  disabled,
  id,
  label,
  value,
  onChange
}: {
  disabled: boolean;
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const i18n = useI18n();
  return (
    <FormGroup helperText={i18n.t("actionDetail.authorization.identifierHelp")} label={label} labelFor={id}>
      <InputGroup
        disabled={disabled}
        id={id}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
    </FormGroup>
  );
}

function authorizationDrafts(authorization: GovernedActionAuthorization): AuthorizationDrafts {
  return {
    allowedGroups: authorization.allowedGroups.join(", "),
    approvalGroups: authorization.approvalGroups.join(", "),
    accessConstraintsEnabled: Boolean(authorization.accessConstraints),
    read: boundaryDraft(authorization.accessConstraints?.read ?? emptyActionSecurityBoundary()),
    write: boundaryDraft(authorization.accessConstraints?.write ?? emptyActionSecurityBoundary())
  };
}

function authorizationFromDrafts(drafts: AuthorizationDrafts): GovernedActionAuthorization {
  return {
    allowedGroups: parseActionAuthorizationIdentifiers(drafts.allowedGroups),
    approvalGroups: parseActionAuthorizationIdentifiers(drafts.approvalGroups),
    ...(drafts.accessConstraintsEnabled ? {
      accessConstraints: {
        enabled: true,
        version: "read-write-v1",
        read: boundaryFromDraft(drafts.read),
        write: boundaryFromDraft(drafts.write)
      }
    } : {})
  };
}

function boundaryDraft(boundary: ActionSecurityBoundaryDefinition): SecurityBoundaryDraft {
  return {
    classificationMode: boundary.classification.mode,
    classificationMarkingIds: boundary.classification.markingIds.join(", "),
    mandatoryMarkingIds: boundary.mandatoryMarkingIds.join(", "),
    organizationIds: boundary.organizationIds.join(", ")
  };
}

function boundaryFromDraft(draft: SecurityBoundaryDraft): ActionSecurityBoundaryDefinition {
  return {
    classification: {
      mode: draft.classificationMode,
      markingIds: parseActionAuthorizationIdentifiers(draft.classificationMarkingIds)
    },
    mandatoryMarkingIds: parseActionAuthorizationIdentifiers(draft.mandatoryMarkingIds),
    organizationIds: parseActionAuthorizationIdentifiers(draft.organizationIds)
  };
}
