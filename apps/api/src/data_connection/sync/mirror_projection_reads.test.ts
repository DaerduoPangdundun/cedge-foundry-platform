import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionSourceMirrorRecord,
  DataConnectionSourceMirrorRunRecord
} from "#shared/data-connection";
import type { DataConnectionAuditPersistence } from "../storage/data_connection_audit_persistence.js";
import { loadPreviousDataConnectionSourceMirrors } from "./mirror_projection_reads.js";

describe("Data Connection previous mirror reads", () => {
  it("deduplicates mirror ids and bounds ordered persistence fanout", async () => {
    let active = 0;
    let peak = 0;
    const started: string[] = [];
    const filters = new Map<string, unknown>();
    const runs = Array.from({ length: 20 }, (_, index) => ({
      mirrorId: `mirror-${index}`,
      projectId: `project-${index}`,
      resourceId: `resource-${index}`,
      resourceType: "data-connection-source"
    } as DataConnectionSourceMirrorRunRecord));
    runs.push({ ...runs[0]!, resourceId: "resource-latest" });

    const audit = {
      getSourceMirror: async (namespace: string, mirrorId: string, filter?: unknown) => {
        assert.equal(namespace, "runtime-one");
        started.push(mirrorId);
        filters.set(mirrorId, filter);
        active += 1;
        peak = Math.max(peak, active);
        await new Promise<void>((resolve) => setTimeout(resolve, 5));
        active -= 1;
        return { mirrorId } as DataConnectionSourceMirrorRecord;
      }
    } satisfies Pick<DataConnectionAuditPersistence, "getSourceMirror">;

    const mirrors = await loadPreviousDataConnectionSourceMirrors(
      "runtime-one",
      runs,
      audit,
      { organizationId: "org-one", spaceId: "space-one" }
    );

    assert.equal(peak, 8);
    assert.equal(started.length, 20);
    assert.deepEqual([...mirrors.keys()], runs.slice(0, 20).map(({ mirrorId }) => mirrorId));
    assert.deepEqual(filters.get("mirror-0"), {
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "project-0",
      resourceId: "resource-latest",
      resourceType: "data-connection-source"
    });
  });
});
