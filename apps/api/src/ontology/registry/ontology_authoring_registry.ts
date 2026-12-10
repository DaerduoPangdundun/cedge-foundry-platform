import type {OntologyRegistryResponse} from "#shared/ontology";
const snapshots = new WeakMap<OntologyRegistryResponse, readonly string[]>();
/** A server-local validation purpose, never a serialized authorization grant. */
export function markOntologyAuthoringRegistry(registry: OntologyRegistryResponse, publishedIds?: readonly string[]): OntologyRegistryResponse {
  if (publishedIds || !snapshots.has(registry)) snapshots.set(registry, Object.freeze([...(publishedIds ?? [])]));
  return registry;
}
export const ontologyAuthoringPublishedIds = (registry: OntologyRegistryResponse): readonly string[] | undefined => snapshots.get(registry);
