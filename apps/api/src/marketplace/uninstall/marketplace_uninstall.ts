import { createHash } from "node:crypto";
import type {
  FoundryConfigDraftRecord
} from "#shared/foundry-config";
import type {
  MarketplaceInstallation,
  MarketplaceProduct,
  MarketplaceUninstallResource
} from "#shared/marketplace";
export class MarketplaceUninstallOwnershipError extends Error {
  readonly status = 409;
}

export function marketplaceUninstallId(installationId: string): string {
  const digest = createHash("sha256")
    .update(`marketplace-uninstall:${installationId}`)
    .digest("hex");
  return `marketplace-uninstall-${digest.slice(0, 40)}`;
}

export function marketplaceUninstallAuthorizationDraftId(
  installationId: string
): string {
  const digest = createHash("sha256")
    .update(`marketplace-uninstall-authorization:${installationId}`)
    .digest("hex");
  return `draft-marketplace-uninstall-${digest.slice(0, 40)}`;
}

export function marketplaceUninstallCleanupDraftId(
  installationId: string,
  attempt = 1
): string {
  const digest = createHash("sha256")
    .update(
      attempt > 1
        ? `marketplace-uninstall-cleanup:${installationId}:attempt:${attempt}`
        : `marketplace-uninstall-cleanup:${installationId}`
    )
    .digest("hex");
  return `draft-marketplace-cleanup-${digest.slice(0, 40)}`;
}

