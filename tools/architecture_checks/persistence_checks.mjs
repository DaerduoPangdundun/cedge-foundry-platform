export { postgresDomainPersistenceFiles } from './persistence_checks_shared.mjs';
export { checkDedicatedPersistenceBaseline } from './persistence_baseline_checks.mjs';
export { checkPersistenceFallbackBoundary } from './persistence_fallback_checks.mjs';
export {
  checkPostgresPersistenceDirectoryLayout,
  checkPostgresPersistenceDocs
} from './persistence_layout_docs_checks.mjs';
export { checkPostgresSchemaTool } from './persistence_schema_tool_checks.mjs';

export function checkPostgresDomainTransactionGuards(file, text, errors) {
  if (!file.startsWith("apps/api/src/core/persistence/postgres/domains/") || !file.endsWith(".ts")) return;
  const transactionCount = text.match(/client\.query\("begin"\)/g)?.length ?? 0;
  if (!transactionCount) return;
  const guardedTransactionCount = text.match(
    /for \(const statement of writeBatchTransactionGuardStatements\(\)\)/g
  )?.length ?? 0;
  if (guardedTransactionCount !== transactionCount) {
    errors.push(
      `${file} must install writeBatchTransactionGuardStatements for every PostgreSQL domain transaction ` +
      `(found ${guardedTransactionCount} guards for ${transactionCount} transactions)`
    );
  }
}

const postgresLogicDraftDomainModules = new Set([
  "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_logic_drafts.ts",
  "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_logic_draft_repository.ts",
  "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_logic_draft_writes.ts",
  "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_logic_monitoring_writes.ts"
]);

export function checkPostgresLogicDraftDomainModuleSize(file, text, errors) {
  if (!postgresLogicDraftDomainModules.has(file)) return;
  const lineCount = text.replace(/\r?\n$/u, "").split(/\r?\n/u).length;
  if (lineCount > 800) {
    errors.push(`${file}: split Logic draft persistence modules must stay within 800 lines (found ${lineCount})`);
  }
}

const postgresProjectResourceFileDomainModules = new Set([
  "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_project_files.ts",
  "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_project_file_reads.ts"
]);

export function checkPostgresProjectResourceFileDomainModuleSize(file, text, errors) {
  if (!postgresProjectResourceFileDomainModules.has(file)) return;
  const lineCount = text.replace(/\r?\n$/u, "").split(/\r?\n/u).length;
  if (lineCount > 800) {
    errors.push(`${file}: split project resource file persistence modules must stay within 800 lines (found ${lineCount})`);
  }
}

const postgresDataConnectionWriteModules = new Set([
  "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_data_connection_writes.ts",
  "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_data_connection_mirror_generations.ts"
]);

export function checkPostgresDataConnectionWriteModuleSize(file, text, errors) {
  if (!postgresDataConnectionWriteModules.has(file)) return;
  const lineCount = text.replace(/\r?\n$/u, "").split(/\r?\n/u).length;
  if (lineCount > 800) {
    errors.push(`${file}: split Data Connection write modules must stay within 800 lines (found ${lineCount})`);
  }
}

const postgresObjectIndexDomainModules = new Set([
  "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_objects.ts",
  "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_object_sets.ts",
  "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_object_index.ts",
  "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_object_index_history.ts",
  "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_object_index_compaction.ts",
  "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_object_index_copy.ts",
  "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_object_index_text.ts"
]);

export function checkPostgresObjectIndexDomainModuleSize(file, text, errors) {
  if (!postgresObjectIndexDomainModules.has(file)) return;
  const lineCount = text.replace(/\r?\n$/u, "").split(/\r?\n/u).length;
  if (lineCount > 1_000) {
    errors.push(`${file}: split Object Index persistence modules must stay within 1000 lines (found ${lineCount})`);
  }
}

const persistenceArchitectureModules = new Set([
  "tools/architecture_checks/persistence_fallback_domain_checks.mjs",
  "tools/architecture_checks/persistence_fallback_projection_domain_checks.mjs",
  "tools/architecture_checks/persistence_fallback_kernel_domain_checks.mjs"
]);

