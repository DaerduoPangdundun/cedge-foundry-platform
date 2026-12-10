import {AsyncLocalStorage} from "node:async_hooks";
import type {OntologyRegistryResponse} from "#shared/ontology";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {PlatformObjectService, PlatformOntologyService} from "../../core/runtime/platform_runtime_services.js";
import type { OntologyObjectIndexCountRequest } from "../../platform/objects/index/platform_object_index_lifecycle.js";
import {OntologySourceAuthorityError} from "./ontology_source_errors.js";
import {ontologySourceDigest} from "./ontology_source_errors.js";
import {bindOntologyNativeObjectSourceProviders, hasOntologyNativeObjectSourceProvider, inheritOntologyNativeObjectSourceProviders,
  ontologyNativeObjectSourceProvider, withOntologyNativeObjectSourceLeases, type OntologyNativeObjectSourceProvider} from "./ontology_native_object_source_provider.js";

/** Each native object service has its own request-scoped security view. The
 * underlying index uses this view for row filtering, counts and aggregation. */
export function createOntologyNativeObjectSourceScope() {
  const current = new AsyncLocalStorage<OntologyRegistryResponse>();
  return {registry: (fallback: OntologyRegistryResponse) => current.getStore() ?? fallback,
    run: <T>(registry: OntologyRegistryResponse, task: () => Promise<T>) => current.run(registry, task)};
}

const accessArguments = {
  query: 1, aggregate: 1, readOntologyIndexCounts: 1, aggregateBySavedObjectSetMembership: 1, queryBySavedObjectSetMembership: 1,
  aggregateLinks: 1, choropleth: 1, objectSet: 1, objectTileProvider: 1, objectTile: 1, readExistingObjectTileProvider: 1,
  saveObjectSet: 1, planSavedObjectSetInstallation: 1, listSavedObjectSets: 1, getSavedObjectSet: 1,
  traverse: 1, search: 2, get: 2, explainSecurity: 2, history: 3, historyFrame: 2, indexRebuildPreflight: 2, providers: 1
} satisfies Partial<Record<keyof PlatformObjectService, number>>;
const fields = new Set(["objectTypeId", "sourceObjectTypeId", "targetObjectTypeId", "linkedObjectTypeId", "processObjectTypeId", "logObjectTypeId"]);
const fail = (message: string, status = 404): never => {throw new OntologySourceAuthorityError("native_object_source_unavailable", message, status);};

