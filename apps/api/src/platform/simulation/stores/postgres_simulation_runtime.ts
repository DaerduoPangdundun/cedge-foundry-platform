import type {SimulationReadAuthorityOptions} from "../queries/simulation_read_contract.js";
import type pg from "pg";
import type { SimulationLimits } from "#shared/simulation";
import type { PlatformPersistenceStatus } from "../../../core/persistence/platform_persistence_primitives.js";
import type { PlatformSimulationService } from "../../../core/runtime/platform_runtime_services.js";
import type { PostgresPlatformPersistenceService } from "../../../core/persistence/postgres/platform_persistence_postgres.js";
import {
  type SimulationAdapters
} from "../runtime/simulation_adapters.js";
import { createPlatformSimulationService } from "../platform_simulation.js";
import { buildPostgresSimulationReadinessEvidence } from "./postgres_simulation_readiness.js";
import { createPostgresSimulationStore } from "./postgres_simulation_store.js";
import type { SimulationProfileRegistry } from "../profile-registry/simulation_profile.js";

export interface ConfiguredPostgresSimulationServiceOptions {
  adapters?: Partial<SimulationAdapters>;
  readAuthority?: SimulationReadAuthorityOptions;
  checkedAt?: string;
  limits?: Partial<SimulationLimits>;
  namespace?: string;
  profileRegistry?: SimulationProfileRegistry;
  pool: pg.Pool;
  ready?: () => Promise<void>;
  status?: () => PlatformPersistenceStatus;
}

export interface ConfiguredPostgresSimulationPersistence {
  postgresPoolForInternalAdapters(): pg.Pool;
  ready(): Promise<void>;
  status(): PlatformPersistenceStatus;
}

export async function createConfiguredPostgresSimulationService(
  options: ConfiguredPostgresSimulationServiceOptions
): Promise<PlatformSimulationService> {
  const readiness = await buildPostgresSimulationReadinessEvidence({
    checkedAt: options.checkedAt,
    pool: options.pool,
    ready: options.ready,
    status: options.status
  });
  return createPlatformSimulationService({
    adapters: options.adapters,
    readAuthority: options.readAuthority,
    limits: options.limits,
    profileRegistry: options.profileRegistry,
    readiness,
    store: createPostgresSimulationStore({
      namespace: options.namespace,
      pool: options.pool,
      ready: options.ready
    })
  });
}

export async function createConfiguredPostgresSimulationServiceFromPersistence(
  persistence: ConfiguredPostgresSimulationPersistence | PostgresPlatformPersistenceService,
  options: Omit<ConfiguredPostgresSimulationServiceOptions, "pool" | "ready" | "status"> = {}
): Promise<PlatformSimulationService> {
  return createConfiguredPostgresSimulationService({
    ...options,
    pool: persistence.postgresPoolForInternalAdapters(),
    ready: () => persistence.ready(),
    status: () => persistence.status()
  });
}
