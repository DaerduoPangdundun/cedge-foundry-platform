import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { FoundryConfigDraftRecord } from "./foundry_config_types.js";
import { listFoundryConfigPublishedHistory } from "./foundry_config_published_history.js";

describe("Foundry Config published history", () => {
  it("fails closed when the immutable history cursor does not advance", async () => {
    const repeatedPage = Array.from({ length: 500 }, (_, index): FoundryConfigDraftRecord => ({
      draftId: `history-stalled-${String(index).padStart(3, "0")}`,
      kind: "ontology_object_type",
      title: `History ${index}`,
      status: "published",
      payload: {},
      notes: [],
      createdAt: "2026-07-22T00:00:00.000Z",
      createdBy: "admin",
      updatedAt: "2026-07-22T00:00:00.000Z",
      publishedAt: "2026-07-22T00:00:00.000Z",
      publishedBy: "admin",
      publishedVersion: "v1"
    }));

    await assert.rejects(
      listFoundryConfigPublishedHistory({
        listPublishedDrafts: async () => repeatedPage
      }),
      /published history pagination cursor did not advance/
    );
  });

  it("fails before retaining more than the configured source-record budget", async () => {
    const page = Array.from({ length: 500 }, (_, index): FoundryConfigDraftRecord => ({
      draftId: `history-bounded-${String(index).padStart(3, "0")}`,
      kind: "workspace",
      title: `History ${index}`,
      status: "published",
      payload: {},
      notes: [],
      createdAt: "2026-07-22T00:00:00.000Z",
      createdBy: "admin",
      updatedAt: "2026-07-22T00:00:00.000Z",
      publishedAt: "2026-07-22T00:00:00.000Z",
      publishedBy: "admin"
    }));

    await assert.rejects(
      listFoundryConfigPublishedHistory(
        { listPublishedDrafts: async () => page },
        {},
        { maxRecords: 100 }
      ),
      /published history exceeds the configured 100-record read budget/
    );
  });
});
