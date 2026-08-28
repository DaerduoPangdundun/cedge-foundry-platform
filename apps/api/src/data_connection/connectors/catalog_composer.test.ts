import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createPlatformSourceTypeCatalogConnectorAdapter } from "./built_in.js";
import { duplicateDataConnectionConnectorSourceTypeGaps } from "./catalog_composer.js";
import { createOpenApplyConnectorAdapter } from "./openapply/adapter.js";

describe("data connection connector catalog composer", () => {
  it("treats the platform source-type catalog plus one runtime adapter as one governed source type", async () => {
    const catalogAdapter = createPlatformSourceTypeCatalogConnectorAdapter();
    const runtimeAdapter = createOpenApplyConnectorAdapter();
    const adapterCatalogs = await Promise.all([catalogAdapter, runtimeAdapter].map(async (adapter) => ({
      adapter,
      catalog: await adapter.catalog("2026-08-09T00:00:00.000Z")
    })));

    assert.deepEqual(duplicateDataConnectionConnectorSourceTypeGaps(adapterCatalogs), []);
  });

  it("still reports two runtime adapters that claim the same source type", async () => {
    const first = createOpenApplyConnectorAdapter();
    const second = {
      ...createOpenApplyConnectorAdapter(),
      manifest: {
        ...first.manifest,
        id: "customer.openapply"
      }
    };
    const adapterCatalogs = await Promise.all([first, second].map(async (adapter) => ({
      adapter,
      catalog: await adapter.catalog("2026-08-09T00:00:00.000Z")
    })));

    assert.deepEqual(duplicateDataConnectionConnectorSourceTypeGaps(adapterCatalogs), [
      "Data Connection source type openapply-public-api was contributed by multiple connector adapters (platform.openapply, customer.openapply); first source type definition is active."
    ]);
  });
});
