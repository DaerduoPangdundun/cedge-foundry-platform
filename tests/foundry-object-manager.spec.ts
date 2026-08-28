import { expect, test, type Page } from "@playwright/test";
import { openFoundrySection } from "./foundry-helpers";

test("Ontology object detail renders proposal approval and merge-check evidence", async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem("platform-foundry-locale", "en-US");
    window.localStorage.setItem("platform-foundry-product-rail", "expanded");
  });
  await mockAuthenticatedWorkspaceShell(page);
  await mockOntologyWorkspace(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openFoundrySection(page, "ontology", { projectId: "project-object-governance" });

  await expect(page.locator(".ontology-discover")).toBeVisible();
  await page.locator(".ontology-discover-card").first().click();
  await expect(page.locator(".object-detail-main")).toBeVisible();
  await page.getByRole("button", { name: "History", exact: true }).click();
  await expect(page.getByText("Governance pipeline", { exact: true })).toBeVisible();
  await expect(page.getByText("The reviewer must be different from the author.", { exact: true })).toBeVisible();
  await expect(page.getByText("Ready to merge", { exact: true })).toBeVisible();
  await expect(page.getByText("1/1 approvals", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Open change", exact: true }).click();

  const proposal = page.getByRole("dialog", { name: "Review changes" });
  await expect(proposal).toBeVisible();
  const proposalBounds = await proposal.boundingBox();
  expect(proposalBounds?.width).toBeGreaterThanOrEqual(1_380);
  expect(proposalBounds?.height).toBeGreaterThanOrEqual(840);
  await expect(proposal.getByRole("tab", { name: "Overview", exact: true })).toBeVisible();
  await expect(proposal.getByRole("region", { name: "Proposal summary" })).toBeVisible();
  await expect(proposal.getByText("ontology-v1", { exact: true }).first()).toBeVisible();
  const overviewBody = proposal.locator(".proposal-workspace-body");
  await expect(overviewBody).toBeVisible();
  const overviewBounds = await overviewBody.boundingBox();
  const lastWorkingStateBounds = await proposal.locator(".proposal-working-state").last().boundingBox();
  expect(lastWorkingStateBounds?.y).toBeGreaterThanOrEqual(overviewBounds?.y ?? 0);
  expect((lastWorkingStateBounds?.y ?? 0) + (lastWorkingStateBounds?.height ?? 0))
    .toBeLessThanOrEqual((overviewBounds?.y ?? 0) + (overviewBounds?.height ?? 0));

  await proposal.getByRole("tab", { name: "Preview status", exact: true }).click();
  await expect(proposal.getByText("Metadata validated", { exact: true })).toBeVisible();
  await expect(proposal.getByText("Indexed in branch", { exact: true })).toBeVisible();
  await expect(proposal.getByText("Branch catalog revision: catalog-v17", { exact: true })).toBeVisible();

  await proposal.getByRole("tab", { name: "Changelog", exact: true }).click();
  await expect(proposal.getByText("Review requested", { exact: true })).toBeVisible();
  await expect(proposal.getByText("ontology.working_state.review-requested", { exact: true })).toBeVisible();

  await proposal.getByRole("tab", { name: "Review changes", exact: true }).click();
  await expect(proposal.getByText("All changes", { exact: true })).toBeVisible();
  await expect(proposal.getByText("Review Playwright History Object", { exact: true })).toBeVisible();
});

async function mockAuthenticatedWorkspaceShell(page: Page): Promise<void> {
  await page.route("**/api/v1/**", async (route) => {
    await route.fulfill({
      status: 404,
      contentType: "application/json",
      body: JSON.stringify({ ok: false, error: "Endpoint is outside this isolated object-manager fixture." })
    });
  });
  await page.route("**/api/v1/auth/session", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        authenticated: true,
        user: {
          userId: "user-object-governance",
          username: "object-governance-reviewer",
          displayName: "Object Governance Reviewer",
          organizationId: "platform",
          defaultSpaceId: "platform-default",
          status: "active",
          roles: ["platform.admin"],
          groups: [],
          permissions: ["platform.admin", "ontology.view", "ontology.edit", "ontology.publish"],
          createdAt: "2026-08-24T00:00:00.000Z",
          updatedAt: "2026-08-24T00:00:00.000Z"
        },
        principal: {
          id: "user-object-governance",
          source: "verified_session",
          roles: ["platform.admin"],
          groups: [],
          permissions: ["platform.admin", "ontology.view", "ontology.edit", "ontology.publish"]
        },
        auth: {
          ok: true,
          kind: "platform_auth_status",
          generatedAt: "2026-08-24T00:00:00.000Z",
          enabled: true,
          requireLogin: true,
          bootstrapRequired: false,
          users: { total: 1, active: 1, disabled: 0 },
          sessions: { active: 1 },
          persistence: { backend: "postgres" },
          cookie: { name: "platform_identity", secure: false, sameSite: "Lax", httpOnly: true, maxAgeSeconds: 3600 }
        }
      })
    });
  });
  await page.route("**/api/v1/projects", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        kind: "platform_projects",
        generatedAt: "2026-08-24T02:00:00.000Z",
        total: 1,
        items: [{
          projectId: "project-object-governance",
          name: "Object Governance Acceptance",
          description: "Browser-only object manager fixture",
          portfolio: "Playwright",
          status: "active",
          icon: "folder-close",
          createdAt: "2026-08-24T00:00:00.000Z",
          createdBy: "user-object-governance",
          updatedAt: "2026-08-24T02:00:00.000Z",
          updatedBy: "user-object-governance",
          tags: ["ontology"],
          members: [{
            principalId: "user-object-governance",
            displayName: "Object Governance Reviewer",
            role: "owner",
            capabilities: ["ontology.view", "ontology.edit", "ontology.publish"],
            addedAt: "2026-08-24T00:00:00.000Z",
            addedBy: "user-object-governance"
          }],
          role: "owner",
          effectiveAccess: {
            role: "owner",
            canView: true,
            canWriteResources: true,
            canManageProject: true,
            canManageMembers: true,
            ontologyCapabilities: ["ontology.view", "ontology.edit", "ontology.publish"]
          }
        }]
      })
    });
  });
  await page.route("**/api/v1/runtime", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        kind: "platform_runtime",
        generatedAt: "2026-08-24T02:00:00.000Z",
        id: "playwright-object-manager",
        title: "Object manager acceptance",
        preset: { id: "playwright", title: "Playwright" },
        shell: { workspaceName: "Foundry", searchPlaceholder: "Search", assistName: "Assist" },
        capabilities: ["core.ontology", "core.foundry-config"],
        capabilityDescriptors: [
          { id: "core.ontology", title: "Ontology", category: "core", service: "ontology" },
          { id: "core.foundry-config", title: "Foundry configuration drafts", category: "core", service: "foundryConfig" }
        ],
        sections: [{ id: "ontology", title: "Ontology", section: "ontology" }],
        applications: [],
        homeActions: [],
        scenarioAssets: [],
        assetPacks: []
      })
    });
  });
}

