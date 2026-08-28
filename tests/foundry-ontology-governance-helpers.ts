import { expect, type APIRequestContext, type APIResponse } from "@playwright/test";

export type GovernedDraft = {
  draftId: string;
  status: string;
  revision?: number;
  publishedVersion?: string;
  validation?: {
    ok: boolean;
    errors: string[];
  };
};

type GovernedDraftResponse = {
  draft: GovernedDraft;
};

export type OntologyWorkingStateResource = {
  kind: string;
  id: string;
  label?: string;
};

type OntologyWorkingState = {
  revision: number;
  phase: string;
  protectionPolicies: Array<{ resource: OntologyWorkingStateResource }>;
  breakingChanges: Array<{
    changeId: string;
    recommendedStrategy?: string;
    allowedStrategies: string[];
  }>;
  resourceReviews: Array<{
    resource: OntologyWorkingStateResource;
    decision: string;
  }>;
  canPublish: boolean;
};

type OntologyWorkingStateResponse = {
  workingState: OntologyWorkingState;
};

export type OntologyWorkingStateHistoryResponse = {
  events: Array<{
    eventType: string;
    payload: Record<string, unknown>;
  }>;
};

export type OntologyVersionsResponse = {
  versions: Array<{
    versionId: string;
    contentHash: string;
    workingStateId: string;
    workingStateRevision: number;
    affectedResources: OntologyWorkingStateResource[];
  }>;
};

type OntologyIndexRegistry = {
  objectTypes: Array<{
    id: string;
    objectCount?: number;
    objectCountStatus?: "ready" | "indexing" | "stale" | "unavailable";
  }>;
};

type RuntimeHealth = {
  runtime?: string;
};

type MaterializationJobsResponse = {
  jobs: Array<{
    kind: string;
    status: string;
    target?: {
      projectionId?: string;
    };
  }>;
};

function objectIndexRegistryUrl(projectId: string): string {
  const configuredApiUrl = process.env.PLAYWRIGHT_API_URL?.trim();
  const apiPort = process.env.PLAYWRIGHT_API_PORT?.trim()
    || process.env.PLATFORM_API_PORT?.trim()
    || "8790";
  const apiUrl = (configuredApiUrl || `http://127.0.0.1:${apiPort}`).replace(/\/+$/, "");
  return `${apiUrl}/api/ontology?projectId=${encodeURIComponent(projectId)}`;
}

function directApiUrl(path: string): string {
  const configuredApiUrl = process.env.PLAYWRIGHT_API_URL?.trim();
  const apiPort = process.env.PLAYWRIGHT_API_PORT?.trim()
    || process.env.PLATFORM_API_PORT?.trim()
    || "8790";
  const apiUrl = (configuredApiUrl || `http://127.0.0.1:${apiPort}`).replace(/\/+$/, "");
  return `${apiUrl}${path}`;
}

async function expectOkJson<T>(responsePromise: Promise<APIResponse>): Promise<T> {
  const response = await responsePromise;
  const text = await response.text();
  expect(response.ok(), text).toBeTruthy();
  return (text ? JSON.parse(text) : {}) as T;
}

