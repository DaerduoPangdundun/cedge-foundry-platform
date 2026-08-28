import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext, type APIResponse } from "@playwright/test";
import {
  cleanupFoundryProjectArtifacts,
  configureFoundryTest,
  foundryMutationHeaders
} from "./foundry-helpers";
import {
  publishGovernedOntologyDraft,
  waitForObjectIndexIdle,
  waitForObjectIndexReady,
  type OntologyVersionsResponse,
  type OntologyWorkingStateHistoryResponse
} from "./foundry-ontology-governance-helpers";

type CreationPreviewResponse = {
  ok: true;
  kind: "ontology_object_type_creation_preview";
  normalized: {
    id: string;
    name: string;
    backingMode: "generated" | "existing";
    backingDatasetName?: string;
    backingDatasetLocation?: string;
    properties: Array<{
      id: string;
      label?: string;
      type: string;
      required: boolean;
      sourceField?: string;
    }>;
    primaryKey?: string;
    titleProperty?: string;
    permissionDatasetLocation?: string;
    actionSubmission: {
      scope: "organization" | "group" | "user";
      principalId: string;
    };
    actionIds: string[];
  };
  generatedActions: Array<{
    kind: string;
    id: string;
    objectTypeId: string;
    propertyIds: string[];
    primaryKey?: string;
  }>;
};

type FoundryConfigDraft = {
  draftId: string;
  kind: string;
  title: string;
  status: string;
  updatedAt: string;
  revision?: number;
  payload: Record<string, unknown>;
  validation?: {
    ok: boolean;
    errors: string[];
    warnings: string[];
    promotion?: {
      ok: boolean;
      promoted: {
        objectTypeIds: string[];
        linkIds: string[];
        dataSourceIds: string[];
        queryPatternIds: string[];
      };
      summary: {
        errors: number;
        warnings: number;
      };
      issues: Array<{ severity: "error" | "warning"; message: string }>;
    };
  };
  publishedAt?: string;
  publishedBy?: string;
  publishedVersion?: string;
};

type FoundryConfigDraftResponse = {
  draft: FoundryConfigDraft;
};

type FoundryConfigWorkspaceResponse = {
  latestPublished?: {
    latestPublishedDraftId?: string;
    latestPublishedVersion?: string;
  };
  drafts: FoundryConfigDraft[];
};

type OntologyOverlayPreviewResponse = {
  ok: boolean;
  promoted: {
    objectTypeIds: string[];
    linkIds: string[];
    queryPatternIds: string[];
  };
  diff: {
    objectTypes: {
      deleted: number;
      entries: Array<{ id: string; change: string }>;
    };
    summary: {
      deleted: number;
      total: number;
    };
  };
  warnings: string[];
};

type OntologyOverlayImportResponse = {
  ok: boolean;
  imported: number;
  skipped: number;
  errors: string[];
  warnings: string[];
};

type OntologyOverlayImportConflictResponse = {
  error: string;
  conflicts: Array<{
    kind: "draft" | "published";
    source: "bundle" | "store";
    id: string;
    draftId: string;
    publishedRecordId?: string;
    publishedVersion?: string;
  }>;
};

type OntologyRegistryResponse = {
  ok: boolean;
  objectTypes: Array<{
    id: string;
    primaryKey: string;
    displayField: string;
    dataSources: string[];
    properties: Array<{ id: string; type: string; required?: boolean; sourceField?: string }>;
    tools: string[];
  }>;
  dataSources: Array<{ id: string; status: string }>;
  links: Array<{ id: string; from: string; to: string }>;
  queryPatterns: Array<{ id: string; startTypes: string[]; traverses: string[] }>;
};

type AnalysisWorkspaceResponse = {
  ok: boolean;
  objectMetrics: Array<{
    objectTypeId: string;
    linkTypeIds: string[];
    queryPatternIds: string[];
  }>;
  relationshipMetrics: Array<{
    linkTypeId: string;
    fromObjectTypeId: string;
    toObjectTypeId: string;
    queryPatternIds: string[];
  }>;
};

type AssetGraphResponse = {
  ok: boolean;
  nodes: Array<{ id: string; kind: string; sourceId: string }>;
  edges: Array<{ from: string; to: string; kind: string }>;
};

type PersistenceHealthResponse = {
  ok: boolean;
  status?: {
    backend?: string;
  };
};

type PersistenceSummaryResponse = {
  ok: boolean;
  records: Array<{
    namespace: string;
    area: string;
    recordType: string;
    records: number;
  }>;
  events: Array<{
    namespace: string;
    area: string;
    eventType: string;
    events: number;
  }>;
  ontologyDefinitions: Array<{
    namespace: string;
    status: string;
    definitionType: string;
    definitions: number;
  }>;
};

configureFoundryTest();

function uniqueSuffix(): string {
  return randomUUID().replace(/-/g, "").slice(0, 10);
}

async function expectOkJson<T>(responsePromise: Promise<APIResponse>): Promise<T> {
  const response = await responsePromise;
  const text = await response.text();
  expect(response.ok(), text).toBeTruthy();
  return (text ? JSON.parse(text) : {}) as T;
}

function foundryTestNamespace(): string {
  return process.env.PLATFORM_FOUNDRY_TEST_NAMESPACE
    ?? process.env.PLATFORM_FOUNDRY_RUNTIME_ID
    ?? "foundry-platform-smoke";
}

async function requirePostgresPersistence(request: APIRequestContext): Promise<void> {
  const response = await request.get("/api/runtime/persistence");
  test.skip(!response.ok(), "Postgres persistence is not configured for this test run.");
  const health = await response.json() as PersistenceHealthResponse;
  test.skip(!health.ok || health.status?.backend !== "postgres", "Postgres persistence is not active for this test run.");
}

async function persistenceSummary(request: APIRequestContext): Promise<PersistenceSummaryResponse> {
  const summary = await expectOkJson<PersistenceSummaryResponse>(request.get("/api/runtime/persistence/summary"));
  expect(summary.ok).toBe(true);
  return summary;
}