export function checkPersistenceArchitectureModuleSize(file, text, errors) {
  if (!persistenceArchitectureModules.has(file)) return;
  const lineCount = text.replace(/\r?\n$/u, "").split(/\r?\n/u).length;
  if (lineCount > 1_000) {
    errors.push(`${file}: split persistence architecture modules must stay within 1000 lines (found ${lineCount})`);
  }
}

export function checkStorageTestModuleSize(file, text, errors) {
  const isStorageTest = (
    file.startsWith("apps/api/src/core/persistence/postgres/tests/") && file.endsWith(".test.ts")
  ) || (
    file.startsWith("tools/database/") && file.endsWith(".test.mjs")
  ) || (
    file.startsWith("tools/storage/") && /\.test\.(?:mjs|ts)$/u.test(file)
  ) || (
    file.startsWith("tools/architecture_checks/persistence") && file.endsWith(".test.mjs")
  );
  if (!isStorageTest) return;
  const lineCount = text.replace(/\r?\n$/u, "").split(/\r?\n/u).length;
  if (lineCount > 1_500) {
    errors.push(`${file}: storage test modules must stay within 1500 lines (found ${lineCount})`);
  }
}

export function checkDeveloperApplicationAtomicLifecycle(file, text, errors) {
  if (file === "apps/api/src/platform/developer-applications/developer_application_service.ts") {
    const detachedLifecycleAudits = [
      "developer-application.created",
      "developer-application.updated",
      "developer-application.resources-replaced",
      "developer-application.archived",
      "developer-application.authorization-client.created",
      "developer-application.authorization-client.rotated",
      "developer-application.authorization-client.revoked",
      "osdk.generation.succeeded",
      "osdk.generation.failed",
      "osdk.compatibility-audited",
      "developer-application.binding.created",
      "developer-application.binding.removed"
    ].filter((eventType) => text.includes(`appendAuditAfterCommit(\"${eventType}\"`));
    if (text.includes("appendAuditAfterCommit(`osdk.version.")) {
      detachedLifecycleAudits.push("osdk.version.*");
    }
    if (detachedLifecycleAudits.length) {
      errors.push(
        `${file}: application lifecycle state and audit must commit through the persistence aggregate; ` +
        `detached events: ${detachedLifecycleAudits.join(", ")}`
      );
    }
    if (
      !text.includes("store.commitApplicationMutation(") ||
      !text.includes("store.commitArchive(") ||
      !text.includes("store.commitAuthorizationClientMutation(") ||
      !text.includes("store.commitGenerationSuccess(") ||
      !text.includes("store.commitGenerationFailure(") ||
      !text.includes("store.commitCompatibilityAudit(") ||
      !text.includes("store.commitVersionStatusMutation(") ||
      !text.includes("store.commitBindingMutation(") ||
      !text.includes("store.commitBindingRemoval(")
    ) {
      errors.push(`${file}: application and authorization-client lifecycles must use atomic persistence commits`);
    }
  }

  if (file === "apps/api/src/platform/developer-applications/developer_application_persistence.ts") {
    if (
      !text.includes("commitApplicationMutation(") ||
      !text.includes("commitAuthorizationClientMutation(") ||
      !text.includes("commitGenerationFailure(") ||
      !text.includes("commitCompatibilityAudit(") ||
      !text.includes("commitVersionStatusMutation(") ||
      !text.includes("commitBindingMutation(") ||
      !text.includes("commitBindingRemoval(") ||
      !text.includes("audit: DeveloperApplicationAuditEvent")
    ) {
      errors.push(`${file}: developer application persistence must expose audit-coupled lifecycle commits`);
    }
  }

  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_developer_applications.ts") {
    const atomicAuditCount = text.match(/await appendPostgresEvent\(client,/g)?.length ?? 0;
    if (atomicAuditCount < 9) {
      errors.push(`${file}: developer application database lifecycle transactions must append their audit before commit`);
    }
  }
}
