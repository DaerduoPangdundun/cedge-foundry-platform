import { Button, Icon, InputGroup, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../../i18n/context";
import type { DataConnectionRegistryResponse } from "../../../../shared/types";
import { dataConnectionText } from "../../i18n/dataConnectionI18n";
import { externalStackCardModels } from "../../source-creation/domain/sourceCreationModel";
import {
  statusTag,
  type BrowserItem,
  type TabId
} from "../../domain/dataConnectionModel";
import { useDataConnectionBrowserController } from "../../shared/controllers/useDataConnectionBrowserController";


export function ConnectionBrowser({
  activeItem,
  activeTab,
  items,
  localQuery,
  navigationLabel,
  registry,
  onLocalQueryChange,
  onSelect,
  onTabChange
}: {
  activeItem: BrowserItem | null;
  activeTab: TabId;
  items: BrowserItem[];
  localQuery: string;
  navigationLabel: string;
  registry: DataConnectionRegistryResponse;
  onLocalQueryChange: (query: string) => void;
  onSelect: (item: BrowserItem) => void;
  onTabChange: (tab: TabId) => void;
}) {
  const i18n = useI18n();
  const {
    browserView,
    emptyLabelKey,
    groupedItems,
    setBrowserView
  } = useDataConnectionBrowserController({
    activeTab,
    i18n,
    items,
    localQuery,
    registry
  });

  return (
    <aside className="dc-sidebar">
      <InputGroup
        leftIcon="search"
        onChange={(event) => onLocalQueryChange(event.currentTarget.value)}
        placeholder={i18n.t("dataConnection.searchSourcesPlaceholder")}
        rightElement={localQuery ? <Button icon="cross" minimal onClick={() => onLocalQueryChange("")} title={i18n.t("dataConnection.clearSearch")} /> : undefined}
        value={localQuery}
        />
      <nav className="dc-browser-view-tabs" aria-label={navigationLabel}>
        <button className={browserView === "modules" ? "active" : ""} onClick={() => setBrowserView("modules")} type="button">
          {i18n.t("dataConnection.browserModules")}
        </button>
        <button className={browserView === "workflows" ? "active" : ""} onClick={() => setBrowserView("workflows")} type="button">
          {i18n.t("dataConnection.browserWorkflows")}
        </button>
      </nav>
      {activeTab === "external" ? (
        <div className="dc-external-stack-list">
          {externalStackCardModels(registry).map((card, index) => (
            <button className={index === 0 ? "dc-external-row active" : "dc-external-row"} key={card.id} onClick={() => onTabChange("external")} type="button">
              <Icon icon={card.icon as never} />
              <span>
                <strong>{dataConnectionText(i18n, card.titleKey)}</strong>
                <small>{dataConnectionText(i18n, card.descriptionText)}</small>
              </span>
              <Tag minimal intent={card.statusIntent}>{dataConnectionText(i18n, card.statusKey)}</Tag>
            </button>
          ))}
        </div>
      ) : (
        <div className="dc-module-list">
          {groupedItems.map(([group, groupItems]) => (
            <section key={group}>
              <button className="dc-module-heading" type="button">
                <Icon icon={browserView === "modules" ? "folder-open" : "flow-linear"} />
                <span>{group}</span>
                <Tag minimal>{groupItems.length}</Tag>
              </button>
              {groupItems.map((item) => (
                <button
                  className={activeItem?.kind === item.kind && activeItem.id === item.id ? "dc-module-row active" : "dc-module-row"}
                  key={`${item.kind}-${item.id}`}
                  onClick={() => onSelect(item)}
                  type="button"
                >
                  <Icon icon={item.icon as never} />
                  <span>
                    <strong>{dataConnectionText(i18n, item.label)}</strong>
                    <small>{dataConnectionText(i18n, item.subtitle)}</small>
                  </span>
                  {statusTag(item.status, i18n.status(item.status))}
                </button>
              ))}
              {!groupItems.length ? <div className="dc-browser-empty">{i18n.t("dataConnection.noMatches")}</div> : null}
            </section>
          ))}
          {!items.length ? <div className="dc-browser-empty">{i18n.t(emptyLabelKey)}</div> : null}
        </div>
      )}
      <div className="dc-sidebar-summary">
        <span>{i18n.t("dataConnection.visibleSyncs", { count: registry.syncs.length })}</span>
        <span>{i18n.t("dataConnection.visibleAgents", { count: registry.agents.length })}</span>
        <span>{i18n.t("dataConnection.visibleWebhooks", { count: registry.webhooks.length })}</span>
      </div>
    </aside>
  );
}

