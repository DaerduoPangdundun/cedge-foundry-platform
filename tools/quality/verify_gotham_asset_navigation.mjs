import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const baseUrl = process.env.GOTHAM_VERIFY_BASE_URL ?? "http://127.0.0.1:5174";
const projectId = requiredArg("project");
const applicationId = requiredArg("application");
const workshopResourceId = requiredArg("workshop-resource");
const workshopAppId = requiredArg("workshop-app");
const objectTypeId = requiredArg("object-type");
const focusObjectId = requiredArg("focus-object");
const focusObjectSetId = requiredArg("object-set");
const pipelineResourceId = requiredArg("pipeline-resource");
const gothamUrl = `${baseUrl}/foundry/?${new URLSearchParams({
  section: "gotham",
  applicationId,
  projectId,
  resourceId: workshopResourceId,
  resourceType: "runtime-workshop",
  workshopAppId,
  workshopView: "published",
  gothamModule: "replay",
  gothamFocusObjectTypeId: objectTypeId,
  gothamFocusObjectId: focusObjectId,
  gothamFocusObjectSetId: focusObjectSetId
})}`;

function requiredArg(name) {
  const position = process.argv.indexOf(`--${name}`);
  const value = position >= 0 ? process.argv[position + 1]?.trim() : "";
  if (!value) throw new Error(`Missing required --${name} argument.`);
  return value;
}

function localAdminPassword() {
  const dotenv = readFileSync(new URL("../../.env", import.meta.url), "utf8");
  const entry = dotenv.split(/\r?\n/).find((line) => line.startsWith("PLATFORM_AUTH_DEV_ADMIN_PASSWORD="));
  const password = entry?.slice(entry.indexOf("=") + 1).trim();
  if (!password) throw new Error("PLATFORM_AUTH_DEV_ADMIN_PASSWORD is not configured.");
  return password;
}

async function openLineage(page) {
  await page.goto(gothamUrl, { waitUntil: "networkidle" });
  const details = page.getByRole("button", { name: /Source details|来源详情|ソース詳細|Quelldetails/i });
  try {
    await details.waitFor({ timeout: 15_000 });
  } catch {
    const buttons = await page.locator("button").evaluateAll((items) => items.map((item) => ({
      label: item.getAttribute("aria-label"),
      text: item.textContent?.trim()
    })).slice(0, 200));
    throw new Error(`Source details control is unavailable at ${page.url()}: ${JSON.stringify(buttons)}`);
  }
  await details.click();
  await page.getByRole("button", { name: /Governance lineage|治理血缘|ガバナンス系譜|Governance-Abstammung/i }).first().click();
  await page.locator(".workshop-map-source-lineage li").first().waitFor();
}