async function maybePersistenceSummary(request: APIRequestContext): Promise<PersistenceSummaryResponse | null> {
  const response = await request.get("/api/runtime/persistence/summary");
  if (!response.ok()) return null;
  const summary = await response.json() as PersistenceSummaryResponse;
  return summary.ok ? summary : null;
}

function foundryConfigRecordCount(summary: PersistenceSummaryResponse, recordType: string): number {
  return summary.records.find((row) =>
    row.namespace === foundryTestNamespace()
    && row.area === "foundry-config"
    && row.recordType === recordType
  )?.records ?? 0;
}

function foundryConfigEventCount(summary: PersistenceSummaryResponse, eventType: string): number {
  return summary.events.find((row) =>
    row.namespace === foundryTestNamespace()
    && row.area === "foundry-config"
    && row.eventType === eventType
  )?.events ?? 0;
}

function ontologyDefinitionCount(summary: PersistenceSummaryResponse, definitionType: string): number {
  return summary.ontologyDefinitions.find((row) =>
    row.namespace === foundryTestNamespace()
    && row.status === "published"
    && row.definitionType === definitionType
  )?.definitions ?? 0;
}

test("Link Type governed publication closes immutable evidence and cleanup loops", async ({ page, request }) => {
  test.setTimeout(360_000);
  await requirePostgresPersistence(request);
  const headers = await foundryMutationHeaders(request);
  const suffix = uniqueSuffix();
  const projectName = `Playwright Project Link Governance ${suffix}`;
  const project = await expectOkJson<{ project: { projectId: string } }>(
    request.post("/api/projects", {
      data: {
        name: projectName,
        description: "Disposable governed Link Type publication acceptance project."
      },
      headers
    })
  );
  const projectId = project.project.projectId;
  const sourceId = `PlaywrightLinkSource${suffix}`;
  const targetId = `PlaywrightLinkTarget${suffix}`;
  const linkId = `playwright-link-governance-${suffix}`;
  const linkLabel = `Playwright link governance ${suffix}`;
  let publishedResourcesActive = false;

  try {
    await waitForObjectIndexIdle(request, projectId);
    const projectScope = {
      projectId,
      projectBinding: { projectId }
    };
    const created = await expectOkJson<FoundryConfigDraftResponse>(
      request.post("/api/foundry-config/drafts", {
        data: {
          kind: "ontology",
          title: `Playwright Link Governance ${suffix}`,
          projectId,
          notes: ["Create an atomic governed Object Type and Link Type acceptance change."],
          payload: {
            projectId,
            projectBinding: { projectId },
            objectTypes: [
              {
                id: sourceId,
                apiName: sourceId,
                label: `Playwright link source ${suffix}`,
                primaryKey: "id",
                displayField: "id",
                properties: [
                  { id: "id", label: "ID", type: "string", required: true },
                  { id: "target_id", label: "Target ID", type: "string", required: true }
                ],
                dataSources: [],
                ...projectScope
              },
              {
                id: targetId,
                apiName: targetId,
                label: `Playwright link target ${suffix}`,
                primaryKey: "id",
                displayField: "id",
                properties: [{ id: "id", label: "ID", type: "string", required: true }],
                dataSources: [],
                ...projectScope
              }
            ],
            links: [{
              id: linkId,
              apiName: `playwrightLinkGovernance${suffix}`,
              label: linkLabel,
              from: sourceId,
              to: targetId,
              joinMethod: "foreign_key",
              cardinality: "many_to_one",
              sourceProperty: "target_id",
              targetProperty: "id",
              fromSide: {
                objectTypeId: sourceId,
                displayName: "Playwright link source",
                pluralDisplayName: "Playwright link sources",
                apiName: "sources",
                visibility: "normal"
              },
              toSide: {
                objectTypeId: targetId,
                displayName: "Playwright link target",
                pluralDisplayName: "Playwright link targets",
                apiName: "targets",
                visibility: "normal"
              },
              implemented: true,
              ...projectScope
            }]
          }
        },
        headers
      })
    );
    expect(created.draft.status).toBe("draft");
    const published = await publishGovernedOntologyDraft(request, projectId, created.draft, headers);
    publishedResourcesActive = true;

    const registry = await expectOkJson<OntologyRegistryResponse>(
      request.get(`/api/ontology?projectId=${encodeURIComponent(projectId)}`)
    );
    expect(registry.objectTypes.some((item) => item.id === sourceId)).toBe(true);
    expect(registry.objectTypes.some((item) => item.id === targetId)).toBe(true);
    expect(registry.links).toContainEqual(expect.objectContaining({
      id: linkId,
      from: sourceId,
      to: targetId
    }));

    const versions = await expectOkJson<OntologyVersionsResponse>(
      request.get(`/api/ontology/versions?projectId=${encodeURIComponent(projectId)}&limit=100`)
    );
    const immutableVersion = versions.versions.find((item) => item.workingStateId === created.draft.draftId);
    expect(immutableVersion?.versionId).toMatch(/^ontology-/);
    expect(immutableVersion?.contentHash).toMatch(/^[a-f0-9]{64}$/);
    expect(immutableVersion?.affectedResources).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "link_type", id: linkId })
    ]));

    const history = await expectOkJson<OntologyWorkingStateHistoryResponse>(
      request.get(
        `/api/ontology/working-states/${encodeURIComponent(created.draft.draftId)}/history`
        + `?projectId=${encodeURIComponent(projectId)}&limit=200`
      )
    );
    const publicationEvent = history.events.find((item) => item.eventType === "draft.published");
    expect(publicationEvent?.payload.publishedVersion).toBe(published.publishedVersion);
    expect(publicationEvent?.payload.ontologyVersionId).toBe(immutableVersion?.versionId);

    await page.goto(`/foundry/?section=ontology&projectId=${encodeURIComponent(projectId)}`, {
      waitUntil: "domcontentloaded"
    });
    await page.locator(".app-shell").waitFor({ state: "visible" });
    await page.getByRole("button", { name: "关系类型", exact: true }).first().click();
    await page.getByText(linkLabel, { exact: true }).first().click();
    await page.getByRole("button", { name: "治理", exact: true }).click();
    await expect(page.getByText("已验证", { exact: true })).toBeVisible();

    await waitForObjectIndexReady(request, projectId, [sourceId, targetId]);

    const deleteDraft = await expectOkJson<FoundryConfigDraftResponse>(
      request.post("/api/foundry-config/drafts/object-types/delete", {
        data: {
          objectTypeIds: [sourceId, targetId],
          projectId,
          notes: ["Governed cleanup of disposable Link Type publication acceptance resources."]
        },
        headers
      })
    );
    await publishGovernedOntologyDraft(request, projectId, deleteDraft.draft, headers);
    publishedResourcesActive = false;
    await waitForObjectIndexIdle(request, projectId);
    const cleanedRegistry = await expectOkJson<OntologyRegistryResponse>(
      request.get(`/api/ontology?projectId=${encodeURIComponent(projectId)}`)
    );
    expect(cleanedRegistry.objectTypes.some((item) => item.id === sourceId || item.id === targetId)).toBe(false);
    expect(cleanedRegistry.links.some((item) => item.id === linkId)).toBe(false);
  } finally {
    if (publishedResourcesActive) {
      await waitForObjectIndexReady(request, projectId, [sourceId, targetId]);
      const recoveryDraft = await expectOkJson<FoundryConfigDraftResponse>(
        request.post("/api/foundry-config/drafts/object-types/delete", {
          data: {
            objectTypeIds: [sourceId, targetId],
            projectId,
            notes: ["Failure-safe governed cleanup of Link Type acceptance resources."]
          },
          headers
        })
      );
      await publishGovernedOntologyDraft(request, projectId, recoveryDraft.draft, headers);
      await waitForObjectIndexIdle(request, projectId);
    }
    await cleanupFoundryProjectArtifacts([projectId, projectName]);
  }
});

