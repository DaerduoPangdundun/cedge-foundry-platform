import { Button, Tag } from "@blueprintjs/core";
import { useMemo, useRef } from "react";
import {
  useProductContextActions,
  useProductContextMenu
} from "../../../../components/layout/ProductContextActions";
import type { I18nApi } from "../../../../i18n";
import {
  tabIds,
  tabLabel,
  type TabId
} from "../../domain/dataConnectionModel";

export function DataConnectionTopBar({
  activeTab,
  dataConnectionTitle,
  i18n,
  onActivateTab,
  onOpenSourceCatalog,
  showMenu
}: {
  activeTab: TabId;
  dataConnectionTitle: string;
  i18n: I18nApi;
  onActivateTab: (tab: TabId) => void;
  onOpenSourceCatalog: () => void;
  showMenu: boolean;
}) {
  const handlersRef = useRef({ onActivateTab, onOpenSourceCatalog });
  handlersRef.current = { onActivateTab, onOpenSourceCatalog };

  const menu = useMemo(() => showMenu ? (
      <nav className="dc-top-tabs" aria-label={i18n.t("dataConnection.sourceTabsAria", { name: dataConnectionTitle })}>
        {tabIds.map((tab) => (
          <button className={activeTab === tab ? "active" : ""} key={tab} onClick={() => handlersRef.current.onActivateTab(tab)} type="button">
            {tabLabel(tab, i18n)}
          </button>
        ))}
      </nav>
  ) : false, [activeTab, dataConnectionTitle, i18n, showMenu]);

  const actions = useMemo(() => (
      <div className="dc-top-actions">
        <Tag minimal intent="success">{i18n.t("dataConnection.homePathsReady")}</Tag>
        <Button className="dc-new-source-action" icon="plus" onClick={() => handlersRef.current.onOpenSourceCatalog()} text={i18n.t("dataConnection.newSource")} title={i18n.t("dataConnection.connectorCatalog")} />
        <Button icon="help" minimal text={i18n.t("dataConnection.help")} title={i18n.t("dataConnection.help")} />
        <Button icon="refresh" minimal onClick={() => window.location.reload()} title={i18n.t("common.refresh")} />
      </div>
  ), [i18n]);

  useProductContextMenu(menu);
  useProductContextActions(actions);

  return null;
}