async function verifySceneReadPolicy(context, page) {
  const bootstrapUrl = `${baseUrl}/api/operational-apps/${encodeURIComponent(applicationId)}/bootstrap?${new URLSearchParams({
    projectId,
    resourceId: workshopResourceId,
    resourceType: "runtime-workshop"
  })}`;
  const response = await context.request.get(bootstrapUrl, {
    headers: { "X-Requested-With": "XMLHttpRequest" }
  });
  if (!response.ok()) throw new Error(`Bootstrap failed with HTTP ${response.status()}.`);
  const bootstrap = await response.json();
  const policy = bootstrap.manifest?.sceneReadPolicy;
  const registeredApplications = bootstrap.manifest
    ? undefined
    : await context.request.get(`${baseUrl}/api/apps?${new URLSearchParams({ projectId, limit: "100" })}`, {
        headers: { "X-Requested-With": "XMLHttpRequest" }
      }).then(async (candidate) => candidate.ok() ? await candidate.json() : undefined);
  if (
    policy?.mode !== "bounded_cursor_pages" ||
    !Number.isInteger(policy.pageSize) ||
    !Number.isInteger(policy.maxObjects) ||
    !Number.isInteger(policy.maxPages)
  ) throw new Error(`Bootstrap did not publish a valid scene read policy: ${JSON.stringify({
    policy,
    manifest: bootstrap.manifest,
    application: bootstrap.application,
    readiness: bootstrap.readiness,
    diagnostics: bootstrap.diagnostics,
    registeredApplications: Array.isArray(registeredApplications)
      ? registeredApplications.map((item) => ({ applicationId: item.applicationId, producer: item.producer, producerAppId: item.producerAppId }))
      : registeredApplications
  })}`);
  const spatialResponsePromise = page.waitForResponse((candidate) => {
    const url = new URL(candidate.url());
    return url.pathname.includes("/history-frame") &&
      ["west", "south", "east", "north", "longitudePropertyId", "latitudePropertyId"]
        .every((parameter) => url.searchParams.has(parameter));
  }, { timeout: 30_000 });
  await page.goto(gothamUrl, { waitUntil: "networkidle" });
  const spatialResponse = await spatialResponsePromise;
  if (!spatialResponse.ok()) {
    throw new Error(`Spatial history frame failed with HTTP ${spatialResponse.status()}.`);
  }
  const spatialFrame = await spatialResponse.json();
  const spatialWindow = spatialFrame.query?.spatialWindow;
  if (
    !spatialWindow?.bounds ||
    !spatialWindow.longitudePropertyId ||
    !spatialWindow.latitudePropertyId
  ) throw new Error(`Spatial history frame did not echo a governed viewport: ${JSON.stringify(spatialFrame.query)}`);
  if (!spatialFrame.diagnostics?.some((diagnostic) => /Object Index read boundary/i.test(diagnostic))) {
    throw new Error(`Spatial history frame did not confirm read-boundary filtering: ${JSON.stringify(spatialFrame.diagnostics)}`);
  }
  const spatialDensity = spatialFrame.spatialDensity;
  if (
    !["detail", "grid_representatives"].includes(spatialDensity?.mode) ||
    !Number.isInteger(spatialDensity.matchedObjects) ||
    spatialDensity.targetFeatures !== policy.maxObjects ||
    spatialDensity.aggregationRequired !== (spatialDensity.matchedObjects > spatialDensity.targetFeatures)
  ) throw new Error(`Spatial history frame did not publish governed density evidence: ${JSON.stringify(spatialDensity)}`);
  if (spatialDensity.mode === "grid_representatives" && (
    !spatialDensity.aggregationRequired ||
    !Number.isInteger(spatialDensity.returnedFeatures) ||
    spatialDensity.returnedFeatures > spatialDensity.targetFeatures ||
    spatialFrame.page?.hasMore
  )) throw new Error(`Spatial grid aggregation violated its feature budget: ${JSON.stringify({ spatialDensity, page: spatialFrame.page })}`);
  const spatialExecution = spatialFrame.spatialExecution;
  if (
    spatialExecution?.engine !== "postgres_postgis_grid" ||
    !["miss", "hit"].includes(spatialExecution.cache) ||
    !Number.isInteger(spatialExecution.elapsedMs) ||
    !Number.isInteger(spatialExecution.queryTimeoutMs) ||
    spatialExecution.queryTimeoutMs < 100
  ) throw new Error(`Spatial history frame did not publish governed execution evidence: ${JSON.stringify(spatialExecution)}`);
  const historyCoverage = assertHistoryCoverage(spatialFrame.historyCoverage, "spatial history frame");

  const objectHistoryUrl = `${baseUrl}/api/objects/${encodeURIComponent(objectTypeId)}/${encodeURIComponent(focusObjectId)}/history?${new URLSearchParams({
    projectId,
    resourceId: workshopResourceId,
    resourceType: "runtime-workshop",
    objectSetId: focusObjectSetId,
    limit: "100"
  })}`;
  const objectHistoryResponse = await context.request.get(objectHistoryUrl, {
    headers: { "X-Requested-With": "XMLHttpRequest" }
  });
  if (!objectHistoryResponse.ok()) throw new Error(`Object history probe failed with HTTP ${objectHistoryResponse.status()}.`);
  const objectHistory = await objectHistoryResponse.json();
  const aggregationVersion = objectHistory.versions?.find((version) =>
    version.state === "present" &&
    version.record?.properties?.[spatialWindow.longitudePropertyId] !== undefined &&
    version.record?.properties?.[spatialWindow.latitudePropertyId] !== undefined
  );
  const aggregationAt = aggregationVersion?.indexedAt ?? "9999-12-31T23:59:59.999Z";
  const aggregationUrl = new URL(spatialResponse.url());
  aggregationUrl.searchParams.set("at", aggregationAt);
  aggregationUrl.searchParams.set("targetFeatures", "1");
  aggregationUrl.searchParams.set("limit", "100");
  aggregationUrl.searchParams.set("west", "-180");
  aggregationUrl.searchParams.set("south", "-90");
  aggregationUrl.searchParams.set("east", "180");
  aggregationUrl.searchParams.set("north", "90");
  aggregationUrl.searchParams.delete("cursor");
  const aggregationResponse = await context.request.get(aggregationUrl.toString(), {
    headers: { "X-Requested-With": "XMLHttpRequest" }
  });
  if (!aggregationResponse.ok()) throw new Error(`Aggregation probe failed with HTTP ${aggregationResponse.status()}.`);
  const aggregationProbe = await aggregationResponse.json();
  const cachedAggregationResponse = await context.request.get(aggregationUrl.toString(), {
    headers: { "X-Requested-With": "XMLHttpRequest" }
  });
  if (!cachedAggregationResponse.ok()) throw new Error(`Cached aggregation probe failed with HTTP ${cachedAggregationResponse.status()}.`);
  const cachedAggregationProbe = await cachedAggregationResponse.json();
  if (
    cachedAggregationProbe.spatialExecution?.cache !== "hit" ||
    JSON.stringify(cachedAggregationProbe.spatialDensity) !== JSON.stringify(aggregationProbe.spatialDensity) ||
    JSON.stringify(cachedAggregationProbe.historyCoverage) !== JSON.stringify(aggregationProbe.historyCoverage)
  ) throw new Error(`Repeated spatial read did not hit the governed cache: ${JSON.stringify(cachedAggregationProbe.spatialExecution)}`);
  assertHistoryCoverage(aggregationProbe.historyCoverage, "aggregation probe");
  assertHistoryCoverage(cachedAggregationProbe.historyCoverage, "cached aggregation probe");
  const nonSpatialUrl = new URL(aggregationUrl);
  for (const parameter of ["west", "south", "east", "north", "longitudePropertyId", "latitudePropertyId", "targetFeatures"]) {
    nonSpatialUrl.searchParams.delete(parameter);
  }
  const nonSpatialResponse = await context.request.get(nonSpatialUrl.toString(), {
    headers: { "X-Requested-With": "XMLHttpRequest" }
  });
  if (!nonSpatialResponse.ok()) throw new Error(`Latest non-spatial history probe failed with HTTP ${nonSpatialResponse.status()}.`);
  const nonSpatialProbe = await nonSpatialResponse.json();
  if ((aggregationProbe.spatialDensity?.matchedObjects ?? 0) > 1 && (
    aggregationProbe.spatialDensity?.mode !== "grid_representatives" ||
    aggregationProbe.spatialDensity?.returnedFeatures > 1 ||
    aggregationProbe.page?.hasMore ||
    !aggregationProbe.members?.every((member) => member.spatialCluster?.count >= 1)
  )) throw new Error(`Aggregation probe did not return governed grid representatives: ${JSON.stringify(aggregationProbe)}`);
  const frame = page.locator(".gotham-replay__history-frame").first();
  await frame.waitFor();
  const preflightResponsePromise = page.waitForResponse((candidate) => candidate.url().includes("/index-rebuild-preflight"), { timeout: 30_000 });
  await frame.getByRole("button", { name: /Run safe rebuild preflight|运行安全重建预检|安全な再構築プリフライトを実行/i }).click();
  const preflightHttpResponse = await preflightResponsePromise;
  if (!preflightHttpResponse.ok()) throw new Error(`Object Index rebuild preflight failed with HTTP ${preflightHttpResponse.status()}.`);
  const rebuildPreflight = await preflightHttpResponse.json();
  if (
    rebuildPreflight.kind !== "object_set_index_rebuild_preflight" ||
    rebuildPreflight.readOnly !== true ||
    rebuildPreflight.objectSetId !== focusObjectSetId ||
    rebuildPreflight.membership?.version !== spatialFrame.membership?.version ||
    rebuildPreflight.membership?.scanned > rebuildPreflight.membership?.total ||
    rebuildPreflight.governance?.executionExposed !== false ||
    rebuildPreflight.governance?.materializationKind !== "object_index_rebuild" ||
    rebuildPreflight.projectionPlan?.targetKind !== "project_object_index" ||
    rebuildPreflight.projectionPlan?.executable !== false ||
    rebuildPreflight.projectionPlan?.approvalRequired !== true ||
    rebuildPreflight.projectionPlan?.membershipVersion !== spatialFrame.membership?.version ||
    !rebuildPreflight.projectionPlan?.idempotencyKey ||
    !["no_action", "ready_for_review", "blocked"].includes(rebuildPreflight.recommendation?.state) ||
    rebuildPreflight.trigger?.requestedAt !== spatialFrame.query.at ||
    JSON.stringify(rebuildPreflight.trigger?.coverage) !== JSON.stringify(historyCoverage) ||
    rebuildPreflight.historicalRecovery?.requestedAtState !== historyCoverage.state ||
    rebuildPreflight.historicalRecovery?.rebuildBoundary !== "current_projection_only" ||
    rebuildPreflight.historicalRecovery?.currentIndexRebuildCanBackfillRequestedAt !== false ||
    rebuildPreflight.historicalRecovery?.executable !== false
  ) throw new Error(`Object Index rebuild preflight violated its read-only scope or evidence contract: ${JSON.stringify(rebuildPreflight)}`);
  assertHistoryCoverage(rebuildPreflight.current?.coverage, "current rebuild baseline");
  const missingReconciliation = await context.request.get(
    `${baseUrl}/api/object-index-rebuild-materializations/${encodeURIComponent("gotham-verifier-missing-job")}/reconciliation?${new URLSearchParams({ projectId })}`,
    { headers: { "X-Requested-With": "XMLHttpRequest" } }
  );
  if (missingReconciliation.status() !== 404) {
    throw new Error(`Materialization reconciliation route did not preserve missing-job semantics: HTTP ${missingReconciliation.status()}.`);
  }
  await frame.getByText(/此预检只读|This preflight is read-only|このプリフライトは読み取り専用/i).waitFor();
  await frame.getByText(/隔离投影计划|Isolated projection plan|分離プロジェクション計画/i).waitFor();
  if (rebuildPreflight.recommendation?.state !== "ready_for_review") {
    const approvalActions = await frame.getByRole("button", { name: /提交重建审批|Submit rebuild approval|再構築承認を申請/i }).count();
    if (approvalActions !== 0) throw new Error("A non-reviewable rebuild preflight exposed an approval submission action.");
  }
  const eventReplayResponsePromise = page.waitForResponse((candidate) => candidate.url().includes("/event-replay-preflight"), { timeout: 30_000 });
  await frame.getByRole("button", { name: /Inspect event replay sources|检查事件回放来源|イベントリプレイソースを検査/i }).click();
  const eventReplayHttpResponse = await eventReplayResponsePromise;
  if (!eventReplayHttpResponse.ok()) throw new Error(`Event replay source preflight failed with HTTP ${eventReplayHttpResponse.status()}.`);
  const eventReplayPreflight = await eventReplayHttpResponse.json();
  if (
    eventReplayPreflight.kind !== "object_set_event_replay_preflight" ||
    eventReplayPreflight.readOnly !== true ||
    eventReplayPreflight.objectSetId !== focusObjectSetId ||
    eventReplayPreflight.requestedAt !== spatialFrame.query.at ||
    eventReplayPreflight.membership?.version !== spatialFrame.membership?.version ||
    eventReplayPreflight.governance?.executionExposed !== false ||
    eventReplayPreflight.qualification?.executable !== false ||
    eventReplayPreflight.qualification?.authoritativeEventSourceValidated !== false ||
    eventReplayPreflight.qualification?.requestedAtCovered !== false ||
    eventReplayPreflight.qualification?.candidates < 1 ||
    eventReplayPreflight.qualification?.declared !== 0 ||
    eventReplayPreflight.qualification?.validated !== 0 ||
    !eventReplayPreflight.sources?.some((source) => source.status === "not_declared" && source.blockers?.includes("event_replay_capability_not_declared"))
  ) throw new Error(`Event replay source preflight violated its read-only source qualification contract: ${JSON.stringify(eventReplayPreflight)}`);
  await frame.getByText(/事件回放来源尚不合格|Event replay sources are not qualified|イベントリプレイソースは未認定/i).waitFor();
  const historyWindow = (await frame.innerText()).replace(/\s+/g, " ").trim();
  if (/\{\d+\}/.test(historyWindow)) throw new Error(`History frame contains an unresolved i18n value: ${historyWindow}`);
  return {
    readiness: bootstrap.readiness?.state,
    policy,
    spatialWindow,
    spatialDensity,
    spatialExecution,
    historyCoverage,
    rebuildPreflight,
    eventReplayPreflight,
    lifecycleRouteProbe: { missingJobStatus: missingReconciliation.status() },
    aggregationProbe: {
      at: aggregationAt,
      spatialDensity: aggregationProbe.spatialDensity,
      page: aggregationProbe.page,
      clusterCounts: aggregationProbe.members?.map((member) => member.spatialCluster?.count)
    },
    cacheProbe: cachedAggregationProbe.spatialExecution,
    latestFrameProbe: {
      snapshot: nonSpatialProbe.snapshot,
      states: nonSpatialProbe.members?.reduce((counts, member) => ({
        ...counts,
        [member.state]: (counts[member.state] ?? 0) + 1
      }), {}),
      propertyKeys: Array.from(new Set(nonSpatialProbe.members?.flatMap((member) => Object.keys(member.record?.properties ?? {})) ?? [])).sort(),
      focusHistory: objectHistory.versions?.map((version) => ({
        indexedAt: version.indexedAt,
        state: version.state,
        propertyKeys: Object.keys(version.record?.properties ?? {}).sort()
      }))
    },
    spatialPage: spatialFrame.page,
    historyWindow
  };
}

