import type {
  PlatformObjectProviderRegistryResponse,
  PlatformObjectRecord,
  PlatformObjectSetAccessRequest,
  PlatformOntologyService,
  PlatformModelResourceRegistryService
} from "../../core/runtime/platform_runtime_services.js";
import type { PlatformObjectSourceReadMode } from "../../core/runtime/services/platform_runtime_object_services.js";
import type { PlatformOntologyRegistryProvider } from "../../ontology/registry/platform_ontology_registry.js";
import {effectiveOntologyObjectReadRegistry, type OntologyNativeContractCheck} from "../../ontology/registry/ontology_effective_object_contract.js";
import type {OntologyCodeDependencySelection} from "../../ontology/registry/ontology_code_dependencies.js";
import {authorizeOntologyCodeDependencies,ontologyCodeDependencyContracts,ontologyCodeDependencyAuthorityRevision,projectAuthorizedOntologyCodeRegistry,type OntologyCodeDependencyServices} from "../../ontology/registry/ontology_code_dependency_authority.js";
import {ontologySourceDigest} from "../../ontology/sources/ontology_source_errors.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import {
  materializeOntologyProjectDatasetObjects,
  ontologyDatasetObjectProviderRegistry
} from "../../platform/objects/sources/platform_project_dataset_objects.js";
import type { DataConnectionService } from "../../data_connection/service_contract.js";
import {
  dataConnectionMirroredDatasetProviderRegistry,
  scanDataConnectionMirroredDatasetObjectRecordPages
} from "../../data_connection/storage/mirror_dataset_object_projection.js";
import {
  governedWriteObjectProviderRegistry,
  materializeGovernedWriteObjectRecords
} from "../../platform/objects/access/platform_governed_write_objects.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformCoreRuntimeServiceOptions } from "./platform_core_runtime_model.js";
import { nowIso } from "./platform_core_runtime_model.js";
import { PLATFORM_OBJECTS } from "./platform_core_runtime_seed.js";

export function createPlatformCoreOntologyService(provider: PlatformOntologyRegistryProvider, nativeContract?: OntologyNativeContractCheck,codeDependencies?:OntologyCodeDependencyServices): PlatformOntologyService {
  const refresh = provider.refresh;
  return {
    registry: (scope) => effectiveOntologyObjectReadRegistry(provider.registry(scope), scope, nativeContract, {inventory: true}),
    ...(provider.registryForAuthoring ? {registryForAuthoring: provider.registryForAuthoring.bind(provider)} : {}),
    ...(provider.readRegistryForAuthoring ? { readRegistryForAuthoring: provider.readRegistryForAuthoring.bind(provider) } : {}),
    ...(provider.readRegistry ? { readRegistry: async (...args: Parameters<NonNullable<PlatformOntologyService["readRegistry"]>>) =>
      effectiveOntologyObjectReadRegistry(await provider.readRegistry!(...args), args[0], nativeContract, {inventory: true}) } : {}),
    ...(provider.registryForCodeDependencies&&codeDependencies?{registryForCodeDependencies:async(selection:OntologyCodeDependencySelection,access:PlatformObjectSetAccessRequest)=>{
      const scope={organizationId:access.organizationId,spaceId:access.spaceId,projectId:access.projectId,scope:"project" as const};
      const read=async()=>provider.registryForCodeDependencies!(selection,scope);
      const result=await read();await authorizeOntologyCodeDependencies(result,access,codeDependencies);
      const fresh=await read();if(ontologySourceDigest(ontologyCodeDependencyContracts(result))!==ontologySourceDigest(ontologyCodeDependencyContracts(fresh)))throw Object.assign(new Error("Ontology Code dependency changed during source authorization."),{status:409});
      await authorizeOntologyCodeDependencies(fresh,access,codeDependencies);
      if(ontologyCodeDependencyAuthorityRevision(result)!==ontologyCodeDependencyAuthorityRevision(fresh))throw Object.assign(new Error("Ontology Code dependency source epoch changed during authorization."),{status:409});
      const projected=projectAuthorizedOntologyCodeRegistry(fresh,selection);projected.version=`code-dependencies:${ontologySourceDigest(ontologyCodeDependencyContracts(projected))}`;return projected;
    }}:{}),
    ...(provider.withRegistry ? { withRegistry: provider.withRegistry.bind(provider) } : {}),
    ...(refresh ? { refresh: () => refresh() } : {})
  };
}

function resolveObjectRecords(records: PlatformObjectRecord[] | (() => PlatformObjectRecord[])): PlatformObjectRecord[] {
  return typeof records === "function" ? records() : records;
}

export type PlatformCoreObjectRecordPageSource = (
  access?: PlatformObjectSetAccessRequest,
  mode?: PlatformObjectSourceReadMode
) => AsyncIterable<readonly PlatformObjectRecord[]>;

export type PlatformCoreObjectRecordSource = ((
  access?: PlatformObjectSetAccessRequest,
  mode?: PlatformObjectSourceReadMode
) => Promise<PlatformObjectRecord[]>) & {
  pages: PlatformCoreObjectRecordPageSource;
};

