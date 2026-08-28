import assert from "node:assert/strict";
import test from "node:test";
import type {
  MarketplaceCatalogSeed,
  MarketplaceProduct,
  MarketplaceProductAuthoringPreviewResponse,
  MarketplaceProductAuthoringRequest,
  MarketplaceProductDraftGroup,
  MarketplaceProductInput,
} from "#shared/marketplace";
import type { FoundryConfigDraftRecord } from "#shared/foundry-config";
import {
  marketplaceProductDraftGroupFromDrafts,
  previewMarketplaceProductDraftGroup,
  publishMarketplaceProductDraftGroup,
} from "./marketplace_product_draft_groups.js";

test("promotes an input to another draft and publishes upstream before downstream", async () => {
  const preview = await previewMarketplaceProductDraftGroup({
    groupId: "quality-suite",
    storeId: "quality-store",
    title: "Quality suite",
    products: [
      request("quality-ontology", []),
      request("quality-app", [], [ontologyInput("Inspection")]),
    ],
    inputMoves: [{
      downstreamProductId: "quality-app",
      inputId: "ontology-object:Inspection",
      upstreamProductId: "quality-ontology",
    }],
  }, {
    projectId: "quality-project",
    catalog: catalog(),
    previewProduct: async (body) => authoringPreview(body),
  });

  assert.equal(preview.group.validation.ok, true);
  assert.deepEqual(preview.group.publishOrder, ["quality-ontology", "quality-app"]);
  assert.deepEqual(
    preview.resolvedProducts[0]?.ontologyObjectTypeIds,
    ["Inspection"],
  );
  assert.deepEqual(preview.group.edges, [{
    downstreamProductId: "quality-app",
    upstreamProductId: "quality-ontology",
    upstreamStoreId: "quality-store",
    scope: "group",
    status: "ready",
    inputIds: ["ontology-object:Inspection"],
    objectMappingCount: 1,
    resourceMappingCount: 0,
  }]);
});

test("blocks a group when a retained internal relationship loses its upstream output", async () => {
  const currentUpstream = product("quality-ontology", ["Inspection"]);
  const currentDownstream = product("quality-app", [], [ontologyInput("Inspection")]);
  currentDownstream.linkedProducts = [ontologyLink(currentUpstream)];
  const preview = await previewMarketplaceProductDraftGroup({
    groupId: "breaking-suite",
    storeId: "quality-store",
    title: "Breaking suite",
    products: [
      request("quality-ontology", []),
      request("quality-app", [], [ontologyInput("Inspection")]),
    ],
  }, {
    projectId: "quality-project",
    catalog: catalog([currentUpstream, currentDownstream]),
    previewProduct: async (body) => authoringPreview(body),
  });

  assert.equal(preview.group.validation.ok, false);
  assert.match(preview.group.validation.issues.join("\n"), /still requires outputs removed/u);
  assert.equal(preview.group.edges.some((edge) => edge.status === "broken"), true);
});

test("rejects ambiguous ownership when two drafts package the same output", async () => {
  const preview = await previewMarketplaceProductDraftGroup({
    groupId: "duplicate-output-suite",
    storeId: "quality-store",
    title: "Duplicate output suite",
    products: [
      request("quality-a", ["Inspection"]),
      request("quality-b", ["Inspection"]),
    ],
  }, {
    projectId: "quality-project",
    catalog: catalog(),
    previewProduct: async (body) => authoringPreview(body),
  });
  assert.equal(preview.group.validation.ok, false);
  assert.match(preview.group.validation.issues.join("\n"), /each group output must have one owning draft/u);
});

test("warns instead of hiding a published downstream product affected by a group draft", async () => {
  const currentUpstream = product("quality-ontology", ["Inspection"]);
  const currentDownstream = product("quality-app", [], [ontologyInput("Inspection")]);
  currentDownstream.linkedProducts = [ontologyLink(currentUpstream)];
  const preview = await previewMarketplaceProductDraftGroup({
    groupId: "upstream-only-suite",
    storeId: "quality-store",
    title: "Upstream only suite",
    products: [request("quality-ontology", [])],
  }, {
    projectId: "quality-project",
    catalog: catalog([currentUpstream, currentDownstream]),
    previewProduct: async (body) => authoringPreview(body),
  });

  assert.equal(preview.group.validation.ok, true);
  assert.match(preview.group.validation.warnings.join("\n"), /Published downstream product/u);
  assert.equal(
    preview.group.nodes.some((node) => node.productId === "quality-app" && node.scope === "published"),
    true,
  );
});

test("stops group publication at the first failure and resumes without republishing upstream", async () => {
  const group = draftGroup();
  const initialDrafts = [
    draft("draft-upstream", "quality-ontology", group, "draft"),
    draft("draft-downstream", "quality-app", group, "draft"),
  ];
  const calls: string[] = [];
  const partial = await publishMarketplaceProductDraftGroup(
    initialDrafts,
    "release-owner",
    { changeTicket: "REL-42" },
    async (draftId) => {
      calls.push(draftId);
      if (draftId === "draft-downstream") throw new Error("publication policy rejected");
      return { ...initialDrafts[0]!, status: "published" };
    },
  );

  assert.equal(partial.ok, false);
  assert.equal(partial.group.status, "partially_published");
  assert.deepEqual(calls, ["draft-upstream", "draft-downstream"]);
  assert.deepEqual(partial.items.map((item) => item.status), ["published", "failed"]);

  const resumedDrafts = [
    { ...initialDrafts[0]!, status: "published" as const },
    initialDrafts[1]!,
  ];
  const resumedCalls: string[] = [];
  const resumed = await publishMarketplaceProductDraftGroup(
    resumedDrafts,
    "release-owner",
    {},
    async (draftId) => {
      resumedCalls.push(draftId);
      return { ...initialDrafts[1]!, status: "published" };
    },
  );
  assert.equal(resumed.ok, true);
  assert.equal(resumed.group.status, "published");
  assert.deepEqual(resumedCalls, ["draft-downstream"]);
  assert.deepEqual(resumed.items.map((item) => item.status), ["already_published", "published"]);
});

