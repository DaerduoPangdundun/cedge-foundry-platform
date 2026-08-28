import { Button, Icon, InputGroup, Tag } from "@blueprintjs/core";
import { EmptyState } from "../../../../components/common";
import { useI18n } from "../../../../i18n/context";
import type { DataConnectionRegistryResponse } from "../../../../shared/types";
import { ConnectorLogo } from "../../source-creation";
import { activeTabItemCount, emptyWorkbenchSelectionCopy } from "./emptyStateModel";
import { dataConnectionText } from "../../i18n/dataConnectionI18n";
import {
  agentDisplayHost,
  agentDisplayName,
  agentDisplayRuntime,
  customerFacingConnectionTexts
} from "../../source-creation/domain/sourceCreationModel";
import {
  detailTabs,
  FactList,
  sourceIcon,
  statusTag,
  TagList,
  type Agent,
  type BrowserItem,
  type DetailTab,
  type SelectableKind,
  type Source,
  type SourceField,
  type Sync,
  type TabId,
  type Webhook
} from "../../domain/dataConnectionModel";
import { isRunnableSync } from "../../domain/dataConnectionOperationsModel";
import type { ActiveSourceDetailPanelData } from "../../domain/dataConnectionPreviewModel";


function SourceDetails({
  detailTab,
  fieldQuery,
  fields,
  sourceDetail,
  onDetailTab,
  onFieldQueryChange,
  onSelectRelated
}: {
  detailTab: DetailTab;
  fieldQuery: string;
  fields: SourceField[];
  sourceDetail: ActiveSourceDetailPanelData;
  onDetailTab: (tab: DetailTab) => void;
  onFieldQueryChange: (query: string) => void;
  onSelectRelated: (kind: SelectableKind, id: string) => void;
}) {
  const i18n = useI18n();
  return (
    <>
      <nav className="dc-detail-tabs">
        {detailTabs.map((tab) => (
          <button className={detailTab === tab ? "active" : ""} key={tab} onClick={() => onDetailTab(tab)} type="button">
            {tab === "columns"
              ? i18n.t("dataConnection.columnsCount", { count: fields.length })
              : tab === "relations"
                ? i18n.t("dataConnection.relationsCount", { count: sourceDetail.relationCount })
                : i18n.t("dataConnection.details")}
          </button>
        ))}
      </nav>
      {detailTab === "columns" ? (
        <div className="dc-column-list">
          <InputGroup
            leftIcon="filter"
            onChange={(event) => onFieldQueryChange(event.currentTarget.value)}
            placeholder={i18n.t("dataConnection.filterColumns")}
            rightElement={fieldQuery ? <Button icon="cross" minimal onClick={() => onFieldQueryChange("")} title={i18n.t("dataConnection.clearSearch")} /> : undefined}
            value={fieldQuery}
          />
          {fields.map((field) => (
            <button className="dc-column-row" key={`${field.origin}-${field.name}`} type="button">
              <span>
                <strong>{field.name}</strong>
                <small>{field.type} - {field.origin}</small>
              </span>
              <Tag minimal icon="link">{field.linked}</Tag>
            </button>
          ))}
          {!fields.length ? <div className="dc-browser-empty">{i18n.t("dataConnection.noColumns")}</div> : null}
        </div>
      ) : null}
      {detailTab === "relations" ? (
        <div className="dc-relation-list">
          {sourceDetail.syncs.map((sync) => (
            <button className="dc-relation-row" key={sync.id} onClick={() => onSelectRelated("sync", sync.id)} type="button">
              <Icon icon="flow-linear" />
              <span>
                <strong>{dataConnectionText(i18n, sync.name)}</strong>
                <small>{i18n.t("dataConnection.tabs.syncs")}</small>
              </span>
              {statusTag(sync.status, i18n.status(sync.status))}
            </button>
          ))}
          {sourceDetail.agents.map((agent) => (
            <button className="dc-relation-row" key={agent.id} onClick={() => onSelectRelated("agent", agent.id)} type="button">
              <Icon icon="console" />
              <span>
                <strong>{dataConnectionText(i18n, agentDisplayName(agent, sourceDetail.source ?? undefined))}</strong>
                <small>{i18n.t("dataConnection.tabs.agents")}</small>
              </span>
              {statusTag(agent.status, i18n.status(agent.status))}
            </button>
          ))}
          {sourceDetail.webhooks.map((webhook) => (
            <button className="dc-relation-row" key={webhook.id} onClick={() => onSelectRelated("webhook", webhook.id)} type="button">
              <Icon icon="exchange" />
              <span>
                <strong>{dataConnectionText(i18n, webhook.name)}</strong>
                <small>{i18n.t("dataConnection.tabs.webhooks")}</small>
              </span>
              {statusTag(webhook.status, i18n.status(webhook.status))}
            </button>
          ))}
        </div>
      ) : null}
      {detailTab === "details" ? (
        <div className="dc-detail-body">
          <FactList rows={sourceDetail.rows} />
          <section className="dc-detail-section">
            <h3>{i18n.t("dataConnection.capabilities")}</h3>
            <TagList emptyLabel={i18n.t("common.notAvailable")} items={sourceDetail.capabilities} intent="primary" />
          </section>
          <section className="dc-detail-section">
            <h3>{i18n.t("dataConnection.projectBindings")}</h3>
            <TagList emptyLabel={i18n.t("common.notAvailable")} items={sourceDetail.projectBindings} intent="primary" />
          </section>
          <section className="dc-detail-section">
            <h3>{i18n.t("dataConnection.ontologyMappings")}</h3>
            <TagList emptyLabel={i18n.t("common.notAvailable")} items={sourceDetail.ontologyDataSources} />
          </section>
          <section className="dc-detail-section">
            <h3>{i18n.t("dataConnection.diagnostics")}</h3>
            <TagList emptyLabel={i18n.t("dataConnection.noDiagnostics")} items={sourceDetail.diagnostics} intent="warning" />
          </section>
        </div>
      ) : null}
    </>
  );
}

