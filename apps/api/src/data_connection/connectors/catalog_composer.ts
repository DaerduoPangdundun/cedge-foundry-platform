import type { DataConnectionConnectorCatalog } from "./adapter.js";
import type { DataConnectionConnectorAdapter } from "./adapter.js";

export function mergeDataConnectionConnectorCatalogs(
  catalogs: DataConnectionConnectorCatalog[]
): DataConnectionConnectorCatalog {
  const sourceTypes = new Map<string, DataConnectionConnectorCatalog["sourceTypes"][number]>();
  for (const sourceType of catalogs.flatMap((catalog) => catalog.sourceTypes)) {
    if (!sourceTypes.has(sourceType.id)) sourceTypes.set(sourceType.id, sourceType);
  }
  const credentialStorage = uniqueStrings(catalogs.map((catalog) => catalog.governance.credentialStorage)).join("; ");
  const writebackPolicy = uniqueStrings(catalogs.map((catalog) => catalog.governance.writebackPolicy)).join("; ");
  return {
    sourceTypes: orderedSourceTypes(Array.from(sourceTypes.values())),
    sources: catalogs.flatMap((catalog) => catalog.sources),
    syncs: catalogs.flatMap((catalog) => catalog.syncs),
    agents: catalogs.flatMap((catalog) => catalog.agents),
    webhooks: catalogs.flatMap((catalog) => catalog.webhooks),
    governance: {
      credentialStorage: credentialStorage || "Connector runtime secrets are resolved outside registry JSON.",
      writebackPolicy: writebackPolicy || "Read-only unless a connector declares governed writeback.",
      audit: uniqueStrings(catalogs.flatMap((catalog) => catalog.governance.audit))
    }
  };
}

export function duplicateDataConnectionConnectorSourceTypeGaps(
  adapterCatalogs: Array<{ adapter: DataConnectionConnectorAdapter; catalog: DataConnectionConnectorCatalog }>
): string[] {
  const adapterIdsBySourceType = new Map<string, string[]>();
  for (const { adapter, catalog } of adapterCatalogs) {
    if (adapter.manifest.sourceTypeId === "platform-source-type-catalog") continue;
    for (const sourceType of catalog.sourceTypes) {
      const adapterIds = adapterIdsBySourceType.get(sourceType.id) ?? [];
      adapterIds.push(adapter.manifest.id);
      adapterIdsBySourceType.set(sourceType.id, adapterIds);
    }
  }
  return Array.from(adapterIdsBySourceType.entries())
    .filter(([, adapterIds]) => adapterIds.length > 1)
    .map(([sourceTypeId, adapterIds]) =>
      `Data Connection source type ${sourceTypeId} was contributed by multiple connector adapters (${adapterIds.join(", ")}); first source type definition is active.`
    );
}

function orderedSourceTypes(
  values: DataConnectionConnectorCatalog["sourceTypes"]
): DataConnectionConnectorCatalog["sourceTypes"] {
  return values
    .map((sourceType, index) => ({ sourceType, index }))
    .sort((left, right) => {
      const leftOrder = left.sourceType.displayOrder ?? left.index + 1000;
      const rightOrder = right.sourceType.displayOrder ?? right.index + 1000;
      return leftOrder - rightOrder || left.index - right.index;
    })
    .map(({ sourceType }) => sourceType);
}

function uniqueStrings(values: string[]): string[] {
  return Array.from(new Set(values.filter(Boolean)));
}
