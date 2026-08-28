import assert from "node:assert/strict";
import test from "node:test";
import { PIPELINE_UNION_MAX_INPUTS } from "#shared/pipeline";
import type { PlatformDataConnectionService } from "../../core/runtime/platform_runtime_services.js";
import {
  buildPipelinePreview,
  PIPELINE_UNION_INPUT_CONCURRENCY
} from "./preview.js";
import { dataConnectionService } from "../core/service_test_support.js";

const scope = {
  projectId: "project-1",
  resourceId: "pipeline-1",
  resourceType: "data-pipeline"
};

test("union preview concatenates matching actionable inputs", async () => {
  const preview = await buildPipelinePreview(dataConnectionService(), {
    nodeKind: "union",
    limit: 20,
    union: {
      inputs: [
        { nodeKind: "sync", sourceId: "orders-source", syncId: "orders-sync" },
        { nodeKind: "sync", sourceId: "orders-source", syncId: "orders-sync" }
      ]
    }
  }, scope);

  assert.equal(preview.ok, true);
  assert.equal(preview.provenance.provider, "derived_union_preview");
  assert.equal(preview.rowCount, 6);
  assert.equal(preview.rows.length, 6);
  assert.deepEqual(preview.rows.slice(0, 2), [["order-1", "17.25"], ["order-2", "44.50"]]);
  assert.ok(preview.provenance.diagnostics.some((item) => item.includes("matching schema")));
});

test("union preview fails closed when an input schema differs", async () => {
  const preview = await buildPipelinePreview(dataConnectionService(), {
    nodeKind: "union",
    union: {
      inputs: [
        { nodeKind: "source", sourceId: "orders-source" },
        { nodeKind: "sync", sourceId: "orders-source", syncId: "orders-sync" }
      ]
    }
  }, scope);

  assert.equal(preview.ok, false);
  assert.equal(preview.provenance.actionable, false);
  assert.ok(preview.provenance.diagnostics.some((item) => item.includes("schema differs")));
  assert.ok(preview.provenance.diagnostics.some((item) => item.includes("missing columns")));
  assert.ok(preview.provenance.diagnostics.some((item) => item.includes("extra columns")));
});

test("union preview bounds input fanout and reuses one registry snapshot", async () => {
  const base = dataConnectionService();
  let registryCalls = 0;
  let active = 0;
  let peak = 0;
  const service = {
    ...base,
    registry: async (...args: Parameters<PlatformDataConnectionService["registry"]>) => {
      registryCalls += 1;
      return base.registry(...args);
    },
    sourcePreview: async (...args: Parameters<PlatformDataConnectionService["sourcePreview"]>) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 1));
      active -= 1;
      return base.sourcePreview(...args);
    }
  } as PlatformDataConnectionService;
  const inputs = Array.from({ length: 9 }, () => ({
    nodeKind: "source" as const,
    sourceId: "orders-source"
  }));

  const preview = await buildPipelinePreview(service, {
    nodeKind: "union",
    limit: 50,
    union: { inputs }
  }, scope);

  assert.equal(preview.ok, true);
  assert.equal(registryCalls, 1);
  assert.equal(peak, PIPELINE_UNION_INPUT_CONCURRENCY);
  assert.equal(preview.rowCount, 27);
  assert.equal(preview.rows.length, 27);
});

test("union preview rejects oversized input sets before service reads", async () => {
  const base = dataConnectionService();
  let registryCalls = 0;
  let previewCalls = 0;
  const service = {
    ...base,
    registry: async (...args: Parameters<PlatformDataConnectionService["registry"]>) => {
      registryCalls += 1;
      return base.registry(...args);
    },
    sourcePreview: async (...args: Parameters<PlatformDataConnectionService["sourcePreview"]>) => {
      previewCalls += 1;
      return base.sourcePreview(...args);
    }
  } as PlatformDataConnectionService;

  const preview = await buildPipelinePreview(service, {
    nodeKind: "union",
    union: {
      inputs: Array.from({ length: PIPELINE_UNION_MAX_INPUTS + 1 }, () => ({
        nodeKind: "source" as const,
        sourceId: "orders-source"
      }))
    }
  }, scope);

  assert.equal(preview.ok, false);
  assert.equal(registryCalls, 0);
  assert.equal(previewCalls, 0);
  assert.match(preview.provenance.diagnostics.join("\n"), /at most 32 inputs/u);
});
