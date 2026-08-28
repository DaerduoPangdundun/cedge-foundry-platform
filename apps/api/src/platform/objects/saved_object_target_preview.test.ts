import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformObjectRecord } from "../../core/runtime/platform_runtime_services.js";
import { savedObjectTargetPreview } from "./saved_object_target_preview.js";

describe("saved object target preview", () => {
  it("keeps normalized Windchill target fields for governed execution", () => {
    const records: PlatformObjectRecord[] = [{
      objectTypeId: "WindchillDocument",
      objectId: "0000000085",
      displayName: "CREO document",
      properties: {
        number: "0000000085",
        name: "CREO document",
        state: "In Work",
        version: "A.10",
        rawType: "#PTC.DocMgmt.Document",
        ignoredLargeField: "do not include"
      }
    }];

    const preview = savedObjectTargetPreview(records);

    assert.deepEqual(preview[0]?.properties, {
      number: "0000000085",
      name: "CREO document",
      state: "In Work",
      version: "A.10"
    });
  });
});
