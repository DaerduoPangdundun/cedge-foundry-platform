import type {
  MarketplaceActivationDraft,
  MarketplaceInstallRequest,
  MarketplaceInstallationActivation,
  MarketplaceProduct,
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

export async function marketplaceRuntimeActivation(
  appRoot: string,
  product: MarketplaceProduct,
) {
  const runtimePlugin = product.runtimePlugin;
  if (!runtimePlugin) {
    return {
      status: "not_required" as const,
      capabilityIds: [],
      reason: "Product does not declare runtime plugin capabilities.",
    };
  }
  const capabilityIds = product.capabilityIds ?? [];
  try {
    const result = await installPlatformPluginRegistryEntry({
      appRoot,
      entry: {
        id: runtimePlugin.pluginId,
        module: runtimePlugin.module,
        exportName: runtimePlugin.exportName,
        enabled: true,
      },
    });
    const loaded = result.registry.plugins.some(
      (plugin) => plugin.id === runtimePlugin.pluginId,
    );
    const errors = result.registry.diagnostics.filter(
      (diagnostic) => diagnostic.level === "error",
    );
    if (loaded && errors.length === 0) {
      return {
        status: "active" as const,
        capabilityIds,
        plugin: runtimePlugin,
        registrySource: result.source,
        configuredPluginIds: result.manifest.plugins.map((plugin) => plugin.id),
        loadedPluginIds: result.registry.plugins.map((plugin) => plugin.id),
        reason: `Runtime plugin ${runtimePlugin.pluginId} is enabled in ${result.source}.`,
      };
    }
    return {
      status: "failed_registry_activation" as const,
      capabilityIds,
      plugin: runtimePlugin,
      registrySource: result.source,
      configuredPluginIds: result.manifest.plugins.map((plugin) => plugin.id),
      loadedPluginIds: result.registry.plugins.map((plugin) => plugin.id),
      reason:
        errors.map((diagnostic) => diagnostic.message).join("; ") ||
        `Runtime plugin ${runtimePlugin.pluginId} was written to the registry but did not load.`,
    };
  } catch (error) {
    return {
      status: "failed_registry_activation" as const,
      capabilityIds,
      plugin: runtimePlugin,
      reason: errorMessage(error),
    };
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
