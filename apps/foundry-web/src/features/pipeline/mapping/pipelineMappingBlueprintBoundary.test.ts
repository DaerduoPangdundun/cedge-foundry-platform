import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

const featureDirectory = new URL("./", import.meta.url);

describe("Pipeline mapping capability boundary", () => {
  it("keeps maritime parsers outside the generic importer", async () => {
    const genericImporter = await readFile(new URL("pipelineMappingBlueprintImport.ts", featureDirectory), "utf8");
    const maritimeCapability = await readFile(
      new URL("../mapping-blueprint-kinds/maritimeMappingBlueprintKinds.ts", featureDirectory),
      "utf8"
    );

    expect(genericImporter).toContain("MARITIME_MAPPING_BLUEPRINT_KIND_PARSERS");
    for (const implementationToken of ["parseVesselArrivals", "parseMaritimeReference"]) {
      expect(genericImporter).not.toContain(implementationToken);
      expect(maritimeCapability).toContain(implementationToken);
    }
    for (const deploymentLiteral of ["SGSIN", "+08:00", "Asia/Singapore"]) {
      expect(maritimeCapability).not.toContain(deploymentLiteral);
    }
  });
});
