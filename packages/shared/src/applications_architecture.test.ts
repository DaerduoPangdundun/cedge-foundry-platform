import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("application situation-scope contracts contain no domain or deployment identifiers", () => {
  const source = readFileSync(new URL("./applications.ts", import.meta.url), "utf8");
  for (const forbidden of [
    "AquacultureFarm",
    "CultureUnit",
    "ShrimpBatch",
    "WaterQualityReading",
    "DEMO-",
    "project-singapore",
    "culture-unit-farm",
    "harvest-plan-customer-order"
  ]) {
    assert.equal(source.includes(forbidden), false, `shared application contract must not contain ${forbidden}`);
  }
});
