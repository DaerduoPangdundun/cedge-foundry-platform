#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import process from "node:process";
import type { MarketplaceProductAuthoringRequest } from "#shared/marketplace";
import {
  createPlatformApiKeySession,
  createPlatformAuthenticatedSession,
  loadPlatformDotEnv,
  platformSessionRequestJson,
} from "../../lib/platform_authenticated_api.mjs";
import {
  buildMainlandChinaShrimpMarketplaceRequest,
  type MainlandChinaShrimpBlueprint,
  type MainlandChinaShrimpSeedPack,
} from "./mainland_china_shrimp_marketplace_package.ts";

type JsonRecord = Record<string, unknown>;

const baseDirectory = resolve(process.cwd(), "docs/demos/mainland-china-shrimp");
const project = await json("project-manifest.json");
const blueprint = await json("ontology-blueprints/mainland-china-shrimp-core-ontology-blueprint.json") as MainlandChinaShrimpBlueprint;
const seeds = await json("demo-data/synthetic-demo-pack.json") as MainlandChinaShrimpSeedPack;
const baseRequest = await json("marketplace/marketplace-authoring-request.json") as unknown as MarketplaceProductAuthoringRequest;
const requestBody = buildMainlandChinaShrimpMarketplaceRequest(baseRequest, blueprint, seeds);
const projectId = requiredText(project.projectId, "project.projectId");
const storeId = requiredText(requestBody.storeId, "marketplace.storeId");
// Match Foundry DevOps: independent approval is an optional Store policy.
// Keep it off for this single-admin demo Store; production Stores can enable it in Store settings.
const requireApprovalForNewVersions = false;
const apply = process.argv.includes("--apply");
const apiBase = (process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790").replace(/\/+$/u, "");
const pipeline = requestBody.pipelinePackages?.[0];

const plan = {
  ok: true,
  kind: "mainland_china_shrimp_marketplace_deployment",
  mode: apply ? "apply" : "plan",
  projectId,
  storeId,
  requireApprovalForNewVersions,
  productId: requestBody.productId,
  version: requestBody.version,
  releaseChannel: requestBody.releaseChannel,
  installationMode: requestBody.installationMode,
  pipelineId: pipeline?.pipelineId,
  pipelineOutputs: pipeline?.workspace.localOutputs.length ?? 0,
  ontologyLinkOutputs: pipeline?.workspace.ontologyLinkOutputs?.length ?? 0,
  actionTypes: requestBody.actionTypePackages?.length ?? 0,
  functions: requestBody.functionPackages?.length ?? 0,
  syntheticRecords: pipeline?.workspace.localOutputs.reduce((sum, output) => sum + output.preview.rowCount, 0) ?? 0,
  buildDatasets: requestBody.productSettings?.buildDatasets === true,
  requestBytes: Buffer.byteLength(JSON.stringify(requestBody), "utf8"),
  willCreateReviewDraft: apply,
  willRequestReview: false,
  willPublish: false,
};

if (!apply) {
  console.log(JSON.stringify(plan, null, 2));
  process.exit(0);
}

await loadPlatformDotEnv(resolve(process.cwd(), ".env"));
const session = process.env.PLATFORM_API_KEY?.trim()
  ? createPlatformApiKeySession(apiBase, process.env.PLATFORM_API_KEY)
  : await createPlatformAuthenticatedSession(apiBase);
const projectResponse = await request(`/api/v1/projects/${encodeURIComponent(projectId)}`);
if (requiredText(record(projectResponse.project).projectId, "resolved project ID") !== projectId) {
  throw new Error("Marketplace authoring project did not resolve to the expected project.");
}

const draftsResponse = await request(
  `/api/v1/foundry-config/drafts?projectId=${encodeURIComponent(projectId)}&limit=500`,
);
const activeDrafts = records(draftsResponse.drafts ?? draftsResponse.items)
  .filter((draft) => !["published", "rejected"].includes(text(draft.status)));
const authoringOptions = await request(
  `/api/v1/marketplace/authoring/options?projectId=${encodeURIComponent(projectId)}`,
);
const activeStore = records(authoringOptions.stores)
  .find((store) => text(store.storeId) === storeId);
if (!activeStore) {
  const storeDrafts = activeDrafts.filter((draft) =>
    text(record(record(draft.payload).marketplaceStore).storeId) === storeId
  );
  if (storeDrafts.length > 1) {
    throw new Error(`Multiple active Marketplace store drafts exist for ${storeId}.`);
  }
  if (storeDrafts.length === 1) {
    const existing = storeDrafts[0]!;
    console.log(JSON.stringify({
      ...plan,
      reusedStoreDraft: {
        draftId: text(existing.draftId),
        status: text(existing.status),
        revision: number(existing.revision),
      },
      nextGate: "authorized Marketplace store review and publication",
    }, null, 2));
    process.exit(0);
  }
  const createdStore = await request(
    `/api/v1/marketplace/stores/drafts?projectId=${encodeURIComponent(projectId)}`,
    {
      method: "POST",
      body: {
        storeId,
        name: "Mainland China Shrimp Store",
        description: "Governed local Store for portable Mainland China shrimp operations products.",
        tags: ["aquaculture", "shrimp", "mainland-china"],
        requireApprovalForNewVersions,
      },
      expectedStatus: 201,
    },
  );
  const draft = record(createdStore.draft);
  console.log(JSON.stringify({
    ...plan,
    createdStoreDraft: {
      draftId: requiredText(draft.draftId, "created Marketplace store draft ID"),
      status: text(draft.status),
      revision: number(draft.revision),
    },
    nextGate: "authorized Marketplace store review and publication",
  }, null, 2));
  process.exit(0);
}

if ((activeStore.requireApprovalForNewVersions === true) !== requireApprovalForNewVersions) {
  const storeSettingsDrafts = activeDrafts.filter((draft) =>
    text(record(record(draft.payload).marketplaceStore).storeId) === storeId
  );
  if (storeSettingsDrafts.length > 1) {
    throw new Error(`Multiple active Marketplace store settings drafts exist for ${storeId}.`);
  }
  if (storeSettingsDrafts.length === 1) {
    const existing = storeSettingsDrafts[0]!;
    const draftStore = record(record(existing.payload).marketplaceStore);
    if ((draftStore.requireApprovalForNewVersions === true) !== requireApprovalForNewVersions) {
      throw new Error(`Active Marketplace store settings draft for ${storeId} conflicts with the desired approval policy.`);
    }
    console.log(JSON.stringify({
      ...plan,
      reusedStoreSettingsDraft: {
        draftId: text(existing.draftId),
        status: text(existing.status),
        revision: number(existing.revision),
      },
      nextGate: "authorized Marketplace store settings review and publication",
    }, null, 2));
    process.exit(0);
  }
  const createdSettings = await request(
    `/api/v1/marketplace/stores/${encodeURIComponent(storeId)}/settings-drafts?projectId=${encodeURIComponent(projectId)}`,
    {
      method: "POST",
      body: { requireApprovalForNewVersions },
      expectedStatus: 201,
    },
  );
  const draft = record(createdSettings.draft);
  console.log(JSON.stringify({
    ...plan,
    createdStoreSettingsDraft: {
      draftId: requiredText(draft.draftId, "created Marketplace store settings draft ID"),
      status: text(draft.status),
      revision: number(draft.revision),
    },
    nextGate: "authorized Marketplace store settings review and publication",
  }, null, 2));
  process.exit(0);
}

const publishedProductsResponse = await request(
  `/api/v1/marketplace/products?storeId=${encodeURIComponent(storeId)}`,
);
const publishedProduct = records(publishedProductsResponse.products)
  .find((product) =>
    text(product.productId) === requestBody.productId
    && text(product.version) === requestBody.version
  );
if (publishedProduct) {
  console.log(JSON.stringify({
    ...plan,
    reusedPublishedProduct: {
      productId: text(publishedProduct.productId),
      version: text(publishedProduct.version),
      storeId: text(publishedProduct.storeId),
    },
    nextGate: "Marketplace installation and mobile workspace provisioning",
  }, null, 2));
  process.exit(0);
}

const previewResponse = await request(
  `/api/v1/marketplace/products/preview?projectId=${encodeURIComponent(projectId)}`,
  { method: "POST", body: requestBody },
);
const validation = record(previewResponse.validation);
if (validation.ok !== true) {
  throw new Error(`Marketplace product preview is blocked: ${JSON.stringify(validation.issues ?? [])}`);
}
const previewProduct = record(previewResponse.product);
const previewManifest = record(previewProduct.resourceManifest);
const previewResources = records(previewManifest.resources);
const expectedResources = new Map<string, string>([
  ...(requestBody.actionTypePackages ?? []).map((packaged) => [packaged.definition.id, "action_type"] as const),
  ...(pipeline ? [[pipeline.pipelineId, "data_pipeline"] as const] : []),
  ...(requestBody.functionPackages ?? []).map((packaged) => [packaged.definition.id, "function"] as const),
]);
if (
  previewResources.length !== expectedResources.size
  || previewResources.some((resource) => expectedResources.get(text(resource.resourceId)) !== text(resource.kind))
) {
  throw new Error(`Marketplace preview did not retain every portable Pipeline, Action, and Function output: ${JSON.stringify(previewResources)}`);
}

const coordinateDrafts = activeDrafts.filter((draft) => {
  const product = record(record(draft.payload).marketplaceProduct);
  return text(product.productId) === requestBody.productId && text(product.version) === requestBody.version;
});
if (coordinateDrafts.length > 1) {
  throw new Error(`Multiple active Marketplace drafts exist for ${requestBody.productId}@${requestBody.version}.`);
}
if (coordinateDrafts.length === 1) {
  const existing = coordinateDrafts[0]!;
  console.log(JSON.stringify({
    ...plan,
    reusedDraft: {
      draftId: text(existing.draftId),
      status: text(existing.status),
      revision: number(existing.revision),
    },
    preview: { validation: "passed", resources: previewResources.length },
  }, null, 2));
  process.exit(0);
}

const created = await request(
  `/api/v1/marketplace/products/drafts?projectId=${encodeURIComponent(projectId)}`,
  { method: "POST", body: requestBody, expectedStatus: 201 },
);
const draft = record(created.draft);
if (!requiredText(draft.draftId, "created Marketplace draft ID")) {
  throw new Error("Marketplace draft creation returned no draft ID.");
}
console.log(JSON.stringify({
  ...plan,
  createdDraft: {
    draftId: text(draft.draftId),
    status: text(draft.status),
    revision: number(draft.revision),
  },
  preview: { validation: "passed", resources: previewResources.length },
  nextGate: "authorized review and publication",
}, null, 2));

async function request(
  route: string,
  options: { method?: string; body?: unknown; expectedStatus?: number } = {},
): Promise<JsonRecord> {
  const response = await platformSessionRequestJson(session, route, {
    ...(options.method ? { method: options.method } : {}),
    ...(options.body !== undefined ? { body: options.body } : {}),
  });
  const expectedStatus = options.expectedStatus ?? 200;
  if (!response.ok || response.status !== expectedStatus) {
    throw new Error(`${options.method ?? "GET"} ${route} returned HTTP ${response.status}: ${JSON.stringify(response.body)}`);
  }
  return record(response.body);
}

async function json(relativePath: string): Promise<JsonRecord> {
  return JSON.parse(await readFile(resolve(baseDirectory, relativePath), "utf8")) as JsonRecord;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function requiredText(value: unknown, label: string): string {
  const result = text(value);
  if (!result) throw new Error(`${label} is required.`);
  return result;
}

function record(value: unknown): JsonRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : {};
}

function records(value: unknown): JsonRecord[] {
  return Array.isArray(value) ? value.map(record).filter((item) => Object.keys(item).length > 0) : [];
}

function number(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}