test("Ontology object type creation preview normalizes wizard input before draft creation", async ({ request }) => {
  const preview = await expectOkJson<CreationPreviewResponse>(
    request.post("/api/ontology/object-types/creation-preview", {
      data: {
        backingMode: "generated",
        backingDatasetName: "Warranty Claim Dataset!!",
        backingDatasetLocation: "unapproved-space",
        name: "  Warranty Claim!  ",
        id: "###",
        properties: [
          { id: "Claim Number", label: "Claim Number", type: "string", required: false, sourceField: "claim number" },
          { id: " ", label: "Ignored", type: "string", required: false, sourceField: "ignored" }
        ],
        primaryKey: "Claim Number",
        titleProperty: "Missing property",
        generatedActionKinds: ["create"],
        actionSubmission: {
          scope: "group",
          principalId: " platform-reviewers "
        }
      }
    })
  );

  expect(preview.kind).toBe("ontology_object_type_creation_preview");
  expect(preview.normalized.id).toMatch(/^ObjectType[A-Z0-9]{6}$/);
  expect(preview.normalized.name).toBe("Warranty Claim!");
  expect(preview.normalized.backingDatasetName).toBe("warranty_claim_dataset");
  expect(preview.normalized.backingDatasetLocation).toBe("data");
  expect(preview.normalized.permissionDatasetLocation).toBe("data/warranty_claim_dataset");
  expect(preview.normalized.properties).toEqual([
    {
      id: "Claim_Number",
      label: "Claim Number",
      type: "string",
      required: true,
      sourceField: "claim number"
    }
  ]);
  expect(preview.normalized.primaryKey).toBe("Claim_Number");
  expect(preview.normalized.titleProperty).toBe("Claim_Number");
  expect(preview.normalized.actionSubmission).toEqual({
    scope: "group",
    principalId: "platform-reviewers"
  });
  expect(preview.normalized.actionIds).toEqual([`${preview.normalized.id}.create`]);
  expect(preview.generatedActions).toEqual([
    expect.objectContaining({
      kind: "create",
      id: `${preview.normalized.id}.create`,
      objectTypeId: preview.normalized.id,
      propertyIds: ["Claim_Number"],
      primaryKey: "Claim_Number"
    })
  ]);

  const numericPreview = await expectOkJson<CreationPreviewResponse>(
    request.post("/api/ontology/object-types/creation-preview", {
      data: {
        backingMode: "unsupported",
        name: "3D Model",
        id: "3D Model",
        generatedActionKinds: ["create", "destroy", "create"]
      }
    })
  );
  expect(numericPreview.normalized.id).toBe("ObjectType3DModel");
  expect(numericPreview.normalized.backingMode).toBe("generated");
  expect(numericPreview.normalized.actionIds).toEqual(["ObjectType3DModel.create"]);
  expect(numericPreview.generatedActions.map((action) => action.kind)).toEqual(["create"]);
});

