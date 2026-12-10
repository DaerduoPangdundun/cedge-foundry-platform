import { Button, Icon, Spinner, Tag } from "@blueprintjs/core";
import type { ReactNode } from "react";
import { EmptyState, Panel } from "../../../components/common";
import { lifecycleSteps } from "../../../shared/constants";
import { useI18n } from "../../../i18n/context";
import type { ActionType } from "../../../shared/types";
import { matchesQuery, statusIntent } from "../../../shared/utils";
import {
  actionDryRunSupported,
  actionName,
  actionTypeSourceKind,
  actionTypeSourcePresentation,
  actionWriteCapable
} from "../../../shared/action-type-model";
import "./ActionTypeRegistryPanel.css";

export function ActionTypeRegistryPanel({
  actionTypes,
  query,
  headerActions,
  registryLoaded,
  refreshing,
  onRefresh,
  onSelectAction
}: {
  actionTypes: ActionType[];
  query: string;
  headerActions?: ReactNode;
  registryLoaded: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  onSelectAction: (actionType: ActionType) => void;
}) {
  const i18n = useI18n();
  if (!registryLoaded) {
    return (
      <section className="ontology-action-registry" aria-label={i18n.t("managerNav.actionTypes")}>
        <Panel title={i18n.t("actions.runtimeRegistry")} icon="endorsed" headingAccessory={headerActions}>
          {refreshing ? <Spinner aria-label={i18n.t("common.loading")} size={24} /> : (
            <EmptyState
              action={<Button icon="refresh" onClick={onRefresh} text={i18n.t("ontology.retryLoad")} />}
              description={i18n.t("actions.unavailableDescription")}
              icon="offline"
              title={i18n.t("actions.unavailable")}
            />
          )}
        </Panel>
      </section>
    );
  }
  const visibleActionTypes = actionTypes.filter((action) => matchesQuery(query, action));
  const runtimeActionTypes = visibleActionTypes.filter((action) => actionTypeSourceKind(action) === "runtime_registry");
  const configOverlayActionTypes = visibleActionTypes.filter((action) => actionTypeSourceKind(action) !== "runtime_registry");

  return (
    <section className="ontology-action-registry" aria-label={i18n.t("managerNav.actionTypes")}>
      <ActionLifecycle actionTypes={runtimeActionTypes} headerActions={headerActions} />

      <Panel title={i18n.t("actions.runtimeRegistry")} icon="endorsed" className="ontology-action-registry__browser">
        <div className="ontology-action-registry__resource-list">
          {runtimeActionTypes.map((action) => (
            <ActionCatalogRow action={action} key={action.id} onSelectAction={onSelectAction} />
          ))}
        </div>
        {!runtimeActionTypes.length ? (
          <EmptyState
            title={i18n.t(query ? "ontology.catalog.noSearchResults" : "actions.noActions")}
            description={i18n.t(query ? "ontology.catalog.noSearchResultsDescription" : "actions.noActionsDescription")}
          />
        ) : null}
      </Panel>

      {configOverlayActionTypes.length ? (
        <Panel
          title={i18n.t("actions.configOverlays")}
          icon="endorsed"
          className="ontology-action-registry__browser ontology-action-registry__overlays"
          headingAccessory={<Tag minimal intent="warning">{i18n.number(configOverlayActionTypes.length)}</Tag>}
        >
          <small className="ontology-action-registry__overlay-description">
            {i18n.t("actions.configOverlaysDescription")}
          </small>
          <div className="ontology-action-registry__resource-list">
            {configOverlayActionTypes.map((action) => (
              <ActionCatalogRow action={action} key={action.id} onSelectAction={onSelectAction} />
            ))}
          </div>
        </Panel>
      ) : null}
    </section>
  );
}

function ActionCatalogRow({
  action,
  onSelectAction
}: {
  action: ActionType;
  onSelectAction: (actionType: ActionType) => void;
}) {
  const i18n = useI18n();
  const source = actionTypeSourcePresentation(action);
  const parameterCount = action.parameters?.length ?? 0;
  const objectTypeCount = action.objectTypes?.length ?? 0;
  return (
    <button className="ontology-action-resource-row" onClick={() => onSelectAction(action)} type="button">
      <span className="ontology-action-resource-row__icon">
        <Icon icon="flash" />
      </span>
      <span className="ontology-action-resource-row__identity">
        <strong>{actionName(action)}</strong>
        <code>{action.id}</code>
        <small>{action.description}</small>
      </span>
      <span className="ontology-action-resource-row__badges">
        <Tag minimal intent={statusIntent(source.status)}>
          {i18n.t(source.labelKey)}
        </Tag>
        <Tag minimal intent={statusIntent(action.draftStatus ?? action.riskLevel)}>
          {i18n.status(action.draftStatus ?? action.riskLevel ?? "unknown")}
        </Tag>
        <Tag minimal>{i18n.status(action.executionMode ?? "unknown")}</Tag>
      </span>
      <span className="ontology-action-resource-row__stats">
        <small>{i18n.t("actions.parameterCount", { count: i18n.number(parameterCount) })}</small>
        <small>{i18n.t("actions.objectTypeCount", { count: i18n.number(objectTypeCount) })}</small>
        <small>{action.approvalRequired ? i18n.t("actions.approvalRequired") : i18n.t("actions.approvalNotRequired")}</small>
      </span>
    </button>
  );
}

function ActionLifecycle({ actionTypes, headerActions }: { actionTypes: ActionType[]; headerActions?: ReactNode }) {
  const i18n = useI18n();
  const writeCount = actionTypes.filter((action) => actionWriteCapable(action)).length;
  const approvalCount = actionTypes.filter((action) => action.approvalRequired).length;
  const dryRunCount = actionTypes.filter((action) => actionDryRunSupported(action)).length;

  return (
    <Panel title={i18n.t("actions.lifecycle")} icon="timeline-line-chart" headingAccessory={headerActions}>
      <div className="ontology-action-registry__pipeline">
        {lifecycleSteps.map((step, index) => (
          <div className="ontology-action-registry__pipeline-step" key={step}>
            <span>{String(index + 1).padStart(2, "0")}</span>
            <strong>{i18n.t(step)}</strong>
            <small>
              {index < 2
                ? i18n.t("common.covered", { count: actionTypes.length })
                : index === 2
                  ? i18n.t("common.approvals", { count: approvalCount })
                  : index === 3
                    ? i18n.t("common.dryRuns", { count: dryRunCount })
                    : i18n.t("common.writeActions", { count: writeCount })}
            </small>
          </div>
        ))}
      </div>
    </Panel>
  );
}
