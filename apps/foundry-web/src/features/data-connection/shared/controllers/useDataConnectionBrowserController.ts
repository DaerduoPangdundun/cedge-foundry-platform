import { useMemo, useState } from "react";
import type { I18nApi } from "../../../../i18n";
import type { DataConnectionRegistryResponse } from "../../../../shared/types";
import {
  sourceMapById,
  type BrowserItem,
  type BrowserView,
  type TabId
} from "../../domain/dataConnectionModel";
import { dataConnectionText } from "../../i18n/dataConnectionI18n";
import { sourceDisplaySystem } from "../../source-creation/domain/sourceCreationModel";
import { activeTabItemCount, emptyBrowserLabelKey } from "../../panels/workbench/emptyStateModel";

export function useDataConnectionBrowserController({
  activeTab,
  i18n,
  items,
  localQuery,
  registry
}: {
  activeTab: TabId;
  i18n: I18nApi;
  items: BrowserItem[];
  localQuery: string;
  registry: DataConnectionRegistryResponse;
}) {
  const [browserView, setBrowserView] = useState<BrowserView>("modules");
  const sourceMap = useMemo(() => sourceMapById(registry.sources), [registry.sources]);
  const activeTabTotal = activeTabItemCount(activeTab, registry);
  const emptyLabelKey = emptyBrowserLabelKey(activeTab, localQuery, activeTabTotal);
  const groupedItems = useMemo(() => {
    const map = new Map<string, BrowserItem[]>();
    for (const item of items) {
      const source = sourceMap.get(item.sourceId);
      const key = browserView === "modules"
        ? activeTab === "sources" ? dataConnectionText(i18n, item.meta) : dataConnectionText(i18n, source ? sourceDisplaySystem(source) : i18n.t("common.notAvailable"))
        : item.kind === "source" ? i18n.status(item.status) : dataConnectionText(i18n, item.meta);
      map.set(key, [...(map.get(key) ?? []), item]);
    }
    return Array.from(map.entries());
  }, [activeTab, browserView, i18n, items, sourceMap]);

  return {
    browserView,
    emptyLabelKey,
    groupedItems,
    setBrowserView
  };
}

export type DataConnectionBrowserController = ReturnType<typeof useDataConnectionBrowserController>;