export function DetailPane({
  activeItem,
  activeTab,
  activeSourceDetail,
  detailTab,
  fieldQuery,
  fields,
  registry,
  showConfiguration,
  onActivateConfig,
  onCheckAgent,
  onDetailTab,
  onFieldQueryChange,
  onOpenPlanner,
  onRunSync,
  onSelectRelated,
  onTestSource,
  onTestWebhook,
  onValidateConfig
}: {
  activeItem: BrowserItem | null;
  activeTab: TabId;
  activeSourceDetail: ActiveSourceDetailPanelData;
  detailTab: DetailTab;
  fieldQuery: string;
  fields: SourceField[];
  registry: DataConnectionRegistryResponse;
  showConfiguration: boolean;
  onActivateConfig: () => void;
  onCheckAgent: (agent: Agent) => void;
  onDetailTab: (tab: DetailTab) => void;
  onFieldQueryChange: (query: string) => void;
  onOpenPlanner: () => void;
  onRunSync: (sync: Sync) => void;
  onSelectRelated: (kind: SelectableKind, id: string) => void;
  onTestSource: (source: Source) => void;
  onTestWebhook: (webhook: Webhook) => void;
  onValidateConfig: () => void;
}) {
  const i18n = useI18n();

  if (showConfiguration) {
    return (
      <aside className="dc-detail-pane">
        <EmptyState title={i18n.t("dataConnection.tabs.externalStacks")} description={i18n.t("dataConnection.externalStacksSubtitle")} />
      </aside>
    );
  }

  if (!activeItem) {
    const emptyCopy = emptyWorkbenchSelectionCopy(activeTab, activeTabItemCount(activeTab, registry));
    return (
      <aside className="dc-detail-pane">
        <EmptyState title={i18n.t(emptyCopy.titleKey)} description={i18n.t(emptyCopy.descriptionKey)} />
      </aside>
    );
  }

  if (activeItem.kind === "source") {
    const source = activeItem.payload;
    return (
      <aside className="dc-detail-pane">
        <div className="dc-detail-title">
          <ConnectorLogo className="dc-detail-source-logo" icon={sourceIcon(source.kind)} iconUrl={source.iconUrl} />
          <div>
            <strong>{dataConnectionText(i18n, source.name)}</strong>
            <span>{dataConnectionText(i18n, source.description)}</span>
          </div>
          {statusTag(source.status, i18n.status(source.status))}
        </div>
        <div className="dc-detail-actions">
          <Button icon="pulse" onClick={() => onTestSource(source)} small text={i18n.t("dataConnection.testConnection")} />
          <Button icon="flow-linear" onClick={onOpenPlanner} small text={i18n.t("dataConnection.configureSyncs")} />
        </div>
        <SourceDetails
          detailTab={detailTab}
          fieldQuery={fieldQuery}
          fields={fields}
          sourceDetail={activeSourceDetail}
          onDetailTab={onDetailTab}
          onFieldQueryChange={onFieldQueryChange}
          onSelectRelated={onSelectRelated}
        />
      </aside>
    );
  }

  if (activeItem.kind === "sync") {
    const sync = activeItem.payload;
    return (
      <aside className="dc-detail-pane">
        <div className="dc-detail-title">
          <Icon icon="flow-linear" />
          <div>
            <strong>{dataConnectionText(i18n, sync.name)}</strong>
            <span>{dataConnectionText(i18n, sync.description)}</span>
          </div>
          {statusTag(sync.status, i18n.status(sync.status))}
        </div>
        <div className="dc-detail-actions">
          <Button disabled={!isRunnableSync(sync, activeSourceDetail.source)} icon="play" onClick={() => onRunSync(sync)} small text={i18n.t("dataConnection.runSyncNow")} />
          <Button icon="arrow-left" onClick={() => onSelectRelated("source", sync.sourceId)} small text={i18n.t("dataConnection.openSource")} />
        </div>
        <div className="dc-detail-body">
          <FactList
            rows={[
              [i18n.t("dataConnection.mode"), dataConnectionText(i18n, sync.mode)],
              [i18n.t("dataConnection.target"), dataConnectionText(i18n, sync.target)],
              [i18n.t("dataConnection.schedule"), dataConnectionText(i18n, sync.schedule)],
              [i18n.t("dataConnection.rows"), sync.rows ?? i18n.t("common.notReported")],
              [i18n.t("dataConnection.lastRunAt"), sync.lastRunAt ?? i18n.t("common.notReported")],
              [i18n.t("dataConnection.relatedSource"), activeSourceDetail.source?.name]
            ]}
          />
          <section className="dc-detail-section">
            <h3>{i18n.t("dataConnection.tools")}</h3>
            <TagList emptyLabel={i18n.t("common.notAvailable")} items={sync.tools} intent="primary" />
          </section>
          <section className="dc-detail-section">
            <h3>{i18n.t("dataConnection.blockers")}</h3>
            <TagList emptyLabel={i18n.t("dataConnection.noBlockers")} items={customerFacingConnectionTexts(sync.blockers)} intent="warning" />
          </section>
        </div>
      </aside>
    );
  }

  if (activeItem.kind === "agent") {
    const agent = activeItem.payload;
    return (
      <aside className="dc-detail-pane">
        <div className="dc-detail-title">
          <Icon icon="console" />
          <div>
            <strong>{dataConnectionText(i18n, agentDisplayName(agent, activeSourceDetail.source ?? undefined))}</strong>
            <span>{dataConnectionText(i18n, agentDisplayHost(agent))}</span>
          </div>
          {statusTag(agent.status, i18n.status(agent.status))}
        </div>
        <div className="dc-detail-actions">
          <Button icon="pulse" onClick={() => onCheckAgent(agent)} small text={i18n.t("dataConnection.checkAgent")} />
          <Button icon="arrow-left" onClick={() => onSelectRelated("source", agent.sourceId)} small text={i18n.t("dataConnection.openSource")} />
        </div>
        <div className="dc-detail-body">
          <FactList
            rows={[
              [i18n.t("dataConnection.runtime"), dataConnectionText(i18n, agentDisplayRuntime(agent))],
              [i18n.t("dataConnection.host"), dataConnectionText(i18n, agentDisplayHost(agent))],
              [i18n.t("dataConnection.relatedSource"), activeSourceDetail.source?.name]
            ]}
          />
          <section className="dc-detail-section">
            <h3>{i18n.t("dataConnection.capabilities")}</h3>
            <TagList emptyLabel={i18n.t("common.notAvailable")} items={agent.capabilities} intent="primary" />
          </section>
          <section className="dc-detail-section">
            <h3>{i18n.t("dataConnection.diagnostics")}</h3>
            <TagList emptyLabel={i18n.t("dataConnection.noDiagnostics")} items={customerFacingConnectionTexts(agent.diagnostics)} intent="warning" />
          </section>
        </div>
      </aside>
    );
  }

  if (activeItem.kind === "webhook") {
    const webhook = activeItem.payload;
    return (
      <aside className="dc-detail-pane">
        <div className="dc-detail-title">
          <Icon icon="exchange" />
          <div>
            <strong>{dataConnectionText(i18n, webhook.name)}</strong>
            <span>{dataConnectionText(i18n, webhook.description)}</span>
          </div>
          {statusTag(webhook.status, i18n.status(webhook.status))}
        </div>
        <div className="dc-detail-actions">
          <Button icon="pulse" onClick={() => onTestWebhook(webhook)} small text={i18n.t("dataConnection.testWebhook")} />
          <Button icon="arrow-left" onClick={() => onSelectRelated("source", webhook.sourceId)} small text={i18n.t("dataConnection.openSource")} />
        </div>
        <div className="dc-detail-body">
          <FactList
            rows={[
              [i18n.t("dataConnection.direction"), dataConnectionText(i18n, webhook.direction)],
              [i18n.t("dataConnection.endpointPolicy"), dataConnectionText(i18n, webhook.endpointPolicy)],
              [i18n.t("dataConnection.relatedSource"), activeSourceDetail.source?.name]
            ]}
          />
          <section className="dc-detail-section">
            <h3>{i18n.t("dataConnection.actionTypes")}</h3>
            <TagList emptyLabel={i18n.t("common.notAvailable")} items={webhook.actionTypes} intent="primary" />
          </section>
          <section className="dc-detail-section">
            <h3>{i18n.t("dataConnection.guardrails")}</h3>
            <TagList emptyLabel={i18n.t("common.notAvailable")} items={webhook.guardrails} intent="warning" />
          </section>
        </div>
      </aside>
    );
  }

  return null;
}