test("Ontology object detail exposes authoritative proposal approvals and merge checks", async ({ page, request }) => {
  test.setTimeout(180_000);
  const headers = await foundryMutationHeaders(request);
  const suffix = uniqueSuffix();
  const projectName = `Playwright Project Object Governance ${suffix}`;
  const project = await expectOkJson<{ project: { projectId: string } }>(
    request.post("/api/v1/projects", {
      data: {
        name: projectName,
        description: "Disposable object proposal UI acceptance project."
      },
      headers
    })
  );
  const projectId = project.project.projectId;
  const objectTypeId = `PlaywrightGovernedAsset${suffix}`;
  const objectLabel = `Playwright governed asset ${suffix}`;

  try {
    const created = await expectOkJson<FoundryConfigDraftResponse>(
      request.post("/api/v1/foundry-config/drafts", {
        data: {
          kind: "ontology_object_type",
          title: `Review ${objectLabel}`,
          projectId,
          resourceId: objectTypeId,
          resourceType: "object-type",
          payload: {
            id: objectTypeId,
            apiName: objectTypeId,
            label: objectLabel,
            description: "Pending governed object proposal used for browser acceptance.",
            developmentStatus: "promoted",
            displayVisibility: "hidden",
            primaryKey: "id",
            displayField: "name",
            properties: [
              { id: "id", apiName: "id", label: "ID", type: "string", required: true, developmentStatus: "active" },
              { id: "name", apiName: "name", label: "Name", type: "string", required: true, developmentStatus: "example" }
            ],
            dataSources: [],
            projectId,
            projectBinding: { projectId }
          },
          notes: ["Create a protected pending object proposal for browser acceptance."]
        },
        headers
      })
    );
    const scope = `projectId=${encodeURIComponent(projectId)}`;
    const validated = await expectOkJson<FoundryConfigDraftResponse>(
      request.post(`/api/v1/foundry-config/drafts/${encodeURIComponent(created.draft.draftId)}/validate?${scope}`, {
        data: {},
        headers
      })
    );
    expect(validated.draft.validation?.ok, validated.draft.validation?.errors.join("\n")).toBe(true);
    const reviewed = await expectOkJson<FoundryConfigDraftResponse>(
      request.post(`/api/v1/foundry-config/drafts/${encodeURIComponent(created.draft.draftId)}/review?${scope}`, {
        data: { expectedRevision: validated.draft.revision },
        headers
      })
    );
    expect(reviewed.draft.status).toBe("in_review");

    type WorkingStateResponse = {
      workingState: {
        revision: number;
        protectionPolicies: Array<{ resource: Record<string, unknown> }>;
        canPublish: boolean;
        mergeChecks: { ready: boolean };
      };
    };
    let workingState = (await expectOkJson<WorkingStateResponse>(
      request.get(`/api/v1/ontology/working-states/${encodeURIComponent(created.draft.draftId)}?${scope}`)
    )).workingState;
    expect(workingState.protectionPolicies.length).toBeGreaterThan(0);
    for (const policy of workingState.protectionPolicies) {
      workingState = (await expectOkJson<WorkingStateResponse>(
        request.post(`/api/v1/ontology/working-states/${encodeURIComponent(created.draft.draftId)}/resource-reviews?${scope}`, {
          data: {
            resource: policy.resource,
            decision: "approved",
            administrativeOverrideReason: "Disposable single-administrator browser acceptance.",
            expectedRevision: workingState.revision
          },
          headers
        })
      )).workingState;
    }
    expect(workingState.canPublish).toBe(true);
    expect(workingState.mergeChecks.ready).toBe(true);

    await page.goto(`/foundry/?section=ontology&projectId=${encodeURIComponent(projectId)}`, {
      waitUntil: "domcontentloaded"
    });
    await page.locator(".app-shell").waitFor({ state: "visible" });
    await page.getByText(objectLabel, { exact: true }).first().click();
    await expect(page.getByText("治理流水线", { exact: true })).toBeVisible();
    await expect(page.getByText("审批人必须与作者不同。", { exact: true })).toBeVisible();
    await expect(page.getByText("可以合并", { exact: true })).toBeVisible();
    await expect(page.getByText("已批准 1/1", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "打开变更", exact: true })).toBeVisible();
  } finally {
    await cleanupFoundryProjectArtifacts([projectId, projectName]);
  }
});

