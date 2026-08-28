import { describe, expect, it } from "vitest";
import type { DataConnectionRegistryResponse } from "../../../../shared/types";
import { activeTabItemCount, emptyBrowserLabelKey, emptyWorkbenchSelectionCopy } from "./emptyStateModel";

describe("dataConnectionEmptyStateModel", () => {
  it("uses configured-empty copy for empty tabs", () => {
    expect(emptyBrowserLabelKey("sources", "", 0)).toBe("dataConnection.noSourcesConfigured");
    expect(emptyWorkbenchSelectionCopy("sources", 0)).toEqual({
      titleKey: "dataConnection.noSourcesConfigured",
      descriptionKey: "dataConnection.noSourcesConfiguredDescription"
    });
    expect(emptyBrowserLabelKey("syncs", "", 0)).toBe("dataConnection.noSyncContractsConfigured");
    expect(emptyWorkbenchSelectionCopy("syncs", 0)).toEqual({
      titleKey: "dataConnection.noSyncContractsConfigured",
      descriptionKey: "dataConnection.noSyncContractsConfiguredDescription"
    });
    expect(emptyBrowserLabelKey("agents", "", 0)).toBe("dataConnection.noAgentsConfigured");
    expect(emptyWorkbenchSelectionCopy("agents", 0)).toEqual({
      titleKey: "dataConnection.noAgentsConfigured",
      descriptionKey: "dataConnection.noAgentsConfiguredDescription"
    });
    expect(emptyBrowserLabelKey("webhooks", "", 0)).toBe("dataConnection.noWebhooksConfigured");
    expect(emptyWorkbenchSelectionCopy("webhooks", 0)).toEqual({
      titleKey: "dataConnection.noWebhooksConfigured",
      descriptionKey: "dataConnection.noWebhooksConfiguredDescription"
    });
  });

  it("keeps search-empty results separate from missing configuration", () => {
    expect(emptyBrowserLabelKey("sources", "postgres", 0)).toBe("dataConnection.noMatches");
    expect(emptyBrowserLabelKey("syncs", "hourly", 0)).toBe("dataConnection.noMatches");
    expect(emptyBrowserLabelKey("agents", "private", 0)).toBe("dataConnection.noMatches");
    expect(emptyBrowserLabelKey("webhooks", "approval", 0)).toBe("dataConnection.noMatches");
  });

  it("uses tab-specific copy when a tab has items but none is selected", () => {
    expect(emptyWorkbenchSelectionCopy("sources", 2)).toEqual({
      titleKey: "dataConnection.noSourceSelected",
      descriptionKey: "dataConnection.selectFromWorkbench"
    });
    expect(emptyWorkbenchSelectionCopy("syncs", 1)).toEqual({
      titleKey: "dataConnection.noSyncContractSelected",
      descriptionKey: "dataConnection.selectSyncContractFromWorkbench"
    });
    expect(emptyWorkbenchSelectionCopy("agents", 1)).toEqual({
      titleKey: "dataConnection.noAgentSelected",
      descriptionKey: "dataConnection.selectAgentFromWorkbench"
    });
    expect(emptyWorkbenchSelectionCopy("webhooks", 1)).toEqual({
      titleKey: "dataConnection.noWebhookSelected",
      descriptionKey: "dataConnection.selectWebhookFromWorkbench"
    });
  });

  it("counts registry items by active tab", () => {
    const registry = {
      sources: [{ id: "source-1" }],
      syncs: [{ id: "sync-1" }, { id: "sync-2" }],
      agents: [{ id: "agent-1" }, { id: "agent-2" }, { id: "agent-3" }],
      webhooks: [{ id: "webhook-1" }]
    } as DataConnectionRegistryResponse;

    expect(activeTabItemCount("sources", registry)).toBe(1);
    expect(activeTabItemCount("syncs", registry)).toBe(2);
    expect(activeTabItemCount("agents", registry)).toBe(3);
    expect(activeTabItemCount("webhooks", registry)).toBe(1);
    expect(activeTabItemCount("external", registry)).toBe(0);
  });
});
