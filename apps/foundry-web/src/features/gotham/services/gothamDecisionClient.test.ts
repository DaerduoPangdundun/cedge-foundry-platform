import type {
  PlatformApplicationSummary,
  PlatformOperationalApplicationDecisionsResponse
} from "#shared/applications";
import { describe, expect, it } from "vitest";
import {
  gothamDecisionsMatchApplication,
  gothamDecisionsPath,
  gothamOutcomeEvidenceSourcesPath,
  gothamProposalApprovalReadinessPath,
  gothamProposalWithdrawalReadinessPath,
  gothamProposalDecisionPath,
  gothamProposalDecisionReviewPath,
  gothamProposalLifecycleReadinessPath,
  gothamProposalOutcomePath,
  gothamProposalShadowPath
} from "./gothamDecisionClient";

function application(): PlatformApplicationSummary {
  return {
    applicationId: "workshop:operations-app",
    producer: "workshop",
    producerAppId: "operations-app",
    selectionType: "platformApplication",
    title: "Operations",
    description: "Operational workspace",
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "runtime-workshop",
    projectBinding: { projectId: "project-one", resourceId: "resource-one", resourceType: "runtime-workshop" },
    status: "published",
    publishedAt: "2026-07-20T00:00:00.000Z",
    publishedBy: "publisher",
    version: 2,
    references: { ontologyObjectTypes: [], savedObjectSets: [], actionTypes: [], tools: [] },
    assetReferences: [],
    counts: { objectTypes: 0, savedObjectSets: 0, actionTypes: 0, tools: 0, variables: 0, widgets: 0 },
    source: { kind: "workshop_published_app", route: "/api/workshop/apps/operations-app", capabilityId: "core.workshop" }
  };
}

function decisions(app: PlatformApplicationSummary): PlatformOperationalApplicationDecisionsResponse {
  return {
    ok: true,
    kind: "platform_operational_application_decisions",
    generatedAt: "2026-07-20T00:00:00.000Z",
    applicationId: app.applicationId,
    applicationVersion: app.version,
    scope: { projectId: app.projectId, resourceId: app.resourceId, resourceType: app.resourceType },
    projection: {
      mode: "current",
      coverage: "available",
      actions: "current",
      proposals: "current",
      diagnostics: []
    },
    state: "ready",
    summary: {
      actions: 0,
      availableActions: 0,
      unavailableActions: 0,
      proposals: 0,
      draft: 0,
      approved: 0,
      rejected: 0,
      withdrawn: 0,
      executed: 0,
      failed: 0,
      evidenceSources: 0,
      decisionSources: 0
    },
    actions: [],
    proposals: [],
    approvalQueue: {
      mode: "current",
      principal: { verified: true },
      summary: { pending: 0, ready: 0, blocked: 0, requesterConflicts: 0 },
      tasks: [],
      diagnostics: []
    },
    diagnostics: []
  };
}

