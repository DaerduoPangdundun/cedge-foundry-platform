import { randomUUID } from "node:crypto";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { RuntimePluginOperationLifecycle } from "../../core/runtime/plugins/platform_runtime_plugin_operations.js";
import type {
  MarketplaceActivationDraft,
  MarketplaceInstallRequest,
  MarketplaceInstallationActivation,
  MarketplaceProduct,
  MarketplaceRuntimeActivation,
} from "#shared/marketplace";
import { installPlatformPluginRegistryEntry } from "../../core/plugins/platform_plugin_registry.js";

const GOVERNED_REVIEW_DRAFT_KINDS = new Set([
  "ontology_object_type",
  "ontology",
  "action_type",
]);

export interface GeneratedMarketplaceDraft {
  draftId: string;
  kind: string;
}

function activationMode(request: MarketplaceInstallRequest) {
  return request.activationMode === "draft_only"
    ? ("draft_only" as const)
    : request.activationMode === "single_operator"
      ? ("single_operator" as const)
    : ("immediate" as const);
}

function draftPendingActivation(
  draft: GeneratedMarketplaceDraft,
  reason: string,
): MarketplaceActivationDraft {
  return {
    draftId: draft.draftId,
    kind: draft.kind,
    status: "pending_review",
    reason,
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export interface MarketplaceRuntimeActivationDependencies {
  persistence?: PlatformPersistenceService;
  runtimePluginOperations?: () => RuntimePluginOperationLifecycle | undefined;
}

export async function marketplaceRuntimeActivation(
  appRoot: string,
  product: MarketplaceProduct,
  dependencies: MarketplaceRuntimeActivationDependencies = {},
): Promise<MarketplaceRuntimeActivation> {
  const runtimePlugin = product.runtimePlugin;
  if (!runtimePlugin) return {
    status: "not_required" as const, capabilityIds: [], reason: "Product does not declare runtime plugin capabilities."
  };
  const capabilityIds = product.capabilityIds ?? [];
  try {
    const persistence = dependencies.persistence;
    if (!persistence?.withAdvisoryLock) throw new Error("Cross-instance registry locking is required for Marketplace activation.");
    const lifecycle = dependencies.runtimePluginOperations?.();
    const result = await installPlatformPluginRegistryEntry({
      appRoot,
      entry: {id: runtimePlugin.pluginId, module: runtimePlugin.module, exportName: runtimePlugin.exportName,
        enabled: true, activationScope: "marketplace", ...(runtimePlugin.moduleSha256 !== undefined ? {moduleSha256: runtimePlugin.moduleSha256} : {}),
        ...(runtimePlugin.descriptorVersion !== undefined ? {descriptorVersion: runtimePlugin.descriptorVersion} : {})},
      withRegistryLock: (key, task) => persistence.withAdvisoryLock!(key, task, {timeoutMs: 10_000}),
      validatePlugin: (plugin, entry) => {
        if (typeof plugin.version !== "string" || !plugin.version.trim()) throw new Error("Marketplace runtime plugins require an explicit descriptor version.");
        return lifecycle?.validatePlugin(plugin, entry);
      },
    });
    const entry = result.manifest.plugins.find(entry => entry.id === runtimePlugin.pluginId);
    const common = {capabilityIds, plugin: {...runtimePlugin,
      ...(entry?.moduleSha256 ? {moduleSha256: entry.moduleSha256} : {}),
      ...(entry?.descriptorVersion ? {descriptorVersion: entry.descriptorVersion} : {})}, registrySource: result.source,
      configuredPluginIds: result.manifest.plugins.map(plugin => plugin.id), loadedPluginIds: result.registry.plugins.map(plugin => plugin.id)};
    const loaded = result.registry.plugins.some(plugin => plugin.id === runtimePlugin.pluginId);
    const errors = result.registry.diagnostics.filter(diagnostic => diagnostic.level === "error"
      && (!diagnostic.pluginId || diagnostic.pluginId === runtimePlugin.pluginId));
    if (!loaded || errors.length) return {...common, status: "failed_registry_activation" as const,
      reason: errors.map(diagnostic => diagnostic.message).join("; ") || "The registered Marketplace plugin could not be loaded."};
    if (!lifecycle) return {...common, status: "requires_restart" as const,
      reason: "Plugin registration is persisted; a live runtime operation host is required before this installation can become active."};
    const receipt = (await lifecycle.activate(result.registry)).find(receipt => receipt.pluginId === runtimePlugin.pluginId);
    if (!receipt || receipt.status === "requires_restart") return {...common, status: "requires_restart" as const,
      operationApiNames: receipt?.operationApiNames ?? [], reason: receipt?.reason ?? "The current runtime has not composed this plugin's contributors."};
    if (receipt.status === "failed") return {...common, status: "failed_registry_activation" as const,
      operationApiNames: receipt.operationApiNames, reason: receipt.reason ?? "Live runtime activation failed."};
    return {...common, status: "active" as const, activationId: randomUUID(), operationApiNames: receipt.operationApiNames,
      reason: receipt.reason ?? "Plugin contributors are active in the current runtime; installation authorization starts after its record commits."};
  } catch (error) {
    return {status: "failed_registry_activation" as const, capabilityIds, plugin: runtimePlugin, reason: errorMessage(error)};
  }
}

export function marketplaceDraftOnlyRuntimeActivation(
  product: MarketplaceProduct,
) {
  return product.runtimePlugin
    ? {
        status: "requires_registry_activation" as const,
        capabilityIds: product.capabilityIds ?? [],
        plugin: product.runtimePlugin,
        reason:
          "Draft-only Marketplace installation did not activate the runtime plugin registry.",
      }
    : {
        status: "not_required" as const,
        capabilityIds: [],
        reason: "Product does not declare runtime plugin capabilities.",
      };
}

export function marketplaceDeferredRuntimeActivation(
  product: MarketplaceProduct,
) {
  return product.runtimePlugin
    ? {
        status: "requires_registry_activation" as const,
        capabilityIds: product.capabilityIds ?? [],
        plugin: product.runtimePlugin,
        reason:
          "Runtime activation is deferred until every governed installation draft is published.",
      }
    : {
        status: "not_required" as const,
        capabilityIds: [],
        reason: "Product does not declare runtime plugin capabilities.",
      };
}

export async function activateMarketplaceInstallationDrafts(
  product: MarketplaceProduct,
  drafts: GeneratedMarketplaceDraft[],
  request: MarketplaceInstallRequest,
): Promise<MarketplaceInstallationActivation> {
  const mode = activationMode(request);
  if (mode === "draft_only") {
    const runtime = marketplaceDraftOnlyRuntimeActivation(product);
    const pendingDrafts = drafts.map((draft) =>
      draftPendingActivation(
        draft,
        "Installation requested draft-only activation mode.",
      ),
    );
    return {
      mode,
      status: "draft_only",
      activeDraftIds: [],
      pendingDraftIds: pendingDrafts.map((draft) => draft.draftId),
      failedDraftIds: [],
      drafts: pendingDrafts,
      runtime,
    };
  }

  const runtime = marketplaceDeferredRuntimeActivation(product);
  const activationDrafts = drafts.map((draft) =>
    draftPendingActivation(
      draft,
      GOVERNED_REVIEW_DRAFT_KINDS.has(draft.kind)
        ? mode === "single_operator"
          ? "Single-operator policy must produce Action Test Run evidence before automatic publication."
          : "Governed Ontology and Action drafts require review before publication."
        : mode === "single_operator"
          ? "Single-operator policy will publish this installation output after validation."
          : "Draft is an installation manifest or package metadata and remains reviewable.",
    ),
  );
  const activeDraftIds = activationDrafts
    .filter((draft) => draft.status === "active")
    .map((draft) => draft.draftId);
  const pendingDraftIds = activationDrafts
    .filter((draft) => draft.status === "pending_review")
    .map((draft) => draft.draftId);
  const failedDraftIds = activationDrafts
    .filter((draft) => draft.status === "failed")
    .map((draft) => draft.draftId);

  return {
    mode,
    status: failedDraftIds.length
      ? "failed"
      : pendingDraftIds.length
        ? "pending_runtime_activation"
        : "active",
    activeDraftIds,
    pendingDraftIds,
    failedDraftIds,
    drafts: activationDrafts,
    runtime,
  };
}