async function pollingJson<T>(responsePromise: Promise<APIResponse>): Promise<T | null> {
  try {
    const response = await responsePromise;
    const text = await response.text();
    if (response.ok()) return (text ? JSON.parse(text) : {}) as T;
    if (response.status() >= 500) return null;
    throw new Error(`Polling request failed (${response.status()}): ${text}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/Polling request failed \(4\d\d\)/.test(message)) throw error;
    return null;
  }
}

async function activeObjectIndexJobCount(request: APIRequestContext): Promise<number | null> {
  const health = await pollingJson<RuntimeHealth>(request.get(directApiUrl("/api/health")));
  if (!health) return null;
  if (!health.runtime) throw new Error("Runtime health did not expose the persistence namespace");
  const responses = await Promise.all(["queued", "running"].map((status) =>
    pollingJson<MaterializationJobsResponse>(request.get(
      directApiUrl(
        `/api/runtime/persistence/materializations?namespace=${encodeURIComponent(health.runtime)}`
        + `&status=${status}&limit=500`
      )
    ))
  ));
  if (responses.some((response) => !response)) return null;
  return responses
    .flatMap((response) => response!.jobs)
    .filter((job) =>
      job.target?.projectionId === "object-index"
      || job.kind === "object_index_rebuild"
      || job.kind === "object_index_compaction"
    ).length;
}

export async function publishGovernedOntologyDraft(
  request: APIRequestContext,
  projectId: string,
  draft: GovernedDraft,
  headers: Record<string, string>
): Promise<GovernedDraft> {
  const scope = `projectId=${encodeURIComponent(projectId)}`;
  let validated = await expectOkJson<GovernedDraftResponse>(
    request.post(`/api/foundry-config/drafts/${encodeURIComponent(draft.draftId)}/validate?${scope}`, {
      data: {},
      headers
    })
  );
  if (!validated.draft.validation?.ok) {
    const workingState = (await expectOkJson<OntologyWorkingStateResponse>(
      request.get(`/api/ontology/working-states/${encodeURIComponent(draft.draftId)}?${scope}`)
    )).workingState;
    const instructions = workingState.breakingChanges.map((change) => ({
      changeId: change.changeId,
      strategy: change.recommendedStrategy ?? change.allowedStrategies[0],
      justification: "Server-recommended migration for disposable governed acceptance resources."
    }));
    expect(instructions.length).toBeGreaterThan(0);
    expect(instructions.every((item) => Boolean(item.strategy))).toBe(true);
    await expectOkJson<OntologyWorkingStateResponse>(
      request.post(
        `/api/ontology/working-states/${encodeURIComponent(draft.draftId)}/schema-migration-plan?${scope}`,
        {
          data: {
            expectedRevision: workingState.revision,
            instructions
          },
          headers
        }
      )
    );
    validated = await expectOkJson<GovernedDraftResponse>(
      request.post(`/api/foundry-config/drafts/${encodeURIComponent(draft.draftId)}/validate?${scope}`, {
        data: {},
        headers
      })
    );
  }
  expect(validated.draft.validation?.ok, validated.draft.validation?.errors.join("\n")).toBe(true);

  const review = await expectOkJson<GovernedDraftResponse>(
    request.post(`/api/foundry-config/drafts/${encodeURIComponent(draft.draftId)}/review?${scope}`, {
      data: {
        expectedRevision: validated.draft.revision,
        notes: ["Governed Playwright publication acceptance."]
      },
      headers
    })
  );
  expect(review.draft.status).toBe("in_review");

  let state = (await expectOkJson<OntologyWorkingStateResponse>(
    request.get(`/api/ontology/working-states/${encodeURIComponent(draft.draftId)}?${scope}`)
  )).workingState;
  expect(state.phase).toBe("in_review");
  expect(state.protectionPolicies.length).toBeGreaterThan(0);

  for (const policy of state.protectionPolicies) {
    state = (await expectOkJson<OntologyWorkingStateResponse>(
      request.post(
        `/api/ontology/working-states/${encodeURIComponent(draft.draftId)}/resource-reviews?${scope}`,
        {
          data: {
            resource: policy.resource,
            decision: "approved",
            administrativeOverrideReason: "Disposable acceptance project with one configured administrator.",
            expectedRevision: state.revision
          },
          headers
        }
      )
    )).workingState;
  }
  expect(state.canPublish).toBe(true);
  expect(state.resourceReviews.filter((item) => item.decision === "approved")).toHaveLength(
    state.protectionPolicies.length
  );

  const published = await expectOkJson<GovernedDraftResponse>(
    request.post(`/api/foundry-config/drafts/${encodeURIComponent(draft.draftId)}/publish?${scope}`, {
      data: {
        expectedRevision: state.revision,
        notes: ["Publish after every governed resource policy passed."]
      },
      headers
    })
  );
  expect(published.draft.status).toBe("published");
  expect(published.draft.publishedVersion).toBeTruthy();
  return published.draft;
}

export async function waitForObjectIndexReady(
  request: APIRequestContext,
  projectId: string,
  objectTypeIds: string[]
): Promise<void> {
  const deadline = Date.now() + 600_000;
  while (Date.now() < deadline) {
    const registry = await pollingJson<OntologyIndexRegistry>(
      request.get(objectIndexRegistryUrl(projectId))
    );
    if (!registry) {
      await new Promise((resolve) => setTimeout(resolve, 2_000));
      continue;
    }
    const requested = registry.objectTypes.filter((item) => objectTypeIds.includes(item.id));
    const requestedReady = requested.length === objectTypeIds.length
      && requested.every((item) =>
        item.objectCountStatus === "ready"
        && typeof item.objectCount === "number"
        && item.objectCount > 0
      );
    if (requestedReady && await activeObjectIndexJobCount(request) === 0) return;
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  throw new Error(`Object Index did not become ready for ${objectTypeIds.join(", ")}`);
}

export async function waitForObjectIndexIdle(
  request: APIRequestContext,
  projectId: string
): Promise<void> {
  const deadline = Date.now() + 600_000;
  while (Date.now() < deadline) {
    const registry = await pollingJson<OntologyIndexRegistry>(
      request.get(objectIndexRegistryUrl(projectId))
    );
    if (!registry) {
      await new Promise((resolve) => setTimeout(resolve, 2_000));
      continue;
    }
    const registryReady = registry.objectTypes.length > 0
      && registry.objectTypes.every((item) => item.objectCountStatus === "ready");
    if (registryReady && await activeObjectIndexJobCount(request) === 0) return;
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  throw new Error("Object Index did not become globally idle before the next governed publication");
}
