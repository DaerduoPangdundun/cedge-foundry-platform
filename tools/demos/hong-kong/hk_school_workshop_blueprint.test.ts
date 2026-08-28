import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { normalizeWorkshopDraftPayload } from "../../../packages/shared/src/workshop.js";

const RETIRED_FIELDS = [
  "canvasSections",
  "dataMode",
  "dataSources",
  "hideDividers",
  "layoutDirection",
  "objectVariables",
  "pages",
  "placedWidgets",
  "projectId",
  "purpose",
  "title"
] as const;

describe("Hong Kong school Workshop blueprint", () => {
  it("is a strict canonical module and the deployer has no frontend compatibility dependency", async () => {
    const blueprint = JSON.parse(await readFile(
      new URL("../../../docs/workshop/hk-school-operations-workshop-draft.json", import.meta.url),
      "utf8"
    )) as Record<string, unknown>;
    const normalized = normalizeWorkshopDraftPayload(blueprint, { strict: true });
    assert.equal(normalized.id, "hk-school-operations-workshop");
    assert.equal(normalized.variables.length, 21);
    assert.equal(normalized.widgets.length, 36);
    assert.equal(normalized.layout.pages.length, 7);
    for (const field of RETIRED_FIELDS) assert.equal(Object.hasOwn(blueprint, field), false, field);

    const deployer = await readFile(new URL("./deploy_hk_school_operations_workshop.ts", import.meta.url), "utf8");
    assert.match(deployer, /normalizeWorkshopDraftPayload/);
    assert.doesNotMatch(deployer, /workshopDraftImport|parseWorkshopDraftImport/);
  });
});
