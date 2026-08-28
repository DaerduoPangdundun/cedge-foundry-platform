import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformAgentPublishedAppSummary, PlatformAgentRunResponse } from "#shared/agents";
import {
  isPlatformAgentLitePublicRequest,
  markPlatformAgentLitePublicRequest,
  platformAgentLiteAccessResponse,
  platformAgentLiteAccessToken,
  platformAgentLiteAppResponse,
  platformAgentLitePublisherCredentialActor,
  platformAgentLiteRunResponse,
  platformAgentLiteVisitorActor,
  verifyPlatformAgentLiteAccessToken
} from "./platform_agent_lite_public_access.js";

describe("Agent Lite public access capabilities", () => {
  const tenantScope = { organizationId: "org-one", spaceId: "space-one" };

  it("signs the published app scope and rotates when the app is republished", () => {
    const app = publishedApp();
    const token = platformAgentLiteAccessToken(app, tenantScope, "test-secret");

    assert.match(token, /^falt_v1_[A-Za-z0-9_-]+$/);
    assert.equal(verifyPlatformAgentLiteAccessToken(app, token, tenantScope, "test-secret"), true);
    assert.equal(verifyPlatformAgentLiteAccessToken(app, `${token}x`, tenantScope, "test-secret"), false);
    assert.equal(verifyPlatformAgentLiteAccessToken(
      app,
      token,
      { ...tenantScope, spaceId: "space-two" },
      "test-secret"
    ), false);
    assert.equal(verifyPlatformAgentLiteAccessToken({
      ...app,
      publishedAt: "2026-07-10T01:00:00.000Z"
    }, token, tenantScope, "test-secret"), false);
    assert.equal(verifyPlatformAgentLiteAccessToken({
      ...app,
      publishedBy: "another-publisher"
    }, token, tenantScope, "test-secret"), false);
  });

  it("keeps anonymous visitors isolated and marks only server-created requests", () => {
    const app = publishedApp();
    const token = platformAgentLiteAccessToken(app, tenantScope, "test-secret");
    const first = platformAgentLiteVisitorActor(app, token, "a".repeat(64));
    const second = platformAgentLiteVisitorActor(app, token, "b".repeat(64));

    assert.match(first ?? "", /^agent-lite-public:[a-f0-9]{32}$/);
    assert.notEqual(first, second);
    assert.equal(platformAgentLiteVisitorActor(app, token, "too-short"), null);

    const request = markPlatformAgentLitePublicRequest({ actor: first });
    assert.equal(isPlatformAgentLitePublicRequest(request), true);
    assert.deepEqual(Object.keys(request), ["actor"]);
    assert.equal(isPlatformAgentLitePublicRequest({ actor: first }), false);
  });

  it("returns a share URL to publishers and minimal metadata to anonymous visitors", () => {
    const app = publishedApp();
    const access = platformAgentLiteAccessResponse(app, tenantScope, "falt_v1_test-token");
    const publicApp = platformAgentLiteAppResponse(app);

    const shareUrl = new URL(access.liteUrl, "http://foundry.local");
    assert.equal(shareUrl.searchParams.has("accessToken"), false);
    assert.equal(shareUrl.searchParams.get("organizationId"), "org-one");
    assert.equal(shareUrl.searchParams.get("spaceId"), "space-one");
    assert.equal(shareUrl.hash, "#accessToken=falt_v1_test-token");
    assert.deepEqual(Object.keys(publicApp.app ?? {}).sort(), [
      "agentId",
      "description",
      "publishedAt",
      "title"
    ]);
    assert.equal("toolNames" in (publicApp.app ?? {}), false);
    assert.equal("links" in (publicApp.app ?? {}), false);
    assert.deepEqual(platformAgentLitePublisherCredentialActor(app, tenantScope), {
      userId: "publisher",
      organizationId: "org-one",
      spaceId: "space-one"
    });
  });

  it("does not expose model configuration failures through Lite run results", () => {
    const result = platformAgentLiteRunResponse({
      generatedAt: "2026-07-10T00:00:00.000Z",
      runId: "run-one",
      status: "failed",
      answer: "Missing private provider credential"
    } as unknown as PlatformAgentRunResponse);

    assert.equal(result.status, "failed");
    assert.equal(result.answer, "This Agent could not complete the request. Please try again later.");
  });
});

function publishedApp(): PlatformAgentPublishedAppSummary {
  return {
    appId: "agent:agent-one",
    agentId: "agent-one",
    name: "Agent One",
    title: "Agent One",
    description: "Public test agent",
    agentType: "standard",
    status: "published",
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "runtime-agent",
    projectBinding: {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent"
    },
    locationPath: "/Foundry Platform/Agents",
    model: "runtime-default",
    version: 3,
    updatedAt: "2026-07-10T00:00:00.000Z",
    updatedBy: "publisher",
    publishedAt: "2026-07-10T00:00:00.000Z",
    publishedBy: "publisher",
    objectTypeIds: [],
    savedObjectSetIds: [],
    toolNames: ["private.tool"],
    references: { ontologyObjectTypes: [], savedObjectSets: [], tools: ["private.tool"] },
    assetReferences: [],
    counts: { variables: 0, objectSetVariables: 0, savedObjectSets: 0, tools: 1 },
    links: { draft: "/draft", lite: "/lite", publish: "/publish", testRun: "/test-run" }
  };
}
