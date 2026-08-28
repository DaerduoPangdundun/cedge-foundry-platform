import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext, type APIResponse } from "@playwright/test";
import {
  cleanupFoundryProjectArtifacts,
  configureFoundryTest,
  createGovernanceReviewerRequest,
  foundryMutationHeaders
} from "./foundry-helpers";
import {
  publishGovernedOntologyDraft,
  waitForObjectIndexIdle,
  waitForObjectIndexReady,
  type GovernedDraft,
  type OntologyVersionsResponse,
  type OntologyWorkingStateHistoryResponse
} from "./foundry-ontology-governance-helpers";

type OntologyRegistryResponse = {
  objectTypes: Array<{ id: string }>;
  links: Array<{
    id: string;
    from: string;
    to: string;
    joinMethod?: string;
    backingObject?: {
      objectTypeId: string;
      fromProperty: string;
      toProperty: string;
    };
  }>;
};

type PersistenceHealthResponse = {
  ok: boolean;
  status?: { backend?: string };
};

type ObjectQueryResponse = {
  records: Array<{
    objectId: string;
    properties: Record<string, unknown>;
    links?: Record<string, string[]>;
  }>;
};

type GeneratedJoinMaintenanceResponse = {
  resource: { updatedAt: string };
  contract: { columns: [string, string] };
  rows: Array<Record<string, string>>;
  quality: { status: string; rowCount: number };
  referenceValidation: { status: string; source: string };
};

type GeneratedJoinCandidate = {
  approvalId: string;
  approvalStatus: string;
  activationStatus: string;
  candidateTransactionId: string;
  candidateBranchName: string;
  candidateSha256: string;
  activeTransactionId?: string;
};

type ControlPanelApprovalsResponse = {
  approvals: Array<{
    approvalId: string;
    status: string;
    updatedAt: string;
    requestedBy?: string;
    reviewedBy?: string;
    consumption?: {
      consumer?: string;
      idempotencyKey?: string;
    };
  }>;
};

configureFoundryTest();

async function expectOkJson<T>(responsePromise: Promise<APIResponse>): Promise<T> {
  const response = await responsePromise;
  const text = await response.text();
  expect(response.ok(), text).toBeTruthy();
  return (text ? JSON.parse(text) : {}) as T;
}

async function requirePostgresPersistence(request: APIRequestContext): Promise<void> {
  const response = await request.get("/api/runtime/persistence");
  test.skip(!response.ok(), "Postgres persistence is not configured for this test run.");
  const health = await response.json() as PersistenceHealthResponse;
  test.skip(!health.ok || health.status?.backend !== "postgres", "Postgres persistence is not active for this test run.");
}

