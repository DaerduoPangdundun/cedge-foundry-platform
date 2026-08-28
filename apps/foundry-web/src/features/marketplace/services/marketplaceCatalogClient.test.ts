import { describe, expect, it } from "vitest";
import type {
  MarketplaceCatalogResponse,
  MarketplaceInstallation
} from "../../../shared/types";
import { loadMarketplaceCatalogPages } from "./marketplaceCatalogClient";

describe("Marketplace catalog client", () => {
  it("walks bounded project catalog pages and merges installations deterministically", async () => {
    const paths: string[] = [];
    const cursor = {
      installedAt: "2026-06-05T00:00:00.000Z",
      installationId: "install-two"
    };
    const result = await loadMarketplaceCatalogPages("project-one", async (path) => {
      paths.push(path);
      return paths.length === 1
        ? catalog(
            [installation("install-two", "quality-pack")],
            { limit: 500, nextCursor: cursor }
          )
        : catalog(
            [installation("install-one", "connector-pack")],
            { limit: 500, nextCursor: null }
          );
    });

    expect(paths).toEqual([
      "/api/marketplace?limit=500&projectId=project-one",
      "/api/marketplace?limit=500&cursorInstalledAt=2026-06-05T00%3A00%3A00.000Z&cursorInstallationId=install-two&projectId=project-one"
    ]);
    expect(result.installations.map((item) => item.installationId)).toEqual([
      "install-two",
      "install-one"
    ]);
    expect(result.installationPage).toMatchObject({ limit: 500, nextCursor: null });
    expect(result.installationPage?.nextCursor).toBeNull();
  });

  it("stops pagination when its refresh is superseded", async () => {
    const controller = new AbortController();
    let requests = 0;

    await expect(loadMarketplaceCatalogPages(
      "project-one",
      async (_path, signal) => {
        requests += 1;
        expect(signal).toBe(controller.signal);
        controller.abort();
        return catalog(
          [installation("install-one", "quality-pack")],
          {
            limit: 500,
            nextCursor: {
              installedAt: "2026-06-05T00:00:00.000Z",
              installationId: "install-one"
            }
          }
        );
      },
      controller.signal
    )).rejects.toMatchObject({ name: "AbortError" });
    expect(requests).toBe(1);
  });
});

function catalog(
  installations: MarketplaceInstallation[],
  installationPage: NonNullable<MarketplaceCatalogResponse["installationPage"]>
): MarketplaceCatalogResponse {
  return {
    ok: true,
    kind: "marketplace_catalog",
    root: "test-marketplace",
    generatedAt: "2026-06-05T00:00:00.000Z",
    stores: [],
    products: [],
    installations,
    installationPage
  };
}

function installation(installationId: string, productId: string): MarketplaceInstallation {
  return {
    installationId,
    productId,
    productName: productId,
    version: "1.0.0",
    projectId: "project-one",
    projectName: "Project One",
    status: "installed",
    installedAt: "2026-06-05T00:00:00.000Z",
    installedBy: "tester",
    inputValues: {},
    generatedDraftIds: []
  };
}
