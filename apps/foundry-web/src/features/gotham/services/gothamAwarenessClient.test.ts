import type {
  PlatformApplicationSummary,
  PlatformOperationalApplicationAwarenessRunResponse
} from "#shared/applications";
import { PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME } from "#shared/agents";
import { describe, expect, it } from "vitest";
import {
  gothamAwarenessMatchesApplication,
  gothamAwarenessRunPath
} from "./gothamAwarenessClient";

describe("Gotham awareness client", () => {
  it("uses the selected published Agent application's governed project binding", () => {
    expect(gothamAwarenessRunPath(application())).toBe(
      "/api/operational-apps/agent%3Agotham/awareness-runs?projectId=project-one&resourceId=runtime-agent%3Agotham&resourceType=runtime-agent"
    );
  });

  it("rejects a non-Agent application", () => {
    expect(gothamAwarenessRunPath({
      ...application(),
      producer: "workshop",
      resourceType: "runtime-workshop",
      projectBinding: {
        projectId: "project-one",
        resourceId: "runtime-workshop:one",
        resourceType: "runtime-workshop"
      }
    })).toBeNull();
  });

  it("rejects a late or mis-scoped assessment response", () => {
    const response = awarenessResponse();
    expect(gothamAwarenessMatchesApplication(response, application(), {
      objectTypeId: "Vessel",
      objectId: "vessel-one"
    })).toBe(true);
    expect(gothamAwarenessMatchesApplication(
      {
        ...response,
        focus: { objectTypeId: response.focus!.objectTypeId, objectId: "vessel-two" }
      } as PlatformOperationalApplicationAwarenessRunResponse,
      application(),
      { objectTypeId: "Vessel", objectId: "vessel-one" }
    )).toBe(false);
    expect(gothamAwarenessMatchesApplication(
      { ...response, run: { ...response.run, resourceId: "runtime-agent:other" } },
      application(),
      { objectTypeId: "Vessel", objectId: "vessel-one" }
    )).toBe(false);
  });
});

function awarenessResponse(): PlatformOperationalApplicationAwarenessRunResponse {
  return {
    ok: true,
    kind: "platform_operational_application_awareness_run",
    generatedAt: "2026-07-30T00:00:01.000Z",
    applicationId: "agent:gotham",
    applicationVersion: 1,
    agentId: "gotham",
    focus: { objectTypeId: "Vessel", objectId: "vessel-one" },
    situation: {
      ok: true,
      kind: "platform_operational_application_situation",
      generatedAt: "2026-07-30T00:00:01.000Z",
      applicationId: "agent:gotham",
      applicationVersion: 1,
      scope: {
        projectId: "project-one",
        resourceId: "runtime-agent:gotham",
        resourceType: "runtime-agent"
      },
      projection: {
        mode: "current",
        source: "saved_object_set_current",
        coverage: "available",
        ontology: "current",
        diagnostics: []
      },
      ontology: {
        mode: "current",
        coverage: "available",
        source: "current_registry",
        definitions: [],
        links: [],
        queryPatterns: [],
        diagnostics: []
      },
      state: "ready",
      summary: { sources: 0, available: 0, unavailable: 0, total: 0, returned: 0 },
      performance: {
        totalMs: 1,
        applicationLookupMs: 1,
        ontologyProjectionMs: 0,
        sourceLoadMs: 0,
        sourceReferences: 0,
        uniqueSourceReads: 0,
        sourceCacheHits: 0,
        maxConcurrentSourceReads: 0,
        limitPerSource: 25
      },
      sources: [],
      diagnostics: []
    },
    applicableActionTypeIds: [],
    run: {
      ok: true,
      kind: "agent_run",
      generatedAt: "2026-07-30T00:00:01.000Z",
      runId: "run-one",
      agentId: "gotham",
      projectId: "project-one",
      resourceId: "runtime-agent:gotham",
      resourceType: "runtime-agent",
      projectBinding: {
        projectId: "project-one",
        resourceId: "runtime-agent:gotham",
        resourceType: "runtime-agent"
      },
      status: "completed",
      input: "Assess",
      answer: "Stable",
      toolCalls: [],
      trace: [],
      validation: {
        ok: true,
        generatedAt: "2026-07-30T00:00:01.000Z",
        summary: { variables: 0, objectSetVariables: 0, savedObjectSets: 0, errors: 0, warnings: 0 },
        issues: []
      },
      llm: { used: true, dryRun: false, model: "test" },
      audit: { actor: "operator", persisted: true, variables: 0, objectSets: 0, toolCalls: 0, resultRefs: [] }
    }
  };
}

function application(): PlatformApplicationSummary {
  return {
    applicationId: "agent:gotham",
    producer: "agent",
    producerAppId: "gotham",
    selectionType: "platformApplication",
    title: "Gotham",
    description: "Platform situation awareness",
    projectId: "project-one",
    resourceId: "runtime-agent:gotham",
    resourceType: "runtime-agent",
    projectBinding: {
      projectId: "project-one",
      resourceId: "runtime-agent:gotham",
      resourceType: "runtime-agent"
    },
    status: "published",
    publishedAt: "2026-07-30T00:00:00.000Z",
    publishedBy: "publisher",
    version: 1,
    references: {
      ontologyObjectTypes: ["Vessel"],
      savedObjectSets: [],
      actionTypes: [],
      tools: [PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME]
    },
    assetReferences: [],
    counts: {
      objectTypes: 1,
      savedObjectSets: 0,
      actionTypes: 0,
      tools: 1,
      variables: 0,
      widgets: 0
    },
    source: {
      kind: "agent_published_app",
      route: "/api/agents/apps/gotham",
      capabilityId: "core.agents"
    }
  };
}
