import type { DeveloperApplicationRecord } from "#shared/developer-applications";
import { describe, expect, it } from "vitest";
import { areValidOauthRedirectUris, developerConsoleMetricRanges, developerRepositorySdkPackage, hasReadyOntologySdk, isWebsiteSubdomainValid, normalizeOauthRedirectUris, osdkDocumentationLabel, osdkObjectDocumentationSections, withRequiredOntologySdkOperations } from "./DeveloperConsole";
import { developerApplicationDocumentationSnippet, developerApplicationOperationSnippet } from "./application/DeveloperApplicationDocumentation";
import { developerConsoleLatencyPercentiles, developerConsoleMetricBuckets, developerConsoleMetricSuccessRate, developerConsoleMetricWindow } from "./application/DeveloperApplicationMetricsModel";
import { developerApplicationRid, developerApplicationTabFromValue, filterApplications, hasValidRedirectUri } from "./DeveloperConsoleModel";
import { nextSdkVersion, osdkObjectDependencyCounts, resourceCatalogGroup, resourcePickerMatchesQuery, splitAllowlist, withPlatformSdkOperation } from "./application/management/DeveloperApplicationManagementPanels";

function application(overrides: Partial<DeveloperApplicationRecord> = {}): DeveloperApplicationRecord {
  return {
    applicationId: "developer-app-coffee",
    projectId: "project-coffee",
    slug: "coffee-operating-picture",
    displayName: "Coffee Operating Picture",
    description: "Ontology-backed operating application",
    applicationType: "client",
    status: "active",
    revision: 3,
    resourceSelection: {
      scope: "project",
      objectTypeIds: ["coffee.Shop"],
      interfaceTypeIds: [],
      linkTypeIds: [],
      actionTypeIds: [],
      logicFunctionIds: [],
      platformOperations: ["objects.query"]
    },
    authorizationProfile: { mode: "user_delegated", restrictionMode: "restricted", redirectUris: [], corsOrigins: [] },
    latestReadySdkVersion: "1.2.0",
    createdAt: "2026-03-06T00:00:00.000Z",
    createdBy: "gena",
    updatedAt: "2026-03-07T00:00:00.000Z",
    updatedBy: "gena",
    ...overrides
  };
}

describe("Developer Console application filtering", () => {
  const apps = [
    application(),
    application({
      applicationId: "developer-app-supplier",
      projectId: "project-supplier",
      slug: "supplier-assistant",
      displayName: "Supplier assistant",
      description: "Supplier workflow",
      createdBy: "platform-admin",
      updatedBy: "platform-admin"
    })
  ];

  it("filters by governed application content", () => {
    expect(filterApplications(apps, "all", "ontology", ["platform-admin"]).map((app) => app.displayName)).toEqual([
      "Coffee Operating Picture"
    ]);
  });

  it("keeps only applications created or edited by the active user", () => {
    expect(filterApplications(apps, "mine", "", ["platform-admin"]).map((app) => app.displayName)).toEqual([
      "Supplier assistant"
    ]);
  });

  it("filters applications by project boundary", () => {
    expect(filterApplications(apps, "all", "", [], "project-coffee").map((app) => app.applicationId)).toEqual([
      "developer-app-coffee"
    ]);
  });

  it("returns an empty favorites view until favorites are persisted", () => {
    expect(filterApplications(apps, "favorites", "", ["platform-admin"])).toEqual([]);
  });

  it("keeps archived applications out of recents but visible in all", () => {
    const archived = application({ applicationId: "developer-app-archived", status: "archived" });
    expect(filterApplications([...apps, archived], "recents", "", []).map((app) => app.applicationId)).not.toContain(archived.applicationId);
    expect(filterApplications([...apps, archived], "all", "", []).map((app) => app.applicationId)).toContain(archived.applicationId);
  });
});

