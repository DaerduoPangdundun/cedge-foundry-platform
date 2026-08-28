import type {
  DataConnectionAgent,
  DataConnectionRegistryResponse,
  DataConnectionSource,
  DataConnectionSourceType,
  DataConnectionSync,
  DataConnectionWebhook
} from "#shared/data-connection";
import {
  applyPatchesById,
  dataConnectionSourceIdAliases,
  mergeSource,
  normalizeAgentPatch,
  normalizeSourcePatch,
  normalizeSourceTypePatch,
  normalizeSyncPatch,
  normalizeWebhookPatch
} from "./config_patch_model.js";
import { sanitizeDataConnectionGovernanceConfig } from "./config_governance_sanitizer.js";
import { validateDataConnectionDefinitions } from "./config_validation.js";
import type {
  AppliedDataConnectionConfig,
  DataConnectionGovernanceConfig,
  LoadedDataConnectionConfig,
  SourcePatch
} from "./config_types.js";

export interface ApplyDataConnectionConfigOptions {
  sourceIdAliases?: Record<string, string>;
}

export function applyDataConnectionConfig(
  loaded: LoadedDataConnectionConfig,
  builtInSourceTypes: DataConnectionSourceType[],
  builtInSources: DataConnectionSource[],
  builtInSyncs: DataConnectionSync[],
  builtInAgents: DataConnectionAgent[],
  builtInWebhooks: DataConnectionWebhook[],
  builtInGovernance: DataConnectionRegistryResponse["governance"],
  options: ApplyDataConnectionConfigOptions = {},
): AppliedDataConnectionConfig {
  const errors = [...loaded.errors];
  const warnings = [...loaded.warnings];
  const config = loaded.configured && !loaded.errors.length ? loaded.config : undefined;
  const sourceIdAliases = dataConnectionSourceIdAliases(options.sourceIdAliases);
  const configured = Boolean(config);
  if (!configured) {
    return {
      sources: [],
      sourceTypes: [],
      syncs: [],
      agents: [],
      webhooks: [],
      configuration: {
        configured: false,
        root: loaded.root,
        mode: "configuration_required",
        files: [{
          path: loaded.path,
          loaded: false,
          bytes: loaded.bytes,
          error: loaded.errors[0] ?? "Data Connection backend config is required."
        }],
        validation: {
          ok: false,
          errors: errors.length ? errors : ["Data Connection backend config is required."],
          warnings
        }
      },
      governance: builtInGovernance,
      configGaps: [],
      nextActions: []
    };
  }

  const sourceTypes = applyPatchesById<DataConnectionSourceType>(
    "sourceTypePatches",
    builtInSourceTypes,
    config?.sourceTypePatches?.map(normalizeSourceTypePatch),
    errors
  );
  const sources = applyPatchesById<DataConnectionSource>(
    "sourcePatches",
    builtInSources,
    config?.sourcePatches?.map((patch) => normalizeSourcePatch({
      ...patch,
      id: sourceIdAliases[patch.id] ?? patch.id
    })),
    errors,
    (current, patch) => mergeSource(current, patch as SourcePatch)
  );
  const syncs = applyPatchesById<DataConnectionSync>(
    "syncPatches",
    builtInSyncs,
    config?.syncPatches?.map(normalizeSyncPatch),
    errors
  );
  const agents = applyPatchesById<DataConnectionAgent>(
    "agentPatches",
    builtInAgents,
    config?.agentPatches?.map(normalizeAgentPatch),
    errors
  );
  const webhooks = applyPatchesById<DataConnectionWebhook>(
    "webhookPatches",
    builtInWebhooks,
    config?.webhookPatches?.map(normalizeWebhookPatch),
    errors
  );

  validateDataConnectionDefinitions(sourceTypes, sources, syncs, agents, webhooks, errors, warnings);
  const governanceConfig = sanitizeDataConnectionGovernanceConfig(config?.governance);
  validateDataConnectionGovernance(config?.governance, errors);

  return {
    sources,
    sourceTypes,
    syncs,
    agents,
    webhooks,
    configuration: {
      configured,
      root: loaded.root,
      mode: "configured_overlay",
      files: [{
        path: loaded.path,
        loaded: configured,
        bytes: loaded.bytes,
        error: loaded.errors[0]
      }],
      validation: {
        ok: errors.length === 0,
        errors,
        warnings
      },
      review: config?.review ?? (config?.owner ? { owner: config.owner } : undefined)
    },
    governance: {
      ...builtInGovernance,
      ...(governanceConfig ?? {})
    },
    configGaps: config?.gaps ?? [],
    nextActions: config?.nextActions ?? []
  };
}

function validateDataConnectionGovernance(
  governance: DataConnectionGovernanceConfig | undefined,
  errors: string[]
): void {
  if (!governance) return;
  if (governance.audit?.some((item) => item.includes(".platform"))) {
    errors.push("Data Connection governance audit must not reference .platform runtime paths.");
  }
  if (governance.writebackPolicy?.includes("PLATFORM_")) {
    errors.push("Data Connection governance writebackPolicy must not reference PLATFORM_* runtime flags.");
  }
  if (governance.credentialStorage?.includes("PLATFORM_")) {
    errors.push("Data Connection governance credentialStorage must not reference PLATFORM_* runtime flags.");
  }
}
