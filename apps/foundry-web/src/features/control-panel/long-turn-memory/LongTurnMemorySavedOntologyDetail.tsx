import { Button, Callout, Icon, Intent, NonIdealState, Tag } from "@blueprintjs/core";
import type { Dispatch, SetStateAction } from "react";
import { useI18n } from "../../../i18n/context";
import { compactDateTimeLabel } from "../shared/utils";
import {
  AGENT_MEMORY_ACTION_NAV_ITEMS,
  AGENT_MEMORY_DEPENDENTS,
  AGENT_MEMORY_FORM_PARAMETERS
} from "./longTurnMemoryAgentMemoryActionModel";

export function LongTurnMemorySavedOntologyDetail({
  logicActionTypeApiName,
  logicActionTypeDescription,
  logicActionTypeTitle,
  ontologySavedAt,
  setLogicWorkspaceOpen
}: {
  logicActionTypeApiName: string;
  logicActionTypeDescription: string;
  logicActionTypeTitle: string;
  ontologySavedAt: string;
  setLogicWorkspaceOpen: Dispatch<SetStateAction<boolean>>;
}) {
  const i18n = useI18n();

  return (
<section className="aip-control-long-turn-saved-ontology-detail">
  <Callout intent={Intent.SUCCESS} icon="tick-circle" title={i18n.t("aipControl.longTurnMemory.ontologySaveToast")}>
    {i18n.t("aipControl.longTurnMemory.ontologySaveToastHint", { time: compactDateTimeLabel(ontologySavedAt) })}
  </Callout>
  <div className="aip-control-long-turn-action-detail-shell">
    <aside className="aip-control-long-turn-action-nav" aria-label={i18n.t("aipControl.longTurnMemory.actionTypeSections")}>
      <div className="aip-control-long-turn-action-nav-title">
        <Button icon="arrow-left" minimal small aria-label={i18n.t("common.back")} />
        <span className="control-panel-task-card-icon"><Icon icon="cube-add" /></span>
        <strong>{logicActionTypeTitle}</strong>
      </div>
      <nav>
        {AGENT_MEMORY_ACTION_NAV_ITEMS.map((item) => (
          <Button key={item.id} className={item.id === "overview" ? "is-active" : undefined} minimal>
            <Icon icon={item.icon} />
            <span>{i18n.t(item.labelKey)}</span>
            {item.badgeKey ? <Tag minimal intent={Intent.SUCCESS}>{i18n.t(item.badgeKey)}</Tag> : null}
          </Button>
        ))}
      </nav>
      <footer>
        <Icon icon="history" />
        <span>{i18n.t("aipControl.longTurnMemory.lastEditedBy")}</span>
      </footer>
    </aside>
    <div className="aip-control-long-turn-action-detail-main">
      <header>
        <div className="aip-control-long-turn-saved-title">
          <span className="control-panel-task-card-icon"><Icon icon="cube-add" /></span>
          <div>
            <strong>{logicActionTypeTitle}</strong>
            <span>{i18n.t("aipControl.longTurnMemory.actionTypeLabel")}</span>
          </div>
        </div>
        <div>
          <Button icon="cog" small>{i18n.t("aipControl.longTurnMemory.actionsMenu")}</Button>
          <Button icon="share" small onClick={() => setLogicWorkspaceOpen(true)}>{i18n.t("aipControl.longTurnMemory.openInMenu")}</Button>
        </div>
      </header>
      <div className="aip-control-long-turn-action-detail-grid">
        <section>
          <dl>
            <div>
              <dt>{i18n.t("aipControl.longTurnMemory.description")}</dt>
              <dd>{logicActionTypeDescription.trim() || i18n.t("aipControl.longTurnMemory.typeHere")}</dd>
            </div>
            <div>
              <dt>{i18n.t("aipControl.longTurnMemory.toolDescription")}</dt>
              <dd><em>{i18n.t("aipControl.longTurnMemory.noToolDescription")}</em></dd>
            </div>
            <div>
              <dt>{i18n.t("aipControl.longTurnMemory.contributors")}</dt>
              <dd><Tag minimal>GC</Tag></dd>
            </div>
            <div>
              <dt>{i18n.t("aipControl.longTurnMemory.ontology")}</dt>
              <dd>{i18n.t("aipControl.longTurnMemory.ontologizePublicOntology")}</dd>
            </div>
            <div>
              <dt>{i18n.t("aipControl.longTurnMemory.apiName")}</dt>
              <dd>{logicActionTypeApiName}</dd>
            </div>
          </dl>
        </section>
        <aside>
          <div>
            <span>{i18n.t("aipControl.longTurnMemory.status")}</span>
            <Tag minimal intent={Intent.WARNING} icon="lab-test">{i18n.t("aipControl.experimental")}</Tag>
          </div>
          <div>
            <span>RID</span>
            <strong>ri.actions.main.action-type.2...</strong>
          </div>
        </aside>
      </div>
      <section className="aip-control-long-turn-saved-flow">
        <header>
          <strong>{i18n.t("aipControl.longTurnMemory.actionTypeOverview")}</strong>
        </header>
        <div>
          <div className="aip-control-long-turn-saved-flow-tools">
            <Button icon="zoom-in" minimal />
            <Button icon="zoom-out" minimal />
            <Button icon="fullscreen" minimal />
          </div>
          <article>
            <h4>{i18n.t("aipControl.longTurnMemory.actionInput")}</h4>
            {AGENT_MEMORY_FORM_PARAMETERS.map((parameter) => (
              <span key={parameter.id}><Icon icon={parameter.icon} />{i18n.t(parameter.nameKey)}</span>
            ))}
          </article>
          <Icon icon="arrow-right" />
          <article>
            <h4>{i18n.t("aipControl.longTurnMemory.actionRules")}</h4>
            <strong>{i18n.t("aipControl.longTurnMemory.actionCreatesObject")}</strong>
            <p>{i18n.t("aipControl.longTurnMemory.actionSetsProperties")}</p>
          </article>
        </div>
      </section>
      <section className="aip-control-long-turn-dependents">
        <header>
          <strong>{i18n.t("aipControl.longTurnMemory.dependents")} <Tag minimal>0</Tag></strong>
        </header>
        <div>
          <nav>
            {AGENT_MEMORY_DEPENDENTS.map((dependent) => (
              <Button key={dependent.id} minimal>
                <Icon icon={dependent.icon} />
                <span>{i18n.t(dependent.labelKey)}</span>
                <Tag minimal>{dependent.count}</Tag>
              </Button>
            ))}
          </nav>
          <NonIdealState
            icon="search"
            title={i18n.t("aipControl.longTurnMemory.noAutomations")}
            description={i18n.t("aipControl.longTurnMemory.noAutomationsHint")}
          />
        </div>
      </section>
    </div>
  </div>
</section>
  );
}