test("Ontology object type publish chain exposes promoted object type in registry", async ({ request }) => {
  const suffix = uniqueSuffix();
  const previewRequest = {
    backingMode: "generated",
    backingDatasetName: `playwright_ontology_publish_${suffix}`,
    backingDatasetLocation: "ontology",
    name: `Playwright ontology publish ${suffix}`,
    id: `playwright ontology publish ${suffix}`,
    description: "Playwright ontology promotion chain test object type.",
    properties: [
      { id: "Record Number", label: "Record Number", type: "string", required: true, sourceField: "record_number" },
      { id: "Display Title", label: "Display Title", type: "string", required: true, sourceField: "display_title" },
      { id: "Risk Score", label: "Risk Score", type: "number", required: false, sourceField: "risk_score" }
    ],
    primaryKey: "Record Number",
    titleProperty: "Display Title",
    generatedActionKinds: ["create", "modify"],
    actionSubmission: {
      scope: "group",
      principalId: "platform-operators"
    }
  };

  const preview = await expectOkJson<CreationPreviewResponse>(
    request.post("/api/ontology/object-types/creation-preview", { data: previewRequest })
  );
  expect(preview.kind).toBe("ontology_object_type_creation_preview");
  expect(preview.normalized.id).toMatch(/^PlaywrightOntologyPublish/);
  expect(preview.normalized.properties.map((property) => property.id)).toEqual([
    "Record_Number",
    "Display_Title",
    "Risk_Score"
  ]);
  expect(preview.normalized.primaryKey).toBe("Record_Number");
  expect(preview.normalized.titleProperty).toBe("Display_Title");
  expect(preview.normalized.actionIds).toEqual([
    `${preview.normalized.id}.create`,
    `${preview.normalized.id}.modify`
  ]);

  const generatedDataSourceId = `generated:${preview.normalized.backingDatasetLocation}/${preview.normalized.backingDatasetName}`;
  const objectTypePayload = {
    id: preview.normalized.id,
    name: preview.normalized.name,
    label: preview.normalized.name,
    description: "Playwright ontology promotion chain test object type.",
    category: "playwright",
    primaryKey: preview.normalized.primaryKey,
    displayField: preview.normalized.titleProperty,
    keyProperties: [preview.normalized.primaryKey],
    lifecycleStates: ["draft", "active"],
    dataSources: [generatedDataSourceId],
    tools: preview.normalized.actionIds,
    actionIds: preview.normalized.actionIds,
    properties: preview.normalized.properties.map((property) => ({
      id: property.id,
      label: property.label ?? property.id,
      type: property.type,
      required: property.required,
      sourceField: property.sourceField ?? property.id
    }))
  };

  const created = await expectOkJson<FoundryConfigDraftResponse>(
    request.post("/api/foundry-config/drafts/object-types", {
      data: {
        title: `Playwright ontology publish ${suffix}`,
        objectType: objectTypePayload,
        createdBy: "playwright",
        notes: ["Created by Playwright ontology publish chain test."]
      }
    })
  );
  expect(created.draft.kind).toBe("ontology_object_type");
  expect(created.draft.status).toBe("draft");
  expect(created.draft.payload.id).toBe(preview.normalized.id);
  expect(created.draft.validation?.ok, JSON.stringify(created.draft.validation?.errors ?? [])).toBe(true);
  expect(created.draft.validation?.promotion?.ok, JSON.stringify(created.draft.validation?.promotion?.issues ?? [])).toBe(true);
  expect(created.draft.validation?.promotion?.promoted.objectTypeIds).toContain(preview.normalized.id);
  expect(created.draft.validation?.promotion?.promoted.dataSourceIds).toContain(generatedDataSourceId);

  const stalePublishResponse = await request.post(`/api/foundry-config/drafts/${encodeURIComponent(created.draft.draftId)}/publish`, {
    data: {
      approvedBy: "playwright",
      expectedUpdatedAt: "2000-01-01T00:00:00.000Z",
      notes: ["This stale publish must be rejected."]
    }
  });
  const stalePublishText = await stalePublishResponse.text();
  expect(stalePublishResponse.status(), stalePublishText).toBe(409);
  expect(JSON.parse(stalePublishText).error).toContain("draft changed before publish");

  const staleRevisionResponse = await request.post(`/api/foundry-config/drafts/${encodeURIComponent(created.draft.draftId)}/publish`, {
    data: {
      approvedBy: "playwright",
      expectedRevision: (created.draft.revision ?? 1) + 10,
      notes: ["This stale revision publish must be rejected."]
    }
  });
  const staleRevisionText = await staleRevisionResponse.text();
  expect(staleRevisionResponse.status(), staleRevisionText).toBe(409);
  expect(JSON.parse(staleRevisionText).error).toContain("draft revision changed before publish");

  const published = await expectOkJson<FoundryConfigDraftResponse>(
    request.post(`/api/foundry-config/drafts/${encodeURIComponent(created.draft.draftId)}/publish`, {
      data: {
        approvedBy: "playwright",
        expectedUpdatedAt: created.draft.updatedAt,
        expectedRevision: created.draft.revision,
        notes: ["Publish the Playwright ontology object type draft."]
      }
    })
  );
  expect(published.draft.draftId).toBe(created.draft.draftId);
  expect(published.draft.status).toBe("published");
  expect(published.draft.revision).toBeGreaterThan(created.draft.revision ?? 0);
  expect(published.draft.publishedVersion).toBeTruthy();
  expect(published.draft.validation?.ok, JSON.stringify(published.draft.validation?.errors ?? [])).toBe(true);
  expect(published.draft.validation?.promotion?.promoted.objectTypeIds).toContain(preview.normalized.id);

  const duplicatePublishResponse = await request.post(`/api/foundry-config/drafts/${encodeURIComponent(created.draft.draftId)}/publish`, {
    data: {
      approvedBy: "playwright",
      notes: ["This duplicate publish must be rejected."]
    }
  });
  const duplicatePublishText = await duplicatePublishResponse.text();
  expect(duplicatePublishResponse.status(), duplicatePublishText).toBe(409);
  expect(JSON.parse(duplicatePublishText).error).toContain("current status is published");

  const beforeIdempotentImport = await maybePersistenceSummary(request);
  const idempotentImport = await expectOkJson<OntologyOverlayImportResponse>(
    request.post("/api/foundry-config/ontology-overlays/import", {
      data: {
        actor: "playwright-importer",
        overlays: [published.draft]
      }
    })
  );
  expect(idempotentImport.ok, idempotentImport.errors.join("\n")).toBe(true);
  expect(idempotentImport.imported).toBe(0);
  expect(idempotentImport.skipped).toBe(1);
  if (beforeIdempotentImport) {
    const afterIdempotentImport = await persistenceSummary(request);
    expect(foundryConfigEventCount(afterIdempotentImport, "ontology_overlays.import_skipped"))
      .toBe(foundryConfigEventCount(beforeIdempotentImport, "ontology_overlays.import_skipped") + 1);
  }

  const conflictingImportResponse = await request.post("/api/foundry-config/ontology-overlays/import", {
    data: {
      actor: "playwright-importer",
      overlays: [{
        ...published.draft,
        payload: {
          ...published.draft.payload,
          description: `Conflicting import payload ${suffix}`
        }
      }]
    }
  });
  const conflictingImportText = await conflictingImportResponse.text();
  expect(conflictingImportResponse.status(), conflictingImportText).toBe(409);
  const conflictingImport = JSON.parse(conflictingImportText) as OntologyOverlayImportConflictResponse;
  expect(conflictingImport.error).toContain("ontology overlay import conflicts with existing draft");
  expect(conflictingImport.conflicts).toEqual(expect.arrayContaining([
    expect.objectContaining({
      kind: "draft",
      source: "store",
      id: published.draft.draftId,
      draftId: published.draft.draftId,
      publishedVersion: published.draft.publishedVersion
    }),
    expect.objectContaining({
      kind: "published",
      source: "store",
      id: `${published.draft.draftId}-${published.draft.publishedVersion}`,
      draftId: published.draft.draftId,
      publishedRecordId: `${published.draft.draftId}-${published.draft.publishedVersion}`,
      publishedVersion: published.draft.publishedVersion
    })
  ]));

  const ontology = await expectOkJson<OntologyRegistryResponse>(request.get("/api/ontology"));
  const promotedObjectType = ontology.objectTypes.find((objectType) => objectType.id === preview.normalized.id);
  expect(promotedObjectType).toBeTruthy();
  expect(promotedObjectType?.primaryKey).toBe("Record_Number");
  expect(promotedObjectType?.displayField).toBe("Display_Title");
  expect(promotedObjectType?.dataSources).toContain(generatedDataSourceId);
  expect(promotedObjectType?.properties.map((property) => property.id)).toEqual([
    "Record_Number",
    "Display_Title",
    "Risk_Score"
  ]);
  expect(promotedObjectType?.tools).toEqual(expect.arrayContaining(preview.normalized.actionIds));
  expect(ontology.dataSources.find((dataSource) => dataSource.id === generatedDataSourceId)?.status).toBe("ready");

  const deleteDraft = await expectOkJson<FoundryConfigDraftResponse>(
    request.post(`/api/foundry-config/drafts/object-types/${encodeURIComponent(preview.normalized.id)}/delete`, {
      data: {
        createdBy: "playwright",
        notes: ["Preview delete overlay diff."]
      }
    })
  );
  expect(deleteDraft.draft.validation?.promotion?.promoted.objectTypeIds).toContain(preview.normalized.id);
  expect(deleteDraft.draft.validation?.warnings.join("\n") ?? "").not.toContain("already absent");

  const deleteOverlayPreview = await expectOkJson<OntologyOverlayPreviewResponse>(
    request.post("/api/foundry-config/ontology-overlays/preview", {
      data: {
        overlays: [deleteDraft.draft]
      }
    })
  );
  expect(deleteOverlayPreview.ok, deleteOverlayPreview.warnings.join("\n")).toBe(true);
  expect(deleteOverlayPreview.promoted.objectTypeIds).toContain(preview.normalized.id);
  expect(deleteOverlayPreview.diff.objectTypes.deleted).toBe(1);
  expect(deleteOverlayPreview.diff.objectTypes.entries).toContainEqual({
    id: preview.normalized.id,
    change: "deleted"
  });
  expect(deleteOverlayPreview.diff.summary.deleted).toBeGreaterThanOrEqual(1);
});

