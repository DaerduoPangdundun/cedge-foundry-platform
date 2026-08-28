import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import {
  persistenceNamespace,
  rethrowConfiguredPersistenceError
} from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { CodeRepository } from "../core/domain.js";
import { CodeServiceError } from "../core/domain.js";

function nowIso(): string {
  return new Date().toISOString();
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function codePersistenceNamespace(storage: PlatformStorageOptions = {}): string {
  return persistenceNamespace(storage.namespace);
}

export class CodeMetadataStore {
  constructor(
    private readonly appRoot: string,
    private readonly storage: PlatformStorageOptions,
    private readonly persistence: PlatformPersistenceService
  ) {}

  async appendAudit(event: Record<string, unknown>): Promise<void> {
    const metadata = this.requirePersistence("Persist Code audit event");
    const payload = { at: nowIso(), ...event };
    try {
      await metadata.appendEvent({
        namespace: codePersistenceNamespace(this.storage),
        area: "code",
        eventType: stringValue(event.event) || "code.audit",
        recordId: stringValue(event.repoId) || stringValue(event.buildId) || stringValue(event.proposalId) || stringValue(event.commit) || undefined,
        payload
      });
    } catch (error) {
      rethrowConfiguredPersistenceError(metadata, error, "Persist Code audit event");
    }
  }

  async upsertRepository(repository: CodeRepository): Promise<void> {
    const metadata = this.requirePersistence("Persist Code repository metadata");
    try {
      await metadata.writeBatch([{
        kind: "code.repository.upsert",
        namespace: codePersistenceNamespace(this.storage),
        repository,
        createdAt: repository.updatedAt,
        updatedAt: repository.updatedAt
      }]);
    } catch (error) {
      rethrowConfiguredPersistenceError(metadata, error, "Persist Code repository metadata");
    }
  }

  private requirePersistence(operation: string): PlatformPersistenceService {
    if (!this.persistence.code) {
      throw new CodeServiceError(`${operation} requires dedicated Code persistence`, { status: 500 });
    }
    return this.persistence;
  }
}