async function mockOntologyWorkspace(page: Page): Promise<void> {
  await page.route("**/api/v1/ontology?**", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        kind: "ontology_registry",
        generatedAt: "2026-08-24T02:00:00.000Z",
        version: "playwright-object-governance",
        summary: {
          nodeTypes: 1,
          linkTypes: 0,
          dataSources: 0,
          queryPatterns: 0,
          implementedLinks: 0,
          sampleNodes: 0
        },
        objectTypes: [{
          id: "PlaywrightHistoryObject",
          label: "Playwright History Object",
          description: "Governed object proposal browser fixture",
          category: "playwright",
          primaryKey: "id",
          displayField: "name",
          dataSources: [],
          properties: [
            { id: "id", label: "ID", type: "string", required: true, sourceField: "id" },
            { id: "name", label: "Name", type: "string", required: false, sourceField: "name" }
          ],
          tools: []
        }],
        links: [],
        dataSources: [],
        queryPatterns: [],
        sourceMappings: [],
        configuration: {
          configured: true,
          root: "/playwright",
          mode: "configured_overlay",
          files: [],
          validation: { ok: true, errors: [], warnings: [] }
        },
        governance: {
          configurable: true,
          graphDatabase: false,
          versionedDefinitions: true,
          approvalRequiredForChanges: true,
          notes: []
        },
        gaps: [],
        nextActions: []
      })
    });
  });
  await page.route("**/api/v1/ontology/catalog?**", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        kind: "ontology_catalog",
        generatedAt: "2026-08-24T02:00:00.000Z",
        baseVersion: "playwright-object-governance",
        canonicalObjectTypes: [{
          id: "PlaywrightHistoryObject",
          label: "Playwright History Object",
          description: "Governed object proposal browser fixture",
          category: "playwright",
          primaryKey: "id",
          displayField: "name",
          dataSources: [],
          properties: [
            { id: "id", label: "ID", type: "string", required: true, sourceField: "id" },
            { id: "name", label: "Name", type: "string", required: false, sourceField: "name" }
          ],
          tools: []
        }],
        draftObjectTypes: [],
        sourceMappings: [],
        links: [],
        healthIssues: [],
        summary: {
          canonicalObjectTypes: 1,
          draftObjectTypes: 0,
          sourceMappings: 0,
          links: 0,
          healthIssues: 0,
          blockingHealthIssues: 0
        }
      })
    });
  });
  await page.route("**/api/v1/ontology/branches?**", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        kind: "ontology_branches",
        generatedAt: "2026-08-24T02:00:00.000Z",
        projectId: "project-object-governance",
        currentVersion: "ontology-v1",
        defaultBranchId: "main",
        branches: [{
          branchId: "main",
          projectId: "project-object-governance",
          name: "main",
          title: "main",
          baseVersion: "ontology-v1",
          status: "active",
          protected: true,
          isDefault: true,
          createdAt: "2026-08-24T00:00:00.000Z",
          createdBy: "user-object-governance",
          updatedAt: "2026-08-24T02:00:00.000Z",
          updatedBy: "user-object-governance"
        }]
      })
    });
  });
  await page.route("**/api/v1/ontology/versions?**", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        kind: "ontology_versions",
        generatedAt: "2026-08-24T02:00:00.000Z",
        activeVersion: {
          versionId: "ontology-v1",
          activatedAt: "2026-08-24T00:30:00.000Z",
          activatedBy: "user-object-governance"
        },
        versions: [{
          versionId: "ontology-v1",
          state: "active",
          registryBaseVersion: "playwright-object-governance",
          contentHash: "playwright-object-governance-hash",
          workingStateId: "published-playwright-object-governance",
          workingStateRevision: 1,
          publishedAt: "2026-08-24T00:30:00.000Z",
          publishedBy: "user-object-governance",
          affectedResources: [{ kind: "object_type", id: "PlaywrightHistoryObject" }],
          definitionCount: 1,
          sourceMappingIds: [],
          changeSet: {}
        }]
      })
    });
  });
  await page.route("**/api/v1/foundry-config/workspace**", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        generatedAt: "2026-08-24T02:00:00.000Z",
        drafts: [{
          draftId: "draft-playwright-object-governance",
          kind: "ontology_object_type",
          title: "Review Playwright History Object",
          status: "in_review",
          revision: 2,
          createdAt: "2026-08-24T01:00:00.000Z",
          updatedAt: "2026-08-24T02:00:00.000Z",
          createdBy: "author-1",
          projectId: "project-object-governance",
          payload: {
            id: "PlaywrightHistoryObject",
            name: "Playwright History Object",
            primaryKey: "id",
            displayField: "name",
            dataSources: [],
            properties: [
              { id: "id", label: "ID", type: "string", required: true },
              { id: "name", label: "Name", type: "string", required: false }
            ]
          },
          notes: [],
          validation: {
            ok: true,
            checkedAt: "2026-08-24T01:15:00.000Z",
            errors: [],
            warnings: []
          },
          review: {
            requestedBy: "author-1",
            requestedAt: "2026-08-24T01:20:00.000Z",
            reviewer: "reviewer-1"
          }
        }],
        summary: { total: 1, draft: 0, validated: 0, in_review: 1, published: 0, rejected: 0 },
        latestPublished: null
      })
    });
  });
  await page.route("**/api/v1/ontology/working-states**", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        kind: "ontology_working_states",
        generatedAt: "2026-08-24T02:00:00.000Z",
        currentVersion: "ontology-v1",
        summary: { total: 1, draft: 0, validated: 0, inReview: 1, conflicted: 0, published: 0, rejected: 0 },
        workingStates: [{
          workingStateId: "draft-playwright-object-governance",
          draftKind: "ontology_object_type",
          title: "Review Playwright History Object",
          baseVersion: "ontology-v1",
          branchId: "proposal-playwright-object-governance",
          currentVersion: "ontology-v1",
          workingVersion: "working-v2",
          revision: 2,
          phase: "in_review",
          stale: false,
          rebaseRequired: false,
          affectedResources: [{ kind: "object_type", id: "PlaywrightHistoryObject" }],
          changes: {},
          conflicts: [],
          breakingChanges: [],
          schemaMigrationIssues: [],
          protectionPolicies: [{
            policyId: "object-type:PlaywrightHistoryObject",
            resource: { kind: "object_type", id: "PlaywrightHistoryObject" },
            permissionModel: "project",
            protected: true,
            requiredApprovals: 1,
            requireDistinctApprover: true
          }],
          resourceReviews: [{
            resource: { kind: "object_type", id: "PlaywrightHistoryObject" },
            reviewer: "reviewer-1",
            decision: "approved",
            decidedAt: "2026-08-24T01:30:00.000Z"
          }],
          policyIssues: [],
          mergeChecks: {
            projectPermissioning: "passed",
            conflicts: "passed",
            validation: "passed",
            schemaMigrations: "passed",
            approvals: "passed",
            ready: true
          },
          canRequestReview: false,
          canPublish: true,
          proposal: {
            requestedBy: "author-1",
            requestedAt: "2026-08-24T01:20:00.000Z",
            reviewer: "reviewer-1"
          },
          createdAt: "2026-08-24T01:00:00.000Z",
          updatedAt: "2026-08-24T02:00:00.000Z",
          createdBy: "author-1"
        }]
      })
    });
  });
  await page.route("**/api/v1/ontology/working-states/draft-playwright-object-governance/history**", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        kind: "ontology_working_state_history",
        generatedAt: "2026-08-24T02:00:00.000Z",
        workingStateId: "draft-playwright-object-governance",
        events: [{
          eventId: "event-review-requested",
          eventType: "ontology.working_state.review-requested",
          workingStateId: "draft-playwright-object-governance",
          actor: "author-1",
          createdAt: "2026-08-24T01:20:00.000Z",
          payload: { revision: 2 }
        }]
      })
    });
  });
  await page.route("**/api/v1/ontology/working-states/draft-playwright-object-governance/preview-status**", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        kind: "ontology_working_state_preview_status",
        generatedAt: "2026-08-24T02:00:00.000Z",
        workingStateId: "draft-playwright-object-governance",
        branchId: "proposal-playwright-object-governance",
        status: "ready",
        source: "global_branching",
        objectTypes: [{ objectTypeId: "PlaywrightHistoryObject", indexed: true }],
        catalogRevision: "catalog-v17"
      })
    });
  });
}
