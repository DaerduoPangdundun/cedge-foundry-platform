import type {
  PlatformObjectProviderRegistryResponse,
  PlatformObjectRecord,
  PlatformObjectSetAccessRequest,
  PlatformOntologyService,
  PlatformModelResourceRegistryService
} from "../../core/runtime/platform_runtime_services.js";
import type { PlatformOntologyRegistryProvider } from "../../ontology/registry/platform_ontology_registry.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import {
  materializeOntologyProjectDatasetObjects,
  ontologyDatasetObjectProviderRegistry
} from "../../platform/objects/platform_project_dataset_objects.js";
import type { DataConnectionService } from "../../data_connection/service_contract.js";
import {
  dataConnectionMirroredDatasetProviderRegistry,
  scanDataConnectionMirroredDatasetObjectRecordPages
} from "../../data_connection/storage/mirror_dataset_object_projection.js";
import {
  governedWriteObjectProviderRegistry,
  materializeGovernedWriteObjectRecords
} from "../../platform/objects/platform_governed_write_objects.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformCoreRuntimeServiceOptions } from "./platform_core_runtime_model.js";
import { nowIso } from "./platform_core_runtime_model.js";
import { PLATFORM_OBJECTS } from "./platform_core_runtime_seed.js";

export function createPlatformCoreOntologyService(provider: PlatformOntologyRegistryProvider): PlatformOntologyService {
  const refresh = provider.refresh;
  return {
    registry: (scope) => provider.registry(scope),
    ...(refresh ? { refresh: () => refresh() } : {})
  };
}

function resolveObjectRecords(records: PlatformObjectRecord[] | (() => PlatformObjectRecord[])): PlatformObjectRecord[] {
  return typeof records === "function" ? records() : records;
}

export type PlatformCoreObjectRecordPageSource = (
  access?: PlatformObjectSetAccessRequest
) => AsyncIterable<readonly PlatformObjectRecord[]>;

export type PlatformCoreObjectRecordSource = ((
  access?: PlatformObjectSetAccessRequest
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
  const pages: PlatformCoreObjectRecordPageSource = async function* (access?: PlatformObjectSetAccessRequest) {
    const baseRecords = resolveObjectRecords(options.objectRecords ?? PLATFORM_OBJECTS);
    const ontology = ontologyProvider.registry();
    const extensionRecords = (options.objectRecordExtensions ?? []).flatMap((extension) => extension(ontology));
    const dataConnectionExtensionRecords = await Promise.all(
      (options.dataConnectionObjectRecordExtensions ?? []).map((extension) =>
        extension({ ontology, dataConnection, access }))
    );
    const projectDatasetRecords = await materializeOntologyProjectDatasetObjects(ontology, projects, access);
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

  const source = async (access?: PlatformObjectSetAccessRequest): Promise<PlatformObjectRecord[]> => {
    const records: PlatformObjectRecord[] = [];
    for await (const page of pages(access)) records.push(...page);
    return records;
  };
  source.pages = pages;
  return source;
}

export function createPlatformCoreObjectProviderRegistrySource(
  ontologyProvider: PlatformOntologyRegistryProvider,
  options: PlatformCoreRuntimeServiceOptions
): (() => PlatformObjectProviderRegistryResponse) | PlatformObjectProviderRegistryResponse | undefined {
  return () => mergeObjectProviderRegistries([
    options.objectProviderRegistry,
    ontologyDatasetObjectProviderRegistry(ontologyProvider.registry()),
    dataConnectionMirroredDatasetProviderRegistry(ontologyProvider.registry().objectTypes),
    governedWriteObjectProviderRegistry(ontologyProvider.registry()),
    ...(options.objectProviderRegistryExtensions ?? []).map((extension) => extension(ontologyProvider.registry()))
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
