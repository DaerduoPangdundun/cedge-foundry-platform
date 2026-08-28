import type { MessageKey } from "../../../../i18n";
import type { DataConnectionRegistryResponse } from "../../../../shared/types";
import type { TabId } from "../../domain/dataConnectionSelectionModel";

export type EmptyStateCopyKeys = {
  titleKey: MessageKey;
  descriptionKey: MessageKey;
};

const configuredEmptyCopyByTab: Partial<Record<TabId, EmptyStateCopyKeys & { browserLabelKey: MessageKey }>> = {
  sources: {
    browserLabelKey: "dataConnection.noSourcesConfigured",
    titleKey: "dataConnection.noSourcesConfigured",
    descriptionKey: "dataConnection.noSourcesConfiguredDescription"
  },
  syncs: {
    browserLabelKey: "dataConnection.noSyncContractsConfigured",
    titleKey: "dataConnection.noSyncContractsConfigured",
    descriptionKey: "dataConnection.noSyncContractsConfiguredDescription"
  },
  agents: {
    browserLabelKey: "dataConnection.noAgentsConfigured",
    titleKey: "dataConnection.noAgentsConfigured",
    descriptionKey: "dataConnection.noAgentsConfiguredDescription"
  },
  webhooks: {
    browserLabelKey: "dataConnection.noWebhooksConfigured",
    titleKey: "dataConnection.noWebhooksConfigured",
    descriptionKey: "dataConnection.noWebhooksConfiguredDescription"
  }
};

const selectedEmptyCopyByTab: Partial<Record<TabId, EmptyStateCopyKeys>> = {
  syncs: {
    titleKey: "dataConnection.noSyncContractSelected",
    descriptionKey: "dataConnection.selectSyncContractFromWorkbench"
  },
  agents: {
    titleKey: "dataConnection.noAgentSelected",
    descriptionKey: "dataConnection.selectAgentFromWorkbench"
  },
  webhooks: {
    titleKey: "dataConnection.noWebhookSelected",
    descriptionKey: "dataConnection.selectWebhookFromWorkbench"
  }
};

export function activeTabItemCount(activeTab: TabId, registry: DataConnectionRegistryResponse): number {
  if (activeTab === "sources") return registry.sources.length;
  if (activeTab === "syncs") return registry.syncs.length;
  if (activeTab === "agents") return registry.agents.length;
  if (activeTab === "webhooks") return registry.webhooks.length;
  return 0;
}

export function emptyBrowserLabelKey(activeTab: TabId, query: string, totalItems: number): MessageKey {
  if (query.trim().length) return "dataConnection.noMatches";
  if (totalItems === 0) {
    return configuredEmptyCopyByTab[activeTab]?.browserLabelKey ?? "dataConnection.noMatches";
  }
  return "dataConnection.noMatches";
}

export function emptyWorkbenchSelectionCopy(activeTab: TabId, totalItems: number): EmptyStateCopyKeys {
  if (totalItems === 0) {
    const configuredCopy = configuredEmptyCopyByTab[activeTab];
    if (configuredCopy) {
      return {
        titleKey: configuredCopy.titleKey,
        descriptionKey: configuredCopy.descriptionKey
      };
    }
  }
  return selectedEmptyCopyByTab[activeTab] ?? {
    titleKey: "dataConnection.noSourceSelected",
    descriptionKey: "dataConnection.selectFromWorkbench",
  };
}
