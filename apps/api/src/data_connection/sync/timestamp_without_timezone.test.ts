import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DataConnectionSyncArtifact } from "#shared/data-connection";
import {
  applyDataConnectionTimestampWithoutTimezone,
  isValidDataConnectionTimeZone
} from "./timestamp_without_timezone.js";

function artifact(rows: string[][], type = "TIMESTAMP WITHOUT TIME ZONE"): DataConnectionSyncArtifact {
  return {
    artifactId: "artifact:timestamps",
    kind: "snapshot_table",
    name: "Timestamp sample",
    fields: [
      { name: "event_time", type, origin: "test", linked: 1 },
      { name: "label", type: "VARCHAR", origin: "test", linked: 1 }
    ],
    rows,
    rowCount: rows.length,
    generatedAt: "2026-08-02T00:00:00.000Z"
  };
}

describe("Data Connection timestamp without timezone configuration", () => {
  it("keeps local values as strings when the string mode is selected", () => {
    const projected = applyDataConnectionTimestampWithoutTimezone(artifact([["2026-08-02 09:10:11.123", "a"]]), {
      mode: "string"
    });
    assert.deepEqual(projected.rows, [["2026-08-02 09:10:11.123", "a"]]);
    assert.equal(projected.fields?.[0]?.type, "string");
  });

  it("converts local values to an instant using the configured IANA timezone", () => {
    const projected = applyDataConnectionTimestampWithoutTimezone(artifact([["2026-08-02 09:10:11", "a"]]), {
      mode: "timestamp",
      timezone: "Asia/Shanghai"
    });
    assert.deepEqual(projected.rows, [["2026-08-02T01:10:11.000Z", "a"]]);
    assert.equal(projected.fields?.[0]?.type, "timestamp");
  });

  it("converts local values to epoch milliseconds in long mode", () => {
    const projected = applyDataConnectionTimestampWithoutTimezone(artifact([["2026-08-02T09:10:11.123", "a"]]), {
      mode: "long",
      timezone: "Asia/Shanghai"
    });
    assert.equal(projected.rows?.[0]?.[0], "1785633011123");
    assert.equal(projected.fields?.[0]?.type, "long");
  });

  it("does not reinterpret values that already include a timezone offset", () => {
    const input = artifact([["2026-08-02T01:10:11.000Z", "a"]], "datetime");
    const projected = applyDataConnectionTimestampWithoutTimezone(input, {
      mode: "timestamp",
      timezone: "Asia/Shanghai"
    });
    assert.equal(projected, input);
  });

  it("rejects invalid IANA timezones before a timestamp conversion can be persisted", () => {
    assert.equal(isValidDataConnectionTimeZone("Asia/Shanghai"), true);
    assert.equal(isValidDataConnectionTimeZone("Not/A_Timezone"), false);
    assert.throws(() => applyDataConnectionTimestampWithoutTimezone(artifact([["2026-08-02 09:10:11", "a"]]), {
      mode: "timestamp",
      timezone: "Not/A_Timezone"
    }), /valid IANA timezone/);
  });
});
