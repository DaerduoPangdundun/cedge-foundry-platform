import assert from "node:assert/strict";
import test from "node:test";
import type { FoundryConfigDraftRecord } from "#shared/foundry-config";
import type {
  MarketplaceAutoUpgradePolicy,
  MarketplaceInstallation,
  MarketplaceMaintenanceDay,
  MarketplaceProduct,
  MarketplaceProductVersion
} from "#shared/marketplace";
import {
  marketplaceAutoUpgradeCandidates,
  marketplaceAutoUpgradeIdempotencyKey,
  marketplaceAutoUpgradePoliciesFromPublishedHistory,
  marketplaceMaintenanceWindowContains,
  marketplaceOfficialReleaseChannel,
  marketplaceReleaseChannelAccepts
} from "./marketplace_auto_upgrade_policy.js";

test("uses the latest published project product auto-upgrade policy", () => {
  const policies = marketplaceAutoUpgradePoliciesFromPublishedHistory([
    publishedPolicy(false, "2026-01-01T00:00:00.000Z"),
    publishedPolicy(true, "2026-02-01T00:00:00.000Z")
  ]);

  assert.equal(policies.length, 1);
  assert.equal(policies[0]?.enabled, true);
  assert.equal(policies[0]?.maintenanceWindow.mode, "scheduled");
  assert.ok(policies[0] && "timeZone" in policies[0].maintenanceWindow);
  assert.equal(policies[0].maintenanceWindow.timeZone, "Asia/Shanghai");
});

test("keeps installation-scoped policies independent within one project product", () => {
  const firstDraft = publishedPolicy(true, "2026-02-01T00:00:00.000Z", "installation-one");
  const secondDraft = publishedPolicy(true, "2026-02-02T00:00:00.000Z", "installation-two");
  const policies = marketplaceAutoUpgradePoliciesFromPublishedHistory([
    firstDraft,
    secondDraft
  ]);
  assert.deepEqual(
    policies.map((policy) => policy.installationId).sort(),
    ["installation-one", "installation-two"]
  );

  const first = { ...installation("1.0.0"), installationId: "installation-one" };
  const second = { ...installation("1.0.0"), installationId: "installation-two" };
  const candidates = marketplaceAutoUpgradeCandidates(
    [{ ...autoUpgradePolicy(), installationId: "installation-two" }],
    [version("2.0.0", "2026-08-02T00:00:00.000Z")],
    [first, second],
    new Date("2026-08-09T02:30:00.000Z")
  );
  assert.deepEqual(
    candidates.map((candidate) => candidate.sourceInstallation.installationId),
    ["installation-two"]
  );
  assert.deepEqual(
    marketplaceAutoUpgradeCandidates(
      [
        autoUpgradePolicy(),
        {
          ...autoUpgradePolicy(),
          installationId: "installation-one",
          enabled: false
        }
      ],
      [version("2.0.0", "2026-08-02T00:00:00.000Z")],
      [first],
      new Date("2026-08-09T02:30:00.000Z")
    ),
    []
  );
});

test("ignores malformed or unpublished policies", () => {
  const draft = publishedPolicy(true, "2026-02-01T00:00:00.000Z");
  draft.status = "draft";
  assert.deepEqual(marketplaceAutoUpgradePoliciesFromPublishedHistory([
    draft,
    { ...publishedPolicy(true, "2026-03-01T00:00:00.000Z"), payload: {} }
  ]), []);
});

test("evaluates maintenance windows in the configured timezone, including overnight windows", () => {
  assert.equal(
    marketplaceMaintenanceWindowContains(
      new Date("2026-08-12T11:47:00.000Z"),
      { mode: "always_open" }
    ),
    true
  );
  assert.equal(
    marketplaceMaintenanceWindowContains(
      new Date("2026-08-09T18:30:00.000Z"),
      window("monday", "02:00", "04:00", "Asia/Shanghai")
    ),
    true
  );
  assert.equal(
    marketplaceMaintenanceWindowContains(
      new Date("2026-08-09T17:30:00.000Z"),
      window("monday", "02:00", "04:00", "Asia/Shanghai")
    ),
    false
  );
  assert.equal(
    marketplaceMaintenanceWindowContains(
      new Date("2026-08-09T16:30:00.000Z"),
      window("sunday", "23:00", "01:00", "Asia/Shanghai")
    ),
    true
  );
  assert.equal(
    marketplaceMaintenanceWindowContains(
      new Date("2026-08-09T17:30:00.000Z"),
      window("sunday", "23:00", "01:00", "Asia/Shanghai")
    ),
    false
  );
});