describe("Gotham decision client", () => {
  it("builds a bounded, project-resource-scoped decision path", () => {
    expect(gothamDecisionsPath(application(), 500)).toBe(
      "/api/operational-apps/workshop%3Aoperations-app/decisions?projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop&limit=100"
    );
    expect(gothamDecisionsPath(application(), 50, "2026-07-20T01:02:03Z")).toContain(
      "at=2026-07-20T01%3A02%3A03.000Z"
    );
    expect(gothamDecisionsPath(application(), 50, undefined, {
      objectTypeId: "Port Call",
      objectId: "call/one",
      objectSetId: "set:one"
    })).toContain(
      "focusObjectTypeId=Port+Call&focusObjectId=call%2Fone&focusObjectSetId=set%3Aone"
    );
    expect(() => gothamDecisionsPath(
      application(),
      50,
      "2026-07-20T01:02:03Z",
      { objectTypeId: "PortCall", objectId: "call-one" }
    )).toThrow(/cannot be combined/);
  });

  it("builds a project-resource-scoped shadow execution path", () => {
    expect(gothamProposalShadowPath(application(), "proposal/one")).toBe(
      "/api/proposals/proposal%2Fone/shadow-execute?projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop"
    );
  });

  it("builds a project-resource-scoped lifecycle readiness path", () => {
    expect(gothamProposalLifecycleReadinessPath(application(), "proposal/one")).toBe(
      "/api/proposals/proposal%2Fone/lifecycle-readiness?projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop"
    );
  });

  it("builds project-resource-scoped approval readiness and decision paths", () => {
    expect(gothamProposalApprovalReadinessPath(application(), "proposal/one")).toBe(
      "/api/proposals/proposal%2Fone/approval-readiness?projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop"
    );
    expect(gothamProposalWithdrawalReadinessPath(application(), "proposal/one")).toBe(
      "/api/proposals/proposal%2Fone/withdrawal-readiness?projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop"
    );
    expect(gothamProposalDecisionPath(application(), "proposal/one", "approve")).toBe(
      "/api/proposals/proposal%2Fone/approve?projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop"
    );
    expect(gothamProposalDecisionPath(application(), "proposal/one", "reject")).toBe(
      "/api/proposals/proposal%2Fone/reject?projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop"
    );
    expect(gothamProposalDecisionPath(application(), "proposal/one", "withdraw")).toBe(
      "/api/proposals/proposal%2Fone/withdraw?projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop"
    );
  });

  it("builds project-resource-scoped actual outcome and decision review paths", () => {
    expect(gothamOutcomeEvidenceSourcesPath(application(), "proposal/one", "ontology_object_version", "TENAGA BARU I")).toBe(
      "/api/proposals/proposal%2Fone/outcome-evidence-sources?projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop&kind=ontology_object_version&query=TENAGA+BARU+I&limit=20"
    );
    expect(gothamProposalOutcomePath(application(), "proposal/one")).toBe(
      "/api/proposals/proposal%2Fone/outcome-observations?projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop"
    );
    expect(gothamProposalDecisionReviewPath(application(), "proposal/one")).toBe(
      "/api/proposals/proposal%2Fone/decision-reviews?projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop"
    );
  });

  it("rejects decision responses from another application version or scope", () => {
    const app = application();
    expect(gothamDecisionsMatchApplication(decisions(app), app)).toBe(true);
    expect(gothamDecisionsMatchApplication({ ...decisions(app), applicationVersion: 3 }, app)).toBe(false);
    expect(gothamDecisionsMatchApplication({
      ...decisions(app),
      scope: { ...decisions(app).scope, projectId: "project-two" }
    }, app)).toBe(false);
    const historical = {
      ...decisions(app),
      projection: {
        mode: "historical" as const,
        coverage: "unavailable" as const,
        requestedAt: "2026-07-20T01:02:03.000Z",
        actions: "unavailable" as const,
        proposals: "unavailable" as const,
        diagnostics: ["withheld"]
      },
      history: {
        requestedAt: "2026-07-20T01:02:03.000Z",
        coverage: "available" as const,
        scannedEvents: 0,
        truncated: false,
        proposals: [],
        transitions: [],
        diagnostics: []
      }
    };
    expect(gothamDecisionsMatchApplication(historical, app)).toBe(false);
    expect(gothamDecisionsMatchApplication(historical, app, "2026-07-20T01:02:03Z")).toBe(true);
    expect(gothamDecisionsMatchApplication({ ...historical, applicationVersion: 1 }, app, "2026-07-20T01:02:03Z")).toBe(true);
    expect(gothamDecisionsMatchApplication({ ...historical, applicationVersion: null }, app, "2026-07-20T01:02:03Z")).toBe(true);
    expect(gothamDecisionsMatchApplication(historical, app, "2026-07-20T01:02:04Z")).toBe(false);
    expect(gothamDecisionsMatchApplication({
      ...historical,
      projection: { ...historical.projection, proposals: "historical" as const },
      history: { ...historical.history, requestedAt: "2026-07-20T01:02:04.000Z" }
    }, app, "2026-07-20T01:02:03Z")).toBe(false);

    const focus = { objectTypeId: "PortCall", objectId: "call-one" };
    const focused = { ...decisions(app), focus };
    expect(gothamDecisionsMatchApplication(focused, app, undefined, focus)).toBe(true);
    expect(gothamDecisionsMatchApplication(focused, app)).toBe(false);
    expect(gothamDecisionsMatchApplication(
      focused,
      app,
      undefined,
      { objectTypeId: "PortCall", objectId: "call-two" }
    )).toBe(false);
  });
});
