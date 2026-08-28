import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MarketplaceFoundryProductInstallationsResponse } from "#shared/marketplace";

const { apiGet } = vi.hoisted(() => ({ apiGet: vi.fn() }));
vi.mock("../../../shared/api", () => ({ apiGet }));

import { loadCompleteFoundryProductInstallations } from "./FoundryProductsPanel";

describe("Foundry Products Control Panel inventory", () => {
  beforeEach(() => apiGet.mockReset());

  it("walks every cursor page without treating a page summary as enrollment totals", async () => {
    apiGet
      .mockResolvedValueOnce(page("installation-two", {
        installedAt: "2026-08-14T00:00:00.000Z",
        installationId: "installation-two",
      }))
      .mockResolvedValueOnce(page("installation-one"));

    const result = await loadCompleteFoundryProductInstallations();

    expect(result.installations.map((record) => record.installation.installationId)).toEqual([
      "installation-two",
      "installation-one",
    ]);
    expect(result.truncated).toBe(false);
    expect(apiGet).toHaveBeenCalledTimes(2);
    expect(apiGet.mock.calls[1]?.[0]).toContain("cursorInstallationId=installation-two");
  });

  it("rejects repeated cursors instead of looping indefinitely", async () => {
    const cursor = {
      installedAt: "2026-08-14T00:00:00.000Z",
      installationId: "installation-one",
    };
    apiGet.mockResolvedValue(page("installation-one", cursor));

    await expect(loadCompleteFoundryProductInstallations()).rejects.toThrow("repeated a cursor");
  });
});

function page(
  installationId: string,
  nextCursor?: MarketplaceFoundryProductInstallationsResponse["page"]["nextCursor"],
): MarketplaceFoundryProductInstallationsResponse {
  return {
    items: [{
      installation: {
        installationId,
        productId: "portable-product",
        productName: "Portable product",
        version: "1.0.0",
        projectId: "project-one",
        projectName: "Project One",
        status: "installed",
        installedAt: "2026-08-14T00:00:00.000Z",
        installedBy: "apollo",
        inputValues: {},
        generatedDraftIds: [],
      },
      management: {
        provider: "apollo",
        distributionId: "distribution-one",
        deliveryMode: "managed",
        maintenanceAuthority: "provider",
        providerInstallationId: installationId,
        lastChange: {
          changeId: `change-${installationId}`,
          kind: "install",
          status: "succeeded",
          changedAt: "2026-08-14T00:00:00.000Z",
        },
      },
      health: "healthy",
    }],
    page: { limit: 500, nextCursor: nextCursor ?? null },
    summary: { pageTotal: 1, managed: 1, artifact: 0, healthy: 1, inProgress: 0, failed: 0 },
  };
}
