import { request } from "@playwright/test";

const args = process.argv.slice(2);

function argument(name) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1]?.trim() : undefined;
}

function hasFlag(name) {
  return args.includes(name);
}

function requiredArgument(name) {
  const value = argument(name);
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function apiBaseUrl() {
  const port = process.env.PLATFORM_API_PORT?.trim() || "8790";
  return (process.env.PLAYWRIGHT_API_URL?.trim() || `http://127.0.0.1:${port}`).replace(/\/+$/, "");
}

async function json(response) {
  const text = await response.text();
  let body = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    undefined;
  }
  if (!response.ok()) {
    throw new Error(`${response.request().method()} ${response.url()} failed (${response.status()}): ${text}`);
  }
  return body;
}

async function authenticate(client) {
  const session = await json(await client.get("/api/v1/auth/session"));
  if (session.authenticated) return session;
  const username = process.env.PLATFORM_AUTH_DEV_ADMIN_USERNAME?.trim() || "admin";
  const password = process.env.PLATFORM_AUTH_DEV_ADMIN_PASSWORD?.trim();
  if (!password) throw new Error("PLATFORM_AUTH_DEV_ADMIN_PASSWORD is required");
  await json(await client.post("/api/v1/auth/login", {
    data: { usernameOrEmail: username, password }
  }));
  const authenticated = await json(await client.get("/api/v1/auth/session"));
  if (!authenticated.authenticated || !authenticated.user?.userId) {
    throw new Error("authenticated session did not resolve a stable userId");
  }
  return authenticated;
}

async function mutationHeaders(client) {
  await json(await client.get("/api/v1/auth/session"));
  const state = await client.storageState();
  const csrf = state.cookies.find((cookie) => cookie.name === "platform_csrf")?.value;
  if (!csrf) throw new Error("platform_csrf cookie is required for mutations");
  return { "X-Platform-CSRF-Token": csrf };
}

function objectIndexJob(job) {
  return job.target?.projectionId === "object-index"
    || job.kind === "object_index_rebuild"
    || job.kind === "object_index_compaction";
}

async function activeObjectIndexJobs(client, namespace) {
  const jobs = [];
  for (const status of ["queued", "running"]) {
    const response = await json(await client.get(
      `/api/v1/runtime/persistence/materializations?namespace=${encodeURIComponent(namespace)}`
      + `&status=${status}&limit=500`
    ));
    jobs.push(...(response.jobs || []).filter(objectIndexJob));
  }
  return jobs;
}

