import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionConnectorPlanSyncRequest,
  DataConnectionConnectorRunSyncRequest,
  DataConnectionRegistryResponse
} from "#shared/data-connection";
import type { DataConnectionConnectorAdapter } from "./adapter.js";
import {
  planConnectorBackedDataConnectionSyncs,
  runConnectorBackedDataConnectionSyncs
} from "./sync_executor.js";

describe("connector-backed data connection sync executor", () => {
  it("dispatches sync runs through connector runSync", async () => {
    const calls: DataConnectionConnectorRunSyncRequest[] = [];
    const adapter: DataConnectionConnectorAdapter = {
      manifest: manifest(["runSync"]),
      capabilityContracts: [{
        kind: "cdc_sync",
        availability: "available",
        operations: ["runSync"],
        workerTypes: ["foundry_worker"],
        targetKinds: ["stream"],
        transactionTypes: ["append"]
      }],
      catalog: () => emptyCatalog(),
      sync: { run: (request) => {
        calls.push(request);
        return {
          ok: true,
          kind: "data_connection_connector_response",
          generatedAt: "2026-06-01T00:00:00.000Z",
          connectorId: request.connectorId,
          sourceTypeId: request.sourceTypeId,
          operation: "runSync",
          diagnostics: [],
          runs: [{
            runId: "vendor-run",
            syncId: "sync-heavy",
            syncName: "Heavy sync",
            sourceId: "source-heavy",
            sourceName: "Heavy source",
            status: "completed",
            mode: "manual",
            target: "object-store",
            dryRun: request.dryRun ?? true,
            rows: 42,
            startedAt: "2026-06-01T00:00:00.000Z",
            finishedAt: "2026-06-01T00:00:00.000Z",
            detail: "Vendor runtime completed.",
            blockers: [],
            toolNames: ["heavy-runtime"],
            artifacts: [{
              artifactId: "heavy:sample",
              kind: "sample_table",
              name: "Heavy sample",
              fields: [{ name: "Number", type: "CHAR", origin: "Heavy", linked: 1 }],
              rows: [["P-1000"]],
              rowCount: 1,
              truncated: false,
              generatedAt: "2026-06-01T00:00:00.000Z",
              metadata: { source: "heavy-runtime" }
            }]
          }]
        };
      } }
    };

    const plan = await runConnectorBackedDataConnectionSyncs(registry(), [adapter], {
      syncIds: ["sync-heavy"],
      dryRun: false,
      transactionType: "append",
      projectId: "project-one",
      objectRefs: ["table:public.orders", "table:public.orders"]
    });

    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0]?.syncIds, ["sync-heavy"]);
    assert.deepEqual(calls[0]?.objectRefs, ["table:public.orders"]);
    assert.equal(calls[0]?.transactionType, "append");
    assert.equal(calls[0]?.projectId, "project-one");
    assert.equal(plan?.summary.completed, 1);
    assert.equal(plan?.summary.rows, 42);
    assert.equal(plan?.runs[0]?.runId, "vendor-run");
    assert.equal(plan?.runs[0]?.transactionType, "append");
    assert.equal(plan?.runs[0]?.projectId, "project-one");
    assert.deepEqual(plan?.runs[0]?.objectRefs, ["table:public.orders"]);
    assert.equal(plan?.snapshots[0]?.rows, 42);
    assert.equal(plan?.snapshots[0]?.transactionType, "append");
    assert.deepEqual(plan?.snapshots[0]?.objectRefs, ["table:public.orders"]);
    assert.equal(plan?.snapshots[0]?.artifacts?.[0]?.artifactId, "heavy:sample");
    assert.deepEqual(plan?.snapshots[0]?.artifacts?.[0]?.rows, [["P-1000"]]);
    assert.deepEqual(plan?.snapshots[0]?.artifacts?.[0]?.metadata, {
      source: "heavy-runtime",
      syncId: "sync-heavy"
    });
  });

  it("derives the snapshot contentDigest from synchronized content rather than run identity", async () => {
    const buildAdapter = (rows: string[][], cursor: string): DataConnectionConnectorAdapter => ({
      manifest: manifest(["runSync"]),
      capabilityContracts: [{
        kind: "cdc_sync",
        availability: "available",
        operations: ["runSync"],
        workerTypes: ["foundry_worker"],
        targetKinds: ["stream"],
        transactionTypes: ["append"]
      }],
      catalog: () => emptyCatalog(),
      sync: { run: (request) => ({
        ok: true,
        kind: "data_connection_connector_response",
        generatedAt: "2026-06-01T00:00:00.000Z",
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "runSync",
        diagnostics: [],
        runs: [{
          runId: `vendor-run-${cursor}:${rows[0]?.[0]}`,
          syncId: "sync-heavy",
          syncName: "Heavy sync",
          sourceId: "source-heavy",
          sourceName: "Heavy source",
          status: "completed",
          mode: "manual",
          target: "object-store",
          dryRun: false,
          rows: rows.length,
          startedAt: "2026-06-01T00:00:00.000Z",
          finishedAt: "2026-06-01T00:00:00.000Z",
          detail: "Vendor runtime completed.",
          blockers: [],
          toolNames: ["heavy-runtime"],
          sourceCursor: cursor,
          artifacts: [{
            artifactId: "heavy:sample",
            kind: "sample_table",
            name: "Heavy sample",
            fields: [{ name: "Number", type: "CHAR", origin: "Heavy", linked: 1 }],
            rows,
            rowCount: rows.length,
            truncated: false,
            generatedAt: "2026-06-01T00:00:00.000Z"
          }]
        }]
      }) }
    });
    const request = { syncIds: ["sync-heavy"], dryRun: false, transactionType: "append" as const, projectId: "project-one" };
    const digestOf = async (adapter: DataConnectionConnectorAdapter) =>
      (await runConnectorBackedDataConnectionSyncs(registry(), [adapter], request))?.snapshots?.[0]?.contentDigest ?? "";

    const baseline = await digestOf(buildAdapter([["P-1000"]], "cursor-1"));
    const repeated = await digestOf(buildAdapter([["P-1000"]], "cursor-1"));
    const changedRows = await digestOf(buildAdapter([["P-1001"]], "cursor-1"));
    const advancedCursor = await digestOf(buildAdapter([["P-1000"]], "cursor-2"));

    assert.match(baseline, /^sha256:[0-9a-f]{64}$/);
    assert.equal(repeated, baseline);
    assert.notEqual(changedRows, baseline);
    assert.notEqual(advancedCursor, baseline);
  });

  it("deduplicates a connector error repeated in run blockers and diagnostics", async () => {
    const message = "Incremental sync is unavailable without a reliable cursor.";
    const adapter: DataConnectionConnectorAdapter = {
      manifest: manifest(["runSync"]),
      capabilityContracts: [{
        kind: "cdc_sync",
        availability: "available",
        operations: ["runSync"],
        workerTypes: ["foundry_worker"],
        targetKinds: ["stream"],
        transactionTypes: ["append"]
      }],
      catalog: () => emptyCatalog(),
      sync: { run: (request) => ({
        ok: false,
        kind: "data_connection_connector_response",
        generatedAt: "2026-06-01T00:00:00.000Z",
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "runSync",
        diagnostics: [{ severity: "error", code: "cursor.unsupported", message }],
        runs: [{
          runId: "vendor-run-blocked",
          syncId: "sync-heavy",
          syncName: "Heavy sync",
          sourceId: "source-heavy",
          sourceName: "Heavy source",
          status: "blocked",
          mode: "manual",
          transactionType: "append",
          target: "object-store",
          dryRun: false,
          rows: 0,
          startedAt: "2026-06-01T00:00:00.000Z",
          finishedAt: "2026-06-01T00:00:00.000Z",
          detail: message,
          blockers: [message],
          toolNames: [],
          artifacts: []
        }]
      }) }
    };

    const result = await runConnectorBackedDataConnectionSyncs(registry(), [adapter], {
      syncIds: ["sync-heavy"],
      dryRun: false,
      transactionType: "append"
    });

    assert.deepEqual(result?.runs[0]?.blockers, [message]);
    assert.deepEqual(result?.snapshots[0]?.blockers, [message]);
  });

  it("does not fabricate a sourceCursor on snapshots for blocked runs", async () => {
    const message = "CAD bridge timed out.";
    const adapter: DataConnectionConnectorAdapter = {
      manifest: manifest(["runSync"]),
      catalog: () => emptyCatalog(),
      sync: { run: (request) => ({
        ok: true,
        kind: "data_connection_connector_response",
        generatedAt: "2026-06-01T00:00:00.000Z",
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "runSync",
        diagnostics: [],
        runs: [{
          runId: "vendor-run-timeout",
          syncId: "sync-heavy",
          syncName: "Heavy sync",
          sourceId: "source-heavy",
          sourceName: "Heavy source",
          status: "blocked",
          mode: "manual",
          transactionType: "snapshot",
          target: "object-store",
          dryRun: false,
          rows: 0,
          startedAt: "2026-06-01T00:00:01.000Z",
          finishedAt: "2026-06-01T00:02:01.000Z",
          detail: message,
          blockers: [message],
          toolNames: [],
          artifacts: []
        }]
      }) }
    };

    const result = await runConnectorBackedDataConnectionSyncs(registry(), [adapter], {
      syncIds: ["sync-heavy"],
      dryRun: false,
      transactionType: "snapshot"
    });

    assert.equal(result?.snapshots[0]?.status, "blocked");
    assert.equal(
      result?.snapshots[0]?.sourceCursor,
      undefined,
      "a blocked snapshot must not expose the run's finishedAt as a plausible cursor"
    );
  });

  it("fails closed when a connector reports an unsuccessful response with a completed run", async () => {
    const message = "REST API configured primary key paths are not unique.";
    const adapter: DataConnectionConnectorAdapter = {
      manifest: manifest(["runSync"]),
      catalog: () => emptyCatalog(),
      sync: { run: (request) => ({
        ok: false,
        kind: "data_connection_connector_response",
        generatedAt: "2026-06-01T00:00:00.000Z",
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "runSync",
        diagnostics: [{ severity: "error", code: "rest.instance.primary_key_not_unique", message }],
        runs: [{
          runId: "vendor-run-misreported",
          syncId: "sync-heavy",
          syncName: "Heavy sync",
          sourceId: "source-heavy",
          sourceName: "Heavy source",
          status: "completed",
          mode: "manual",
          target: "object-store",
          dryRun: false,
          rows: 12,
          startedAt: "2026-06-01T00:00:00.000Z",
          finishedAt: "2026-06-01T00:00:00.000Z",
          detail: "Connector claimed completion.",
          blockers: [],
          toolNames: [],
          artifacts: [{
            artifactId: "unsafe-artifact",
            kind: "sample_table",
            name: "Unsafe artifact",
            fields: [],
            rows: [],
            rowCount: 12,
            truncated: false,
            generatedAt: "2026-06-01T00:00:00.000Z"
          }]
        }]
      }) }
    };

    const result = await runConnectorBackedDataConnectionSyncs(registry(), [adapter], {
      syncIds: ["sync-heavy"],
      dryRun: false
    });

    assert.equal(result?.runs[0]?.status, "blocked");
    assert.equal(result?.runs[0]?.detail, message);
    assert.deepEqual(result?.runs[0]?.blockers, [message]);
    assert.deepEqual(result?.runs[0]?.artifacts, []);
    assert.equal(result?.summary.completed, 0);
    assert.equal(result?.summary.blocked, 1);
    assert.equal(result?.snapshots[0]?.status, "blocked");
  });

  it("uses connector planSync when runSync is not implemented", async () => {
    const calls: DataConnectionConnectorPlanSyncRequest[] = [];
    const adapter: DataConnectionConnectorAdapter = {
      manifest: manifest(["planSync"]),
      catalog: () => emptyCatalog(),
      sync: { plan: (request) => {
        calls.push(request);
        return {
          ok: true,
          kind: "data_connection_connector_response",
          generatedAt: "2026-06-01T00:00:00.000Z",
          connectorId: request.connectorId,
          sourceTypeId: request.sourceTypeId,
          operation: "planSync",
          diagnostics: [],
          plans: [{
            syncId: "sync-heavy",
            sourceId: "source-heavy",
            name: "Heavy planned sync",
            mode: "manual",
            target: "object-store",
            objectRefs: ["sync-heavy"],
            blockers: []
          }]
        };
      } }
    };

    const plan = await runConnectorBackedDataConnectionSyncs(registry(), [adapter], {
      syncIds: ["sync-heavy"],
      dryRun: true
    }, {
      now: () => "2026-06-01T00:00:00.000Z",
      randomId: () => "planned-run"
    });

    assert.equal(calls[0]?.operation, "planSync");
    assert.deepEqual(calls[0]?.objectRefs, ["sync-heavy"]);
    assert.equal(plan?.runs[0]?.runId, "planned-run");
    assert.equal(plan?.runs[0]?.detail, "Connector sync plan completed as a dry run.");
    assert.equal(plan?.summary.completed, 1);
  });

  it("blocks live execution when an adapter only supports planning", async () => {
    let called = false;
    const adapter: DataConnectionConnectorAdapter = {
      manifest: manifest(["planSync"]),
      catalog: () => emptyCatalog(),
      sync: { plan: () => {
        called = true;
        return {
          ok: true,
          kind: "data_connection_connector_response",
          generatedAt: "2026-06-01T00:00:00.000Z",
          connectorId: "heavy.connector",
          sourceTypeId: "heavy-source",
          operation: "planSync",
          diagnostics: [],
          plans: []
        };
      } }
    };

    const response = await runConnectorBackedDataConnectionSyncs(registry(), [adapter], {
      syncIds: ["sync-heavy"],
      dryRun: false
    });

    assert.equal(called, false);
    assert.equal(response.summary.completed, 0);
    assert.equal(response.summary.blocked, 1);
    assert.match(response.runs[0]?.detail ?? "", /no runSync runtime/i);
  });

  it("blocks empty connector plans instead of synthesizing a completed run", async () => {
    const adapter: DataConnectionConnectorAdapter = {
      manifest: manifest(["planSync"]),
      catalog: () => emptyCatalog(),
      sync: { plan: () => ({
        ok: true,
        kind: "data_connection_connector_response",
        generatedAt: "2026-06-01T00:00:00.000Z",
        connectorId: "heavy.connector",
        sourceTypeId: "heavy-source",
        operation: "planSync",
        diagnostics: [],
        plans: []
      }) }
    };

    const response = await runConnectorBackedDataConnectionSyncs(registry(), [adapter], {
      syncIds: ["sync-heavy"],
      dryRun: true
    });

    assert.equal(response.summary.completed, 0);
    assert.equal(response.summary.blocked, 1);
    assert.equal(response.runs[0]?.detail, "Connector planning returned no executable sync plan.");
  });

  it("blocks registered syncs when no connector adapter is available", async () => {
    const response = await runConnectorBackedDataConnectionSyncs(registry(), [], {
      syncIds: ["sync-heavy"],
      dryRun: false
    });

    assert.equal(response.summary.completed, 0);
    assert.equal(response.summary.blocked, 1);
    assert.equal(response.runs[0]?.detail, "No connector sync runtime is available for this source.");
  });

  it("passes requested object refs to connector runSync", async () => {
    const calls: DataConnectionConnectorRunSyncRequest[] = [];
    const adapter: DataConnectionConnectorAdapter = {
      manifest: manifest(["runSync"]),
      catalog: () => emptyCatalog(),
      sync: { run: (request) => {
        calls.push(request);
        return {
          ok: true,
          kind: "data_connection_connector_response",
          generatedAt: "2026-06-01T00:00:00.000Z",
          connectorId: request.connectorId,
          sourceTypeId: request.sourceTypeId,
          operation: "runSync",
          diagnostics: [],
          runs: []
        };
      } }
    };

    const response = await runConnectorBackedDataConnectionSyncs(registry(), [adapter], {
      syncIds: ["sync-heavy"],
      objectRefs: ["tracker:4322", "tracker:4322", " "],
      dryRun: true
    });

    assert.deepEqual(calls[0]?.objectRefs, ["tracker:4322"]);
    assert.equal(response.summary.completed, 0);
    assert.equal(response.summary.blocked, 1);
    assert.equal(response.runs[0]?.detail, "Connector runSync returned no sync run records.");
  });

  it("passes abort signals into connector runSync and planSync calls", async () => {
    const controller = new AbortController();
    const observed: Array<AbortSignal | undefined> = [];
    const runAdapter: DataConnectionConnectorAdapter = {
      manifest: manifest(["runSync"]),
      catalog: () => emptyCatalog(),
      sync: { run: (_request, options) => {
        observed.push(options?.signal);
        return {
          ok: true,
          kind: "data_connection_connector_response",
          generatedAt: "2026-06-01T00:00:00.000Z",
          connectorId: "heavy.connector",
          sourceTypeId: "heavy-source",
          operation: "runSync",
          diagnostics: [],
          runs: []
        };
      } }
    };
    const planAdapter: DataConnectionConnectorAdapter = {
      manifest: manifest(["planSync"]),
      catalog: () => emptyCatalog(),
      sync: { plan: (_request, options) => {
        observed.push(options?.signal);
        return {
          ok: true,
          kind: "data_connection_connector_response",
          generatedAt: "2026-06-01T00:00:00.000Z",
          connectorId: "heavy.connector",
          sourceTypeId: "heavy-source",
          operation: "planSync",
          diagnostics: [],
          plans: []
        };
      } }
    };

    await runConnectorBackedDataConnectionSyncs(registry(), [runAdapter], {
      syncIds: ["sync-heavy"]
    }, {
      signal: controller.signal
    });
    await planConnectorBackedDataConnectionSyncs(registry(), [planAdapter], {
      syncIds: ["sync-heavy"]
    }, {
      signal: controller.signal
    });

    assert.deepEqual(observed, [controller.signal, controller.signal]);
  });

  it("blocks connector planning when sync-count budget is exhausted", async () => {
    let called = false;
    const adapter: DataConnectionConnectorAdapter = {
      manifest: manifest(["planSync"]),
      catalog: () => emptyCatalog(),
      sync: { plan: () => {
        called = true;
        return {
          ok: true,
          kind: "data_connection_connector_response",
          generatedAt: "2026-06-01T00:00:00.000Z",
          connectorId: "heavy.connector",
          sourceTypeId: "heavy-source",
          operation: "planSync",
          diagnostics: [],
          plans: []
        };
      } }
    };
    const twoSyncRegistry = {
      ...registry(),
      syncs: [
        ...registry().syncs,
        { ...registry().syncs[0]!, id: "sync-heavy-two", name: "Heavy sync two" }
      ]
    };

    const response = await planConnectorBackedDataConnectionSyncs(twoSyncRegistry, [adapter], {
      syncIds: ["sync-heavy", "sync-heavy-two"]
    }, {
      budget: {
        maxSyncs: 1
      }
    });

    assert.equal(called, false);
    assert.equal(response.ok, false);
    assert.deepEqual(response.plans.map((plan) => plan.syncId), ["sync-heavy", "sync-heavy-two"]);
    assert.equal(response.plans.every((plan) => plan.blockers.some((blocker) => /sync budget exceeded: 2\/1/i.test(blocker))), true);
    assert.equal(response.diagnostics[0]?.code, "connector.execution_budget_exceeded");
  });

  it("blocks connector sync runs when connector-call budget is exhausted", async () => {
    const calls: DataConnectionConnectorRunSyncRequest[] = [];
    const adapter: DataConnectionConnectorAdapter = {
      manifest: manifest(["runSync"]),
      catalog: () => emptyCatalog(),
      sync: { run: (request) => {
        calls.push(request);
        return {
          ok: true,
          kind: "data_connection_connector_response",
          generatedAt: "2026-06-01T00:00:00.000Z",
          connectorId: request.connectorId,
          sourceTypeId: request.sourceTypeId,
          operation: "runSync",
          diagnostics: [],
          runs: [{
            runId: `vendor-${request.syncIds[0]}`,
            syncId: request.syncIds[0] ?? "unknown",
            syncName: "Heavy sync",
            sourceId: "source-heavy",
            sourceName: "Heavy source",
            status: "completed",
            mode: "manual",
            target: "object-store",
            dryRun: true,
            rows: 1,
            startedAt: "2026-06-01T00:00:00.000Z",
            finishedAt: "2026-06-01T00:00:00.000Z",
            detail: "completed",
            blockers: [],
            toolNames: []
          }]
        };
      } }
    };
    const twoSyncRegistry = {
      ...registry(),
      syncs: [
        ...registry().syncs,
        { ...registry().syncs[0]!, id: "sync-heavy-two", name: "Heavy sync two" }
      ]
    };

    const plan = await runConnectorBackedDataConnectionSyncs(twoSyncRegistry, [adapter], {
      syncIds: ["sync-heavy", "sync-heavy-two"],
      dryRun: true
    }, {
      budget: {
        maxConnectorCalls: 1
      },
      now: () => "2026-06-01T00:00:00.000Z",
      randomId: () => "budget-blocked-run"
    });

    assert.equal(calls.length, 1);
    assert.equal(plan?.summary.completed, 1);
    assert.equal(plan?.summary.blocked, 1);
    assert.equal(plan?.runs[1]?.status, "blocked");
    assert.match(plan?.runs[1]?.detail ?? "", /connector call budget exceeded: 2\/1/i);
    assert.deepEqual(plan?.snapshots[1]?.blockers, ["Data Connection connector call budget exceeded: 2/1."]);
  });

  it("keeps configured source runtimes isolated when selected syncs share a source type", async () => {
    const calls: string[] = [];
    const base = registry();
    const sourceIds = ["source-weather-wind", "source-weather-rain"];
    const multiSourceRegistry: DataConnectionRegistryResponse = {
      ...base,
      sources: sourceIds.map((sourceId) => ({
        ...base.sources[0]!,
        id: sourceId,
        name: sourceId,
        syncIds: [`${sourceId}:sync`]
      })),
      syncs: sourceIds.map((sourceId) => ({
        ...base.syncs[0]!,
        id: `${sourceId}:sync`,
        sourceId,
        name: `${sourceId} sync`
      })),
      summary: { ...base.summary, sources: 2, syncs: 2 }
    };
    const instanceAdapter = (sourceId: string): DataConnectionConnectorAdapter => ({
      manifest: { ...manifest(["runSync"]), id: `heavy.connector.${sourceId}` },
      sourceIds: [sourceId],
      catalog: () => emptyCatalog(),
      sync: {
        run: (request) => {
          calls.push(sourceId);
          const finishedAt = "2026-06-01T00:00:01.000Z";
          return {
            ok: true,
            kind: "data_connection_connector_response",
            generatedAt: finishedAt,
            connectorId: request.connectorId,
            sourceTypeId: request.sourceTypeId,
            operation: "runSync",
            diagnostics: [],
            runs: [{
              runId: `${sourceId}:run`,
              syncId: request.syncIds[0] ?? "unknown",
              syncName: `${sourceId} sync`,
              sourceId,
              sourceName: sourceId,
              status: "completed",
              mode: "manual",
              target: "object-store",
              dryRun: request.dryRun ?? false,
              rows: 1,
              startedAt: "2026-06-01T00:00:00.000Z",
              finishedAt,
              detail: `${sourceId} completed`,
              blockers: [],
              toolNames: []
            }]
          };
        }
      }
    });

    const response = await runConnectorBackedDataConnectionSyncs(
      multiSourceRegistry,
      sourceIds.map(instanceAdapter),
      { syncIds: multiSourceRegistry.syncs.map((sync) => sync.id), dryRun: false }
    );

    assert.deepEqual(calls, sourceIds);
    assert.deepEqual(response.runs.map((run) => run.sourceId), sourceIds);
    assert.deepEqual(response.runs.map((run) => run.runId), sourceIds.map((sourceId) => `${sourceId}:run`));
  });

  it("runs saved-source virtual sync ids through the underlying connector sync id", async () => {
    const calls: DataConnectionConnectorRunSyncRequest[] = [];
    const adapter: DataConnectionConnectorAdapter = {
      manifest: manifest(["runSync"]),
      catalog: () => emptyCatalog(),
      sync: { run: (request) => {
        calls.push(request);
        return {
          ok: true,
          kind: "data_connection_connector_response",
          generatedAt: "2026-06-01T00:00:00.000Z",
          connectorId: request.connectorId,
          sourceTypeId: request.sourceTypeId,
          operation: "runSync",
          diagnostics: [],
          runs: [{
            runId: "vendor-run",
            syncId: "sync-heavy",
            syncName: "Heavy sync",
            sourceId: "source-heavy",
            sourceName: "Heavy source",
            status: "completed",
            mode: "manual",
            target: "object-store",
            dryRun: true,
            rows: 1,
            startedAt: "2026-06-01T00:00:00.000Z",
            finishedAt: "2026-06-01T00:00:00.000Z",
            detail: "Vendor runtime completed.",
            blockers: [],
            toolNames: ["heavy-runtime"]
          }]
        };
      } }
    };
    const virtualRegistry = registryWithSavedSource();

    const plan = await runConnectorBackedDataConnectionSyncs(virtualRegistry, [adapter], {
      syncIds: ["saved-heavy-source:sync-heavy"],
      objectRefs: ["tracker:4322"],
      dryRun: true
    });

    assert.deepEqual(calls[0]?.syncIds, ["sync-heavy"]);
    assert.deepEqual(calls[0]?.objectRefs, ["tracker:4322"]);
    assert.equal(plan?.summary.completed, 1);
    assert.equal(plan?.runs[0]?.syncId, "saved-heavy-source:sync-heavy");
    assert.equal(plan?.runs[0]?.sourceId, "saved-heavy-source");
    assert.equal(plan?.snapshots[0]?.syncId, "saved-heavy-source:sync-heavy");
    assert.equal(plan?.snapshots[0]?.sourceId, "saved-heavy-source");
  });

  it("deduplicates connector planning diagnostics across multiple sync ids", async () => {
    const calls: DataConnectionConnectorPlanSyncRequest[] = [];
    const adapter: DataConnectionConnectorAdapter = {
      manifest: manifest(["planSync"]),
      catalog: () => emptyCatalog(),
      sync: { plan: (request) => {
        calls.push(request);
        return {
          ok: true,
          kind: "data_connection_connector_response",
          generatedAt: "2026-06-01T00:00:00.000Z",
          connectorId: request.connectorId,
          sourceTypeId: request.sourceTypeId,
          operation: "planSync",
          diagnostics: [{
            severity: "warning",
            code: "windchill.profile_entity_set_missing",
            target: "ProdMgmt/PartUses",
            message: "ProdMgmt/PartUses is not listed in live Windchill WRS metadata."
          }],
          plans: ["sync-heavy", "sync-heavy-two"].map((syncId) => ({
            syncId,
            sourceId: "source-heavy",
            name: "Heavy planned sync",
            mode: "manual",
            target: "object-store",
            objectRefs: request.objectRefs,
            blockers: []
          }))
        };
      } }
    };
    const twoSyncRegistry = {
      ...registry(),
      syncs: [
        ...registry().syncs,
        { ...registry().syncs[0]!, id: "sync-heavy-two", name: "Heavy sync two" }
      ]
    };

    const response = await planConnectorBackedDataConnectionSyncs(twoSyncRegistry, [adapter], {
      syncIds: ["sync-heavy", "sync-heavy-two"]
    });

    assert.equal(response.ok, true);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0]?.objectRefs, []);
    assert.deepEqual(response.plans.map((plan) => plan.syncId), ["sync-heavy", "sync-heavy-two"]);
    assert.equal(response.diagnostics.length, 1);
    assert.equal(response.diagnostics[0]?.target, "ProdMgmt/PartUses");
  });

  it("keeps connector planning transaction types isolated per sync contract", async () => {
    const calls: DataConnectionConnectorPlanSyncRequest[] = [];
    const adapter: DataConnectionConnectorAdapter = {
      manifest: manifest(["planSync"]),
      capabilityContracts: [{
        kind: "batch_sync",
        availability: "available",
        operations: ["planSync"],
        workerTypes: ["foundry_worker"],
        targetKinds: ["dataset"],
        transactionTypes: ["snapshot", "append"]
      }],
      catalog: () => emptyCatalog(),
      sync: { plan: (request) => {
        calls.push(request);
        return {
          ok: true,
          kind: "data_connection_connector_response",
          generatedAt: "2026-06-01T00:00:00.000Z",
          connectorId: request.connectorId,
          sourceTypeId: request.sourceTypeId,
          operation: "planSync",
          diagnostics: [],
          plans: [{
            syncId: request.transactionType === "append" ? "sync-heavy-append" : "sync-heavy",
            sourceId: "source-heavy",
            name: request.transactionType === "append" ? "Heavy append sync" : "Heavy sync",
            mode: "manual" as const,
            transactionType: request.transactionType,
            target: "object-store",
            objectRefs: request.objectRefs,
            blockers: []
          }]
        };
      } }
    };
    const base = registry();
    const mixedRegistry: DataConnectionRegistryResponse = {
      ...base,
      syncs: [
        { ...base.syncs[0]!, transactionType: "snapshot" },
        {
          ...base.syncs[0]!,
          id: "sync-heavy-append",
          name: "Heavy append sync",
          transactionType: "append"
        }
      ],
      sources: [{
        ...base.sources[0]!,
        syncIds: ["sync-heavy", "sync-heavy-append"]
      }],
      summary: { ...base.summary, syncs: 2 }
    };

    const response = await planConnectorBackedDataConnectionSyncs(mixedRegistry, [adapter], {
      syncIds: ["sync-heavy", "sync-heavy-append"]
    });

    assert.equal(response.ok, true);
    assert.equal(calls.length, 2);
    assert.deepEqual(calls.map((call) => call.transactionType), ["snapshot", "append"]);
    assert.deepEqual(response.plans.map((plan) => plan.transactionType), ["snapshot", "append"]);
  });

  it("fails closed before dispatching a transaction type outside the connector contract", async () => {
    let planCalls = 0;
    let runCalls = 0;
    const adapter: DataConnectionConnectorAdapter = {
      manifest: manifest(["planSync", "runSync"]),
      capabilityContracts: [{
        kind: "batch_sync",
        availability: "available",
        operations: ["planSync", "runSync"],
        workerTypes: ["foundry_worker"],
        targetKinds: ["dataset"],
        transactionTypes: ["snapshot"]
      }, {
        kind: "cdc_sync",
        availability: "planned",
        operations: ["planSync", "runSync"],
        workerTypes: ["foundry_worker"],
        targetKinds: ["stream"],
        transactionTypes: ["append"]
      }],
      catalog: () => emptyCatalog(),
      sync: {
        plan: () => {
          planCalls += 1;
          throw new Error("unsupported transaction was dispatched");
        },
        run: () => {
          runCalls += 1;
          throw new Error("unsupported transaction was dispatched");
        }
      }
    };
    const base = registry();
    const updateRegistry: DataConnectionRegistryResponse = {
      ...base,
      syncs: [{ ...base.syncs[0]!, transactionType: "update" }]
    };

    const planned = await planConnectorBackedDataConnectionSyncs(updateRegistry, [adapter], {
      syncIds: ["sync-heavy"]
    });
    assert.equal(planned.ok, false);
    assert.equal(planCalls, 0);
    assert.match(planned.plans[0]?.blockers[0] ?? "", /does not support UPDATE/);
    assert.equal(planned.plans[0]?.transactionType, "update");

    const run = await runConnectorBackedDataConnectionSyncs(updateRegistry, [adapter], {
      syncIds: ["sync-heavy"],
      dryRun: false
    });
    assert.equal(run.summary.blocked, 1);
    assert.equal(runCalls, 0);
    assert.match(run.runs[0]?.blockers[0] ?? "", /does not support UPDATE/);

    const appendRegistry: DataConnectionRegistryResponse = {
      ...base,
      syncs: [{ ...base.syncs[0]!, transactionType: "append" }]
    };
    const plannedAppend = await planConnectorBackedDataConnectionSyncs(appendRegistry, [adapter], {
      syncIds: ["sync-heavy"]
    });
    assert.equal(plannedAppend.ok, false);
    assert.equal(planCalls, 0);
    assert.match(plannedAppend.plans[0]?.blockers[0] ?? "", /does not support APPEND/);

    const runAppend = await runConnectorBackedDataConnectionSyncs(appendRegistry, [adapter], {
      syncIds: ["sync-heavy"],
      dryRun: false
    });
    assert.equal(runAppend.summary.blocked, 1);
    assert.equal(runCalls, 0);
    assert.match(runAppend.runs[0]?.blockers[0] ?? "", /does not support APPEND/);
  });

  it("defaults adapters without an executable transaction contract to snapshot-only", async () => {
    let planCalls = 0;
    const adapter: DataConnectionConnectorAdapter = {
      manifest: manifest(["planSync"]),
      catalog: () => emptyCatalog(),
      sync: {
        plan: () => {
          planCalls += 1;
          throw new Error("implicit append was dispatched");
        }
      }
    };
    const base = registry();
    const appendRegistry: DataConnectionRegistryResponse = {
      ...base,
      syncs: [{ ...base.syncs[0]!, transactionType: "append" }]
    };

    const response = await planConnectorBackedDataConnectionSyncs(appendRegistry, [adapter], {
      syncIds: ["sync-heavy"]
    });

    assert.equal(response.ok, false);
    assert.equal(planCalls, 0);
    assert.match(response.plans[0]?.blockers[0] ?? "", /does not support APPEND/);
    assert.match(response.plans[0]?.blockers[0] ?? "", /Supported transaction types: SNAPSHOT/);
  });

  it("does not promote connector warning diagnostics to completed run blockers", async () => {
    const adapter: DataConnectionConnectorAdapter = {
      manifest: manifest(["runSync"]),
      catalog: () => emptyCatalog(),
      sync: { run: (request) => ({
        ok: true,
        kind: "data_connection_connector_response",
        generatedAt: "2026-06-01T00:00:00.000Z",
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "runSync",
        diagnostics: [{
          severity: "warning",
          code: "windchill.wrs_endpoint_not_found",
          message: "Windchill WRS returned HTTP 404 for ProdMgmt/PartUses/$count.",
          target: "ProdMgmt/PartUses"
        }],
        runs: [{
          runId: "vendor-run",
          syncId: "sync-heavy",
          syncName: "Heavy sync",
          sourceId: "source-heavy",
          sourceName: "Heavy source",
          status: "completed",
          mode: "manual",
          target: "object-store",
          dryRun: request.dryRun ?? true,
          rows: 13,
          startedAt: "2026-06-01T00:00:00.000Z",
          finishedAt: "2026-06-01T00:00:00.000Z",
          detail: "Completed with one optional entity set unavailable.",
          blockers: [],
          toolNames: ["heavy-runtime"],
          artifacts: [{
            artifactId: "heavy:parts",
            kind: "sample_table",
            name: "Parts sample",
            entityRef: "entityset:ProdMgmt/Parts",
            fields: [{ name: "Number", type: "CHAR", origin: "Heavy", linked: 1 }],
            rows: [["P-1000"]],
            rowCount: 13,
            truncated: true,
            generatedAt: "2026-06-01T00:00:00.000Z"
          }]
        }]
      }) }
    };

    const plan = await runConnectorBackedDataConnectionSyncs(registry(), [adapter], {
      syncIds: ["sync-heavy"],
      dryRun: true
    });

    assert.equal(plan?.summary.completed, 1);
    assert.equal(plan?.summary.blocked, 0);
    assert.deepEqual(plan?.runs[0]?.blockers, []);
    assert.equal(plan?.snapshots[0]?.status, "completed");
    assert.deepEqual(plan?.snapshots[0]?.blockers, []);
    assert.equal(plan?.snapshots[0]?.artifacts?.[0]?.entityRef, "entityset:ProdMgmt/Parts");
  });

  it("blocks live syncs when a connector returns a truncated artifact", async () => {
    const adapter: DataConnectionConnectorAdapter = {
      manifest: manifest(["runSync"]),
      catalog: () => emptyCatalog(),
      sync: { run: (request) => ({
        ok: true,
        kind: "data_connection_connector_response",
        generatedAt: "2026-06-01T00:00:00.000Z",
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "runSync",
        diagnostics: [],
        runs: [{
          runId: "vendor-live-truncated-run",
          syncId: "sync-heavy",
          syncName: "Heavy sync",
          sourceId: "source-heavy",
          sourceName: "Heavy source",
          status: "completed",
          mode: "manual",
          target: "object-store",
          dryRun: false,
          rows: 13,
          startedAt: "2026-06-01T00:00:00.000Z",
          finishedAt: "2026-06-01T00:00:00.000Z",
          detail: "Completed with a truncated artifact.",
          blockers: [],
          toolNames: ["heavy-runtime"],
          artifacts: [{
            artifactId: "heavy:parts:truncated",
            kind: "snapshot_table",
            name: "Parts snapshot",
            entityRef: "entityset:ProdMgmt/Parts",
            fields: [{ name: "Number", type: "CHAR", origin: "Heavy", linked: 1 }],
            rows: [["P-1000"]],
            rowCount: 13,
            truncated: true,
            generatedAt: "2026-06-01T00:00:00.000Z"
          }]
        }]
      }) }
    };

    const plan = await runConnectorBackedDataConnectionSyncs(registry(), [adapter], {
      syncIds: ["sync-heavy"],
      dryRun: false
    });

    assert.equal(plan.summary.completed, 0);
    assert.equal(plan.summary.blocked, 1);
    assert.match(plan.runs[0]?.blockers[0] ?? "", /truncated/i);
    assert.equal(plan.runs[0]?.artifacts?.length ?? 0, 0);
    assert.equal(plan.snapshots[0]?.status, "blocked");
    assert.equal(plan.snapshots[0]?.artifacts?.length ?? 0, 0);
  });

  it("blocks live syncs when an authoritative artifact row count disagrees with its rows", async () => {
    const adapter: DataConnectionConnectorAdapter = {
      manifest: manifest(["runSync"]),
      catalog: () => emptyCatalog(),
      sync: { run: (request) => ({
        ok: true,
        kind: "data_connection_connector_response",
        generatedAt: "2026-06-01T00:00:00.000Z",
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "runSync",
        diagnostics: [],
        runs: [{
          runId: "vendor-live-inconsistent-count-run",
          syncId: "sync-heavy",
          syncName: "Heavy sync",
          sourceId: "source-heavy",
          sourceName: "Heavy source",
          status: "completed",
          mode: "manual",
          target: "object-store",
          dryRun: false,
          rows: 13,
          startedAt: "2026-06-01T00:00:00.000Z",
          finishedAt: "2026-06-01T00:00:00.000Z",
          detail: "Completed with an inconsistent artifact count.",
          blockers: [],
          toolNames: ["heavy-runtime"],
          artifacts: [{
            artifactId: "heavy:parts:inconsistent-count",
            kind: "snapshot_table",
            name: "Parts snapshot",
            entityRef: "entityset:ProdMgmt/Parts",
            fields: [{ name: "Number", type: "CHAR", origin: "Heavy", linked: 1 }],
            rows: [["P-1000"]],
            rowCount: 13,
            truncated: false,
            generatedAt: "2026-06-01T00:00:00.000Z"
          }]
        }]
      }) }
    };

    const plan = await runConnectorBackedDataConnectionSyncs(registry(), [adapter], {
      syncIds: ["sync-heavy"],
      dryRun: false
    });

    assert.equal(plan.summary.completed, 0);
    assert.equal(plan.summary.blocked, 1);
    assert.match(plan.runs[0]?.blockers[0] ?? "", /rowCount inconsistent/i);
    assert.equal(plan.runs[0]?.artifacts?.length ?? 0, 0);
    assert.equal(plan.snapshots[0]?.status, "blocked");
    assert.equal(plan.snapshots[0]?.artifacts?.length ?? 0, 0);
  });

  it("accepts a reference-backed artifact whose declared and stored row counts agree", async () => {
    const adapter: DataConnectionConnectorAdapter = {
      manifest: manifest(["runSync"]),
      catalog: () => emptyCatalog(),
      sync: { run: (request) => ({
        ok: true,
        kind: "data_connection_connector_response",
        generatedAt: "2026-06-01T00:00:00.000Z",
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "runSync",
        diagnostics: [],
        runs: [{
          runId: "vendor-live-reference-count-run",
          syncId: "sync-heavy",
          syncName: "Heavy sync",
          sourceId: "source-heavy",
          sourceName: "Heavy source",
          status: "completed",
          mode: "manual",
          target: "object-store",
          dryRun: false,
          rows: 13,
          startedAt: "2026-06-01T00:00:00.000Z",
          finishedAt: "2026-06-01T00:00:00.000Z",
          detail: "Completed through a reference-backed artifact.",
          blockers: [],
          toolNames: ["heavy-runtime"],
          artifacts: [{
            artifactId: "heavy:parts:reference-count",
            kind: "snapshot_table",
            name: "Parts snapshot",
            entityRef: "entityset:ProdMgmt/Parts",
            fields: [{ name: "Number", type: "CHAR", origin: "Heavy", linked: 1 }],
            rowDataReference: {
              kind: "platform_blob_ndjson_rows",
              version: 1,
              blobRef: "blob:heavy:parts:reference-count",
              sha256: "a".repeat(64),
              sizeBytes: 512,
              rowCount: 13,
              mediaType: "application/x-ndjson",
              encoding: "utf-8"
            },
            rowCount: 13,
            truncated: false,
            generatedAt: "2026-06-01T00:00:00.000Z"
          }]
        }]
      }) }
    };

    const plan = await runConnectorBackedDataConnectionSyncs(registry(), [adapter], {
      syncIds: ["sync-heavy"],
      dryRun: false
    });

    assert.equal(plan.summary.completed, 1);
    assert.equal(plan.summary.blocked, 0);
    assert.equal(plan.runs[0]?.artifacts?.[0]?.rowDataReference?.rowCount, 13);
  });

  it("returns a blocked run when no connector can handle sync execution", async () => {
    const response = await runConnectorBackedDataConnectionSyncs(registry(), [{
        manifest: manifest(["testConnection"]),
        catalog: () => emptyCatalog()
      }], {
        syncIds: ["sync-heavy"]
      });

    assert.equal(response.summary.completed, 0);
    assert.equal(response.summary.blocked, 1);
    assert.match(response.runs[0]?.detail ?? "", /No connector sync runtime/i);
  });
});

