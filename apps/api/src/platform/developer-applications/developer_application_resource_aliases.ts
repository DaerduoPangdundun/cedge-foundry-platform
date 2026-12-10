import type { DeveloperApplicationResourceAlias, DeveloperApplicationResourceSelection, OsdkCompatibilityChange } from "#shared/developer-applications";

export function normalizeResourceAliases(selection: Partial<DeveloperApplicationResourceSelection> | undefined): DeveloperApplicationResourceAlias[] {
  const aliases = selection?.resourceAliases ?? [];
  const fail = () => { throw Object.assign(new Error("Resource aliases must uniquely name resources selected by this application"), { status: 400 }); };
  if (!Array.isArray(aliases) || aliases.length > 1000) fail();
  const names = new Set<string>();
  return aliases.map(alias => {
    if (!alias || typeof alias.name !== "string" || !/^[a-z][a-z0-9_-]{0,63}$/.test(alias.name) || names.has(alias.name)) fail();
    names.add(alias.name);
    const selected = alias.kind === "object_type" ? selection?.objectTypeIds
      : alias.kind === "action_type" ? selection?.actionTypeIds
      : alias.kind === "logic_function" ? selection?.logicFunctionIds : undefined;
    if (alias.kind === "agent") {
      if (!alias.agentId || !/^[A-Za-z0-9_.:-]+$/.test(alias.agentId)
        || !/^[A-Za-z0-9_.:-]+$/.test(alias.resourceId)) fail();
    } else if (alias.agentId !== undefined || !selected?.includes(alias.resourceId)) fail();
    return { name: alias.name, kind: alias.kind, resourceId: alias.resourceId,
      ...(alias.kind === "agent" ? { agentId: alias.agentId } : {}) };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

export function resourceAliasChanges(previous: DeveloperApplicationResourceAlias[] = [], current: DeveloperApplicationResourceAlias[] = []): OsdkCompatibilityChange[] {
  const before = new Map(previous.map(alias => [alias.name, alias]));
  const after = new Map(current.map(alias => [alias.name, alias]));
  const changes: OsdkCompatibilityChange[] = [];
  for (const [name, alias] of before) {
    const next = after.get(name);
    if (!next || next.kind !== alias.kind || next.resourceId !== alias.resourceId || next.agentId !== alias.agentId)
      changes.push({kind: next ? "changed" : "removed", resourceKind: "resource_alias", resourceId: name, detail: "Published resource alias removed or retargeted", breaking: true});
  }
  for (const name of after.keys()) if (!before.has(name))
    changes.push({kind: "added", resourceKind: "resource_alias", resourceId: name, detail: "Published resource alias added", breaking: false});
  return changes;
}
