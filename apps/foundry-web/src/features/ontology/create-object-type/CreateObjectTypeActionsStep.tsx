import { Callout, Icon } from "@blueprintjs/core";
import type { MessageKey } from "../../../i18n";
import { useI18n } from "../../../i18n/context";
import type { ActionSubmitterScope, GeneratedActionKind } from "../../../shared/types";
import { submitterDetailKeys, submitterLabelKeys } from "./CreateObjectTypeModel";

type GeneratedActionOption = {
  kind: GeneratedActionKind;
  icon: string;
  title: string;
  description: string;
};

type SubmitterScopeOption = {
  scope: ActionSubmitterScope;
  icon: string;
  principalId: string;
  label?: string;
  labelKey: MessageKey;
};

type CreateObjectTypeActionsStepProps = {
  generatedActionKinds: GeneratedActionKind[];
  generatedActionOptions: GeneratedActionOption[];
  submitterPrincipalId: string;
  submitterScope: ActionSubmitterScope;
  submitterScopes: SubmitterScopeOption[];
  submittingActionsOpen: boolean;
  onGeneratedActionToggle: (kind: GeneratedActionKind) => void;
  onSubmitterPrincipalIdChange: (principalId: string) => void;
  onSubmitterScopeSelect: (scope: ActionSubmitterScope) => void;
  onSubmittingActionsOpenChange: (open: boolean) => void;
};

export function CreateObjectTypeActionsStep({
  generatedActionKinds,
  generatedActionOptions,
  submitterPrincipalId,
  submitterScope,
  submitterScopes,
  submittingActionsOpen,
  onGeneratedActionToggle,
  onSubmitterPrincipalIdChange,
  onSubmitterScopeSelect,
  onSubmittingActionsOpenChange
}: CreateObjectTypeActionsStepProps) {
  const i18n = useI18n();
  const submitterScopeChoices: SubmitterScopeOption[] = (["organization", "group", "user"] as const).map((scope) => ({
    scope,
    icon: scope === "organization" ? "office" : scope === "group" ? "people" : "user",
    principalId: submitterScopes.find((item) => item.scope === scope)?.principalId ?? "",
    labelKey: submitterLabelKeys[scope]
  }));
  const principalOptions = submitterScopes.filter((item) => item.scope === submitterScope);

  return (
    <div className="object-wizard-stack object-wizard-actions-step">
      <div className="object-wizard-action-section">
        <label className="object-wizard-label object-wizard-label--inline">
          {i18n.t("objectWizard.generateActionSelect")}
          <Icon icon="help" />
        </label>
        <div className="object-wizard-generated-actions">
          {generatedActionOptions.map((action) => (
            <label className="object-wizard-generated-action" key={action.kind}>
              <input
                checked={generatedActionKinds.includes(action.kind)}
                type="checkbox"
                onChange={() => onGeneratedActionToggle(action.kind)}
              />
              <span className="object-wizard-action-icon">
                <Icon icon={action.icon as never} />
              </span>
              <span>
                <strong>{action.title}</strong>
                <small>{action.description}</small>
              </span>
            </label>
          ))}
        </div>
      </div>
      {!generatedActionKinds.length ? (
        <Callout icon="eye-open" intent="primary">
          {i18n.t("objectWizard.noGeneratedActions")}
        </Callout>
      ) : <div className="object-wizard-action-section">
        <label className="object-wizard-label">{i18n.t("objectWizard.chooseSubmitter")}</label>
        <div className="object-wizard-submitter-grid">
          {submitterScopeChoices.map((scope) => (
            <button
              className={submitterScope === scope.scope ? "object-wizard-submitter active" : "object-wizard-submitter"}
              key={scope.scope}
              onClick={() => onSubmitterScopeSelect(scope.scope)}
              type="button"
            >
              <span className="object-wizard-radio" aria-hidden="true" />
              <Icon icon={scope.icon as never} />
              <strong>{i18n.t(scope.labelKey)}</strong>
            </button>
          ))}
        </div>
        {principalOptions.length ? <div className="object-wizard-submitter-detail">
          <div className="object-wizard-submitter-main">
            <strong>{i18n.t(submitterDetailKeys[submitterScope])}</strong>
            <select value={submitterPrincipalId} onChange={(event) => onSubmitterPrincipalIdChange(event.currentTarget.value)}>
              {principalOptions.map((principal) => (
                <option key={principal.principalId} value={principal.principalId}>
                  {principal.label || principal.principalId}
                </option>
              ))}
            </select>
          </div>
          <button
            className="object-wizard-submitting-row"
            onClick={() => onSubmittingActionsOpenChange(!submittingActionsOpen)}
            type="button"
          >
            <span>
              <Icon icon="info-sign" />
              <strong>{i18n.t("objectWizard.submittingActions")}</strong>
            </span>
            <Icon icon={submittingActionsOpen ? "chevron-up" : "chevron-down"} />
          </button>
          {submittingActionsOpen ? (
            <p className="object-wizard-submitting-detail">{i18n.t("objectWizard.submittingActionsDescription")}</p>
          ) : null}
        </div> : (
          <Callout icon="warning-sign" intent="warning">
            {i18n.t("objectWizard.noActionSubmitters")}
          </Callout>
        )}
      </div>}
    </div>
  );
}