function manifest(operations: DataConnectionConnectorAdapter["manifest"]["operations"]): DataConnectionConnectorAdapter["manifest"] {
  return {
    id: "heavy.connector",
    sourceTypeId: "heavy-source",
    name: "Heavy connector",
    vendor: "Heavy Vendor",
    family: "PLM",
    protocol: "vendor-sdk",
    version: "0.1.0",
    status: "beta",
    capabilities: operations.map((operation) => operation === "runSync" ? "run_sync" : operation === "planSync" ? "plan_sync" : "test_connection"),
    operations,
    auth: { mode: "local_runtime", secretRefRequired: true, fields: [] },
    runtime: {
      placement: "connector_service",
      adapterId: "heavy.connector",
      serviceName: "heavy-connector-runtime"
    },
    tags: ["heavy"],
    governance: {
      dataClassification: ["engineering"],
      networkPolicy: "Vendor runtime network.",
      writebackPolicy: "Read-only.",
      auditEvents: operations.map((operation) => `connector.${operation}`)
    }
  };
}

function registry(): DataConnectionRegistryResponse {
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt: "2026-06-01T00:00:00.000Z",
    version: "test",
    summary: { sources: 1, syncs: 1, agents: 0, webhooks: 0, ready: 2, partial: 0, blocked: 0, planned: 0 },
    sources: [{
      id: "source-heavy",
      name: "Heavy source",
      kind: "heavy-source",
      status: "ready",
      runtime: "external_http",
      system: "Heavy Vendor",
      description: "Heavy source",
      owner: "connector-team",
      authMode: "local_runtime",
      ontologyDataSources: ["heavy-dataset"],
      capabilities: [],
      syncIds: ["sync-heavy"],
      agentIds: [],
      webhookIds: [],
      health: { configured: true, diagnostics: [] }
    }],
    sourceInstances: [],
    syncs: [{
      id: "sync-heavy",
      sourceId: "source-heavy",
      name: "Heavy sync",
      mode: "manual",
      status: "ready",
      target: "object-store",
      description: "Heavy sync",
      schedule: "manual",
      rows: 42,
      tools: ["heavy-runtime"],
      blockers: []
    }],
    agents: [],
    webhooks: [],
    configuration: {
      configured: true,
      root: "test",
      mode: "configured_overlay",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: { credentialStorage: "test", writebackPolicy: "read-only", audit: [] },
    gaps: [],
    nextActions: []
  };
}

function registryWithSavedSource(): DataConnectionRegistryResponse {
  const base = registry();
  return {
    ...base,
    sources: [
      ...base.sources,
      {
        ...base.sources[0]!,
        id: "saved-heavy-source",
        name: "Saved heavy source",
        objectRefs: ["tracker:4322"],
        syncIds: ["saved-heavy-source:sync-heavy"]
      }
    ],
    syncs: [
      ...base.syncs,
      {
        ...base.syncs[0]!,
        id: "saved-heavy-source:sync-heavy",
        sourceId: "saved-heavy-source",
        objectRefs: ["tracker:4322"]
      }
    ],
    summary: {
      ...base.summary,
      sources: base.sources.length + 1,
      syncs: base.syncs.length + 1
    }
  };
}

function emptyCatalog(): ReturnType<DataConnectionConnectorAdapter["catalog"]> {
  return {
    sourceTypes: [],
    sources: [],
    syncs: [],
    agents: [],
    webhooks: [],
    governance: { credentialStorage: "test", writebackPolicy: "read-only", audit: [] }
  };
}