export function withOntologyNativeObjectSourceService(objects: PlatformObjectService, ontology: PlatformOntologyService,
  scope: ReturnType<typeof createOntologyNativeObjectSourceScope>, providers: readonly OntologyNativeObjectSourceProvider[]): PlatformObjectService {
  bindOntologyNativeObjectSourceProviders(objects, providers);
  if (!providers.length) return objects;
  const service = {...objects};
  inheritOntologyNativeObjectSourceProviders(objects, service);
  for (const [method, accessIndex] of Object.entries(accessArguments)) {
    const original = Reflect.get(objects, method);
    if (typeof original !== "function") continue;
    Reflect.set(service, method, async (...args: unknown[]) => {
      const access = args[accessIndex] as PlatformObjectSetAccessRequest | undefined;
      // Unscoped provider descriptions remain available to trusted startup;
      // native business values require the original authenticated access.
      if (!access && method === "providers") return original.apply(objects, args);
      if (!access) return fail("Native Object reads require the original scoped reader credential.", 403);
      const counts = method === "readOntologyIndexCounts" ? args[0] as OntologyObjectIndexCountRequest : undefined;
      const ids = new Set(counts?.objectTypeIds);
      const registry = ontology.readRegistry ? await ontology.readRegistry(access) : ontology.registry(access);
      const allowed: OntologyRegistryResponse["objectTypes"] = [], native: OntologyRegistryResponse["objectTypes"] = [];
      for (const type of registry.objectTypes) {
        if (!hasOntologyNativeObjectSourceProvider(objects, type.id)) {allowed.push(type); continue;}
        if (counts && !ids.has(type.id)) continue;
        try {
          const provider = ontologyNativeObjectSourceProvider(objects, type)!;
          const revision = await provider.authorize(type, access);
          if (typeof revision !== "string" || !revision || revision.length > 4096) return fail("Native Object source authority revision is unavailable.", 503);
          allowed.push(type); native.push(type);
        } catch (error) {
          const status = (error as {status?: number}).status ?? 0;
          if (![403, 404, 422].includes(status) && !(counts && [409, 413, 503].includes(status))) throw error;
        }
      }
      if (["get", "explainSecurity", "history"].includes(method) && typeof args[0] === "string") ids.add(args[0]);
      else collect(args[0], ids);
      const linkId = args[0] && typeof args[0] === "object" ? (args[0] as {linkTypeId?: unknown}).linkTypeId : undefined;
      for (const link of registry.links) if (link.id === linkId) {ids.add(link.from); ids.add(link.to);}
      const allowedIds = new Set(allowed.map(type => type.id));
      const filtered = {...registry, objectTypes: allowed, links: registry.links.filter(link => allowedIds.has(link.from) && allowedIds.has(link.to))};
      let savedBinding: string | undefined;
      const savedIdentity = (value: Awaited<ReturnType<NonNullable<PlatformObjectService["getSavedObjectSet"]>>>) => value
        ? ontologySourceDigest({objectSetId: value.objectSet.objectSetId, projectId: value.objectSet.projectId,
          resourceId: value.objectSet.resourceId, resourceType: value.objectSet.resourceType, objectTypeId: value.objectSet.objectTypeId,
          query: value.objectSet.query, derivation: value.objectSet.derivation, membershipVersion: value.objectSet.membershipVersion,
          updatedAt: value.objectSet.updatedAt}) : undefined;
      if (method === "getSavedObjectSet") {
        // The persisted query, rather than an arbitrary caller hint or every
        // visible type, determines this read's actual source dependency set.
        const saved = await scope.run(filtered, () => original.apply(objects, args)) as Awaited<ReturnType<NonNullable<PlatformObjectService["getSavedObjectSet"]>>>;
        if (!saved || saved.access?.ok === false) return saved;
        collect(saved.objectSet, ids);
        savedBinding = savedIdentity(saved);
      }
      for (const id of ids) if (!counts && hasOntologyNativeObjectSourceProvider(objects, id) && !native.some(type => type.id === id))
        return fail("The requested native Object source is unavailable in the current scope.");
      if (method === "providers") return scope.run(filtered, async () => {
        const response = await original.apply(objects, args);
        const visible = response.providers.filter((provider: {objectTypeId: string}) => allowedIds.has(provider.objectTypeId));
        const modes: Record<string, number> = {};
        for (const provider of visible) modes[provider.mode] = (modes[provider.mode] ?? 0) + 1;
        return {...response, providers: visible, summary: {...response.summary, providers: visible.length,
          objectTypes: new Set(visible.map((provider: {objectTypeId: string}) => provider.objectTypeId)).size,
          dataSources: new Set(visible.map((provider: {dataSourceId: string}) => provider.dataSourceId)).size,
          links: new Set(visible.flatMap((provider: {links: Array<{linkTypeId: string}>}) => provider.links.map(link => link.linkTypeId))).size, modes}};
      });
      const selected = ids.size ? native.filter(type => ids.has(type.id)) : native;
      const read = async () => {
        const value = await original.apply(objects, args);
        if (method === "getSavedObjectSet" && savedIdentity(value) !== savedBinding)
          return fail("Saved ObjectSet source dependencies changed during the native read.", 409);
        return value;
      };
      let result: unknown;
      try {
        result = await scope.run(filtered, () => selected.length ? withOntologyNativeObjectSourceLeases(objects,
          {registry: filtered, types: selected, access}, read) : read());
      } catch (error) {
        if (!counts || !selected.length || ![403, 404, 409, 413, 422, 503].includes((error as {status?: number}).status ?? 0)) throw error;
        const unavailable = new Set(selected.map(type => type.id));
        return scope.run(filtered, () => original.call(objects, {
          ...counts, objectTypeIds: counts.objectTypeIds.filter(id => !unavailable.has(id))
        }, access));
      }
      // Provenance stays in the native source descriptor; undeclared artifact
      // bookkeeping must not become business properties on a cached row.
      const project = (value: unknown): unknown => {
        if (!value || typeof value !== "object") return value;
        if (Array.isArray(value)) return value.map(project);
        const record = value as Record<string, unknown>;
        if (typeof record.objectTypeId === "string" && typeof record.objectId === "string" && record.properties && typeof record.properties === "object") {
          const type = native.find(type => type.id === record.objectTypeId);
          if (!type) return value;
          const declared = new Set(type.properties.map(property => property.id));
          return {...record, properties: Object.fromEntries(Object.entries(record.properties).filter(([id]) => declared.has(id)))};
        }
        const output = {...record};
        for (const key of ["items", "records", "record", "source"]) if (record[key] !== undefined) output[key] = project(record[key]);
        return output;
      };
      return project(result);
    });
  }
  return service;
}

function collect(value: unknown, ids: Set<string>, depth = 0): void {
  if (!value || typeof value !== "object" || depth > 8) return;
  if (Array.isArray(value)) {for (const item of value.slice(0, 100)) collect(item, ids, depth + 1); return;}
  for (const [key, item] of Object.entries(value)) {
    if (fields.has(key) && typeof item === "string") ids.add(item);
    else if (["query", "membership", "aggregation", "scope", "traversal", "targetIdentity"].includes(key)) collect(item, ids, depth + 1);
  }
}
