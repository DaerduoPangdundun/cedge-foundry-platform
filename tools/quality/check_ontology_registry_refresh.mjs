#!/usr/bin/env node
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

delete process.env.FOUNDRY_DATABASE_URL;
delete process.env.DATABASE_URL;
process.env.PLATFORM_PRESET_ID = "foundry-platform";
process.env.PLATFORM_FOUNDRY_RUNTIME_ID = `ontology-refresh-${Date.now()}`;

async function requestOntologyRegistry(handleOntologyRoutes, ontology) {
  const chunks = [];
  let status = 0;
  const response = {
    writeHead(nextStatus) {
      status = nextStatus;
    },
    end(body) {
      chunks.push(Buffer.isBuffer(body) ? body : Buffer.from(String(body ?? ""), "utf8"));
    }
  };
  const handled = await handleOntologyRoutes(
    { method: "GET" },
    response,
    new URL("http://localhost/api/ontology"),
    { ontology }
  );
  assert.equal(handled, true, "GET /api/ontology route was not handled");
  assert.equal(status, 200, "GET /api/ontology did not return 200");
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function hasObjectType(registry, objectTypeId) {
  return registry.objectTypes?.some((objectType) => objectType.id === objectTypeId) ?? false;
}

const appRoot = await mkdtemp(join(tmpdir(), "foundry-platform-ontology-refresh-"));

try {
  const [
    { createPlatformRuntime },
    { createObjectTypeDraft, publishFoundryConfigDraft },
    { handleOntologyRoutes }
  ] = await Promise.all([
    import("../../build/apps/api/src/core/runtime/runtime.js"),
    import("../../build/apps/api/src/platform/foundry-config/foundry_config.js"),
    import("../../build/apps/api/src/routes/ontology.js")
  ]);

  const runtime = await createPlatformRuntime(appRoot, "foundry-platform");
  const ontology = runtime.services.ontology;
  assert.ok(ontology, "runtime ontology service is unavailable");
  assert.equal(typeof ontology.refresh, "function", "runtime ontology service does not expose refresh()");
  assert.ok(runtime.services.foundryConfig, "runtime Foundry Config service is unavailable");

  const storage = {
    namespace: runtime.id,
    includeLegacyFallback: false
  };
  const objectTypeId = `OntologyRefreshProbe${Date.now()}`;

  assert.equal(
    hasObjectType(ontology.registry(), objectTypeId),
    false,
    "probe object type unexpectedly exists before publish"
  );

  const created = await createObjectTypeDraft(
    appRoot,
    {
      title: objectTypeId,
      createdBy: "ontology-refresh-check",
      objectType: {
        id: objectTypeId,
        name: "Ontology Refresh Probe",
        description: "Regression probe for ontology registry refresh.",
        category: "regression",
        primaryKey: "id",
        displayField: "name",
        dataSources: ["generated:regression/ontology_refresh_probe"],
        properties: [
          { id: "id", label: "ID", type: "string", required: true, sourceField: "id" },
          { id: "name", label: "Name", type: "string", sourceField: "name" }
        ]
      }
    },
    storage,
    undefined,
    { ontology: () => ontology.registry() }
  );
  assert.equal(created.draft.validation?.ok, true, JSON.stringify(created.draft.validation, null, 2));

  const published = await publishFoundryConfigDraft(
    appRoot,
    created.draft.draftId,
    {
      actor: "ontology-refresh-check",
      approvedBy: "ontology-refresh-check",
      notes: ["Regression check for active ontology registry refresh."]
    },
    storage,
    undefined,
    { ontology: () => ontology.registry() }
  );
  assert.equal(published.draft.status, "published");

  assert.equal(
    hasObjectType(ontology.registry(), objectTypeId),
    false,
    "ontology registry refreshed before route read; the route refresh behavior was not exercised"
  );

  const registry = await requestOntologyRegistry(handleOntologyRoutes, ontology);
  assert.equal(hasObjectType(registry, objectTypeId), true, "GET /api/ontology did not return the published object type");
  assert.match(registry.version, /\+foundry-config/, "GET /api/ontology did not expose the Foundry Config overlay version");
  assert.equal(registry.configuration?.mode, "configured_overlay");
  assert.equal(registry.summary?.nodeTypes, registry.objectTypes.length);

  const directAfterRouteRead = ontology.registry();
  assert.equal(
    hasObjectType(directAfterRouteRead, objectTypeId),
    true,
    "route refresh did not update the active runtime registry snapshot"
  );

  console.log(JSON.stringify({
    ok: true,
    runtimeId: runtime.id,
    objectTypeId,
    version: registry.version,
    generatedAt: registry.generatedAt,
    objectTypes: registry.objectTypes.length
  }, null, 2));
} finally {
  await rm(appRoot, { recursive: true, force: true });
}
