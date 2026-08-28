import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MarketplaceUninstallJob } from "#shared/marketplace";
import {
  PostgresPlatformPersistenceService,
  platformDatabaseUrl
} from "../../core/persistence/postgres/platform_persistence_postgres.js";
import {
  getMarketplaceUninstallJob,
  writeMarketplaceUninstallJob
} from "../uninstall/marketplace_uninstall_persistence.js";

const RUN_POSTGRES_SMOKE = process.env.FOUNDRY_MARKETPLACE_POSTGRES_SMOKE === "1";
describe("Marketplace execution PostgreSQL smoke", () => {
  it("restores an uninstall command through a fresh persistence service", {
    skip: RUN_POSTGRES_SMOKE
      ? false
      : "Set FOUNDRY_MARKETPLACE_POSTGRES_SMOKE=1 with FOUNDRY_DATABASE_URL to run this PostgreSQL smoke."
  }, async () => {
    const connectionString = platformDatabaseUrl();
    assert.ok(connectionString, "FOUNDRY_DATABASE_URL is required.");
    const scope = smokeScope();
    const first = new PostgresPlatformPersistenceService(process.cwd(), connectionString);
    try {
      await writeMarketplaceUninstallJob(
        first,
        scope.namespace,
        uninstallJob(scope.projectId),
        scope
      );
    } finally {
      await closePersistence(first);
    }

    const restarted = new PostgresPlatformPersistenceService(process.cwd(), connectionString);
    try {
      const restored = await getMarketplaceUninstallJob(
        restarted,
        scope.namespace,
        "uninstall-postgres-smoke",
        scope
      );
      assert.equal(restored?.projectId, scope.projectId);
      assert.equal(restored?.status, "awaiting_authorization");
      assert.equal(restored?.requestedBy, "marketplace-postgres-smoke");
    } finally {
      await closePersistence(restarted);
    }
  });
});

function uninstallJob(projectId: string): MarketplaceUninstallJob {
  return {
    uninstallId: "uninstall-postgres-smoke",
    installationId: "installation-postgres-smoke",
    projectId,
    status: "awaiting_authorization",
    attempt: 1,
    authorizationDraftId: "draft-postgres-smoke",
    cleanupDraftIds: [],
    resources: [],
    requestedAt: "2026-07-30T00:00:00.000Z",
    requestedBy: "marketplace-postgres-smoke",
    updatedAt: "2026-07-30T00:00:00.000Z"
  };
}

function smokeScope(): {
  organizationId: string;
  spaceId: string;
  namespace: string;
  projectId: string;
} {
  const organizationId = process.env.FOUNDRY_MARKETPLACE_POSTGRES_SMOKE_ORGANIZATION_ID?.trim();
  const spaceId = process.env.FOUNDRY_MARKETPLACE_POSTGRES_SMOKE_SPACE_ID?.trim();
  const namespace = process.env.FOUNDRY_MARKETPLACE_POSTGRES_SMOKE_NAMESPACE?.trim();
  const projectId = process.env.FOUNDRY_MARKETPLACE_POSTGRES_SMOKE_PROJECT_ID?.trim();
  assert.ok(
    organizationId && spaceId && namespace && projectId,
    "Marketplace PostgreSQL smoke requires explicit organization, space, namespace, and project IDs from the live project directory."
  );
  return { organizationId, spaceId, namespace, projectId };
}

async function closePersistence(
  persistence: PostgresPlatformPersistenceService
): Promise<void> {
  const pool = (persistence as unknown as {
    pool?: { end(): Promise<void> };
  }).pool;
  await pool?.end();
}