export function createPlatformCoreObjectRecordSource(
  ontologyProvider: PlatformOntologyRegistryProvider,
  options: PlatformCoreRuntimeServiceOptions,
  projects?: PlatformProjectService,
  modelResources?: PlatformModelResourceRegistryService,
  dataConnection?: DataConnectionService,
  storage?: PlatformStorageOptions,
  persistence?: PlatformPersistenceService
): PlatformCoreObjectRecordSource {
  const pages: PlatformCoreObjectRecordPageSource = async function* (access, mode) {
    const baseRecords = resolveObjectRecords(options.objectRecords ?? PLATFORM_OBJECTS);
    const scope = {
      ...(access?.projectId ? { scope: "project" as const, projectId: access.projectId } : {}),
      ...(access?.organizationId ? { organizationId: access.organizationId } : {}),
      ...(access?.spaceId ? { spaceId: access.spaceId } : {}),
      ...(access?.resourceId ? { resourceId: access.resourceId } : {}),
      ...(access?.resourceType ? { resourceType: access.resourceType } : {})
    };
    const ontology = ontologyProvider.readRegistry
      ? await ontologyProvider.readRegistry(scope)
      : ontologyProvider.registry(Object.keys(scope).length ? scope : undefined);
    const extensionRecords = (options.objectRecordExtensions ?? []).flatMap((extension) => extension(ontology));
    const dataConnectionExtensionRecords = await Promise.all(
      (options.dataConnectionObjectRecordExtensions ?? []).map((extension) =>
        extension({ ontology, dataConnection, access }))
    );
    const projectDatasetRecords = await materializeOntologyProjectDatasetObjects(ontology, projects, access, mode);
    const modelResourceRecords = modelResources ? await modelResources.objectRecords(access) : [];
    if (baseRecords.length) yield baseRecords;
    if (extensionRecords.length) yield extensionRecords;
    for (const records of dataConnectionExtensionRecords) {
      if (records.length) yield records;
    }
    if (projectDatasetRecords.length) yield projectDatasetRecords;
    if (modelResourceRecords.length) yield modelResourceRecords;
    if (persistence?.dataConnectionMirrorDataset) {
      yield* scanDataConnectionMirroredDatasetObjectRecordPages(
        persistence.dataConnectionMirrorDataset,
        persistenceNamespace(storage?.namespace),
        {
          ontology,
          filters: {
            ...(access?.projectId ? { projectId: access.projectId } : {}),
            ...(access?.resourceId ? { resourceId: access.resourceId } : {}),
            ...(access?.resourceType ? { resourceType: access.resourceType } : {}),
            ...(access?.organizationId ? { organizationId: access.organizationId } : {}),
            ...(access?.spaceId ? { spaceId: access.spaceId } : {})
          }
        }
      );
    }
    const governedWriteRecords = await materializeGovernedWriteObjectRecords(
      ontology,
      persistence,
      persistenceNamespace(storage?.namespace),
      access
    );
    if (governedWriteRecords.length) yield governedWriteRecords;
  };

  const source = async (access?: PlatformObjectSetAccessRequest, mode?: PlatformObjectSourceReadMode): Promise<PlatformObjectRecord[]> => {
    const records: PlatformObjectRecord[] = [];
    for await (const page of pages(access, mode)) {
      for (const record of page) records.push(record);
    }
    return records;
  };
  source.pages = pages;
  return source;
}

export function createPlatformCoreObjectProviderRegistrySource(
  ontologyProvider: PlatformOntologyRegistryProvider,
  options: PlatformCoreRuntimeServiceOptions
): ((scope?: Parameters<PlatformOntologyService["registry"]>[0]) => PlatformObjectProviderRegistryResponse) | PlatformObjectProviderRegistryResponse | undefined {
  return (scope) => mergeObjectProviderRegistries([
    options.objectProviderRegistry,
    ontologyDatasetObjectProviderRegistry(ontologyProvider.registry(scope)),
    dataConnectionMirroredDatasetProviderRegistry(ontologyProvider.registry(scope).objectTypes),
    governedWriteObjectProviderRegistry(ontologyProvider.registry(scope)),
    ...(options.objectProviderRegistryExtensions ?? []).map((extension) => extension(ontologyProvider.registry(scope)))
  ]);
}

function mergeObjectProviderRegistries(
  registries: Array<PlatformObjectProviderRegistryResponse | undefined>
): PlatformObjectProviderRegistryResponse {
  const providersById = new Map<string, PlatformObjectProviderRegistryResponse["providers"][number]>();
  for (const provider of registries.flatMap((registry) => registry?.providers ?? [])) {
    const existing = providersById.get(provider.id);
    if (existing && JSON.stringify(existing) !== JSON.stringify(provider)) {
      throw new Error(`Conflicting object provider registry entries for id: ${provider.id}`);
    }
    providersById.set(provider.id, existing ?? provider);
  }
  const providers = Array.from(providersById.values());
  const generatedAt = registries.find((registry) => registry)?.generatedAt ?? nowIso();
  return {
    ok: true,
    kind: "object_provider_registry",
    generatedAt,
    summary: {
      providers: providers.length,
      objectTypes: new Set(providers.map((provider) => provider.objectTypeId)).size,
      dataSources: new Set(providers.map((provider) => provider.dataSourceId)).size,
      links: new Set(providers.flatMap((provider) => provider.links.map((link) => link.linkTypeId))).size,
      modes: providerModeCounts(providers.map((provider) => provider.mode))
    },
    providers: providers.sort((left, right) => left.id.localeCompare(right.id))
  };
}

function providerModeCounts(modes: string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const mode of modes) counts[mode] = (counts[mode] ?? 0) + 1;
  return counts;
}
