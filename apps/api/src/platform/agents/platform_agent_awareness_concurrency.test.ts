import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformAgentDraftRecord, PlatformAgentRunRequest } from "#shared/agents";
import type { PlatformApplicationsResponse } from "#shared/applications";
import type { CodeRepository } from "#shared/code";
import type {
  PlatformApplicationRegistryService,
  PlatformFoundryCodeService
} from "../../core/runtime/platform_runtime_services.js";
import type {
  PlatformProjectRecord,
  PlatformProjectService
} from "../projects/platform_project_contract.js";

import { createPlatformAgentAwarenessProvider } from "./platform_agent_awareness_provider.js";

const GENERATED_AT = "2026-08-13T00:00:00.000Z";

function project(projectId: string): PlatformProjectRecord {
  return {
    projectId,
    name: `Project ${projectId}`,
    description: "Concurrency fixture",
    portfolio: "Performance",
    role: "viewer",
    status: "active",
    icon: "projects",
    createdAt: GENERATED_AT,
    createdBy: "performance-test",
    updatedAt: GENERATED_AT,
    updatedBy: "performance-test",
    tags: [],
    members: []
  };
}

function collectRequest(overrides: { maxProjects?: number; maxCodeItems?: number } = {}) {
  return {
    draft: {
      agentId: "awareness-concurrency-agent",
      name: "Awareness Concurrency Agent",
      resourceType: "runtime-agent"
    } as PlatformAgentDraftRecord,
    request: {
      actor: "performance-test",
      credentialActor: {
        userId: "performance-test",
        organizationId: "org-performance",
        spaceId: "space-performance"
      }
    } as PlatformAgentRunRequest,
    input: "inspect available platform resources",
    ...overrides
  };
}

function emptyApplications(): PlatformApplicationsResponse {
  return {
    ok: true,
    kind: "platform_applications",
    generatedAt: GENERATED_AT,
    total: 0,
    apps: [],
    summary: {
      apps: 0,
      workshop: 0,
      agents: 0,
      workbench: 0,
      objectTypes: 0,
      savedObjectSets: 0,
      actionTypes: 0,
      tools: 0
    },
    provenance: {
      source: "platform.application-registry",
      producers: [],
      diagnostics: []
    }
  };
}

function repository(index: number): CodeRepository {
  return {
    repoId: `repo-${index}`,
    name: `Repository ${index}`,
    branch: "main",
    root: `/repositories/repo-${index}`,
    managed: true,
    languages: ["TypeScript"],
    updatedAt: new Date(Date.parse(GENERATED_AT) + index).toISOString(),
    capabilities: []
  };
}

describe("Agent awareness concurrency", () => {
  it("bounds project-scoped catalog reads and preserves isolated failures", async () => {
    const visibleProjects = Array.from({ length: 8 }, (_, index) => project(`project-${index}`));
    let active = 0;
    let maximumActive = 0;
    let calls = 0;
    const applications = {
      list: async (options) => {
        active += 1;
        calls += 1;
        maximumActive = Math.max(maximumActive, active);
        try {
          await new Promise((resolve) => setTimeout(resolve, 4));
          if (options?.projectId === "project-3") throw new Error("isolated application read failure");
          return emptyApplications();
        } finally {
          active -= 1;
        }
      }
    } satisfies Pick<PlatformApplicationRegistryService, "list">;
    const projects = {
      listProjects: async () => ({
        items: visibleProjects,
        page: { limit: 100, nextCursor: null },
      }),
      listResourceTypes: async () => ({ resourceTypes: [] })
    } as unknown as PlatformProjectService;

    const context = await createPlatformAgentAwarenessProvider({
      projects,
      applications,
      now: () => new Date(GENERATED_AT)
    }).collect(collectRequest({ maxProjects: 8 }));

    assert.equal(calls, 8);
    assert.equal(maximumActive, 4);
    assert.deepEqual(context?.applications?.projectIds, visibleProjects.map((record) => record.projectId));
    assert.match(context?.notes?.join("\n") ?? "", /isolated application read failure/);
  });

  it("bounds the five-read Code detail fanout to three repositories at a time", async () => {
    const repositories = Array.from({ length: 9 }, (_, index) => repository(index));
    let active = 0;
    let maximumActive = 0;
    let detailCalls = 0;
    const detailRead = async (repoId: string): Promise<never> => {
      active += 1;
      detailCalls += 1;
      maximumActive = Math.max(maximumActive, active);
      try {
        await new Promise((resolve) => setTimeout(resolve, 4));
        throw new Error(`detail unavailable for ${repoId}`);
      } finally {
        active -= 1;
      }
    };
    const code = {
      listRepositories: async () => repositories,
      listBranches: async (repoId) => detailRead(repoId),
      listChecks: async (repoId) => detailRead(repoId),
      listBuilds: async ({ repoId }) => detailRead(repoId ?? "unknown"),
      getChanges: async (repoId) => detailRead(repoId),
      getLineage: async (repoId) => detailRead(repoId)
    } satisfies Pick<
      PlatformFoundryCodeService,
      "listRepositories" | "listBranches" | "listChecks" | "listBuilds" | "getChanges" | "getLineage"
    >;

    const context = await createPlatformAgentAwarenessProvider({
      code,
      now: () => new Date(GENERATED_AT)
    }).collect(collectRequest({ maxCodeItems: 9 }));

    assert.equal(detailCalls, 45);
    assert.equal(maximumActive, 15);
    assert.equal(context?.code?.repositories.length, 9);
  });
});
