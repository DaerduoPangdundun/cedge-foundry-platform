import type pg from "pg";
import type {
  PlatformProjectResourceFilesStageOperation
} from "../../../../platform/projects/files/platform_project_resource_file_persistence.js";
import { setPostgresTenantContext } from "../platform_persistence_postgres_tenant.js";
import { prunePostgresProjectResourceFileContents } from "./platform_persistence_postgres_project_file_contents.js";
import {
  deletePostgresProjectResourceFileTransactionManifests,
  insertPostgresProjectResourceFileTransactionManifests,
  lockPostgresProjectResourceFileScope,
  projectResourceFileWriteRows,
  upsertPostgresProjectResourceFileBranchPointer,
  upsertPostgresProjectResourceFileTransaction
} from "./platform_persistence_postgres_project_files.js";

export async function stagePostgresProjectResourceFiles(
  client: pg.PoolClient,
  operation: PlatformProjectResourceFilesStageOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  await lockPostgresProjectResourceFileScope(client, tenant, operation);
  const createdBy = operation.files[0]?.createdBy ?? "system";
  const transactionCommittedAt = await upsertPostgresProjectResourceFileTransaction(
    client,
    tenant,
    operation,
    {
      transactionId: operation.transactionId,
      transactionType: "SNAPSHOT",
      committedAt: operation.committedAt,
      createdBy,
      fileCount: operation.files.length,
      payload: { source: "project-resource-files.stage" }
    }
  );
  await upsertPostgresProjectResourceFileBranchPointer(client, tenant, operation, {
    branchName: operation.branchName,
    transactionId: operation.transactionId,
    transactionCommittedAt,
    createdAt: transactionCommittedAt,
    createdBy
  });
  const replacedManifests = await deletePostgresProjectResourceFileTransactionManifests(
    client,
    tenant,
    operation,
    operation.transactionId,
    transactionCommittedAt
  );
  await insertPostgresProjectResourceFileTransactionManifests(
    client,
    tenant,
    operation,
    operation.transactionId,
    transactionCommittedAt,
    projectResourceFileWriteRows(operation.files)
  );
  if (replacedManifests) await prunePostgresProjectResourceFileContents(client, tenant, operation);
}