test("reconstructs a persisted group and fails closed when a member draft is missing", () => {
  const group = draftGroup();
  const reconstructed = marketplaceProductDraftGroupFromDrafts([
    draft("draft-upstream", "quality-ontology", group, "draft"),
  ]);
  assert.equal(reconstructed?.validation.ok, false);
  assert.match(reconstructed?.validation.issues.join("\n") ?? "", /quality-app.*missing/u);
});

function catalog(products: MarketplaceProduct[] = []): MarketplaceCatalogSeed {
  return {
    stores: [{
      storeId: "quality-store",
      projectId: "quality-project",
      name: "Quality",
      description: "Quality",
      kind: "local",
      owner: "test",
      tags: [],
      updatedAt: "2026-08-14T00:00:00.000Z",
    }],
    products,
  };
}

function request(
  productId: string,
  outputs: string[],
  inputs: MarketplaceProductInput[] = [],
): MarketplaceProductAuthoringRequest {
  return {
    productId,
    storeId: "quality-store",
    name: productId,
    summary: productId,
    description: productId,
    category: "Test",
    version: "2.0.0",
    releaseChannel: "release",
    icon: "cube",
    tags: [],
    builder: "test",
    workshopAppIds: [],
    ontologyObjectTypeIds: outputs,
    inputs,
    changelog: ["Grouped release"],
  };
}

function authoringPreview(body: MarketplaceProductAuthoringRequest): MarketplaceProductAuthoringPreviewResponse {
  return {
    product: product(body.productId, body.ontologyObjectTypeIds ?? [], body.inputs ?? [], body.version),
    dependencies: {
      applications: [],
      discoveredActionTypeIds: [],
      selectedActionTypeIds: [],
      ontologyObjectTypeIds: body.ontologyObjectTypeIds ?? [],
      externalOntologyObjectTypeIds: [],
    },
    validation: { ok: true, issues: [] },
  };
}

function product(
  productId: string,
  outputs: string[],
  inputs: MarketplaceProductInput[] = [],
  version = "1.0.0",
): MarketplaceProduct {
  return {
    productId,
    storeId: "quality-store",
    name: productId,
    summary: productId,
    description: productId,
    category: "Test",
    version,
    releaseChannel: "release",
    icon: "cube",
    tags: [],
    updatedAt: "2026-08-14T00:00:00.000Z",
    builder: "test",
    content: {
      ontologyObjects: outputs.map((id) => ({ definition: { id }, datasourceMode: "batch" })),
      actionTypes: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: [],
    },
    inputs,
    changelog: [],
  } as unknown as MarketplaceProduct;
}

function ontologyInput(objectTypeId: string): MarketplaceProductInput {
  return {
    id: `ontology-object:${objectTypeId}`,
    label: objectTypeId,
    type: "ontology_object",
    required: true,
    ontologyObjectDependency: {
      sourceObjectTypeId: objectTypeId,
      requiredProperties: [],
    },
  };
}

function ontologyLink(upstream: MarketplaceProduct) {
  return {
    source: "same_store" as const,
    upstreamProductId: upstream.productId,
    upstreamProductName: upstream.name,
    upstreamStoreId: upstream.storeId,
    versionRange: `^${upstream.version}`,
    mappings: [{
      inputId: "ontology-object:Inspection",
      sourceObjectTypeId: "Inspection",
      upstreamObjectTypeId: "Inspection",
    }],
  };
}

function draftGroup(): MarketplaceProductDraftGroup {
  return {
    schemaVersion: 1,
    groupId: "quality-suite",
    storeId: "quality-store",
    title: "Quality suite",
    projectId: "quality-project",
    status: "draft",
    productIds: ["quality-ontology", "quality-app"],
    publishOrder: ["quality-ontology", "quality-app"],
    nodes: [
      {
        productId: "quality-ontology",
        productName: "quality-ontology",
        version: "2.0.0",
        storeId: "quality-store",
        scope: "group",
      },
      {
        productId: "quality-app",
        productName: "quality-app",
        version: "2.0.0",
        storeId: "quality-store",
        scope: "group",
      },
    ],
    edges: [{
      downstreamProductId: "quality-app",
      upstreamProductId: "quality-ontology",
      upstreamStoreId: "quality-store",
      scope: "group",
      status: "ready",
      inputIds: ["ontology-object:Inspection"],
      objectMappingCount: 1,
      resourceMappingCount: 0,
    }],
    validation: { ok: true, issues: [], warnings: [] },
  };
}

function draft(
  draftId: string,
  productId: string,
  group: MarketplaceProductDraftGroup,
  status: FoundryConfigDraftRecord["status"],
): FoundryConfigDraftRecord {
  return {
    draftId,
    kind: "workspace",
    title: productId,
    status,
    revision: 1,
    createdAt: "2026-08-14T00:00:00.000Z",
    updatedAt: "2026-08-14T00:00:00.000Z",
    createdBy: "author",
    projectId: "quality-project",
    resourceId: group.groupId,
    resourceType: "marketplace_product_draft_group",
    notes: [],
    payload: {
      marketplaceDraftGroup: group,
      marketplaceProduct: product(productId, [], [], "2.0.0"),
    },
  } as FoundryConfigDraftRecord;
}
