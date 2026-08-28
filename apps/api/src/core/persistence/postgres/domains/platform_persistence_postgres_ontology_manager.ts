import pg from "pg";
import type {
  OntologyManagerStateKey,
  OntologyManagerStateWrite,
  PlatformOntologyManagerPersistence
} from "../../../../ontology/manager/ontology_manager_persistence.js";
import { PostgresPlatformResourceKernelPersistence } from "./platform_persistence_postgres_resource_kernel.js";

const KIND_ID = "ontology.manager-state";

export class PostgresPlatformOntologyManagerPersistence implements PlatformOntologyManagerPersistence {
  private readonly resources: PostgresPlatformResourceKernelPersistence;

  constructor(pool: pg.Pool, ready: () => Promise<void>) {
    this.resources = new PostgresPlatformResourceKernelPersistence(pool, ready);
  }

  async getState<T>(key: OntologyManagerStateKey): Promise<T | null> {
    const record = await this.resources.getResource<T>(
      key.namespace,
      resourceId(key),
      key
    );
    return record?.body ?? null;
  }

  async upsertState<T>(state: OntologyManagerStateWrite<T>): Promise<void> {
    await this.resources.registerKind({
      ...state,
      kindId: KIND_ID,
      displayName: "Ontology Manager state",
      description: "Tenant-, project-, and actor-scoped Ontology Manager preferences",
      scope: "project",
      lifecycle: "versioned",
      currentSchemaVersion: 1
    });
    await this.resources.upsertResource({
      ...state,
      resourceId: resourceId(state),
      kindId: KIND_ID,
      projectId: state.projectId,
      name: `${state.recordType} ${state.recordId}`,
      status: "active",
      schemaVersion: 1,
      body: state.payload,
      metadata: {
        recordType: state.recordType,
        publicRecordId: state.recordId
      },
      changedAt: state.updatedAt,
      changedBy: state.updatedBy
    });
  }
}

function resourceId(key: Pick<OntologyManagerStateKey, "recordType" | "recordId">): string {
  return `ontology-manager/${encodeURIComponent(key.recordType)}/${encodeURIComponent(key.recordId)}`;
}