test("Ontology object type deletion removes links that use object labels as endpoints", async ({ request }) => {
  const suffix = uniqueSuffix();
  const objectTypeId = `PlaywrightLegacyEndpoint${suffix}`;
  const relatedObjectTypeId = `PlaywrightLegacyTarget${suffix}`;
  const objectTypeName = `Playwright legacy endpoint ${suffix}`;
  const linkId = `${objectTypeId}.legacy_label_link`;
  const queryPatternId = `${objectTypeId}.legacy_label_pattern`;
  const dataSourceId = `generated:ontology/playwright_legacy_endpoint_${suffix}`;

  const ontologyDraft = await expectOkJson<FoundryConfigDraftResponse>(
    request.post("/api/foundry-config/drafts", {
      data: {
        kind: "ontology",
        title: `Playwright legacy endpoint ${suffix}`,
        createdBy: "playwright",
        payload: {
          dataSources: [{
            id: dataSourceId,
            label: `Playwright legacy endpoint ${suffix}`,
            kind: "local_store",
            status: "ready",
            description: "Playwright legacy endpoint regression datasource.",
            evidence: ["Playwright ontology deletion regression"]
          }],
          objectTypes: [
            {
              id: objectTypeId,
              name: objectTypeName,
              label: { default: objectTypeName },
              description: "Playwright object whose label is used as a link endpoint.",
              category: "playwright",
              primaryKey: "id",
              displayField: "name",
              dataSources: [dataSourceId],
              properties: [
                { id: "id", label: "ID", type: "string", required: true },
                { id: "name", label: "Name", type: "string", required: true }
              ],
              tools: []
            },
            {
              id: relatedObjectTypeId,
              label: `Playwright legacy target ${suffix}`,
              description: "Playwright related object for legacy endpoint deletion.",
              category: "playwright",
              primaryKey: "id",
              displayField: "name",
              dataSources: [dataSourceId],
              properties: [
                { id: "id", label: "ID", type: "string", required: true },
                { id: "name", label: "Name", type: "string", required: true }
              ],
              tools: []
            }
          ],
          links: [{
            id: linkId,
            label: `Legacy label link ${suffix}`,
            from: objectTypeName,
            to: relatedObjectTypeId,
            cardinality: "one_to_many",
            description: "Link intentionally uses the source object label instead of its id.",
            dataSources: [dataSourceId],
            resolverTools: [],
            implemented: true
          }],
          queryPatterns: [{
            id: queryPatternId,
            label: `Legacy label pattern ${suffix}`,
            description: "Pattern should be removed when the label-endpoint link is removed.",
            startTypes: [objectTypeName],
            traverses: [linkId],
            tools: [],
            scenarioIds: [],
            status: "ready"
          }]
        }
      }
    })
  );
  expect(ontologyDraft.draft.validation?.ok, JSON.stringify(ontologyDraft.draft.validation?.errors ?? [])).toBe(true);
  expect(ontologyDraft.draft.validation?.promotion?.ok, JSON.stringify(ontologyDraft.draft.validation?.promotion?.issues ?? [])).toBe(true);
  expect(ontologyDraft.draft.validation?.promotion?.promoted.linkIds).toContain(linkId);
  expect(ontologyDraft.draft.validation?.promotion?.promoted.queryPatternIds).toContain(queryPatternId);

  const published = await expectOkJson<FoundryConfigDraftResponse>(
    request.post(`/api/foundry-config/drafts/${encodeURIComponent(ontologyDraft.draft.draftId)}/publish`, {
      data: {
        approvedBy: "playwright",
        expectedUpdatedAt: ontologyDraft.draft.updatedAt,
        expectedRevision: ontologyDraft.draft.revision,
        notes: ["Publish legacy endpoint regression ontology."]
      }
    })
  );
  expect(published.draft.status).toBe("published");
  expect(published.draft.validation?.promotion?.ok, JSON.stringify(published.draft.validation?.promotion?.issues ?? [])).toBe(true);

  const ontologyWithLegacyLink = await expectOkJson<OntologyRegistryResponse>(request.get("/api/ontology"));
  expect(ontologyWithLegacyLink.objectTypes.find((objectType) => objectType.id === objectTypeId)).toBeTruthy();
  expect(ontologyWithLegacyLink.links.find((link) => link.id === linkId)?.from).toBe(objectTypeName);
  expect(ontologyWithLegacyLink.queryPatterns.find((pattern) => pattern.id === queryPatternId)?.startTypes).toContain(objectTypeName);

  const analysisWithLegacyLink = await expectOkJson<AnalysisWorkspaceResponse>(request.get("/api/analysis"));
  expect(analysisWithLegacyLink.objectMetrics.find((object) => object.objectTypeId === objectTypeId)?.linkTypeIds).toContain(linkId);
  expect(analysisWithLegacyLink.objectMetrics.find((object) => object.objectTypeId === objectTypeId)?.queryPatternIds).toContain(queryPatternId);
  expect(analysisWithLegacyLink.relationshipMetrics).toContainEqual(expect.objectContaining({
    linkTypeId: linkId,
    fromObjectTypeId: objectTypeId,
    toObjectTypeId: relatedObjectTypeId,
    queryPatternIds: [queryPatternId]
  }));

  const assetGraphWithLegacyLink = await expectOkJson<AssetGraphResponse>(request.get("/api/assets/graph?limit=1000"));
  expect(assetGraphWithLegacyLink.edges).toContainEqual(expect.objectContaining({
    from: `ontology_link_type:${linkId}`,
    to: `ontology_object_type:${objectTypeId}`,
    kind: "connects"
  }));

  const deleteDraft = await expectOkJson<FoundryConfigDraftResponse>(
    request.post(`/api/foundry-config/drafts/object-types/${encodeURIComponent(objectTypeId)}/delete`, {
      data: {
        createdBy: "playwright",
        notes: ["Delete legacy endpoint regression object."]
      }
    })
  );
  expect(deleteDraft.draft.validation?.ok, JSON.stringify(deleteDraft.draft.validation?.errors ?? [])).toBe(true);
  expect(deleteDraft.draft.validation?.promotion?.promoted.objectTypeIds).toContain(objectTypeId);
  expect(deleteDraft.draft.validation?.promotion?.promoted.linkIds).toContain(linkId);
  expect(deleteDraft.draft.validation?.promotion?.promoted.queryPatternIds).toContain(queryPatternId);
  expect(JSON.stringify(deleteDraft.draft.payload.deletionImpact)).toContain(linkId);
  expect(JSON.stringify(deleteDraft.draft.payload.deletionImpact)).toContain(queryPatternId);

  const deleted = await expectOkJson<FoundryConfigDraftResponse>(
    request.post(`/api/foundry-config/drafts/${encodeURIComponent(deleteDraft.draft.draftId)}/publish`, {
      data: {
        approvedBy: "playwright",
        expectedUpdatedAt: deleteDraft.draft.updatedAt,
        expectedRevision: deleteDraft.draft.revision,
        notes: ["Publish legacy endpoint regression deletion."]
      }
    })
  );
  expect(deleted.draft.status).toBe("published");
  expect(deleted.draft.validation?.promotion?.promoted.linkIds).toContain(linkId);
  expect(deleted.draft.validation?.promotion?.promoted.queryPatternIds).toContain(queryPatternId);

  const ontologyAfterDelete = await expectOkJson<OntologyRegistryResponse>(request.get("/api/ontology"));
  expect(ontologyAfterDelete.objectTypes.find((objectType) => objectType.id === objectTypeId)).toBeFalsy();
  expect(ontologyAfterDelete.links.find((link) => link.id === linkId)).toBeFalsy();
  expect(ontologyAfterDelete.queryPatterns.find((pattern) => pattern.id === queryPatternId)).toBeFalsy();

  const analysisAfterDelete = await expectOkJson<AnalysisWorkspaceResponse>(request.get("/api/analysis"));
  expect(analysisAfterDelete.relationshipMetrics.find((relationship) => relationship.linkTypeId === linkId)).toBeFalsy();
});

