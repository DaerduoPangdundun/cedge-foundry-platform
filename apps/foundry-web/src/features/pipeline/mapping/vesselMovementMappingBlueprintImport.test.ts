import { describe, expect, it } from "vitest";
import { parsePipelineMappingBlueprintImport } from "./pipelineMappingBlueprintImport";

const projectId = "project-singapore-maritime-operations-english-86949451";
const pipelineId = `${projectId}-data-pipeline-machinery-port-call`;
const sourceId = `data-connection-${projectId}-source-en-oceans-x-vessel-movements`;

describe("vessel movement Machinery mapping blueprint", () => {
  it("requires the three official process-object outputs", () => {
    const preview = parsePipelineMappingBlueprintImport(
      JSON.stringify({
        schemaVersion: 1,
        mappingKind: "vessel_movements",
        projectId,
        pipelineId,
        resourceType: "data-pipeline",
        name: "OCEANS-X Machinery port-call process",
        dataClass: "licensed",
        projectionDefaults: { portId: "SGSIN", sourceTimeZoneOffset: "+08:00" },
        freshnessPolicy: {
          timestampField: "movementStartDateTime",
          maxObservationAgeMinutes: 43_200,
          onStale: "block_production_publish",
        },
        inputs: [
          {
            sourceId,
            requiredFields: [
              "vesselParticulars",
              "movementStartDateTime",
              "movementEndDateTime",
              "movementStatus",
              "movementType",
              "locationFrom",
              "locationTo",
            ],
          },
        ],
        outputs: [
          output("vessel_identity", "Vessel", "vesselId"),
          output("port_call_process", "PortCall", "portCallId"),
          output("process_log", "PortCallProcessLog", "logId"),
        ],
      }),
      { projectId, pipelineId, existingSourceIds: [sourceId] },
    );

    expect(preview).toMatchObject({
      targetObjectTypeId: "Vessel + PortCall + PortCallProcessLog",
      primaryKeyColumnKey: "vesselId + portCallId + logId",
      summary: { inputs: 1, outputs: 3 },
      canCreateDraft: true,
    });
  });
});

function output(
  role: string,
  objectTypeId: string,
  primaryKeyColumnKey: string,
) {
  return {
    sourceId,
    outputName: `sg_oceansx_machinery_${role}`,
    role,
    objectTypeId,
    primaryKeyColumnKey,
    deploymentStatus: "prepared_not_deployed",
  };
}
