import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolvePlatformObjectEventReplayAdapter } from "./platform_object_event_replay_adapters.js";

const sourceContract = {
  version: 1 as const,
  licence: {
    policyId: "test-operational-replay",
    grantId: "grant-test",
    validFrom: "2026-01-01T00:00:00.000Z",
    validUntil: "2099-01-01T00:00:00.000Z"
  },
  retention: {
    policyId: "test-replay-retention",
    mode: "append_only" as const,
    retentionStartColumnKey: "retentionStartAt",
    minimumRetentionDays: 1
  }
};

describe("platform event replay adapter registry", () => {
  it("deterministically stages full-state changes without publishing future events", () => {
    const declaration = {
      mode: "change_log" as const,
      payloadMode: "full_object_state" as const,
      eventTimeColumnKey: "eventAt",
      completenessWatermarkColumnKey: "watermarkAt",
      objectIdentityColumnKeys: ["assetId"],
      sequenceColumnKey: "sequence",
      operationColumnKey: "operation",
      allowedUse: "operational_replay" as const,
      sourceContract
    };
    const adapter = resolvePlatformObjectEventReplayAdapter(declaration);
    assert.ok(adapter);
    const staging = adapter.stage({
      planDigest: "plan-one",
      requestedAt: "2026-07-20T12:00:00.000Z",
      declaration,
      columns: ["assetId", "eventAt", "watermarkAt", "sequence", "operation"].map((key) => ({ key })),
      rows: [
        ["asset-1", "2026-07-20T00:00:00.000Z", "2026-07-21T00:00:00.000Z", "1", "upsert"],
        ["asset-2", "2026-07-20T01:00:00.000Z", "2026-07-21T00:00:00.000Z", "1", "upsert"],
        ["asset-2", "2026-07-20T02:00:00.000Z", "2026-07-21T00:00:00.000Z", "2", "delete"],
        ["asset-3", "2026-07-21T00:00:00.000Z", "2026-07-21T00:00:00.000Z", "1", "upsert"]
      ]
    });

    assert.deepEqual({
      inputEvents: staging.inputEvents,
      appliedEvents: staging.appliedEvents,
      ignoredFutureEvents: staging.ignoredFutureEvents,
      stagedObjects: staging.stagedObjects,
      upserts: staging.upserts,
      deletes: staging.deletes
    }, { inputEvents: 4, appliedEvents: 3, ignoredFutureEvents: 1, stagedObjects: 1, upserts: 2, deletes: 1 });
    assert.equal(staging.readOnly, true);
    assert.equal(staging.publishExposed, false);
    assert.equal(staging.officialHistoryWritten, false);
  });

  it("does not invent an adapter for domain events", () => {
    assert.equal(resolvePlatformObjectEventReplayAdapter({
      mode: "append_events",
      payloadMode: "domain_event",
      eventTimeColumnKey: "eventAt",
      completenessWatermarkColumnKey: "watermarkAt",
      objectIdentityColumnKeys: ["assetId"],
      allowedUse: "operational_replay",
      sourceContract
    }), undefined);
  });
});
