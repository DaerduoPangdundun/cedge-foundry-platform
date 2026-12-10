import type { OntologyLinkDefinition } from "#shared/ontology";
import type { PlatformObjectProviderRegistryResponse, PlatformObjectRecord } from "#shared/objects";

type LinkEndpoints = Pick<OntologyLinkDefinition, "id" | "from" | "to">;

export function objectLinkTargetResolver(
  records: readonly PlatformObjectRecord[],
  providerRegistry?: PlatformObjectProviderRegistryResponse,
  ontologyLinks: readonly LinkEndpoints[] = []
) {
  const typesByObjectId = new Map<string, Set<string>>();
  for (const record of records) {
    const types = typesByObjectId.get(record.objectId) ?? new Set<string>();
    types.add(record.objectTypeId);
    typesByObjectId.set(record.objectId, types);
  }
  const providers = new Map((providerRegistry?.providers ?? []).map(provider => [provider.id, provider]));
  const linksById = new Map<string, LinkEndpoints[]>();
  for (const link of ontologyLinks) {
    const definitions = linksById.get(link.id) ?? [];
    definitions.push(link);
    linksById.set(link.id, definitions);
  }

  return (source: PlatformObjectRecord, linkTypeId: string, targetObjectId: string): string | undefined => {
    const provider = source.source?.providerId ? providers.get(source.source.providerId) : undefined;
    const providerType = provider && provider.objectTypeId === source.objectTypeId && provider.dataSourceId === source.source?.dataSourceId
      ? provider.links.find(link => link.linkTypeId === linkTypeId)?.targetObjectTypeId
      : undefined;
    const definitions = linksById.get(linkTypeId);
    if (definitions) {
      const targets = new Set(definitions.filter(link => link.from === source.objectTypeId).map(link => link.to));
      if (targets.size !== 1) return undefined;
      const [publishedType] = targets;
      return providerType && providerType !== publishedType ? undefined : publishedType;
    }
    if (providerType) return providerType;
    // Legacy records only carry the target ID. Infer its type when the source scope has one candidate.
    const candidates = typesByObjectId.get(targetObjectId);
    return candidates?.size === 1 ? [...candidates][0] : undefined;
  };
}
