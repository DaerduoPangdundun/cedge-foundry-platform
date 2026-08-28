import type {
  MarketplaceRemoteStoreGovernanceRecord,
  MarketplaceRemoteStorePolicyRequest
} from "../../../shared/types";

export type RemoteMarketplaceStorePolicyForm = {
  enabled: boolean;
  allowedGroupIds: Set<string>;
};

export function remoteMarketplaceStorePolicyForm(
  record: MarketplaceRemoteStoreGovernanceRecord
): RemoteMarketplaceStorePolicyForm {
  return {
    enabled: record.policy?.enabled ?? true,
    allowedGroupIds: new Set(record.policy?.allowedGroupIds ?? [])
  };
}

export function remoteMarketplaceStorePolicyRequest(
  form: RemoteMarketplaceStorePolicyForm
): MarketplaceRemoteStorePolicyRequest {
  return {
    enabled: form.enabled,
    allowedGroupIds: [...form.allowedGroupIds].sort()
  };
}

export function remoteMarketplaceStorePolicyChanged(
  record: MarketplaceRemoteStoreGovernanceRecord,
  form: RemoteMarketplaceStorePolicyForm
): boolean {
  const current = remoteMarketplaceStorePolicyRequest(remoteMarketplaceStorePolicyForm(record));
  const next = remoteMarketplaceStorePolicyRequest(form);
  return current.enabled !== next.enabled
    || (current.allowedGroupIds ?? []).join("\u001f") !== (next.allowedGroupIds ?? []).join("\u001f");
}