test("Foundry config concurrent publish and reject settles one terminal transition", async ({ request }) => {
  await requirePostgresPersistence(request);
  const suffix = uniqueSuffix();
  const previewRequest = {
    backingMode: "generated",
    backingDatasetName: `playwright_ontology_concurrent_${suffix}`,
    backingDatasetLocation: "ontology",
    name: `Playwright ontology concurrent ${suffix}`,
    id: `playwright ontology concurrent ${suffix}`,
    description: "Playwright ontology concurrent promotion regression object type.",
    properties: [
      { id: "Record Number", label: "Record Number", type: "string", required: true, sourceField: "record_number" },
      { id: "Display Title", label: "Display Title", type: "string", required: true, sourceField: "display_title" }
    ],
    primaryKey: "Record Number",
    titleProperty: "Display Title",
    generatedActionKinds: ["create"],
    actionSubmission: {
      scope: "group",
      principalId: "platform-operators"
    }
  };

  const preview = await expectOkJson<CreationPreviewResponse>(
    request.post("/api/ontology/object-types/creation-preview", { data: previewRequest })
  );
  const generatedDataSourceId = `generated:${preview.normalized.backingDatasetLocation}/${preview.normalized.backingDatasetName}`;
  const objectTypePayload = {
    id: preview.normalized.id,
    name: preview.normalized.name,
    label: preview.normalized.name,
    description: "Playwright ontology concurrent promotion regression object type.",
    category: "playwright",
    primaryKey: preview.normalized.primaryKey,
    displayField: preview.normalized.titleProperty,
    keyProperties: [preview.normalized.primaryKey],
    lifecycleStates: ["draft", "active"],
    dataSources: [generatedDataSourceId],
    tools: preview.normalized.actionIds,
    actionIds: preview.normalized.actionIds,
    properties: preview.normalized.properties.map((property) => ({
      id: property.id,
      label: property.label ?? property.id,
      type: property.type,
      required: property.required,
      sourceField: property.sourceField ?? property.id
    }))
  };
  const created = await expectOkJson<FoundryConfigDraftResponse>(
    request.post("/api/foundry-config/drafts/object-types", {
      data: {
        title: `Playwright ontology concurrent ${suffix}`,
        objectType: objectTypePayload,
        createdBy: "playwright",
        notes: ["Created by Playwright concurrent ontology transition test."]
      }
    })
  );
  expect(created.draft.status).toBe("draft");

  const before = await persistenceSummary(request);
  const publishPromise = request.post(`/api/foundry-config/drafts/${encodeURIComponent(created.draft.draftId)}/publish`, {
    data: {
      approvedBy: "playwright-publisher",
      expectedUpdatedAt: created.draft.updatedAt,
      expectedRevision: created.draft.revision,
      notes: ["Concurrent publish attempt."]
    }
  });
  const rejectPromise = request.post(`/api/foundry-config/drafts/${encodeURIComponent(created.draft.draftId)}/reject`, {
    data: {
      reviewer: "playwright-reviewer",
      expectedUpdatedAt: created.draft.updatedAt,
      expectedRevision: created.draft.revision,
      notes: ["Concurrent reject attempt."]
    }
  });
  const [publishResponse, rejectResponse] = await Promise.all([publishPromise, rejectPromise]);
  const [publishText, rejectText] = await Promise.all([publishResponse.text(), rejectResponse.text()]);
  const results = [
    {
      action: "publish" as const,
      ok: publishResponse.ok(),
      status: publishResponse.status(),
      text: publishText,
      body: JSON.parse(publishText) as FoundryConfigDraftResponse | { error?: string }
    },
    {
      action: "reject" as const,
      ok: rejectResponse.ok(),
      status: rejectResponse.status(),
      text: rejectText,
      body: JSON.parse(rejectText) as FoundryConfigDraftResponse | { error?: string }
    }
  ];
  const successes = results.filter((result) => result.ok);
  const conflicts = results.filter((result) => result.status === 409);
  expect(successes, JSON.stringify(results)).toHaveLength(1);
  expect(conflicts, JSON.stringify(results)).toHaveLength(1);
  expect((conflicts[0].body as { error?: string }).error ?? "").toMatch(/draft (changed|revision changed) before (publish|reject)/);

  const final = await expectOkJson<FoundryConfigDraftResponse>(
    request.get(`/api/foundry-config/drafts/${encodeURIComponent(created.draft.draftId)}`)
  );
  const successfulDraft = (successes[0].body as FoundryConfigDraftResponse).draft;
  expect(final.draft.status).toBe(successfulDraft.status);
  expect(final.draft.revision).toBe(successfulDraft.revision);
  expect(final.draft.revision).toBeGreaterThan(created.draft.revision ?? 0);

  const after = await persistenceSummary(request);
  expect(foundryConfigRecordCount(after, "draft")).toBe(foundryConfigRecordCount(before, "draft"));

  const workspace = await expectOkJson<FoundryConfigWorkspaceResponse>(request.get("/api/foundry-config/workspace"));
  const ontology = await expectOkJson<OntologyRegistryResponse>(request.get("/api/ontology"));
  const promotedObjectType = ontology.objectTypes.find((objectType) => objectType.id === preview.normalized.id);

  if (successes[0].action === "publish") {
    expect(final.draft.status).toBe("published");
    expect(final.draft.publishedVersion).toBeTruthy();
    expect(foundryConfigRecordCount(after, "published")).toBe(foundryConfigRecordCount(before, "published") + 1);
    expect(foundryConfigEventCount(after, "draft.published")).toBe(foundryConfigEventCount(before, "draft.published") + 1);
    expect(foundryConfigEventCount(after, "draft.rejected")).toBe(foundryConfigEventCount(before, "draft.rejected"));
    expect(ontologyDefinitionCount(after, "object_type")).toBe(ontologyDefinitionCount(before, "object_type") + 1);
    expect(workspace.latestPublished?.latestPublishedDraftId).toBe(created.draft.draftId);
    expect(workspace.latestPublished?.latestPublishedVersion).toBe(final.draft.publishedVersion);
    expect(promotedObjectType?.id).toBe(preview.normalized.id);
  } else {
    expect(final.draft.status).toBe("rejected");
    expect(final.draft.publishedVersion).toBeFalsy();
    expect(foundryConfigRecordCount(after, "published")).toBe(foundryConfigRecordCount(before, "published"));
    expect(foundryConfigEventCount(after, "draft.published")).toBe(foundryConfigEventCount(before, "draft.published"));
    expect(foundryConfigEventCount(after, "draft.rejected")).toBe(foundryConfigEventCount(before, "draft.rejected") + 1);
    expect(ontologyDefinitionCount(after, "object_type")).toBe(ontologyDefinitionCount(before, "object_type"));
    expect(workspace.latestPublished?.latestPublishedDraftId).not.toBe(created.draft.draftId);
    expect(promotedObjectType).toBeFalsy();
  }
});