async function waitForObjectIndexIdle(client, namespace, label) {
  const deadline = Date.now() + 10 * 60 * 1000;
  while (Date.now() < deadline) {
    const jobs = await activeObjectIndexJobs(client, namespace);
    if (!jobs.length) {
      process.stdout.write(`${label}: Object Index idle\n`);
      return;
    }
    process.stdout.write(
      `${label}: waiting for ${jobs.map((job) => `${job.status}:${job.kind}`).join(", ")}\n`
    );
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  throw new Error(`${label}: Object Index did not become idle within ten minutes`);
}

async function recentFailedObjectIndexJobs(client, namespace, startedAt) {
  const response = await json(await client.get(
    `/api/v1/runtime/persistence/materializations?namespace=${encodeURIComponent(namespace)}`
    + "&status=failed&limit=500"
  ));
  return (response.jobs || []).filter((job) =>
    objectIndexJob(job) && String(job.createdAt || "") >= startedAt
  );
}

async function activeObjectDrafts(client, projectId) {
  const workspace = await json(await client.get(
    `/api/v1/foundry-config/workspace?projectId=${encodeURIComponent(projectId)}`
  ));
  return (workspace.drafts || [])
    .filter((draft) =>
      draft.kind === "ontology_object_type"
      && !["published", "rejected"].includes(draft.status)
    )
    .sort((left, right) =>
      String(left.payload?.id || left.draftId).localeCompare(String(right.payload?.id || right.draftId))
    );
}

async function workingState(client, projectId, draftId) {
  const response = await json(await client.get(
    `/api/v1/ontology/working-states/${encodeURIComponent(draftId)}`
    + `?projectId=${encodeURIComponent(projectId)}`
  ));
  return response.workingState;
}

async function rebaseIfRequired(client, headers, projectId, draft) {
  let state = await workingState(client, projectId, draft.draftId);
  if (!state.stale && !state.rebaseRequired) return state;
  const response = await json(await client.post(
    `/api/v1/ontology/working-states/${encodeURIComponent(draft.draftId)}/rebase`
    + `?projectId=${encodeURIComponent(projectId)}`,
    {
      data: { expectedRevision: state.revision },
      headers
    }
  ));
  return response.workingState;
}

async function validateDraft(client, headers, projectId, draft) {
  const response = await json(await client.post(
    `/api/v1/foundry-config/drafts/${encodeURIComponent(draft.draftId)}/validate`
    + `?projectId=${encodeURIComponent(projectId)}`,
    { data: {}, headers }
  ));
  if (!response.draft?.validation?.ok) {
    throw new Error(
      `${draft.payload?.id || draft.draftId}: validation failed: `
      + (response.draft?.validation?.errors || []).join("; ")
    );
  }
  return response.draft;
}

async function requestReview(client, headers, projectId, draft) {
  if (draft.status === "in_review") return draft;
  const response = await json(await client.post(
    `/api/v1/foundry-config/drafts/${encodeURIComponent(draft.draftId)}/review`
    + `?projectId=${encodeURIComponent(projectId)}`,
    {
      data: {
        expectedRevision: draft.revision,
        notes: ["Reviewed against the current authoritative Ontology and source mappings before publication."]
      },
      headers
    }
  ));
  return response.draft;
}

async function approvePolicies(client, headers, projectId, draft, session, overrideReason) {
  let state = await workingState(client, projectId, draft.draftId);
  for (const policy of state.protectionPolicies || []) {
    const existing = (state.resourceReviews || []).find((review) =>
      review.policyId === policy.policyId
      || (
        review.resource?.id === policy.resource?.id
        && review.resource?.kind === policy.resource?.kind
      )
    );
    if (existing?.decision === "approved") continue;
    const requiresOverride = policy.requireDistinctApprover && draft.createdBy === session.user.userId;
    if (requiresOverride && !overrideReason) {
      throw new Error(
        `${draft.payload?.id || draft.draftId}: distinct approval is required; `
        + "provide --administrative-override-reason or use a different authenticated reviewer"
      );
    }
    const response = await json(await client.post(
      `/api/v1/ontology/working-states/${encodeURIComponent(draft.draftId)}/resource-reviews`
      + `?projectId=${encodeURIComponent(projectId)}`,
      {
        data: {
          resource: policy.resource,
          decision: "approved",
          ...(requiresOverride ? { administrativeOverrideReason: overrideReason } : {}),
          expectedRevision: state.revision
        },
        headers
      }
    ));
    state = response.workingState;
  }
  if (!state.canPublish) {
    throw new Error(`${draft.payload?.id || draft.draftId}: governance state cannot publish`);
  }
  return state;
}

async function publishDraft(client, headers, projectId, draft, state) {
  return json(await client.post(
    `/api/v1/foundry-config/drafts/${encodeURIComponent(draft.draftId)}/publish`
    + `?projectId=${encodeURIComponent(projectId)}`,
    {
      data: {
        expectedRevision: state.revision,
        notes: ["Published only after current validation and every protected resource policy passed."]
      },
      headers
    }
  ));
}

async function verifyPublishedObject(client, projectId, objectTypeId) {
  const registry = await json(await client.get(
    `/api/v1/ontology?projectId=${encodeURIComponent(projectId)}`
  ));
  const objectType = (registry.objectTypes || []).find((candidate) => candidate.id === objectTypeId);
  if (!objectType || objectType.localDraft) {
    throw new Error(`${objectTypeId}: published object type did not enter the runtime registry`);
  }
  return objectType;
}

async function main() {
  const projectId = requiredArgument("--project-id");
  const apply = hasFlag("--apply");
  const overrideReason = argument("--administrative-override-reason");
  const client = await request.newContext({
    baseURL: apiBaseUrl(),
    extraHTTPHeaders: { "X-Requested-With": "XMLHttpRequest" }
  });
  try {
    const session = await authenticate(client);
    const drafts = await activeObjectDrafts(client, projectId);
    if (!apply) {
      process.stdout.write(`${JSON.stringify({
        apply: false,
        projectId,
        actor: session.user?.userId,
        drafts: drafts.map((draft) => ({
          draftId: draft.draftId,
          objectTypeId: draft.payload?.id,
          title: draft.title,
          status: draft.status,
          revision: draft.revision,
          createdBy: draft.createdBy
        }))
      }, null, 2)}\n`);
      return;
    }

    const headers = await mutationHeaders(client);
    const health = await json(await client.get("/api/health"));
    if (!health.runtime) throw new Error("runtime namespace is unavailable");
    const results = [];
    for (const candidate of drafts) {
      const objectTypeId = candidate.payload?.id || candidate.draftId;
      await waitForObjectIndexIdle(client, health.runtime, `${objectTypeId} preflight`);
      let current = (await json(await client.get(
        `/api/v1/foundry-config/drafts/${encodeURIComponent(candidate.draftId)}`
        + `?projectId=${encodeURIComponent(projectId)}`
      ))).draft;
      await rebaseIfRequired(client, headers, projectId, current);
      current = await validateDraft(client, headers, projectId, current);
      current = await requestReview(client, headers, projectId, current);
      const state = await approvePolicies(
        client,
        headers,
        projectId,
        current,
        session,
        overrideReason
      );
      const startedAt = new Date().toISOString();
      const published = await publishDraft(client, headers, projectId, current, state);
      process.stdout.write(`${objectTypeId}: published ${published.draft?.publishedVersion}\n`);
      await waitForObjectIndexIdle(client, health.runtime, `${objectTypeId} publication`);
      const failures = await recentFailedObjectIndexJobs(client, health.runtime, startedAt);
      if (failures.length) {
        throw new Error(`${objectTypeId}: Object Index publication failed: ${JSON.stringify(failures)}`);
      }
      const objectType = await verifyPublishedObject(client, projectId, objectTypeId);
      results.push({
        objectTypeId,
        draftId: published.draft?.draftId,
        status: published.draft?.status,
        publishedVersion: published.draft?.publishedVersion,
        createdBy: published.draft?.createdBy,
        publishedBy: published.draft?.publishedBy,
        objectCount: objectType.objectCount,
        objectCountStatus: objectType.objectCountStatus
      });
    }
    process.stdout.write(`${JSON.stringify({ apply: true, projectId, results }, null, 2)}\n`);
  } finally {
    await client.dispose();
  }
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.stack || error.message : String(error)}\n`);
  process.exitCode = 1;
});
