import type {
  DataConnectionAgent,
  DataConnectionSource,
  DataConnectionSourceType,
  DataConnectionSync,
  DataConnectionWebhook
} from "#shared/data-connection";
import type {
  AgentPatch,
  SourcePatch,
  SourceTypePatch,
  SyncPatch,
  WebhookPatch
} from "./config_types.js";

export const DEFAULT_SOURCE_ID_ALIASES: Record<string, string> = {
  windchill: "source-windchill-wrs",
  "windchill-wrs": "source-windchill-wrs",
  postgres: "source-postgresql",
  postgresql: "source-postgresql",
  redis: "source-redis",
  s3: "source-s3",
  "rest-api": "source-rest-api",
  codebeamer: "source-codebeamer"
};

export function dataConnectionSourceIdAliases(overrides: Record<string, string> = {}): Record<string, string> {
  return { ...DEFAULT_SOURCE_ID_ALIASES, ...overrides };
}

function normalizeSourceId(id: string, aliases = dataConnectionSourceIdAliases()): string {
  return aliases[id] ?? id;
}

export function normalizeSourcePatch(patch: SourcePatch): SourcePatch {
  return { ...patch, id: normalizeSourceId(patch.id) };
}

export function normalizeSourceTypePatch(patch: SourceTypePatch): SourceTypePatch {
  return { ...patch };
}

export function normalizeSyncPatch(patch: SyncPatch): SyncPatch {
  return { ...patch };
}

export function normalizeAgentPatch(patch: AgentPatch): AgentPatch {
  return { ...patch };
}

export function normalizeWebhookPatch(patch: WebhookPatch): WebhookPatch {
  return { ...patch };
}

export function mergeSource(current: DataConnectionSource, patch: SourcePatch): DataConnectionSource {
  return {
    ...current,
    ...patch,
    id: current.id,
    health: patch.health
      ? {
          ...current.health,
          ...patch.health,
          diagnostics: patch.health.diagnostics ?? current.health.diagnostics
        }
      : current.health
  };
}

export function applyPatchesById<T extends { id: string }>(
  label: string,
  values: T[],
  patches: Array<Partial<T> & { id: string }> | undefined,
  errors: string[],
  merge: (current: T, patch: Partial<T> & { id: string }) => T = (current, patch) => ({ ...current, ...patch, id: current.id })
): T[] {
  if (!Array.isArray(patches) || !patches.length) return values;
  const byId = new Map(values.map((item) => [item.id, item]));
  for (const patch of patches) {
    const patchId = label === "sourcePatches" ? normalizeSourceId(patch.id) : patch.id;
    const normalizedPatch = patchId === patch.id ? patch : { ...patch, id: patchId };
    const current = byId.get(normalizedPatch.id);
    if (!current) {
      errors.push(`Data Connection ${label} references unknown id: ${normalizedPatch.id}`);
      continue;
    }
    byId.set(normalizedPatch.id, merge(current, normalizedPatch));
  }
  return Array.from(byId.values());
}

export type {
  DataConnectionAgent,
  DataConnectionSource,
  DataConnectionSourceType,
  DataConnectionSync,
  DataConnectionWebhook
};