function assertHistoryCoverage(coverage, label) {
  if (
    !coverage ||
    !["available", "partial", "unavailable"].includes(coverage.state) ||
    ![coverage.membershipMembers, coverage.snapshotObjects, coverage.spatiallyEligibleObjects, coverage.absentObjects]
      .every(Number.isInteger) ||
    coverage.membershipMembers < 0 ||
    coverage.snapshotObjects < 0 ||
    coverage.snapshotObjects > coverage.membershipMembers ||
    coverage.spatiallyEligibleObjects < 0 ||
    coverage.spatiallyEligibleObjects > coverage.snapshotObjects ||
    coverage.absentObjects !== coverage.membershipMembers - coverage.snapshotObjects ||
    ![coverage.snapshotCoverageRatio, coverage.spatialCoverageRatio]
      .every((ratio) => typeof ratio === "number" && ratio >= 0 && ratio <= 1)
  ) throw new Error(`${label} did not publish internally consistent history coverage: ${JSON.stringify(coverage)}`);
  const expectedState = coverage.membershipMembers === 0 || coverage.spatiallyEligibleObjects === coverage.membershipMembers
    ? "available"
    : coverage.spatiallyEligibleObjects === 0
      ? "unavailable"
      : "partial";
  if (coverage.state !== expectedState) {
    throw new Error(`${label} history coverage state should be ${expectedState}: ${JSON.stringify(coverage)}`);
  }
  return coverage;
}