describe("Developer Console governed configuration helpers", () => {
  it("recognizes configured OAuth redirect URLs", () => {
    expect(hasValidRedirectUri([])).toBe(false);
    expect(hasValidRedirectUri([""])).toBe(false);
    expect(hasValidRedirectUri(["not-a-url"])).toBe(false);
    expect(hasValidRedirectUri(["http://localhost:8080/auth/callback"])).toBe(true);
    expect(hasValidRedirectUri(["https://app.example/auth/callback"])).toBe(true);
  });

  it("derives a stable application RID from persisted project and application identifiers", () => {
    expect(developerApplicationRid(application())).toBe(
      "ri.developer-applications.project-coffee.developer-app-coffee"
    );
  });

  it("restores valid application tabs and falls back to overview", () => {
    expect(developerApplicationTabFromValue("startDeveloping")).toBe("startDeveloping");
    expect(developerApplicationTabFromValue("not-a-tab")).toBe("overview");
    expect(developerApplicationTabFromValue(null)).toBe("overview");
  });

  it("normalizes generated OSDK labels without duplicating the documentation prefix", () => {
    expect(osdkDocumentationLabel("[OSDK] Delivery Log")).toBe("Delivery Log");
    expect(osdkDocumentationLabel("Supplier")).toBe("Supplier");
    expect(developerRepositorySdkPackage("coffee-operating-picture")).toBe("@coffee-operating-picture/sdk");
    expect(osdkObjectDocumentationSections("Ingredient").map((section) => section.label)).toEqual(expect.arrayContaining([
      "Load single [OSDK] Ingredient",
      "Load linked [OSDK] Supplier",
      "Filtering",
      "Subscribe to object sets"
    ]));
  });

  it("generates executable SDK documentation examples for every official language selector", () => {
    expect(developerApplicationDocumentationSnippet("coffee-app", "TypeScript", "Shop", "/objects/Shop", "one"))
      .toContain('from "@coffee-app/sdk"');
    expect(developerApplicationDocumentationSnippet("coffee-app", "Python", "Shop", "/objects/Shop", "page"))
      .toContain("client.ontology.objects.Shop.page");
    expect(developerApplicationDocumentationSnippet("coffee-app", "Java", "Shop", "/objects/Shop", "page"))
      .toContain('client.queryObjects("Shop"');
    expect(developerApplicationDocumentationSnippet("coffee-app", "cURL", "Shop", "/objects/Shop", "one"))
      .toContain('curl --request GET');
    expect(developerApplicationOperationSnippet("cURL", "action", "approve", "/actions/approve/apply", ["requestId"]))
      .toContain('"requestId":"<requestId>"');
  });

  it("suggests the first SDK version and then increments the latest patch", () => {
    expect(nextSdkVersion([])).toBe("0.1.0");
    expect(nextSdkVersion([
      { semver: "0.2.7" },
      { semver: "1.0.1" },
      { semver: "1.0.3" }
    ] as never)).toBe("1.0.4");
  });

  it("normalizes multiline client allowlists without duplicate entries", () => {
    expect(splitAllowlist("https://app.example/callback\nhttps://app.example/callback, https://app.example/complete"))
      .toEqual(["https://app.example/callback", "https://app.example/complete"]);
  });

  it("updates Platform SDK operations without changing Ontology resources", () => {
    const original = application().resourceSelection;
    const enabled = withPlatformSdkOperation(original, "logic.run", true);
    expect(enabled.platformOperations).toEqual(["objects.query", "logic.run"]);
    expect(enabled.objectTypeIds).toEqual(["coffee.Shop"]);
    expect(original.platformOperations).toEqual(["objects.query"]);

    const disabled = withPlatformSdkOperation(enabled, "objects.query", false);
    expect(disabled.platformOperations).toEqual(["logic.run"]);
    expect(disabled.objectTypeIds).toEqual(["coffee.Shop"]);
  });

  it("adds the platform operations required by selected Ontology resources", () => {
    const original = application().resourceSelection;
    const completed = withRequiredOntologySdkOperations(original);
    expect(completed.platformOperations).toEqual(["objects.query", "objects.read"]);
    expect(completed.objectTypeIds).toEqual(original.objectTypeIds);
    expect(withRequiredOntologySdkOperations(completed)).toBe(completed);
  });

  it("keeps Ontology SDK documentation unavailable until a generated version is ready", () => {
    expect(hasReadyOntologySdk([])).toBe(false);
    expect(hasReadyOntologySdk([{ status: "generating" }] as never)).toBe(false);
    expect(hasReadyOntologySdk([{ status: "ready" }] as never)).toBe(true);
  });

  it("accepts deployable website subdomains and rejects malformed names", () => {
    expect(isWebsiteSubdomainValid("coffee-picture")).toBe(true);
    expect(isWebsiteSubdomainValid("coffee2")).toBe(true);
    expect(isWebsiteSubdomainValid("-coffee")).toBe(false);
    expect(isWebsiteSubdomainValid("coffee_picture")).toBe(false);
    expect(isWebsiteSubdomainValid("")).toBe(false);
  });

  it("limits official metrics presets to the documented 30-day history", () => {
    expect(developerConsoleMetricRanges).toEqual(["day", "twoDays", "week", "twoWeeks", "month", "custom"]);
    expect(developerConsoleMetricRanges).not.toContain("quarter");
    expect(developerConsoleMetricRanges).not.toContain("halfYear");
  });

  it("filters and buckets Developer Console usage within the selected official metric window", () => {
    const now = new Date("2026-08-13T12:00:00.000Z");
    const records = [
      { recordedAt: "2026-08-13T11:15:00.000Z", decision: "authorized" },
      { recordedAt: "2026-08-13T11:45:00.000Z", decision: "denied" },
      { recordedAt: "2026-08-01T00:00:00.000Z", decision: "authorized" }
    ] as never;
    const buckets = developerConsoleMetricBuckets(records, "day", "en-US", now);
    expect(buckets.reduce((total, bucket) => total + bucket.total, 0)).toBe(2);
    expect(developerConsoleMetricSuccessRate(records)).toBeCloseTo(2 / 3);
    expect(developerConsoleMetricWindow("custom", now, { from: "2026-01-01", to: "2027-01-01" }).from.toISOString())
      .toBe("2026-07-14T12:00:00.000Z");
  });

  it("calculates official latency percentiles from persisted authorization telemetry", () => {
    const records = [1, 2, 3, 4, 100].map((latencyMs) => ({ latencyMs })) as never;
    expect(developerConsoleLatencyPercentiles(records)).toEqual({ p50: 3, p75: 4, p95: 80.8, p99: 96.16 });
    expect(developerConsoleLatencyPercentiles([])).toEqual({ p50: null, p75: null, p95: null, p99: null });
  });

  it("normalizes and validates OAuth callback allowlists", () => {
    expect(normalizeOauthRedirectUris([
      " http://localhost:8080/auth/callback ",
      "http://localhost:8080/auth/callback",
      "https://app.example/callback"
    ])).toEqual([
      "http://localhost:8080/auth/callback",
      "https://app.example/callback"
    ]);
    expect(areValidOauthRedirectUris(["http://localhost:8080/auth/callback"])).toBe(true);
    expect(areValidOauthRedirectUris(["not-a-url"])).toBe(false);
    expect(areValidOauthRedirectUris([])).toBe(false);
  });

  it("derives stable resource picker groups from governed resource identifiers", () => {
    expect(resourceCatalogGroup("coffee.Shop")).toBe("coffee");
    expect(resourceCatalogGroup("supply:Order")).toBe("supply");
    expect(resourceCatalogGroup("ungrouped")).toBe("ungrouped");
  });

  it("matches resource picker searches across OSDK labels and metadata", () => {
    const item = { id: "OsdkDeliveryLog", label: "[OSDK] Delivery Log", description: "Coffee delivery records", metadata: "Object type" };
    expect(resourcePickerMatchesQuery(item, "osdk")).toBe(true);
    expect(resourcePickerMatchesQuery(item, "delivery")).toBe(true);
    expect(resourcePickerMatchesQuery(item, "function")).toBe(false);
  });

  it("derives the Coffee OSDK object dependency summary", () => {
    expect(osdkObjectDependencyCounts("OsdkSupplier").links).toBe(2);
    expect(osdkObjectDependencyCounts("OsdkDeliveryLog").links).toBe(1);
    expect(osdkObjectDependencyCounts("OsdkIngredient").links).toBe(1);
  });
});
