import { Button, Callout, HTMLSelect, Icon, Spinner, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../../i18n/context";
import type { ActionParameter } from "../../../../shared/types";
import type { WriteProposalRecord } from "#shared/actions";
import { actionTitle, mapActionOperatorParameters } from "../../model/actions/mapActions";
import type { MapSelection } from "../../model/shared/mapTypes";
import { useMapActionRuntime } from "../../runtime/hooks/useMapActionRuntime";

export function MapObjectActions({
  actionParameterDefaults,
  availableActionIds,
  onActionApplied,
  projectId,
  selection
}: {
  actionParameterDefaults?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  availableActionIds?: readonly string[];
  onActionApplied?: (proposal: WriteProposalRecord) => void;
  projectId?: string;
  selection: MapSelection;
}) {
  const i18n = useI18n();
  const runtime = useMapActionRuntime({
    actionParameterDefaults,
    availableActionIds,
    onActionApplied,
    projectId,
    selection
  });
  const parameters = runtime.selectedAction && runtime.preflight.status === "ready"
    ? mapActionOperatorParameters(runtime.selectedAction, runtime.preflight.response)
    : [];
  const blocked = runtime.preflight.status !== "ready"
    || runtime.preflight.response.status === "blocked";

  if (!runtime.registryLoading && !runtime.registryError && !runtime.actions.length) {
    return null;
  }

  return (
    <section className="map-object-actions" aria-label={i18n.t("map.actions")}>
      <header className="map-object-actions__header">
        <span>
          <Icon icon="endorsed" />
          <strong>{i18n.t("map.actions")}</strong>
        </span>
        <Tag minimal>{runtime.actions.length}</Tag>
      </header>

      {runtime.registryLoading ? (
        <div className="map-object-actions__loading">
          <Spinner size={16} />
          <span>{i18n.t("map.loadingActions")}</span>
        </div>
      ) : runtime.registryError ? (
        <Callout compact intent="danger">{runtime.registryError}</Callout>
      ) : (
        <>
          {runtime.actions.length > 1 ? (
            <HTMLSelect
              fill
              value={runtime.selectedActionId}
              onChange={(event) => runtime.onSelectAction(event.currentTarget.value)}
            >
              {runtime.actions.map((action) => (
                <option key={action.id} value={action.id}>{actionTitle(action)}</option>
              ))}
            </HTMLSelect>
          ) : null}

          {runtime.selectedAction ? (
            <div className="map-object-actions__summary">
              <strong>{actionTitle(runtime.selectedAction)}</strong>
              <span>{runtime.selectedAction.description}</span>
              <div>
                <Tag minimal intent="warning">{i18n.t("map.proposalOnly")}</Tag>
                {runtime.selectedAction.approvalRequired ? (
                  <Tag minimal icon="lock">{i18n.t("map.approvalRequired")}</Tag>
                ) : null}
              </div>
            </div>
          ) : null}

          {runtime.preflight.status === "loading" ? (
            <div className="map-object-actions__loading">
              <Spinner size={16} />
              <span>{i18n.t("map.runningActionPreflight")}</span>
            </div>
          ) : runtime.preflight.status === "error" ? (
            <Callout compact intent="danger">{runtime.preflight.error}</Callout>
          ) : runtime.preflight.status === "ready" ? (
            <>
              <div className="map-object-actions__preflight">
                <Tag
                  minimal
                  intent={runtime.preflight.response.status === "blocked" ? "danger" : "success"}
                >
                  {i18n.t(`map.actionPreflight.${runtime.preflight.response.status}`)}
                </Tag>
                <small>{i18n.t("map.readOnlyPreflight")}</small>
              </div>
              {runtime.preflight.response.blockers.map((blocker) => (
                <Callout compact intent="danger" key={blocker}>{blocker}</Callout>
              ))}
              {parameters.length ? (
                <div className="map-object-actions__form">
                  {parameters.map((parameter) => (
                    <MapActionParameterField
                      key={parameter.id}
                      parameter={parameter}
                      value={runtime.drafts[parameter.id] ?? ""}
                      onChange={(value) => runtime.onDraftChange(parameter.id, value)}
                    />
                  ))}
                </div>
              ) : null}
              {runtime.submissionError ? (
                <Callout compact intent="danger">
                  {runtime.submissionError === "required_parameter_missing"
                    ? i18n.t("map.actionRequiredInput")
                    : runtime.submissionError}
                </Callout>
              ) : null}
              {runtime.proposal ? (
                <Callout compact intent="success" title={i18n.t("map.actionProposalCreated")}>
                  {runtime.proposal.proposalId}
                </Callout>
              ) : (
                <Button
                  fill
                  icon="endorsed"
                  intent="primary"
                  loading={runtime.submitting}
                  disabled={blocked}
                  text={i18n.t("map.createActionProposal")}
                  onClick={() => void runtime.onSubmitProposal()}
                />
              )}
            </>
          ) : null}
        </>
      )}
    </section>
  );
}

export function MapActionParameterField({
  parameter,
  value,
  onChange
}: {
  parameter: ActionParameter;
  value: string;
  onChange: (value: string) => void;
}) {
  const label = parameter.label || parameter.id;
  return (
    <label>
      <span>{label}{parameter.required ? <sup>*</sup> : null}</span>
      {parameter.type === "enum" ? (
        <HTMLSelect
          fill
          value={value}
          onChange={(event) => onChange(event.currentTarget.value)}
        >
          <option value="" />
          {(parameter.enumValues ?? []).map((option) => (
            <option key={option} value={option}>{option}</option>
          ))}
        </HTMLSelect>
      ) : parameter.type === "boolean" ? (
        <HTMLSelect
          fill
          value={value}
          onChange={(event) => onChange(event.currentTarget.value)}
        >
          <option value="" />
          <option value="true">true</option>
          <option value="false">false</option>
        </HTMLSelect>
      ) : parameter.type === "number" ? (
        <input
          className="bp6-input"
          type="number"
          value={value}
          onChange={(event) => onChange(event.currentTarget.value)}
        />
      ) : (
        <textarea
          rows={parameter.id.toLowerCase().includes("rationale") ? 3 : 2}
          value={value}
          onChange={(event) => onChange(event.currentTarget.value)}
        />
      )}
      {parameter.description ? <small>{parameter.description}</small> : null}
    </label>
  );
}
