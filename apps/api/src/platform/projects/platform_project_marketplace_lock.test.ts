import assert from "node:assert/strict";
import test from "node:test";
import type { MarketplaceInstallation } from "#shared/marketplace";
import type { PlatformProjectRecord } from "#shared/projects";
import { projectAccessIsElevated, projectServiceAccessElevation } from "./platform_project_access_elevation.js";
import {
  assertMarketplaceProjectMutationAllowed,
  marketplaceProjectLockMetadata,
  marketplaceProjectLockOperation,
  marketplaceProjectUnlockMetadata,
} from "./platform_project_marketplace_lock.js";

test("locks production installation targets atomically and blocks direct resource mutation", () => {
  const project = projectRecord();
  const operation = marketplaceProjectLockOperation(project, installation(), { namespace: "runtime" }, {});
  assert.equal(operation?.kind, "project.upsert");
  if (operation?.kind !== "project.upsert") assert.fail("expected project lock operation");
  const locked = operation.project;
  assert.throws(
    () => assertMarketplaceProjectMutationAllowed(locked, { actor: "project-owner" }, project.projectId),
    /locked by managed Marketplace installation/u,
  );
  assert.doesNotThrow(() =>
    assertMarketplaceProjectMutationAllowed(
      locked,
      projectServiceAccessElevation("marketplace-installation", "execute governed Marketplace installation", {
        projectId: project.projectId,
      }),
      project.projectId,
    ),
  );
});

test("does not lock Bootstrap or unselected managed installations", () => {
  const project = projectRecord();
  assert.equal(
    marketplaceProjectLockOperation(project, { ...installation(), installationMode: "bootstrap" }, {}, {}),
    undefined,
  );
  assert.equal(
    marketplaceProjectLockOperation(
      project,
      {
        ...installation(),
        target: { projectId: project.projectId, lockProject: false },
      },
      {},
      {},
    ),
    undefined,
  );
});

test("locks Singleton installations with the same governed policy as Production", () => {
  const project = projectRecord();
  const singleton = { ...installation(), installationMode: "singleton" as const };
  const operation = marketplaceProjectLockOperation(project, singleton, {}, {});
  assert.equal(operation?.kind, "project.upsert");
  assert.equal(
    operation?.kind === "project.upsert"
      ? (operation.project.metadata?.marketplaceProjectLock as { installationId?: string })?.installationId
      : undefined,
    "installation-one",
  );
});

test("locks a completed managed installation after installation settings change", () => {
  const metadata = marketplaceProjectLockMetadata(
    projectRecord(),
    { ...installation(), target: { projectId: "project-target", lockProject: false } },
    "project-owner",
    "2026-08-13T03:00:00.000Z",
  );
  assert.deepEqual(metadata.marketplaceProjectLock, {
    schemaVersion: "marketplace-project-lock/v1",
    installationId: "installation-one",
    productId: "product-one",
    productVersion: "1.0.0",
    lockedAt: "2026-08-13T03:00:00.000Z",
    lockedBy: "project-owner",
  });
});

test("project unlock removes the active lock and retains audit evidence", () => {
  const lockOperation = marketplaceProjectLockOperation(projectRecord(), installation(), { namespace: "runtime" }, {});
  if (lockOperation?.kind !== "project.upsert") assert.fail("expected project lock operation");
  const lockedProject = lockOperation.project;
  const metadata = marketplaceProjectUnlockMetadata(
    lockedProject,
    "installation-one",
    "project-owner",
    "Resume controlled project authoring",
    "2026-08-13T02:00:00.000Z",
  );
  assert.equal(metadata.marketplaceProjectLock, undefined);
  assert.deepEqual(metadata.marketplaceProjectUnlock, {
    schemaVersion: "marketplace-project-unlock/v1",
    installationId: "installation-one",
    reason: "Resume controlled project authoring",
    unlockedAt: "2026-08-13T02:00:00.000Z",
    unlockedBy: "project-owner",
  });
  assert.throws(
    () => marketplaceProjectUnlockMetadata(lockedProject, "installation-other", "owner", "reason", "now"),
    /different Marketplace installation/,
  );
});

test("project unlock service authority is purpose-bound", () => {
  const target = { projectId: "project-target" };
  const unlockAccess = projectServiceAccessElevation(
    "marketplace-installation",
    "unlock governed Marketplace installation project",
    target,
  );
  assert.equal(projectAccessIsElevated(unlockAccess, "project.manage", target), true);
  const installAccess = projectServiceAccessElevation(
    "marketplace-installation",
    "execute governed Marketplace installation",
    target,
  );
  assert.throws(
    () => projectAccessIsElevated(installAccess, "project.manage", target),
    /does not allow capability 'project.manage'/,
  );
});

function projectRecord(): PlatformProjectRecord {
  return {
    projectId: "project-target",
    name: "Target",
    portfolio: "Default",
    status: "active",
    role: "owner",
    icon: "folder-close",
    createdAt: "2026-08-13T00:00:00.000Z",
    createdBy: "project-owner",
    updatedAt: "2026-08-13T00:00:00.000Z",
    updatedBy: "project-owner",
    tags: [],
    members: [],
  };
}

function installation(): MarketplaceInstallation {
  return {
    installationId: "installation-one",
    productId: "product-one",
    productName: "Product one",
    version: "1.0.0",
    installationMode: "production",
    projectId: "project-target",
    projectName: "Target",
    target: { projectId: "project-target", lockProject: true },
    status: "installed",
    installedAt: "2026-08-13T01:00:00.000Z",
    completedAt: "2026-08-13T01:01:00.000Z",
    installedBy: "project-owner",
    inputValues: {},
    generatedDraftIds: [],
    resourceStates: [],
  } as MarketplaceInstallation;
}
