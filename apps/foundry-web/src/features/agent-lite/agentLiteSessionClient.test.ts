// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createAgentLiteSession,
  loadAgentLitePublishedApp
} from "./agentLiteSessionClient";
import type { AgentLiteRouteParams } from "./agentLiteRoute";

afterEach(() => {
  window.sessionStorage.clear();
  vi.unstubAllGlobals();
});

describe("Agent Lite session client", () => {
  it("uses the dedicated public API and stable per-tab visitor capability", async () => {
    const fetchMock = vi.fn(async (path: RequestInfo | URL, _init?: RequestInit) => {
      const value = String(path);
      if (value.includes("/app?")) {
        return jsonResponse({
          ok: true,
          kind: "agent_lite_app",
          generatedAt: "now",
          app: {
            agentId: "agent-one",
            title: "Agent One",
            description: "",
            publishedAt: "now"
          }
        });
      }
      return jsonResponse({
        ok: true,
        kind: "agent_lite_session",
        generatedAt: "now",
        agentId: "agent-one",
        session: { sessionId: "session-one", status: "active" }
      }, 201);
    });
    vi.stubGlobal("fetch", fetchMock);
    const route = publicRoute();

    await loadAgentLitePublishedApp(route);
    await createAgentLiteSession(route, 3600);
    await createAgentLiteSession(route, 3600);

    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      "/api/v1/public/agent-lite/agent-one/app?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent&organizationId=org-one&spaceId=space-one"
    );
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe(
      "/api/v1/public/agent-lite/agent-one/sessions?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent&organizationId=org-one&spaceId=space-one"
    );
    const appHeaders = fetchMock.mock.calls[0]?.[1]?.headers as Headers;
    const firstSessionHeaders = fetchMock.mock.calls[1]?.[1]?.headers as Headers;
    const secondSessionHeaders = fetchMock.mock.calls[2]?.[1]?.headers as Headers;
    expect(appHeaders.get("X-Agent-Lite-Access-Token")).toBe("falt_v1_public-link");
    expect(appHeaders.get("X-Agent-Lite-Visitor-Token")).toBeNull();
    expect(firstSessionHeaders.get("X-Agent-Lite-Access-Token")).toBe("falt_v1_public-link");
    expect(firstSessionHeaders.get("X-Agent-Lite-Visitor-Token")).toMatch(/^[A-Za-z0-9_-]{32,256}$/);
    expect(secondSessionHeaders.get("X-Agent-Lite-Visitor-Token")).toBe(
      firstSessionHeaders.get("X-Agent-Lite-Visitor-Token")
    );
  });
});

function publicRoute(): AgentLiteRouteParams {
  return {
    agentId: "agent-one",
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "runtime-agent",
    organizationId: "org-one",
    spaceId: "space-one",
    accessToken: "falt_v1_public-link"
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    headers: { "Content-Type": "application/json" },
    status
  });
}
