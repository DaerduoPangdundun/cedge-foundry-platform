import { describe, expect, it } from "vitest";
import type { PipelineLocalOutputRecord } from "../core/pipelineTypes";
import {
  eventReplayDeclarationFromForm,
  eventReplayFormReady,
  eventReplayFormState
} from "./PipelineEventReplaySourcePanel";

describe("PipelineEventReplaySourcePanel", () => {
  it("derives generic replay fields from the output schema without domain-specific column names", () => {
    const output = outputRecord();
    const form = eventReplayFormState(output);

    expect(form).toMatchObject({
      action: "onboard",
      eventTimeColumnKey: "observedAt",
      completenessWatermarkColumnKey: "completeThrough",
      objectIdentityColumnKeys: "assetKey",
      retentionStartColumnKey: "keepFrom"
    });
  });

  it("requires valid licensing, retention, and change-log operation evidence", () => {
    const output = outputRecord();
    const base = {
      ...eventReplayFormState(output),
      operationColumnKey: "operation",
      licencePolicyId: "licence-policy",
      licenceGrantId: "licence-grant",
      licenceValidFrom: "2026-01-01T00:00:00.000Z",
      licenceValidUntil: "2027-01-01T00:00:00.000Z",
      retentionPolicyId: "retention-policy",
      minimumRetentionDays: 90
    };

    expect(eventReplayFormReady(base, output)).toBe(true);
    expect(eventReplayFormReady({ ...base, licenceValidityMode: "perpetual", licenceValidUntil: "" }, output)).toBe(true);
    expect(eventReplayFormReady({ ...base, licenceValidityMode: "perpetual" }, output)).toBe(false);
    expect(eventReplayFormReady({ ...base, operationColumnKey: "" }, output)).toBe(false);
    expect(eventReplayFormReady({ ...base, licenceValidUntil: "2025-01-01T00:00:00.000Z" }, output)).toBe(false);
    expect(eventReplayFormReady({ ...base, minimumRetentionDays: 0 }, output)).toBe(false);
    expect(eventReplayDeclarationFromForm({ ...base, objectIdentityColumnKeys: "assetKey, assetKey" }).objectIdentityColumnKeys).toEqual(["assetKey"]);
  });
});

function outputRecord(): PipelineLocalOutputRecord {
  return {
    id: "local-output:generic-events",
    sourceNodeId: "source-one",
    targetName: "generic_events",
    createdAt: "2026-07-21T00:00:00.000Z",
    preview: {
      kind: "tabular",
      fileName: "generic_events.csv",
      sizeBytes: 128,
      columns: [
        { key: "assetKey", label: "Asset key", type: "String" },
        { key: "observedAt", label: "Observed at", type: "Timestamp" },
        { key: "completeThrough", label: "Complete through", type: "DateTime" },
        { key: "keepFrom", label: "Keep from", type: "Timestamp" },
        { key: "operation", label: "Operation", type: "String" }
      ],
      rows: [],
      rowCount: 0,
      datasetName: "generic_events"
    }
  };
}
