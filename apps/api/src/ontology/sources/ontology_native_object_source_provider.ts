import type {OntologyObjectTypeDefinition, OntologyRegistryResponse} from "#shared/ontology";
import type {PlatformObjectRecord, PlatformObjectSetAccessRequest} from "#shared/objects";
import type {PlatformObjectService} from "../../core/runtime/platform_runtime_services.js";
import type {DataConnectionService} from "../../data_connection/service_contract.js";
import type {PlatformProjectService} from "../../platform/projects/platform_project_contract.js";
import {securePlatformObjectRecords} from "../../platform/objects/access/platform_object_security.js";
import {ontologySourceDigest as hash, OntologySourceAuthorityError} from "./ontology_source_errors.js";
import {AsyncLocalStorage} from "node:async_hooks";

export interface OntologyNativeObjectSourceLease {
  revision: string;
  records: readonly PlatformObjectRecord[];
  revalidate(): Promise<void>;
}
export interface OntologyNativeObjectSourceProvider {
  readonly objectTypes: readonly OntologyObjectTypeDefinition[];
  authorize(type: Readonly<OntologyObjectTypeDefinition>, access: Readonly<PlatformObjectSetAccessRequest>): Promise<string>;
  acquire(types: readonly OntologyObjectTypeDefinition[], access: Readonly<PlatformObjectSetAccessRequest>): Promise<OntologyNativeObjectSourceLease>;
}
export type OntologyNativeObjectSourceProviderFactory = (dependencies: {
  dataConnection?: DataConnectionService; projects?: PlatformProjectService;
}) => OntologyNativeObjectSourceProvider;

const owners = new WeakMap<PlatformObjectService, Map<string, {contract: string; provider: OntologyNativeObjectSourceProvider}>>();
const indexes = new WeakMap<PlatformObjectService, PlatformObjectService>();
const active = new AsyncLocalStorage<{owner: NonNullable<ReturnType<typeof owners.get>>; access: PlatformObjectSetAccessRequest; types: Set<string>; revision: string}>();
const fail = (message: string, status = 409): never => {throw new OntologySourceAuthorityError("native_object_source_unavailable", message, status);};

/** Trusted native startup only. Editable Ontology JSON cannot register a provider. */
export function bindOntologyNativeObjectSourceProviders(objects: PlatformObjectService, providers: readonly OntologyNativeObjectSourceProvider[]): void {
  if (owners.has(objects)) throw new Error("Native Object source providers are already bound to this service.");
  const registered = new Map<string, {contract: string; provider: OntologyNativeObjectSourceProvider}>();
  for (const provider of providers) for (const type of provider.objectTypes) {
    if (registered.has(type.id)) throw new Error(`Object type '${type.id}' has ambiguous native source ownership.`);
    registered.set(type.id, {contract: hash(type), provider});
  }
  owners.set(objects, registered);
}

export function inheritOntologyNativeObjectSourceProviders(source: PlatformObjectService, target: PlatformObjectService): void {
  const registered = owners.get(source);
  if (!registered || owners.has(target)) throw new Error("Native Object source service alias is invalid.");
  owners.set(target, registered); indexes.set(target, indexes.get(source) ?? source);
}

export function hasOntologyNativeObjectSourceProvider(objects: PlatformObjectService, typeId: string): boolean {
  return owners.get(objects)?.has(typeId) === true;
}

export function ontologyNativeObjectSourceProvider(objects: PlatformObjectService | undefined, type: Readonly<OntologyObjectTypeDefinition>): OntologyNativeObjectSourceProvider | undefined {
  const registered = objects && owners.get(objects)?.get(type.id);
  if (!registered) return undefined;
  if (registered.contract !== hash(type)) return fail("Object type differs from its registered native provider contract.", 404);
  return registered.provider;
}

/** Verify the actual native index against complete, authorized provider bytes.
 * No row or metadata JSON is accepted as an authorization witness. */
