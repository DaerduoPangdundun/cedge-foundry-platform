import type { PlatformObjectSetAccessRequest } from "#shared/objects";
import type { PlatformObjectService, PlatformOntologyService } from "../../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectService } from "../../projects/platform_project_contract.js";
import { withObjectSourceEvidence } from "./platform_object_source_evidence_read.js";
import { registryForObjectSecurity } from "../access/platform_object_security.js";
import type { OntologyObjectIndexCountRequest } from "../index/platform_object_index_lifecycle.js";

/** Explicit service surface: maintenance stays on its existing governed path.
 * Base authorization still denies any derived type without a server token. */
const accessArguments = {
  query: 1, aggregate: 1, readOntologyIndexCounts: 1, aggregateBySavedObjectSetMembership: 1, queryBySavedObjectSetMembership: 1,
  aggregateLinks: 1, choropleth: 1, objectSet: 1, objectTileProvider: 1, objectTile: 1,readExistingObjectTileProvider:1,
  saveObjectSet: 1, planSavedObjectSetInstallation: 1, listSavedObjectSets: 1, getSavedObjectSet: 1,
  traverse: 1, search: 2, get: 2, explainSecurity: 2, history: 3, historyFrame: 2, indexRebuildPreflight: 2, providers: 1
} satisfies Partial<Record<keyof PlatformObjectService, number>>;
const allTypes = new Set(["listSavedObjectSets", "getSavedObjectSet", "historyFrame", "indexRebuildPreflight",
  "search", "traverse", "providers", "objectTile","readExistingObjectTileProvider"]);
const typeFields = new Set(["objectTypeId", "sourceObjectTypeId", "targetObjectTypeId", "linkedObjectTypeId", "logObjectTypeId", "processObjectTypeId"]);

export function withSourceEvidenceObjectService(objects: PlatformObjectService, dependencies: {
  projects?: PlatformProjectService; ontology: Pick<PlatformOntologyService, "registry" | "readRegistry" | "withRegistry">;
}): PlatformObjectService {
  const service = { ...objects };
  for (const [method, accessIndex] of Object.entries(accessArguments)) {
    const original = Reflect.get(objects, method);
    if (typeof original !== "function") continue;
    Reflect.set(service, method, (...args: unknown[]) => {
      const access = args[accessIndex] as PlatformObjectSetAccessRequest | undefined;
      const counts = method === "readOntologyIndexCounts" ? args[0] as OntologyObjectIndexCountRequest : undefined;
      const invoke = async () => {
        if (!dependencies.ontology.withRegistry && dependencies.ontology.readRegistry) await dependencies.ontology.readRegistry(access);
        const registry = registryForObjectSecurity(
          scope => dependencies.ontology.registry({ ...access, ...scope }), access)!;
        const ids = new Set(counts?.objectTypeIds);
        // Resolve the saved target through the original authorized read, never
        // a caller-provided type hint. Without evidence this read still denies
        // protected history rows. Its server-owned query identifies which
        // histories need a lease; unrelated stale histories must not block an
        // ordinary saved set used by an Action.
        let savedTarget: Awaited<ReturnType<NonNullable<PlatformObjectService["getSavedObjectSet"]>>> | undefined;
        if (method === "getSavedObjectSet") {
          savedTarget = await original.apply(objects, args);
          if (!savedTarget || (savedTarget.access && !savedTarget.access.ok)) return savedTarget;
          if (!savedTarget.objectSet.derivation) collectTypes(savedTarget.objectSet, ids);
        }
        if (["get", "explainSecurity", "history"].includes(method) && typeof args[0] === "string") ids.add(args[0]);
        else collectTypes(args[0], ids);
        const selected = registry.objectTypes.filter(object => object.security?.sourceEvidence !== undefined
          && (ids.has(object.id) || (!counts && ((allTypes.has(method) && method !== "getSavedObjectSet") || !ids.size))));
        if (!selected.length) return savedTarget ?? original.apply(objects, args);
        const readWithoutUnavailableEvidence = (request: OntologyObjectIndexCountRequest) => {
          const unavailable = new Set(selected.map(type => type.id));
          return original.call(objects, { ...request, objectTypeIds: request.objectTypeIds.filter(id => !unavailable.has(id)) }, access);
        };
        if (!dependencies.projects && counts) return readWithoutUnavailableEvidence(counts);
        if (!dependencies.projects || !access) throw Object.assign(new Error("Source-dependent Object evidence services are unavailable"), { status: 503 });
        try {
          return await withObjectSourceEvidence({ ...dependencies, projects: dependencies.projects, objects }, { access, objectTypes: selected,
            verifyCurrentSources: ["aggregateBySavedObjectSetMembership", "queryBySavedObjectSetMembership"].includes(method) },
            secured => { const forwarded = [...args]; forwarded[accessIndex] = secured; return original.apply(objects, forwarded); });
        } catch (error) {
          if (counts && [403, 404, 409, 413, 422, 503].includes((error as {status?: number}).status ?? 0)) {
            return readWithoutUnavailableEvidence(counts);
          }
          throw error;
        }
      };
      return dependencies.ontology.withRegistry ? dependencies.ontology.withRegistry(access, invoke) : invoke();
    });
  }
  return service;
}

function collectTypes(value: unknown, ids: Set<string>, depth = 0): void {
  if (!value || typeof value !== "object") return;
  if (depth > 32) throw new Error("Object source dependency request exceeds the nesting budget");
  for (const [key, child] of Object.entries(value)) {
    if (typeFields.has(key) && typeof child === "string") ids.add(child);
    else collectTypes(child, ids, depth + 1);
  }
}