test("Ontology promotion validation rejects invalid object type drafts before publish", async ({ request }) => {
  const suffix = uniqueSuffix();
  const objectTypePayload = {
    id: `PlaywrightInvalidOntology${suffix}`,
    name: `Playwright invalid ontology ${suffix}`,
    label: `Playwright invalid ontology ${suffix}`,
    description: "Invalid ontology promotion regression test object type.",
    category: "playwright",
    primaryKey: "MissingPrimaryKey",
    displayField: "MissingDisplayField",
    dataSources: [`missing-source-${suffix}`],
    keyProperties: ["MissingPrimaryKey"],
    lifecycleStates: ["draft"],
    properties: [
      {
        id: "KnownProperty",
        label: "Known Property",
        type: "unsupported-type",
        required: true,
        sourceField: "known_property"
      }
    ]
  };

  const created = await expectOkJson<FoundryConfigDraftResponse>(
    request.post("/api/foundry-config/drafts/object-types", {
      data: {
        title: `Playwright invalid ontology ${suffix}`,
        objectType: objectTypePayload,
        createdBy: "playwright",
        notes: ["Created by Playwright invalid ontology promotion test."]
      }
    })
  );

  expect(created.draft.status).toBe("draft");
  expect(created.draft.validation?.ok).toBe(false);
  expect(created.draft.validation?.errors.join("\n")).toContain("primaryKey is not declared as a property");
  expect(created.draft.validation?.errors.join("\n")).toContain("unsupported type");
  expect(created.draft.validation?.errors.join("\n")).toContain("references unknown data source");

  const publishResponse = await request.post(`/api/foundry-config/drafts/${encodeURIComponent(created.draft.draftId)}/publish`, {
    data: {
      approvedBy: "playwright",
      notes: ["Invalid ontology drafts must not publish."]
    }
  });
  const publishText = await publishResponse.text();
  expect(publishResponse.status(), publishText).toBe(409);
  expect(JSON.parse(publishText).error).toContain("draft validation failed");
});