export async function withOntologyNativeObjectSourceLeases<T>(objects: PlatformObjectService, input: {
  registry: OntologyRegistryResponse; types: readonly OntologyObjectTypeDefinition[]; access: PlatformObjectSetAccessRequest;
  onRevision?(revision: string): void;
}, read: () => Promise<T>): Promise<T> {
  const current = active.getStore(), owner = owners.get(objects);
  if (current && current.owner === owner && current.access === input.access
    && input.types.every(type => current.types.has(hash(type)))) {
    input.onRevision?.(current.revision);
    return read();
  }
  const groups = new Map<OntologyNativeObjectSourceProvider, OntologyObjectTypeDefinition[]>();
  for (const type of input.types) {
    const provider = ontologyNativeObjectSourceProvider(objects, type);
    if (!provider) return fail("Object type has no registered native source provider.", 422);
    const group = groups.get(provider) ?? []; group.push(type); groups.set(provider, group);
  }
  const leases: OntologyNativeObjectSourceLease[] = [];
  for (const [provider, types] of groups) leases.push(await provider.acquire(types, input.access));
  const records = leases.flatMap(lease => [...lease.records]);
  if (records.length > 100000 || Buffer.byteLength(JSON.stringify(records)) > 64 * 1024 * 1024)
    return fail("Native Object source verification exceeds its record budget.", 413);
  if (leases.some(lease => !lease.revision)) return fail("Native Object source revision is missing.", 503);
  const ids = new Set(input.types.map(type => type.id));
  if (records.some(record => !ids.has(record.objectTypeId))) return fail("Native provider returned an unregistered Object type.");
  const registry = {...input.registry, objectTypes: [...input.types]};
  const expected = securePlatformObjectRecords(records, registry, input.access);
  const visibleLinks = new Set(registry.links.map(link => link.id));
  const signature = (record: PlatformObjectRecord) => hash({objectTypeId: record.objectTypeId, objectId: record.objectId,
    properties: record.properties, displayName: record.displayName, source: record.source, timeSeries: record.timeSeries,
    links: Object.fromEntries(Object.entries(record.links ?? {}).filter(([id]) => visibleLinks.has(id)))});
  const expectedById = new Map(expected.map(record => [JSON.stringify([record.objectTypeId, record.objectId]), signature(record)]));
  if (expectedById.size !== expected.length) return fail("Native source contains ambiguous Object identities.");
  const verify = async () => {
    for (const type of input.types) {
      let cursor: string | undefined; const seen = new Set<string>();
      for (let page = 0; page < 100; page++) {
        const response = await (indexes.get(objects) ?? objects).query({objectTypeId: type.id, projectId: input.access.projectId,
          resourceId: input.access.resourceId, resourceType: input.access.resourceType, scope: "project", limit: 1000,
          ...(cursor ? {cursor} : {})}, input.access, {maximumResponseRecords: 1000});
        for (const record of response.items) {
          const key = JSON.stringify([record.objectTypeId, record.objectId]);
          if (record.objectTypeId !== type.id || seen.has(key) || expectedById.get(key) !== signature(record))
            return fail("Object Index differs from its current native source; refresh the index.", 503);
          seen.add(key);
        }
        cursor = response.page.nextCursor ?? undefined;
        if (!cursor) break;
        if (page === 99) return fail("Native source index verification exceeds its page budget.", 413);
      }
      if (seen.size !== expected.filter(record => record.objectTypeId === type.id).length)
        return fail("Object Index omits current native source records; refresh the index.", 503);
    }
  };
  for (const lease of leases) await lease.revalidate();
  await verify();
  const revision = hash(leases.map(lease => lease.revision));
  input.onRevision?.(revision);
  const result = owner ? await active.run({owner, access: input.access, types: new Set(input.types.map(hash)), revision}, read) : await read();
  await verify();
  for (const lease of leases) await lease.revalidate();
  return result;
}
