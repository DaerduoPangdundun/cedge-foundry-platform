import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  PlatformApplicationSummary,
  PlatformOperationalApplicationSituationResponse,
  PlatformOperationalApplicationSituationScope,
  PlatformOperationalApplicationSituationScopePreviewResponse
} from "#shared/applications";
import { platformApiPath } from "../../shared/api";
import {
  buildOperationalSituationScopeCandidate,
  loadOperationalSituationScopePreview,
  operationalSituationScopePreviewPath,
  runOperationalSituationScopeAwareness
} from "./operationalSituationScopeClient";

afterEach(() => vi.unstubAllGlobals());

describe("operational SituationScope client", () => {
  it("posts only scope locks and accepts exact tool-free audited awareness", async () => {
    const fixture = scopeFixture();
    fixture.application.producer = "agent";
    fixture.application.producerAppId = `agent-${randomUUID()}`;
    fixture.application.resourceType = "runtime-agent";
    fixture.application.projectBinding!.resourceType = "runtime-agent";
    const candidate = buildOperationalSituationScopeCandidate(fixture.selections, fixture.situation);
    if (candidate.status !== "ready") throw new Error("fixture must resolve");
    const preview = previewResponse(fixture.application, candidate.scope, fixture.situation.ontology.version!);
    const response = awarenessResponse(fixture.application, preview);
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(response), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(runOperationalSituationScopeAwareness(
      fixture.application,
      preview,
      "  assess together  "
    )).resolves.toEqual(response);
    const calls = fetchMock.mock.calls as unknown as Array<[RequestInfo | URL, RequestInit]>;
    const body = JSON.parse(String(calls[0]![1]?.body));
    expect(body).toEqual({
      situationScope: {
        scope: preview.scope,
        expectedApplicationVersion: preview.applicationVersion,
        expectedOntologyVersion: preview.ontologyVersion,
        expectedScopeHash: preview.resolvedScope.scopeHash,
        expectedEvidenceDigest: preview.resolvedScope.executionEvidenceDigest
      },
      input: "assess together"
    });
    expect(JSON.stringify(body)).not.toMatch(/conversation|objects|edges|actions/);
  });

  it("rejects stale scope, invalid audit, and any tool call", async () => {
    const fixture = scopeFixture();
    Object.assign(fixture.application, {
      producer: "agent",
      producerAppId: `agent-${randomUUID()}`,
      resourceType: "runtime-agent",
      projectBinding: { ...fixture.application.projectBinding!, resourceType: "runtime-agent" }
    });
    const candidate = buildOperationalSituationScopeCandidate(fixture.selections, fixture.situation);
    if (candidate.status !== "ready") throw new Error("fixture must resolve");
    const preview = previewResponse(fixture.application, candidate.scope, fixture.situation.ontology.version!);
    for (const invalid of [
      { ...awarenessResponse(fixture.application, preview), applicationVersion: fixture.application.version + 1 },
      {
        ...awarenessResponse(fixture.application, preview),
        run: {
          ...awarenessResponse(fixture.application, preview).run,
          audit: {
            ...awarenessResponse(fixture.application, preview).run.audit,
            situationScope: {
              ...awarenessResponse(fixture.application, preview).run.audit.situationScope!,
              evidenceDigest: "invalid"
            }
          }
        }
      },
      {
        ...awarenessResponse(fixture.application, preview),
        run: {
          ...awarenessResponse(fixture.application, preview).run,
          toolCalls: [{ name: "unexpected" }]
        }
      }
    ]) {
      vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(invalid), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      })));
      await expect(runOperationalSituationScopeAwareness(fixture.application, preview)).rejects.toThrow(/validation/);
    }
  });

  it("preserves every matching published source provenance for each real selection", () => {
    const fixture = scopeFixture();
    const candidate = buildOperationalSituationScopeCandidate(fixture.selections, fixture.situation);
    expect(candidate.status).toBe("ready");
    if (candidate.status !== "ready") return;
    expect(candidate.scope.anchors).toHaveLength(4);
    expect(new Set(candidate.scope.anchors.map((anchor) => anchor.provenance.objectSetId))).toEqual(
      new Set(fixture.objectSetIds)
    );
    expect(candidate.scope.anchors.every((anchor) => (
      fixture.selections.some((selection) => (
        selection.objectTypeId === anchor.objectTypeId && selection.objectId === anchor.objectId
      ))
    ))).toBe(true);
  });

  it("fails closed for zero candidates and over-limit candidates without truncation", () => {
    const fixture = scopeFixture();
    const unavailable = {
      ...fixture.situation,
      sources: fixture.situation.sources.map((source) => ({ ...source, membershipVersion: undefined }))
    };
    expect(buildOperationalSituationScopeCandidate(fixture.selections, unavailable).status).toBe("sources_unavailable");

    const selections = Array.from({ length: 26 }, () => ({
      objectTypeId: fixture.objectTypeId,
      objectId: `object-${randomUUID()}`
    }));
    expect(buildOperationalSituationScopeCandidate(selections, fixture.situation).status).toBe("anchor_limit_exceeded");
  });

  it("fails closed when any unique selected object lacks a matching source and deduplicates selections", () => {
    const fixture = scopeFixture();
    const uncovered = { objectTypeId: `type-${randomUUID()}`, objectId: `object-${randomUUID()}` };
    expect(buildOperationalSituationScopeCandidate(
      [fixture.selections[0]!, fixture.selections[0]!, uncovered],
      fixture.situation
    ).status).toBe("selection_source_unavailable");
    expect(buildOperationalSituationScopeCandidate(
      [fixture.selections[0]!, fixture.selections[0]!],
      fixture.situation
    ).status).toBe("insufficient_selections");
  });

  it("posts only the strict scope envelope with the published project resource binding", async () => {
    const fixture = scopeFixture();
    const candidate = buildOperationalSituationScopeCandidate(fixture.selections, fixture.situation);
    expect(candidate.status).toBe("ready");
    if (candidate.status !== "ready") return;
    const response = previewResponse(
      fixture.application,
      candidate.scope,
      fixture.situation.ontology.version!
    );
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify(response), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    }));
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();
    await expect(loadOperationalSituationScopePreview(
      fixture.application,
      candidate.scope,
      fixture.situation.ontology.version!,
      controller.signal
    )).resolves.toEqual(response);

    expect(operationalSituationScopePreviewPath(fixture.application)).toBe(
      `/api/operational-apps/${encodeURIComponent(fixture.application.applicationId)}/situation-scope-preview?projectId=${encodeURIComponent(fixture.projectId)}&resourceId=${encodeURIComponent(fixture.resourceId)}&resourceType=${encodeURIComponent(fixture.resourceType)}`
    );
    const [path, init] = fetchMock.mock.calls[0]!;
    if (!path) throw new Error("request path must be captured");
    const expectedPath = operationalSituationScopePreviewPath(fixture.application);
    if (!expectedPath) throw new Error("preview path must be available");
    expect(init).toBeDefined();
    if (!init) throw new Error("request init must be captured");
    expect(path).toBe(platformApiPath(expectedPath));
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ scope: candidate.scope });
    expect(init.signal).toBe(controller.signal);
  });

  it("rejects stale application versions and any unexpected actions", async () => {
    const fixture = scopeFixture();
    const candidate = buildOperationalSituationScopeCandidate(fixture.selections, fixture.situation);
    if (candidate.status !== "ready") throw new Error("test fixture must resolve");
    const stale = {
      ...previewResponse(fixture.application, candidate.scope, fixture.situation.ontology.version!),
      applicationVersion: fixture.application.version + 1
    };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(stale), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    })));
    await expect(loadOperationalSituationScopePreview(
      fixture.application,
      candidate.scope,
      fixture.situation.ontology.version!
    )).rejects.toThrow(
      /does not match/
    );

    const ontologyDrift = {
      ...previewResponse(fixture.application, candidate.scope, fixture.situation.ontology.version!),
      ontologyVersion: `ontology-${randomUUID()}`
    };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(ontologyDrift), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    })));
    await expect(loadOperationalSituationScopePreview(
      fixture.application,
      candidate.scope,
      fixture.situation.ontology.version!
    )).rejects.toThrow(/does not match/);
  });
});

