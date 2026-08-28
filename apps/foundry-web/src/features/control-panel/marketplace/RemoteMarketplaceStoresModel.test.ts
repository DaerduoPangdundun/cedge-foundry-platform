import { describe, expect, it } from "vitest";
import type { MarketplaceRemoteStoreGovernanceRecord } from "../../../shared/types";
import {
  remoteMarketplaceStorePolicyChanged,
  remoteMarketplaceStorePolicyForm,
  remoteMarketplaceStorePolicyRequest
} from "./RemoteMarketplaceStoresModel";

describe("remote Marketplace store policy form", () => {
  it("defaults an unconfigured provider store to enabled for all groups", () => {
    const form = remoteMarketplaceStorePolicyForm(record());
    expect(remoteMarketplaceStorePolicyRequest(form)).toEqual({
      enabled: true,
      allowedGroupIds: []
    });
    expect(remoteMarketplaceStorePolicyChanged(record(), form)).toBe(false);
  });

  it("normalizes selected groups and detects a governed change", () => {
    const source = record({
      policy: {
        storeId: "remote-one",
        enabled: true,
        allowedGroupIds: ["group-one"],
        updatedAt: "2026-07-30T00:00:00.000Z",
        updatedBy: "admin"
      }
    });
    const form = remoteMarketplaceStorePolicyForm(source);
    form.allowedGroupIds.add("group-two");
    expect(remoteMarketplaceStorePolicyRequest(form)).toEqual({
      enabled: true,
      allowedGroupIds: ["group-one", "group-two"]
    });
    expect(remoteMarketplaceStorePolicyChanged(source, form)).toBe(true);
  });
});

function record(
  patch: Partial<MarketplaceRemoteStoreGovernanceRecord> = {}
): MarketplaceRemoteStoreGovernanceRecord {
  return {
    store: {
      storeId: "remote-one",
      name: "Remote one",
      description: "Provider store",
      kind: "remote",
      owner: "provider",
      productCount: 2,
      tags: [],
      updatedAt: "2026-07-30T00:00:00.000Z",
      remote: {
        provider: "Provider",
        syncStatus: "ready"
      }
    },
    effectiveEnabled: true,
    effectiveAudience: "all-groups",
    ...patch
  };
}
