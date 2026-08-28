import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const pipelineDirectory = new URL("./", import.meta.url);

test("keeps maritime mapping capability out of the generic blueprint runtime", async () => {
  const genericRuntime = await readFile(new URL("mapping_blueprint.ts", pipelineDirectory), "utf8");
  const maritimeCapability = await readFile(
    new URL("../mapping-blueprint-kinds/maritime_mapping_blueprint.ts", pipelineDirectory),
    "utf8"
  );

  assert.match(genericRuntime, /createMaritimeMappingBlueprintKindHandlers/);
  for (const domainImplementationToken of [
    'kind: "vessel_arrivals"',
    'kind: "maritime_reference"',
    "parseVesselArrivalsBlueprint",
    "parseMaritimeReferenceBlueprint",
    "outputsFromVesselArrivalPreview",
    "outputFromMaritimeReferencePreview"
  ]) {
    assert.equal(
      genericRuntime.includes(domainImplementationToken),
      false,
      `generic mapping runtime must not implement ${domainImplementationToken}`
    );
    assert.equal(
      maritimeCapability.includes(domainImplementationToken),
      true,
      `maritime capability must own ${domainImplementationToken}`
    );
  }

  for (const deploymentLiteral of ["SGSIN", "+08:00", "Asia/Singapore"]) {
    assert.equal(
      maritimeCapability.includes(deploymentLiteral),
      false,
      `maritime capability must read ${deploymentLiteral} from a governed blueprint instead of hard-coding it`
    );
  }
});