function scopeFixture() {
  const projectId = `project-${randomUUID()}`;
  const resourceId = `resource-${randomUUID()}`;
  const resourceType = `resource-type-${randomUUID()}`;
  const application = {
    applicationId: `app-${randomUUID()}`,
    version: 7,
    status: "published",
    projectId,
    resourceId,
    resourceType,
    projectBinding: { projectId, resourceId, resourceType }
  } as PlatformApplicationSummary;
  const objectTypeId = `type-${randomUUID()}`;
  const objectSetIds = [`set-${randomUUID()}`, `set-${randomUUID()}`];
  const sources = objectSetIds.map((objectSetId) => ({
    objectSetId,
    label: objectSetId,
    operationalRole: "context" as const,
    objectTypeId,
    required: true,
    status: "available" as const,
    total: 2,
    returned: 0,
    membershipVersion: `membership-${randomUUID()}`,
    items: []
  }));
  const situation = {
    applicationId: application.applicationId,
    applicationVersion: application.version,
    state: "ready",
    projection: { mode: "current" },
    ontology: { source: "current_registry", version: `ontology-${randomUUID()}` },
    sources
  } as unknown as PlatformOperationalApplicationSituationResponse;
  return {
    application,
    objectSetIds,
    objectTypeId,
    projectId,
    resourceId,
    resourceType,
    selections: [{ objectTypeId, objectId: `object-${randomUUID()}` }, { objectTypeId, objectId: `object-${randomUUID()}` }],
    situation
  };
}

