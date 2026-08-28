import assert from "node:assert/strict";
import test from "node:test";
import type {
  MarketplaceInstallation,
  MarketplaceProduct,
} from "#shared/marketplace";
import {
  MarketplaceError,
  resolveMarketplaceInstallationTransition,
  supersedeMarketplaceInstallationSource,
} from "../core/marketplace.js";

test("records an explicit upgrade from the governed source installation", () => {
  const source = installation("1.0.0");
  assert.deepEqual(
    resolveMarketplaceInstallationTransition(
      product("2.0.0"),
      "project-one",
      {
        operation: "upgrade",
        sourceInstallationId: source.installationId,
      },
      [source],
    ),
    {
      operation: "upgrade",
      sourceInstallationId: source.installationId,
      fromVersion: "1.0.0",
      toVersion: "2.0.0",
    },
  );
});

test("allows an explicit downgrade and rejects a reversed upgrade", () => {
  const source = installation("2.0.0");
  assert.equal(
    resolveMarketplaceInstallationTransition(
      product("1.0.0"),
      "project-one",
      {
        operation: "downgrade",
        sourceInstallationId: source.installationId,
      },
      [source],
    ).toVersion,
    "1.0.0",
  );
  assert.throws(
    () =>
      resolveMarketplaceInstallationTransition(
        product("1.0.0"),
        "project-one",
        {
          operation: "upgrade",
          sourceInstallationId: source.installationId,
        },
        [source],
      ),
    (error) => error instanceof MarketplaceError && error.status === 409,
  );
});

test("fails closed for a source outside the requested project", () => {
  const source = installation("1.0.0", "project-two");
  assert.throws(
    () =>
      resolveMarketplaceInstallationTransition(
        product("2.0.0"),
        "project-one",
        {
          operation: "upgrade",
          sourceInstallationId: source.installationId,
        },
        [source],
      ),
    (error) => error instanceof MarketplaceError && error.status === 403,
  );
});

test("retries only the same version of a failed installation", () => {
  const source = { ...installation("1.0.0"), status: "failed" as const };
  assert.deepEqual(
    resolveMarketplaceInstallationTransition(
      product("1.0.0"),
      "project-one",
      {
        operation: "retry",
        sourceInstallationId: source.installationId,
      },
      [source],
    ),
    {
      operation: "retry",
      sourceInstallationId: source.installationId,
      fromVersion: "1.0.0",
      toVersion: "1.0.0",
    },
  );
  assert.throws(
    () =>
      resolveMarketplaceInstallationTransition(
        product("2.0.0"),
        "project-one",
        {
          operation: "retry",
          sourceInstallationId: source.installationId,
        },
        [source],
      ),
    (error) => error instanceof MarketplaceError && error.status === 409,
  );
});

test("edits only the same version of an installed source", () => {
  const source = installation("1.0.0");
  assert.deepEqual(
    resolveMarketplaceInstallationTransition(
      product("1.0.0"),
      "project-one",
      { operation: "edit", sourceInstallationId: source.installationId },
      [source],
    ),
    {
      operation: "edit",
      sourceInstallationId: source.installationId,
      fromVersion: "1.0.0",
      toVersion: "1.0.0",
    },
  );
  assert.throws(
    () =>
      resolveMarketplaceInstallationTransition(
        product("2.0.0"),
        "project-one",
        { operation: "edit", sourceInstallationId: source.installationId },
        [source],
      ),
    /edit must use the installed product version/,
  );
  assert.throws(
    () =>
      resolveMarketplaceInstallationTransition(
        product("1.0.0"),
        "project-one",
        {
          operation: "edit",
          sourceInstallationId: source.installationId,
          target: { folderId: "different-output-folder" },
        },
        [source],
      ),
    /edit must preserve the installed output target/,
  );
  assert.throws(
    () =>
      resolveMarketplaceInstallationTransition(
        product("1.0.0"),
        "project-one",
        {
          operation: "edit",
          sourceInstallationId: source.installationId,
          installationMode: "singleton",
        },
        [source],
      ),
    /edit must preserve the installed installation mode/,
  );
});

test("supersedes only a completed singleton replacement source", () => {
  const source = installation("1.0.0");
  const replacement: MarketplaceInstallation = {
    ...installation("2.0.0"),
    installationId: "installation-2.0.0",
    installationMode: "singleton",
    transition: {
      operation: "upgrade",
      sourceInstallationId: source.installationId,
      fromVersion: source.version,
      toVersion: "2.0.0",
    },
  };
  const superseded = supersedeMarketplaceInstallationSource(
    replacement,
    [source],
    "2026-08-07T00:00:00.000Z",
  );
  assert.equal(superseded?.status, "superseded");
  assert.equal(
    superseded?.supersededByInstallationId,
    replacement.installationId,
  );
  assert.equal(superseded?.supersededAt, "2026-08-07T00:00:00.000Z");
  assert.equal(
    supersedeMarketplaceInstallationSource(
      { ...replacement, status: "installing" },
      [source],
      "2026-08-07T00:00:00.000Z",
    ),
    undefined,
  );
});

test("does not supersede a production replacement source", () => {
  const source = installation("1.0.0");
  const replacement: MarketplaceInstallation = {
    ...installation("2.0.0"),
    installationId: "installation-2.0.0",
    installationMode: "production",
    transition: {
      operation: "upgrade",
      sourceInstallationId: source.installationId,
      fromVersion: source.version,
      toVersion: "2.0.0",
    },
  };
  assert.equal(
    supersedeMarketplaceInstallationSource(replacement, [source]),
    undefined,
  );
});

function installation(
  version: string,
  projectId = "project-one",
): MarketplaceInstallation {
  return {
    installationId: `installation-${version}`,
    productId: "starter",
    productName: "Starter",
    version,
    projectId,
    projectName: projectId,
    status: "installed",
    installedAt: "2026-01-01T00:00:00.000Z",
    installedBy: "installer",
    inputValues: {},
    generatedDraftIds: [],
  };
}

function product(version: string): MarketplaceProduct {
  return {
    productId: "starter",
    storeId: "local",
    name: "Starter",
    summary: "Starter",
    description: "Starter",
    category: "Applications",
    version,
    releaseChannel: "release",
    icon: "applications",
    tags: [],
    updatedAt: "2026-01-01T00:00:00.000Z",
    builder: "Platform",
    content: {
      ontologyObjects: [],
      actionTypes: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: [],
    },
    inputs: [],
    changelog: [],
  };
}