async function openAssetKind(page, kind, expected, navigation = {}) {
  await openLineage(page);
  const evidenceNode = page.locator(".workshop-map-source-lineage li", { hasText: kind }).first();
  await evidenceNode.waitFor();
  const navigationKind = navigation.kind ?? kind;
  const navigationText = navigation.text ?? navigationKind;
  const node = page.locator(".workshop-map-source-lineage li", { hasText: navigationText })
    .filter({ hasText: navigationKind })
    .first();
  const button = node.getByRole("button");
  await button.waitFor();
  const label = await button.getAttribute("aria-label");
  await button.click();
  await page.waitForURL((url) => Object.entries(expected).every(([key, value]) => url.searchParams.get(key) === value));
  return { kind, label, url: page.url() };
}

const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 1422, height: 800 } });
  const login = await context.request.post(`${baseUrl}/api/auth/login`, {
    data: { usernameOrEmail: "admin", password: localAdminPassword() },
    headers: { "X-Requested-With": "XMLHttpRequest" }
  });
  if (!login.ok()) throw new Error(`Login failed with HTTP ${login.status()}.`);
  const page = await context.newPage();
  const sceneRead = await verifySceneReadPolicy(context, page);
  const checks = [];
  checks.push(await openAssetKind(page, "ontology_object_type", {
    section: "ontology",
    projectId,
    objectTypeId
  }));
  checks.push(await openAssetKind(page, "object_provider", {
    section: "pipeline",
    projectId,
    resourceId: pipelineResourceId,
    resourceType: "data-pipeline"
  }, {
    kind: "ontology_data_source",
    text: pipelineResourceId
  }));
  checks.push(await openAssetKind(page, "platform_application", {
    section: "workshop",
    projectId,
    resourceId: workshopResourceId,
    resourceType: "runtime-workshop",
    workshopAppId,
    workshopView: "published"
  }));
  const compact = process.argv.includes("--compact");
  const output = compact
    ? {
        ok: true,
        readiness: sceneRead.readiness,
        historyCoverage: sceneRead.historyCoverage,
        rebuildPreflight: {
          trigger: sceneRead.rebuildPreflight.trigger,
          current: sceneRead.rebuildPreflight.current,
          historicalRecovery: sceneRead.rebuildPreflight.historicalRecovery,
          authoritativeSource: sceneRead.rebuildPreflight.authoritativeSource,
          forecast: sceneRead.rebuildPreflight.forecast,
          recommendation: sceneRead.rebuildPreflight.recommendation,
          projectionPlan: sceneRead.rebuildPreflight.projectionPlan,
          diagnostics: sceneRead.rebuildPreflight.diagnostics
        },
        eventReplayPreflight: {
          membership: sceneRead.eventReplayPreflight.membership,
          qualification: sceneRead.eventReplayPreflight.qualification,
          sources: sceneRead.eventReplayPreflight.sources,
          governance: sceneRead.eventReplayPreflight.governance,
          diagnostics: sceneRead.eventReplayPreflight.diagnostics
        },
        latestFrameProbe: sceneRead.latestFrameProbe,
        lifecycleRouteProbe: sceneRead.lifecycleRouteProbe,
        aggregationProbe: sceneRead.aggregationProbe,
        checks
      }
    : { ok: true, sceneRead, checks };
  process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
  await context.close();
} finally {
  await browser.close();
}