export function marketplaceOwnedUninstallResources(
  installation: MarketplaceInstallation,
  drafts: FoundryConfigDraftRecord[],
  product?: MarketplaceProduct
): MarketplaceUninstallResource[] {
  const byId = new Map(drafts.map((draft) => [draft.draftId, draft]));
  const resources: MarketplaceUninstallResource[] = [];
  for (const draftId of installation.generatedDraftIds) {
    const draft = byId.get(draftId);
    if (!draft) {
      throw new MarketplaceUninstallOwnershipError(
        `Marketplace uninstall cannot prove ownership because installation draft '${draftId}' is missing.`
      );
    }
    if (draft.projectId !== installation.projectId) {
      throw new MarketplaceUninstallOwnershipError(
        `Marketplace uninstall ownership scope mismatch for draft '${draftId}'.`
      );
    }
    if (draft.status !== "published") {
      throw new MarketplaceUninstallOwnershipError(
        `Marketplace uninstall requires published ownership evidence for draft '${draftId}'.`
      );
    }
    if (draft.kind === "workspace") {
      if (stringValue(draft.payload.installationId) !== installation.installationId) {
        throw new MarketplaceUninstallOwnershipError(
          `Marketplace uninstall manifest '${draftId}' is not owned by this installation.`
        );
      }
      continue;
    }
    if (draft.kind !== "ontology_object_type" && draft.kind !== "ontology" && draft.kind !== "action_type") {
      throw new MarketplaceUninstallOwnershipError(
        `Marketplace uninstall does not support owned draft kind '${draft.kind}'.`
      );
    }
    const marketplace = objectValue(draft.payload.marketplace);
    if (stringValue(marketplace?.installationId) !== installation.installationId) {
      throw new MarketplaceUninstallOwnershipError(
        `Marketplace uninstall draft '${draftId}' is not owned by this installation.`
      );
    }
    const link = draft.kind === "ontology"
      ? recordArray(draft.payload.links)[0]
      : undefined;
    const resourceId = draft.kind === "ontology"
      ? stringValue(link?.id)
      : stringValue(draft.payload.id);
    if (!resourceId) {
      throw new MarketplaceUninstallOwnershipError(
        `Marketplace uninstall draft '${draftId}' has no authoritative resource id.`
      );
    }
    resources.push({
      kind: draft.kind === "ontology" ? "ontology_link" : draft.kind,
      resourceId,
      resourceName: resourceLabel(link ?? draft.payload, resourceId),
      sourceDraftId: draftId,
      status: "pending"
    });
  }
  for (const state of installation.resourceStates ?? []) {
    if (state.kind !== "model" || state.status !== "registered") continue;
    const productResource = product?.resourceManifest?.resources.find((resource) =>
      resource.kind === state.kind && resource.resourceId === state.resourceId
    );
    resources.push({
      kind: "model",
      resourceId: state.resourceId,
      resourceName: productResource?.label ?? state.resourceId,
      status: "retained",
      reason: "Tenant-scoped AIP model registration is retained after uninstall because it may be shared across project installations; manage it through AIP Control."
    });
  }
  for (const folder of installation.folderStates ?? []) {
    if (folder.status !== "materialized") continue;
    resources.push({
      kind: "folder",
      resourceId: folder.targetFolderId,
      resourceName: folder.relativePath,
      status: "pending",
    });
  }
  for (const state of installation.resourceStates ?? []) {
    if (
      (state.kind !== "agent" && state.kind !== "chatbot")
      || state.status !== "materialized"
    ) {
      continue;
    }
    const resourceId = state.resolvedResourceId?.trim();
    if (!resourceId) {
      throw new MarketplaceUninstallOwnershipError(
        `Marketplace uninstall cannot prove ownership for ${state.kind} resource '${state.resourceId}'.`
      );
    }
    const productResource = product?.resourceManifest?.resources.find((resource) =>
      resource.kind === state.kind && resource.resourceId === state.resourceId
    );
    resources.push({
      kind: state.kind,
      resourceId,
      resourceName: productResource?.agent?.displayName ?? state.resourceId,
      status: "pending"
    });
  }
  for (const state of installation.resourceStates ?? []) {
    if (state.kind !== "function" || state.status !== "resolved") continue;
    const resourceId = state.resolvedResourceId?.trim();
    if (!resourceId) {
      throw new MarketplaceUninstallOwnershipError(
        `Marketplace uninstall cannot prove ownership for Function resource '${state.resourceId}'.`
      );
    }
    const productResource = product?.resourceManifest?.resources.find((resource) =>
      resource.kind === state.kind && resource.resourceId === state.resourceId
    );
    resources.push({
      kind: "function",
      resourceId,
      resourceName: productResource?.label ?? state.resourceId,
      status: "pending"
    });
  }
  for (const state of installation.resourceStates ?? []) {
    if (state.kind !== "workshop_module" || state.status !== "materialized") continue;
    const resourceId = state.resolvedResourceId?.trim();
    if (!resourceId) {
      throw new MarketplaceUninstallOwnershipError(
        `Marketplace uninstall cannot prove ownership for Workshop module '${state.resourceId}'.`
      );
    }
    const productResource = product?.resourceManifest?.resources.find((resource) =>
      resource.kind === state.kind && resource.resourceId === state.resourceId
    );
    resources.push({
      kind: "workshop_module",
      resourceId,
      resourceName: productResource?.label ?? state.resourceId,
      status: "pending"
    });
  }
  for (const state of installation.resourceStates ?? []) {
    if (state.kind !== "data_source" || state.status !== "materialized") continue;
    const resourceId = state.resolvedResourceId?.trim();
    if (!resourceId) {
      throw new MarketplaceUninstallOwnershipError(
        `Marketplace uninstall cannot prove ownership for Data Source '${state.resourceId}'.`
      );
    }
    const productResource = product?.resourceManifest?.resources.find((resource) =>
      resource.kind === state.kind && resource.resourceId === state.resourceId
    );
    resources.push({
      kind: "data_source",
      resourceId,
      resourceName: productResource?.label ?? state.resourceId,
      status: "pending"
    });
  }
  for (const state of installation.resourceStates ?? []) {
    if (state.kind !== "scenario" || state.status !== "materialized") continue;
    const resourceId = state.resolvedResourceId?.trim();
    if (!resourceId) {
      throw new MarketplaceUninstallOwnershipError(
        `Marketplace uninstall cannot prove ownership for Simulation scenario '${state.resourceId}'.`
      );
    }
    const productResource = product?.resourceManifest?.resources.find((resource) =>
      resource.kind === state.kind && resource.resourceId === state.resourceId
    );
    resources.push({
      kind: "scenario",
      resourceId,
      resourceName: productResource?.label ?? state.resourceId,
      status: "pending"
    });
  }
  for (const state of installation.resourceStates ?? []) {
    if (state.kind !== "code_template" || state.status !== "materialized") continue;
    const resourceId = state.resolvedResourceId?.trim();
    if (!resourceId) {
      throw new MarketplaceUninstallOwnershipError(
        `Marketplace uninstall cannot prove ownership for Code template '${state.resourceId}'.`
      );
    }
    const productResource = product?.resourceManifest?.resources.find((resource) =>
      resource.kind === state.kind && resource.resourceId === state.resourceId
    );
    resources.push({
      kind: "code_template",
      resourceId,
      resourceName: productResource?.label ?? state.resourceId,
      status: "pending"
    });
  }
  for (const state of installation.resourceStates ?? []) {
    if ((state.kind !== "media" && state.kind !== "document") || state.status !== "materialized") continue;
    const resourceId = state.resolvedResourceId?.trim();
    if (!resourceId) {
      throw new MarketplaceUninstallOwnershipError(
        `Marketplace uninstall cannot prove ownership for ${state.kind} '${state.resourceId}'.`
      );
    }
    const productResource = product?.resourceManifest?.resources.find((resource) =>
      resource.kind === state.kind && resource.resourceId === state.resourceId
    );
    resources.push({
      kind: state.kind,
      resourceId,
      resourceName: productResource?.label ?? state.resourceId,
      status: "pending"
    });
  }
  for (const state of installation.resourceStates ?? []) {
    if (state.kind !== "data_pipeline" || state.status !== "materialized") continue;
    const resourceId = state.resolvedResourceId?.trim();
    if (!resourceId) {
      throw new MarketplaceUninstallOwnershipError(
        `Marketplace uninstall cannot prove ownership for Pipeline '${state.resourceId}'.`
      );
    }
    const productResource = product?.resourceManifest?.resources.find((resource) =>
      resource.kind === state.kind && resource.resourceId === state.resourceId
    );
    resources.push({
      kind: "data_pipeline",
      resourceId,
      resourceName: productResource?.label ?? state.resourceId,
      status: "pending"
    });
  }
  for (const state of installation.resourceStates ?? []) {
    if (state.kind !== "developer_application" || state.status !== "materialized") continue;
    const resourceId = state.resolvedResourceId?.trim();
    if (!resourceId) {
      throw new MarketplaceUninstallOwnershipError(
        `Marketplace uninstall cannot prove ownership for Developer Application '${state.resourceId}'.`
      );
    }
    const productResource = product?.resourceManifest?.resources.find((resource) =>
      resource.kind === state.kind && resource.resourceId === state.resourceId
    );
    resources.push({
      kind: "developer_application",
      resourceId,
      resourceName: productResource?.label ?? state.resourceId,
      status: "pending"
    });
  }
  if (product?.runtimePlugin) {
    resources.push({
      kind: "runtime_plugin",
      resourceId: product.runtimePlugin.pluginId,
      resourceName: product.runtimePlugin.pluginId,
      status: "pending"
    });
  }
  return deduplicateResources(resources);
}

function deduplicateResources(
  resources: MarketplaceUninstallResource[]
): MarketplaceUninstallResource[] {
  const seen = new Set<string>();
  return resources.filter((resource) => {
    const key = `${resource.kind}:${resource.resourceId}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function resourceLabel(payload: Record<string, unknown>, fallback: string): string {
  const title = stringValue(payload.title);
  if (title) return title;
  const label = payload.label;
  if (typeof label === "string" && label.trim()) return label.trim();
  if (label && typeof label === "object") {
    const localized = stringValue((label as Record<string, unknown>).default);
    if (localized) return localized;
  }
  return fallback;
}

function objectValue(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function recordArray(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.filter((item): item is Record<string, unknown> => Boolean(objectValue(item)))
    : [];
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