test("selects the newest non-recalled channel version and suppresses duplicate or failed commands", () => {
  const source = installation("1.0.0");
  const policy = autoUpgradePolicy();
  const versions = [
    version("1.0.0", "2026-08-01T00:00:00.000Z"),
    version("2.0.0", "2026-08-02T00:00:00.000Z"),
    { ...version("3.0.0", "2026-08-03T00:00:00.000Z"), status: "recalled" as const },
    version("9.0.0", "2026-08-04T00:00:00.000Z", "beta")
  ];
  const candidates = marketplaceAutoUpgradeCandidates(
    [policy],
    versions,
    [source],
    new Date("2026-08-09T02:30:00.000Z")
  );
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0]?.targetVersion.version, "2.0.0");

  const pendingTarget: MarketplaceInstallation = {
    ...installation("2.0.0"),
    installationId: "installation-pending",
    status: "installing",
    transition: {
      operation: "upgrade",
      sourceInstallationId: source.installationId,
      fromVersion: source.version,
      toVersion: "2.0.0"
    }
  };
  assert.deepEqual(
    marketplaceAutoUpgradeCandidates(
      [policy],
      versions,
      [source, pendingTarget],
      new Date("2026-08-09T02:30:00.000Z")
    ),
    []
  );
  assert.deepEqual(
    marketplaceAutoUpgradeCandidates(
      [policy],
      versions,
      [source],
      new Date("2026-08-09T02:30:00.000Z"),
      { failedIdempotencyKeys: new Set([marketplaceAutoUpgradeIdempotencyKey(candidates[0]!)]) }
    ),
    []
  );
  assert.deepEqual(
    marketplaceAutoUpgradeCandidates(
      [{ ...policy, enabled: false }],
      versions,
      [source],
      new Date("2026-08-09T02:30:00.000Z")
    ),
    []
  );
});

test("carries installation-scoped settings across upgrades and lets the nearest policy win", () => {
  const ancestor = {
    ...installation("1.0.0"),
    status: "superseded" as const,
    supersededByInstallationId: "installation-2.0.0",
  };
  const current = installation("2.0.0");
  const inheritedPolicy = {
    ...autoUpgradePolicy(),
    installationId: ancestor.installationId,
  };
  const target = version("3.0.0", "2026-08-03T00:00:00.000Z");

  const inherited = marketplaceAutoUpgradeCandidates(
    [inheritedPolicy],
    [target],
    [ancestor, current],
    new Date("2026-08-09T02:30:00.000Z"),
  );
  assert.equal(inherited[0]?.sourceInstallation.installationId, current.installationId);

  assert.deepEqual(
    marketplaceAutoUpgradeCandidates(
      [
        inheritedPolicy,
        {
          ...autoUpgradePolicy(),
          installationId: current.installationId,
          enabled: false,
          requestedAt: "2026-08-02T00:00:00.000Z",
        },
      ],
      [target],
      [ancestor, current],
      new Date("2026-08-09T02:30:00.000Z"),
    ),
    [],
  );
});

