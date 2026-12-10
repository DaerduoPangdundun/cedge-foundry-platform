export interface FreeApplicationGovernedActionBinding {
  key: string;
  actionTypeId: string;
  resourceId: string;
  version: string;
  evidenceFunctionKey: string;
  reviewDraftId?: string;
}

const record = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const identifier = (value: unknown): value is string => typeof value === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,239}$/u.test(value);

/** Explicit proposal capabilities. A review draft never grants publication, approval or execution. */
export function readFreeApplicationGovernedActionBindings(bridge: {
  resourceIds: string[];
  publicConfiguration?: Record<string, unknown>;
}): FreeApplicationGovernedActionBinding[] {
  const raw = bridge.publicConfiguration?.governedActions;
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > 8) throw new Error("Invalid published Action bindings.");
  const aliases = new Set<string>(), actions = new Set<string>();
  return raw.map(value => {
    if (!record(value) || Object.keys(value).some(key => !["key", "actionTypeId", "resourceId", "version", "evidenceFunctionKey", "reviewDraftId"].includes(key))
      || !identifier(value.key) || !identifier(value.actionTypeId) || !identifier(value.resourceId) || !identifier(value.evidenceFunctionKey)
      || typeof value.version !== "string" || !value.version.trim() || value.version.length > 120
      || !bridge.resourceIds.includes(value.resourceId) || aliases.has(value.key) || actions.has(value.actionTypeId)
      || value.reviewDraftId !== undefined && (typeof value.reviewDraftId !== "string" || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/iu.test(value.reviewDraftId))) {
      throw new Error("Invalid published Action binding.");
    }
    const functions = bridge.publicConfiguration?.readonlyFunctions;
    const matches = Array.isArray(functions) ? functions.filter(fn => record(fn) && fn.key === value.evidenceFunctionKey) : [];
    if (matches.length !== 1 || !record(matches[0]) || !identifier(matches[0].functionId) || !identifier(matches[0].resourceId)
      || !bridge.resourceIds.includes(matches[0].resourceId) || typeof matches[0].version !== "string" || !matches[0].version.trim()) {
      throw new Error("Action evidence requires an exact published calculation binding.");
    }
    aliases.add(value.key); actions.add(value.actionTypeId);
    return {...value} as unknown as FreeApplicationGovernedActionBinding;
  });
}