async function waitForObjectLink(
  request: APIRequestContext,
  projectId: string,
  objectTypeId: string,
  objectId: string,
  linkId: string,
  targetId: string
): Promise<void> {
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    const response = await expectOkJson<ObjectQueryResponse>(
      request.get(
        `/api/objects?projectId=${encodeURIComponent(projectId)}`
        + `&objectTypeId=${encodeURIComponent(objectTypeId)}&limit=10`
      )
    );
    const source = response.records.find((record) => record.objectId === objectId);
    if (source?.links?.[linkId]?.includes(targetId)) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Object Index did not materialize ${objectId} --${linkId}--> ${targetId}`);
}

test("Backing Object Link Type closes governed publication and cleanup loops", async ({ page, request }) => {
  test.setTimeout(360_000);
  await requirePostgresPersistence(request);
  const headers = await foundryMutationHeaders(request);
  const suffix = randomUUID().replace(/-/g, "").slice(0, 10);
  const projectName = `Playwright Project Backing Object Governance ${suffix}`;
  const project = await expectOkJson<{ project: { projectId: string } }>(
    request.post("/api/projects", {
      data: {
        name: projectName,
        description: "Disposable governed Backing Object publication acceptance project."
      },
      headers
    })
  );
  const projectId = project.project.projectId;
  const sourceId = `PlaywrightBackingSource${suffix}`;
  const targetId = `PlaywrightBackingTarget${suffix}`;
  const backingId = `PlaywrightBackingRecord${suffix}`;
  const linkId = `playwright-backing-governance-${suffix}`;
  const linkLabel = `Playwright backing governance ${suffix}`;
  const objectTypeIds = [sourceId, targetId, backingId];
  let publishedResourcesActive = false;

  try {
    await waitForObjectIndexIdle(request, projectId);
    const projectScope = { projectId, projectBinding: { projectId } };
    const created = await expectOkJson<{ draft: GovernedDraft }>(
      request.post("/api/foundry-config/drafts", {
        data: {
          kind: "ontology",
          title: `Playwright Backing Object Governance ${suffix}`,
          projectId,
          notes: ["Create an atomic governed Backing Object relationship acceptance change."],
          payload: {
            projectId,
            projectBinding: { projectId },
            objectTypes: [
              {
                id: sourceId,
                apiName: sourceId,
                label: `Playwright backing source ${suffix}`,
                primaryKey: "id",
                displayField: "id",
                properties: [{ id: "id", label: "ID", type: "string", required: true }],
                dataSources: [],
                ...projectScope
              },
              {
                id: targetId,
                apiName: targetId,
                label: `Playwright backing target ${suffix}`,
                primaryKey: "id",
                displayField: "id",
                properties: [{ id: "id", label: "ID", type: "string", required: true }],
                dataSources: [],
                ...projectScope
              },
              {
                id: backingId,
                apiName: backingId,
                label: `Playwright backing record ${suffix}`,
                primaryKey: "record_id",
                displayField: "record_id",
                properties: [
                  { id: "record_id", label: "Record ID", type: "string", required: true },
                  { id: "source_id", label: "Source ID", type: "string", required: true },
                  { id: "target_id", label: "Target ID", type: "string", required: true }
                ],
                dataSources: [],
                ...projectScope
              }
            ],
            links: [{
              id: linkId,
              apiName: `playwrightBackingGovernance${suffix}`,
              label: linkLabel,
              from: sourceId,
              to: targetId,
              joinMethod: "object_type",
              cardinality: "many_to_many",
              backingObject: {
                objectTypeId: backingId,
                fromProperty: "source_id",
                toProperty: "target_id"
              },
              fromSide: {
                objectTypeId: sourceId,
                displayName: "Playwright backing source",
                pluralDisplayName: "Playwright backing sources",
                apiName: "sources",
                visibility: "normal"
              },
              toSide: {
                objectTypeId: targetId,
                displayName: "Playwright backing target",
                pluralDisplayName: "Playwright backing targets",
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
    expect(registry.links).toContainEqual(expect.objectContaining({
      id: linkId,
      from: sourceId,
      to: targetId,
      joinMethod: "object_type",
      backingObject: {
        objectTypeId: backingId,
        fromProperty: "source_id",
        toProperty: "target_id"
      }
    }));

    const versions = await expectOkJson<OntologyVersionsResponse>(
      request.get(`/api/ontology/versions?projectId=${encodeURIComponent(projectId)}&limit=100`)
    );
    const immutableVersion = versions.versions.find((item) => item.workingStateId === created.draft.draftId);
    expect(immutableVersion?.contentHash).toMatch(/^[a-f0-9]{64}$/);
    expect(immutableVersion?.affectedResources).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "link_type", id: linkId }),
      expect.objectContaining({ kind: "object_type", id: backingId })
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

    await waitForObjectIndexReady(request, projectId, objectTypeIds);
    const deleteDraft = await expectOkJson<{ draft: GovernedDraft }>(
      request.post("/api/foundry-config/drafts/object-types/delete", {
        data: {
          objectTypeIds,
          projectId,
          notes: ["Governed cleanup of disposable Backing Object acceptance resources."]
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
    expect(cleanedRegistry.objectTypes.some((item) => objectTypeIds.includes(item.id))).toBe(false);
    expect(cleanedRegistry.links.some((item) => item.id === linkId)).toBe(false);
  } finally {
    if (publishedResourcesActive) {
      await waitForObjectIndexReady(request, projectId, objectTypeIds);
      const recoveryDraft = await expectOkJson<{ draft: GovernedDraft }>(
        request.post("/api/foundry-config/drafts/object-types/delete", {
          data: {
            objectTypeIds,
            projectId,
            notes: ["Failure-safe governed cleanup of Backing Object acceptance resources."]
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

test("Existing Dataset Join Table materializes a real governed relationship", async ({ page, request }) => {
  test.setTimeout(360_000);
  await requirePostgresPersistence(request);
  const headers = await foundryMutationHeaders(request);
  const suffix = randomUUID().replace(/-/g, "").slice(0, 10);
  const projectName = `Playwright Project Dataset Join Governance ${suffix}`;
  const project = await expectOkJson<{ project: { projectId: string } }>(
    request.post("/api/projects", {
      data: {
        name: projectName,
        description: "Disposable governed existing Dataset Join Table acceptance project."
      },
      headers
    })
  );
  const projectId = project.project.projectId;
  const resourceId = `relationship-dataset-${suffix}`;
  const dataSourceId = `dataset:${encodeURIComponent(projectId)}:${encodeURIComponent(resourceId)}`;
  const sourceId = `PlaywrightDatasetSource${suffix}`;
  const targetId = `PlaywrightDatasetTarget${suffix}`;
  const linkId = `playwright-dataset-governance-${suffix}`;
  const linkLabel = `Playwright dataset governance ${suffix}`;
  const objectTypeIds = [sourceId, targetId];
  let publishedResourcesActive = false;

  try {
    await waitForObjectIndexIdle(request, projectId);
    const csv = [
      "Source Id,Source Name,Target Id,Target Name",
      "S-1,Source One,T-1,Target One"
    ].join("\n");
    await expectOkJson(
      request.post(`/api/projects/${encodeURIComponent(projectId)}/resources`, {
        data: {
          resourceId,
          name: `Relationship dataset ${suffix}`,
          kind: "file",
          resourceType: "upload-files",
          status: "active",
          section: "datasetPreview",
          files: [{
            fileName: `relationship-${suffix}.csv`,
            mimeType: "text/csv",
            contentBase64: Buffer.from(csv, "utf8").toString("base64")
          }],
          metadata: {
            source: "playwright-governed-dataset-join-acceptance",
            rowCount: 1
          }
        },
        headers
      })
    );

    const projectScope = { projectId, projectBinding: { projectId } };
    const created = await expectOkJson<{ draft: GovernedDraft }>(
      request.post("/api/foundry-config/drafts", {
        data: {
          kind: "ontology",
          title: `Playwright Dataset Join Governance ${suffix}`,
          projectId,
          notes: ["Create a governed existing Dataset Join Table with one real relationship row."],
          payload: {
            projectId,
            projectBinding: { projectId },
            objectTypes: [
              {
                id: sourceId,
                apiName: sourceId,
                label: `Playwright dataset source ${suffix}`,
                primaryKey: "source_id",
                displayField: "source_name",
                properties: [
                  { id: "source_id", label: "Source ID", type: "string", required: true, sourceField: "Source Id" },
                  { id: "source_name", label: "Source Name", type: "string", required: true, sourceField: "Source Name" }
                ],
                dataSources: [dataSourceId],
                ...projectScope
              },
              {
                id: targetId,
                apiName: targetId,
                label: `Playwright dataset target ${suffix}`,
                primaryKey: "target_id",
                displayField: "target_name",
                properties: [
                  { id: "target_id", label: "Target ID", type: "string", required: true, sourceField: "Target Id" },
                  { id: "target_name", label: "Target Name", type: "string", required: true, sourceField: "Target Name" }
                ],
                dataSources: [dataSourceId],
                ...projectScope
              }
            ],
            links: [{
              id: linkId,
              apiName: `playwrightDatasetGovernance${suffix}`,
              label: linkLabel,
              from: sourceId,
              to: targetId,
              joinMethod: "dataset",
              cardinality: "many_to_many",
              dataSources: [dataSourceId],
              datasetJoin: {
                dataSourceId,
                fromColumn: "Source Id",
                toColumn: "Target Id",
                fromProperty: "source_id",
                toProperty: "target_id"
              },
              fromSide: {
                objectTypeId: sourceId,
                displayName: "Playwright dataset source",
                pluralDisplayName: "Playwright dataset sources",
                apiName: "sources",
                visibility: "normal"
              },
              toSide: {
                objectTypeId: targetId,
                displayName: "Playwright dataset target",
                pluralDisplayName: "Playwright dataset targets",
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
    const published = await publishGovernedOntologyDraft(request, projectId, created.draft, headers);
    publishedResourcesActive = true;

    const versions = await expectOkJson<OntologyVersionsResponse>(
      request.get(`/api/ontology/versions?projectId=${encodeURIComponent(projectId)}&limit=100`)
    );
    const immutableVersion = versions.versions.find((item) => item.workingStateId === created.draft.draftId);
    const history = await expectOkJson<OntologyWorkingStateHistoryResponse>(
      request.get(
        `/api/ontology/working-states/${encodeURIComponent(created.draft.draftId)}/history`
        + `?projectId=${encodeURIComponent(projectId)}&limit=200`
      )
    );
    const publicationEvent = history.events.find((item) => item.eventType === "draft.published");
    expect(immutableVersion?.contentHash).toMatch(/^[a-f0-9]{64}$/);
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

    await waitForObjectIndexReady(request, projectId, objectTypeIds);
    const sourceObjects = await expectOkJson<ObjectQueryResponse>(
      request.get(
        `/api/objects?projectId=${encodeURIComponent(projectId)}`
        + `&objectTypeId=${encodeURIComponent(sourceId)}&limit=10`
      )
    );
    const targetObjects = await expectOkJson<ObjectQueryResponse>(
      request.get(
        `/api/objects?projectId=${encodeURIComponent(projectId)}`
        + `&objectTypeId=${encodeURIComponent(targetId)}&limit=10`
      )
    );
    expect(sourceObjects.records).toContainEqual(expect.objectContaining({
      objectId: "S-1",
      links: { [linkId]: ["T-1"] }
    }));
    expect(targetObjects.records).toContainEqual(expect.objectContaining({ objectId: "T-1" }));

    const deleteDraft = await expectOkJson<{ draft: GovernedDraft }>(
      request.post("/api/foundry-config/drafts/object-types/delete", {
        data: {
          objectTypeIds,
          projectId,
          notes: ["Governed cleanup of existing Dataset Join Table acceptance resources."]
        },
        headers
      })
    );
    await publishGovernedOntologyDraft(request, projectId, deleteDraft.draft, headers);
    publishedResourcesActive = false;
    await waitForObjectIndexIdle(request, projectId);
  } finally {
    if (publishedResourcesActive) {
      await waitForObjectIndexReady(request, projectId, objectTypeIds);
      const recoveryDraft = await expectOkJson<{ draft: GovernedDraft }>(
        request.post("/api/foundry-config/drafts/object-types/delete", {
          data: {
            objectTypeIds,
            projectId,
            notes: ["Failure-safe governed cleanup of Dataset Join Table acceptance resources."]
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

test("Generated Join Table activates a dual-control relationship and refreshes Object Index", async ({ page, request }) => {
  test.setTimeout(1_200_000);
  await requirePostgresPersistence(request);
  let adminHeaders = await foundryMutationHeaders(request);
  const adminSession = await expectOkJson<{ user?: { userId?: string } }>(request.get("/api/auth/session"));
  expect(adminSession.user?.userId).toBeTruthy();
  const reviewer = await createGovernanceReviewerRequest();
  const reviewerHeaders = await foundryMutationHeaders(reviewer);
  const suffix = randomUUID().replace(/-/g, "").slice(0, 10);
  const projectName = `Playwright Project Generated Join Governance ${suffix}`;
  const project = await expectOkJson<{ project: { projectId: string } }>(
    reviewer.post("/api/projects", {
      data: {
        name: projectName,
        description: "Disposable dual-control generated Join Table acceptance project."
      },
      headers: reviewerHeaders
    })
  );
  const projectId = project.project.projectId;
  const objectResourceId = `generated-join-objects-${suffix}`;
  const objectDataSourceId = `dataset:${projectId}:${objectResourceId}`;
  const generatedResourceId = `generated-join-relationships-${suffix}`;
  const generatedDataSourceId = `dataset:${projectId}:${generatedResourceId}`;
  const sourceId = `PlaywrightGeneratedSource${suffix}`;
  const targetId = `PlaywrightGeneratedTarget${suffix}`;
  const linkId = `playwright-generated-governance-${suffix}`;
  const linkLabel = `Playwright generated governance ${suffix}`;
  const objectTypeIds = [sourceId, targetId];
  let publishedResourcesActive = false;

  try {
    await expectOkJson(
      reviewer.put(
        `/api/projects/${encodeURIComponent(projectId)}/members/${encodeURIComponent(adminSession.user!.userId!)}`,
        {
          data: { role: "member" },
          headers: reviewerHeaders
        }
      )
    );
    await waitForObjectIndexIdle(request, projectId);
    const objectCsv = [
      "Source Id,Source Name,Target Id,Target Name",
      "GS-1,Generated Source,GT-1,Generated Target"
    ].join("\n");
    await expectOkJson(
      reviewer.post(`/api/projects/${encodeURIComponent(projectId)}/resources`, {
        data: {
          resourceId: objectResourceId,
          name: `Generated Join endpoint objects ${suffix}`,
          kind: "file",
          resourceType: "upload-files",
          status: "active",
          section: "datasetPreview",
          files: [{
            fileName: `generated-join-objects-${suffix}.csv`,
            mimeType: "text/csv",
            contentBase64: Buffer.from(objectCsv, "utf8").toString("base64")
          }],
          metadata: {
            source: "playwright-generated-join-endpoints",
            rowCount: 1
          }
        },
        headers: reviewerHeaders
      })
    );

    adminHeaders = await foundryMutationHeaders(request);
    const projectScope = { projectId, projectBinding: { projectId } };
    const created = await expectOkJson<{ draft: GovernedDraft }>(
      request.post("/api/foundry-config/drafts", {
        data: {
          kind: "ontology",
          title: `Playwright Generated Join Governance ${suffix}`,
          projectId,
          notes: ["Publish endpoint objects and an empty governed generated Join Table."],
          payload: {
            projectId,
            projectBinding: { projectId },
            objectTypes: [
              {
                id: sourceId,
                apiName: sourceId,
                label: `Playwright generated source ${suffix}`,
                primaryKey: "source_id",
                displayField: "source_name",
                properties: [
                  { id: "source_id", label: "Source ID", type: "string", required: true, sourceField: "Source Id" },
                  { id: "source_name", label: "Source Name", type: "string", required: true, sourceField: "Source Name" }
                ],
                dataSources: [objectDataSourceId],
                ...projectScope
              },
              {
                id: targetId,
                apiName: targetId,
                label: `Playwright generated target ${suffix}`,
                primaryKey: "target_id",
                displayField: "target_name",
                properties: [
                  { id: "target_id", label: "Target ID", type: "string", required: true, sourceField: "Target Id" },
                  { id: "target_name", label: "Target Name", type: "string", required: true, sourceField: "Target Name" }
                ],
                dataSources: [objectDataSourceId],
                ...projectScope
              }
            ],
            links: [{
              id: linkId,
              apiName: `playwrightGeneratedGovernance${suffix}`,
              label: linkLabel,
              from: sourceId,
              to: targetId,
              joinMethod: "dataset",
              cardinality: "many_to_many",
              dataSources: [generatedDataSourceId],
              datasetJoin: {
                dataSourceId: generatedDataSourceId,
                fromColumn: "source_id",
                toColumn: "target_id",
                fromProperty: "source_id",
                toProperty: "target_id",
                generatedResource: {
                  projectId,
                  resourceId: generatedResourceId,
                  resourceName: `Generated relationship table ${suffix}`
                }
              },
              fromSide: {
                objectTypeId: sourceId,
                displayName: "Playwright generated source",
                pluralDisplayName: "Playwright generated sources",
                apiName: "generatedSources",
                visibility: "normal"
              },
              toSide: {
                objectTypeId: targetId,
                displayName: "Playwright generated target",
                pluralDisplayName: "Playwright generated targets",
                apiName: "generatedTargets",
                visibility: "normal"
              },
              implemented: true,
              ...projectScope
            }]
          }
        },
        headers: adminHeaders
      })
    );
    await publishGovernedOntologyDraft(request, projectId, created.draft, adminHeaders);
    publishedResourcesActive = true;
    await waitForObjectIndexReady(request, projectId, objectTypeIds);

    const endpoint = `/api/projects/${encodeURIComponent(projectId)}`
      + `/resources/${encodeURIComponent(generatedResourceId)}/generated-join-table`;
    const empty = await expectOkJson<GeneratedJoinMaintenanceResponse>(reviewer.get(endpoint));
    expect(empty.contract.columns).toEqual(["source_id", "target_id"]);
    expect(empty.rows).toEqual([]);
    expect(empty.quality.status).toBe("empty");

    const beforeActivation = await expectOkJson<ObjectQueryResponse>(
      reviewer.get(
        `/api/objects?projectId=${encodeURIComponent(projectId)}`
        + `&objectTypeId=${encodeURIComponent(sourceId)}&limit=10`
      )
    );
    expect(beforeActivation.records.find((record) => record.objectId === "GS-1")?.links?.[linkId]).toBeUndefined();

    const candidate = (await expectOkJson<{ candidate: GeneratedJoinCandidate }>(
      reviewer.post(`${endpoint}/candidates`, {
        data: {
          expectedUpdatedAt: empty.resource.updatedAt,
          rows: [{ source_id: "GS-1", target_id: "GT-1" }]
        },
        headers: reviewerHeaders
      })
    )).candidate;
    expect(candidate.approvalStatus).toBe("pending");
    expect(candidate.activationStatus).toBe("awaiting_review");
    expect(candidate.candidateBranchName).toBe(`candidate/${candidate.candidateTransactionId}`);
    expect(candidate.candidateSha256).toMatch(/^[a-f0-9]{64}$/);

    const approvalList = await expectOkJson<ControlPanelApprovalsResponse>(
      request.get("/api/control-panel/approvals?limit=100&status=pending&moduleId=approvals")
    );
    const approval = approvalList.approvals.find((item) => item.approvalId === candidate.approvalId);
    expect(approval).toBeTruthy();
    expect(approval?.requestedBy).toBeTruthy();
    expect(approval?.requestedBy).not.toBe(adminSession.user?.userId);

    await expectOkJson(
      request.post(`/api/control-panel/approvals/${encodeURIComponent(candidate.approvalId)}/approve`, {
        data: {
          expectedStatus: "pending",
          expectedUpdatedAt: approval?.updatedAt,
          notes: ["Approve the immutable generated relationship candidate for disposable acceptance."]
        },
        headers: adminHeaders
      })
    );

    const stillInactive = await expectOkJson<GeneratedJoinMaintenanceResponse>(reviewer.get(endpoint));
    expect(stillInactive.rows).toEqual([]);
    const activated = await expectOkJson<{
      candidate: GeneratedJoinCandidate;
      maintenance: GeneratedJoinMaintenanceResponse;
    }>(
      reviewer.post(`${endpoint}/candidates/${encodeURIComponent(candidate.approvalId)}/activate`, {
        data: {},
        headers: reviewerHeaders
      })
    );
    expect(activated.candidate.activationStatus).toBe("activated");
    expect(activated.candidate.activeTransactionId).toMatch(/^activation-/);
    expect(activated.maintenance.rows).toEqual([{ source_id: "GS-1", target_id: "GT-1" }]);
    expect(activated.maintenance.referenceValidation).toEqual(expect.objectContaining({
      status: "passed",
      source: "object_index_projection"
    }));

    await waitForObjectLink(reviewer, projectId, sourceId, "GS-1", linkId, "GT-1");
    await waitForObjectIndexIdle(request, projectId);
    const evidence = await expectOkJson<{ status: string; current: boolean; checks: Array<{ status: string }> }>(
      reviewer.get(`${endpoint}/candidates/${encodeURIComponent(candidate.approvalId)}/evidence`)
    );
    expect(evidence.status).toBe("verified");
    expect(evidence.current).toBe(true);
    expect(evidence.checks.every((check) => check.status === "passed")).toBe(true);

    await page.goto(`/foundry/?section=ontology&projectId=${encodeURIComponent(projectId)}`, {
      waitUntil: "domcontentloaded"
    });
    await page.locator(".app-shell").waitFor({ state: "visible" });
    await page.getByRole("button", { name: "关系类型", exact: true }).first().click();
    await page.getByText(linkLabel, { exact: true }).first().click();
    await page.getByRole("button", { name: "数据源", exact: true }).click();
    await expect(page.getByRole("region", { name: "关系数据维护" })).toBeVisible();
    await page.getByRole("button", { name: "查看证据", exact: true }).click();
    await expect(page.getByText("已核验 · 当前生效", { exact: true })).toBeVisible();

    const deleteDraft = await expectOkJson<{ draft: GovernedDraft }>(
      request.post("/api/foundry-config/drafts/object-types/delete", {
        data: {
          objectTypeIds,
          projectId,
          notes: ["Governed cleanup of generated Join Table acceptance resources."]
        },
        headers: adminHeaders
      })
    );
    await publishGovernedOntologyDraft(request, projectId, deleteDraft.draft, adminHeaders);
    publishedResourcesActive = false;
    await waitForObjectIndexIdle(request, projectId);
  } finally {
    try {
      if (publishedResourcesActive) {
        await waitForObjectIndexReady(request, projectId, objectTypeIds);
        const recoveryDraft = await expectOkJson<{ draft: GovernedDraft }>(
          request.post("/api/foundry-config/drafts/object-types/delete", {
            data: {
              objectTypeIds,
              projectId,
              notes: ["Failure-safe governed cleanup of generated Join Table acceptance resources."]
            },
            headers: adminHeaders
          })
        );
        await publishGovernedOntologyDraft(request, projectId, recoveryDraft.draft, adminHeaders);
        await waitForObjectIndexIdle(request, projectId);
      }
      await cleanupFoundryProjectArtifacts([projectId, projectName]);
    } finally {
      try {
        await reviewer.dispose();
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!message.includes("ENOENT") || !message.includes(".playwright-artifacts-")) throw error;
      }
    }
  }
});

test("Pipeline output Join Table materializes a real governed relationship", async ({ page, request }) => {
  test.setTimeout(1_200_000);
  await requirePostgresPersistence(request);
  const headers = await foundryMutationHeaders(request);
  const suffix = randomUUID().replace(/-/g, "").slice(0, 10);
  const projectName = `Playwright Project Pipeline Join Governance ${suffix}`;
  const project = await expectOkJson<{ project: { projectId: string } }>(
    request.post("/api/projects", {
      data: {
        name: projectName,
        description: "Disposable governed Pipeline output Join Table acceptance project."
      },
      headers
    })
  );
  const projectId = project.project.projectId;
  const objectResourceId = `pipeline-join-objects-${suffix}`;
  const pipelineResourceId = `pipeline-join-${suffix}`;
  const objectDataSourceId = `dataset:${encodeURIComponent(projectId)}:${encodeURIComponent(objectResourceId)}`;
  const pipelineDataSourceId = `dataset:${encodeURIComponent(projectId)}:${encodeURIComponent(pipelineResourceId)}`;
  const sourceId = `PlaywrightPipelineSource${suffix}`;
  const targetId = `PlaywrightPipelineTarget${suffix}`;
  const linkId = `playwright-pipeline-governance-${suffix}`;
  const linkLabel = `Playwright pipeline governance ${suffix}`;
  const outputId = `pipeline-join-output-${suffix}`;
  const objectTypeIds = [sourceId, targetId];
  let publishedResourcesActive = false;

  try {
    await waitForObjectIndexIdle(request, projectId);
    const objectCsv = [
      "Source Id,Source Name,Target Id,Target Name",
      "PS-1,Pipeline Source,PT-1,Pipeline Target"
    ].join("\n");
    await expectOkJson(request.post(`/api/projects/${encodeURIComponent(projectId)}/resources`, {
      data: {
        resourceId: objectResourceId,
        name: `Pipeline Join endpoint objects ${suffix}`,
        kind: "file",
        resourceType: "upload-files",
        status: "active",
        section: "datasetPreview",
        files: [{
          fileName: `pipeline-join-objects-${suffix}.csv`,
          mimeType: "text/csv",
          contentBase64: Buffer.from(objectCsv, "utf8").toString("base64")
        }],
        metadata: { source: "playwright-pipeline-join-endpoints", rowCount: 1 }
      },
      headers
    }));
    await expectOkJson(request.post(`/api/projects/${encodeURIComponent(projectId)}/resources`, {
      data: {
        resourceId: pipelineResourceId,
        name: `Pipeline relationship output ${suffix}`,
        kind: "workspace",
        resourceType: "data-pipeline",
        status: "draft",
        section: "pipeline",
        metadata: {}
      },
      headers
    }));
    const workspace = {
      version: 1,
      projectBinding: {
        projectId,
        resourceId: pipelineResourceId,
        resourceType: "data-pipeline",
        resourceName: `Pipeline relationship output ${suffix}`
      },
      layout: { pipelineStarted: true, localDeploymentStatus: "dirty" },
      localUploads: [],
      localTransforms: [],
      localJoins: [],
      localOutputs: [{
        id: outputId,
        sourceNodeId: `inline:${outputId}`,
        targetName: `Pipeline relationship rows ${suffix}`,
        createdAt: new Date().toISOString(),
        preview: {
          kind: "tabular",
          fileName: `pipeline-relationships-${suffix}.csv`,
          mimeType: "text/csv",
          sizeBytes: 32,
          columns: [
            { key: "source_id", label: "Source ID", type: "String" },
            { key: "target_id", label: "Target ID", type: "String" }
          ],
          rows: [["PS-1", "PT-1"]],
          rowCount: 1,
          datasetName: `pipeline_relationships_${suffix}`
        },
        governance: { dataClass: "governed", requiredForDeploy: true }
      }]
    };
    const pipelineScope = `projectId=${encodeURIComponent(projectId)}`
      + `&resourceId=${encodeURIComponent(pipelineResourceId)}&resourceType=data-pipeline`;
    await expectOkJson(request.put(`/api/pipeline/workspace?${pipelineScope}`, {
      data: { workspace },
      headers
    }));
    const deployed = await expectOkJson<{
      deployment: { status: string; artifacts?: Array<{ targetId: string; rowCount: number }> };
    }>(request.post(`/api/pipeline/deploy?${pipelineScope}`, {
      data: {
        workspace,
        scope: {
          mode: "selectedOutputs",
          outputCount: 1,
          outputIds: [outputId],
          syncCount: 0,
          syncIds: []
        }
      },
      headers
    }));
    expect(deployed.deployment.status).toBe("succeeded");
    expect(deployed.deployment.artifacts).toContainEqual(expect.objectContaining({
      targetId: outputId,
      rowCount: 1
    }));

    const projectScope = { projectId, projectBinding: { projectId } };
    const created = await expectOkJson<{ draft: GovernedDraft }>(
      request.post("/api/foundry-config/drafts", {
        data: {
          kind: "ontology",
          title: `Playwright Pipeline Join Governance ${suffix}`,
          projectId,
          notes: ["Publish endpoint objects and a real successfully deployed Pipeline output Join Table."],
          payload: {
            projectId,
            projectBinding: { projectId },
            objectTypes: [
              {
                id: sourceId,
                apiName: sourceId,
                label: `Playwright pipeline source ${suffix}`,
                primaryKey: "source_id",
                displayField: "source_name",
                properties: [
                  { id: "source_id", label: "Source ID", type: "string", required: true, sourceField: "Source Id" },
                  { id: "source_name", label: "Source Name", type: "string", required: true, sourceField: "Source Name" }
                ],
                dataSources: [objectDataSourceId],
                ...projectScope
              },
              {
                id: targetId,
                apiName: targetId,
                label: `Playwright pipeline target ${suffix}`,
                primaryKey: "target_id",
                displayField: "target_name",
                properties: [
                  { id: "target_id", label: "Target ID", type: "string", required: true, sourceField: "Target Id" },
                  { id: "target_name", label: "Target Name", type: "string", required: true, sourceField: "Target Name" }
                ],
                dataSources: [objectDataSourceId],
                ...projectScope
              }
            ],
            links: [{
              id: linkId,
              apiName: `playwrightPipelineGovernance${suffix}`,
              label: linkLabel,
              from: sourceId,
              to: targetId,
              joinMethod: "dataset",
              cardinality: "many_to_many",
              dataSources: [pipelineDataSourceId],
              datasetJoin: {
                dataSourceId: pipelineDataSourceId,
                fromColumn: "source_id",
                toColumn: "target_id",
                fromProperty: "source_id",
                toProperty: "target_id"
              },
              fromSide: {
                objectTypeId: sourceId,
                displayName: "Playwright pipeline source",
                pluralDisplayName: "Playwright pipeline sources",
                apiName: "pipelineSources",
                visibility: "normal"
              },
              toSide: {
                objectTypeId: targetId,
                displayName: "Playwright pipeline target",
                pluralDisplayName: "Playwright pipeline targets",
                apiName: "pipelineTargets",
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
    await publishGovernedOntologyDraft(request, projectId, created.draft, headers);
    publishedResourcesActive = true;
    await waitForObjectIndexReady(request, projectId, objectTypeIds);
    const sourceObjects = await expectOkJson<ObjectQueryResponse>(
      request.get(
        `/api/objects?projectId=${encodeURIComponent(projectId)}`
        + `&objectTypeId=${encodeURIComponent(sourceId)}&limit=10`
      )
    );
    expect(sourceObjects.records).toContainEqual(expect.objectContaining({
      objectId: "PS-1",
      links: { [linkId]: ["PT-1"] }
    }));

    await page.goto(`/foundry/?section=ontology&projectId=${encodeURIComponent(projectId)}`, {
      waitUntil: "domcontentloaded"
    });
    await page.locator(".app-shell").waitFor({ state: "visible" });
    await page.getByRole("button", { name: "关系类型", exact: true }).first().click();
    await page.getByText(linkLabel, { exact: true }).first().click();
    await page.getByRole("button", { name: "治理", exact: true }).click();
    await expect(page.getByText("已验证", { exact: true })).toBeVisible();

    const deleteDraft = await expectOkJson<{ draft: GovernedDraft }>(
      request.post("/api/foundry-config/drafts/object-types/delete", {
        data: {
          objectTypeIds,
          projectId,
          notes: ["Governed cleanup of Pipeline output Join Table acceptance resources."]
        },
        headers
      })
    );
    await publishGovernedOntologyDraft(request, projectId, deleteDraft.draft, headers);
    publishedResourcesActive = false;
    await waitForObjectIndexIdle(request, projectId);
  } finally {
    if (publishedResourcesActive) {
      await waitForObjectIndexReady(request, projectId, objectTypeIds);
      const recoveryDraft = await expectOkJson<{ draft: GovernedDraft }>(
        request.post("/api/foundry-config/drafts/object-types/delete", {
          data: {
            objectTypeIds,
            projectId,
            notes: ["Failure-safe governed cleanup of Pipeline output Join Table acceptance resources."]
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