test("applies the official hierarchical Release, Pre-Stable, and Stable channel contract", () => {
  assert.equal(marketplaceOfficialReleaseChannel("Release"), "release");
  assert.equal(marketplaceOfficialReleaseChannel("test"), "pre-stable");
  assert.equal(marketplaceOfficialReleaseChannel("custom"), undefined);
  assert.equal(marketplaceReleaseChannelAccepts("release", "release"), true);
  assert.equal(marketplaceReleaseChannelAccepts("release", "pre-stable"), true);
  assert.equal(marketplaceReleaseChannelAccepts("Release", "Stable"), true);
  assert.equal(marketplaceReleaseChannelAccepts("pre-stable", "release"), false);
  assert.equal(marketplaceReleaseChannelAccepts("pre-stable", "stable"), true);
  assert.equal(marketplaceReleaseChannelAccepts("stable", "pre-stable"), false);
  assert.equal(marketplaceReleaseChannelAccepts("stable", "stable"), true);
  assert.equal(marketplaceReleaseChannelAccepts("test", "stable"), true);
  assert.equal(marketplaceReleaseChannelAccepts("beta", "stable"), true);

  const source = installation("1.0.0");
  const versions = [
    version("2.0.0", "2026-08-02T00:00:00.000Z", "release"),
    version("3.0.0", "2026-08-03T00:00:00.000Z", "pre-stable"),
    version("4.0.0", "2026-08-04T00:00:00.000Z", "stable")
  ];
  const atMaintenanceWindow = new Date("2026-08-09T02:30:00.000Z");

  assert.equal(
    marketplaceAutoUpgradeCandidates(
      [{ ...autoUpgradePolicy(), releaseChannel: "release" }],
      versions,
      [source],
      atMaintenanceWindow
    )[0]?.targetVersion.version,
    "4.0.0"
  );
  assert.equal(
    marketplaceAutoUpgradeCandidates(
      [{ ...autoUpgradePolicy(), releaseChannel: "pre-stable" }],
      versions,
      [source],
      atMaintenanceWindow
    )[0]?.targetVersion.version,
    "4.0.0"
  );
  assert.equal(
    marketplaceAutoUpgradeCandidates(
      [{ ...autoUpgradePolicy(), releaseChannel: "stable" }],
      versions,
      [source],
      atMaintenanceWindow
    )[0]?.targetVersion.version,
    "4.0.0"
  );
});

function autoUpgradePolicy(): MarketplaceAutoUpgradePolicy {
  return {
    productId: "starter",
    projectId: "project-one",
    enabled: true,
    releaseChannel: "stable",
    maintenanceWindow: window("sunday", "02:00", "04:00", "UTC"),
    requestedAt: "2026-08-01T00:00:00.000Z",
    requestedBy: "owner"
  };
}

function publishedPolicy(
  enabled: boolean,
  publishedAt: string,
  installationId?: string
): FoundryConfigDraftRecord {
  return {
    draftId: `policy-${publishedAt}`,
    kind: "workspace",
    title: "Auto-upgrade",
    status: "published",
    createdAt: publishedAt,
    updatedAt: publishedAt,
    publishedAt,
    createdBy: "owner",
    publishedBy: "owner",
    projectId: "project-one",
    payload: {
      marketplaceAutoUpgradePolicy: {
        productId: "starter",
        projectId: "project-one",
        ...(installationId ? { installationId } : {}),
        enabled,
        releaseChannel: "stable",
        maintenanceWindow: {
          day: "sunday",
          startTime: "02:00",
          endTime: "04:00",
          timeZone: "Asia/Shanghai"
        },
        requestedAt: publishedAt,
        requestedBy: "owner"
      }
    },
    notes: []
  };
}

function window(
  day: MarketplaceMaintenanceDay,
  startTime: string,
  endTime: string,
  timeZone: string
): MarketplaceAutoUpgradePolicy["maintenanceWindow"] {
  return { day, startTime, endTime, timeZone };
}

function version(
  value: string,
  publishedAt: string,
  releaseChannel = "stable"
): MarketplaceProductVersion {
  return {
    productId: "starter",
    version: value,
    releaseChannel,
    status: "available",
    publishedAt,
    product: product(value, releaseChannel)
  };
}

function product(versionValue: string, releaseChannel = "stable"): MarketplaceProduct {
  return {
    productId: "starter",
    storeId: "local",
    name: "Starter",
    summary: "Starter",
    description: "Starter",
    category: "Applications",
    version: versionValue,
    releaseChannel,
    icon: "applications",
    tags: [],
    updatedAt: "2026-08-01T00:00:00.000Z",
    builder: "Platform",
    content: {
      ontologyObjects: [],
      actionTypes: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: []
    },
    inputs: [],
    changelog: []
  };
}

function installation(versionValue: string): MarketplaceInstallation {
  return {
    installationId: `installation-${versionValue}`,
    productId: "starter",
    productName: "Starter",
    version: versionValue,
    installationMode: "production",
    projectId: "project-one",
    projectName: "Project one",
    status: "installed",
    installedAt: "2026-08-01T00:00:00.000Z",
    installedBy: "owner",
    inputValues: {},
    generatedDraftIds: []
  };
}