function awarenessResponse(
  application: PlatformApplicationSummary,
  preview: PlatformOperationalApplicationSituationScopePreviewResponse
) {
  const binding = application.projectBinding!;
  return {
    ok: true,
    kind: "platform_operational_application_awareness_run",
    generatedAt: new Date().toISOString(),
    applicationId: application.applicationId,
    applicationVersion: application.version,
    agentId: application.producerAppId,
    situationScope: preview,
    applicableActionTypeIds: [],
    run: {
      ok: true,
      kind: "agent_run",
      generatedAt: new Date().toISOString(),
      runId: `run-${randomUUID()}`,
      agentId: application.producerAppId,
      projectId: binding.projectId,
      resourceId: binding.resourceId,
      resourceType: binding.resourceType,
      projectBinding: binding,
      status: "completed",
      input: "",
      answer: "assessment",
      toolCalls: [],
      trace: [],
      validation: { ok: true },
      llm: { used: true, dryRun: false, model: "model" },
      audit: {
        actor: "actor",
        persisted: true,
        variables: 0,
        objectSets: 0,
        toolCalls: 0,
        resultRefs: [],
        situationScope: {
          scopeHash: preview.resolvedScope.scopeHash,
          applicationId: application.applicationId,
          applicationVersion: application.version,
          ontologyVersion: preview.ontologyVersion,
          membershipCount: 0,
          memberships: [],
          evidenceDigest: preview.resolvedScope.executionEvidenceDigest,
          projection: {
            truncated: false,
            propertiesOmitted: 0,
            propertyValuesTruncated: 0
          },
          tools: { mode: "all_disabled", configured: 2, disabled: 2 },
          knowledgeSources: { mode: "ignored" },
          retrievalContexts: { mode: "replaced_empty" },
          variables: { mode: "ignored" }
        }
      }
    }
  } as unknown as import("#shared/applications").PlatformOperationalApplicationAwarenessRunResponse;
}

function previewResponse(
  application: PlatformApplicationSummary,
  scope: PlatformOperationalApplicationSituationScope,
  ontologyVersion: string
): PlatformOperationalApplicationSituationScopePreviewResponse {
  return {
    ok: true,
    kind: "platform_operational_application_situation_scope_preview",
    generatedAt: new Date().toISOString(),
    applicationId: application.applicationId,
    applicationVersion: application.version,
    ontologyVersion,
    scope,
    resolvedScope: {
      acceptedAnchors: [], rejectedAnchors: [], objects: [], edges: [], membershipVersions: [],
      coverage: {
        state: "ready", requestedAnchors: scope.anchors.length, acceptedAnchors: 0,
        rejectedAnchors: 0, objects: 0, edges: 0, ignoredRelationships: 0,
        unsupportedIncomingLinkTypes: 0, truncated: false,
        objectBudget: { limit: scope.expansion.maxObjects, distinctObjects: 0, exhausted: false },
        traversal: {
          complete: true, calls: 0, perCallLimit: 100, saturatedCalls: 0,
          missingRecords: 0, membershipUnproven: 0
        }
      },
      diagnostics: [],
      scopeHash: "0".repeat(64),
      executionEvidenceDigest: "d".repeat(64)
    },
    applicableActionTypeIds: []
  };
}
