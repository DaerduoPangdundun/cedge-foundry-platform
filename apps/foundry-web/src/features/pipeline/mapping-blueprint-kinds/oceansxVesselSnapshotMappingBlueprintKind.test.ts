import { describe, expect, it } from "vitest";
import { readSingaporeFixture } from "../../../../test/singaporeFixturePath";
import { parsePipelineMappingBlueprintImport } from "../mapping/pipelineMappingBlueprintImport";

const BLUEPRINTS = [
  ["sg-oceansx-vessel-position-observation-mapping-blueprint.json", "VesselPositionObservation", "positionObservationId"],
  ["sg-oceansx-vessel-movement-event-mapping-blueprint.json", "VesselMovementEvent", "movementEventId"],
  ["sg-oceansx-vessel-particulars-1-1-mapping-blueprint.json", "Vessel", "vesselId"],
  ["sg-oceansx-vessel-types-mapping-blueprint.json", "VesselType", "vesselTypeCode"]
] as const;

describe("OCEANS-X vessel mapping blueprint import", () => {
  for (const [filename, objectTypeId, primaryKeyColumnKey] of BLUEPRINTS) {
    it(`accepts ${filename} when its governed Source exists`, () => {
      const text = readSingaporeFixture("data", "pipeline", filename);
      const blueprint = JSON.parse(text) as {
        projectId: string;
        pipelineId: string;
        inputs: Array<{ sourceId: string }>;
      };
      const preview = parsePipelineMappingBlueprintImport(text, {
        projectId: blueprint.projectId,
        pipelineId: blueprint.pipelineId,
        existingSourceIds: [blueprint.inputs[0]!.sourceId]
      });

      expect(preview).toMatchObject({
        targetObjectTypeId: objectTypeId,
        primaryKeyColumnKey,
        canCreateDraft: true,
        missingSourceIds: []
      });
    });
  }

  it("fails closed when the project Source is unavailable", () => {
    const text = readSingaporeFixture(
      "data",
      "pipeline",
      "sg-oceansx-vessel-types-mapping-blueprint.json"
    );
    const blueprint = JSON.parse(text) as { projectId: string; pipelineId: string; inputs: Array<{ sourceId: string }> };
    const preview = parsePipelineMappingBlueprintImport(text, {
      projectId: blueprint.projectId,
      pipelineId: blueprint.pipelineId,
      existingSourceIds: []
    });

    expect(preview.canCreateDraft).toBe(false);
    expect(preview.missingSourceIds).toEqual([blueprint.inputs[0]!.sourceId]);
  });
});
