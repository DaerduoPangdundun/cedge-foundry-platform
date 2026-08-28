import { describe, expect, it } from "vitest";
import {
  pipelineGovernedOutputMarkings,
  pipelineMetadataWithDescription,
  pipelineResourceDescription
} from "./pipelineDetailsClient";

describe("pipelineDetailsClient", () => {
  it("reads only the typed Pipeline details description", () => {
    expect(pipelineResourceDescription({
      pipelineDetails: { description: "Governed arrivals pipeline" }
    })).toBe("Governed arrivals pipeline");
    expect(pipelineResourceDescription({ pipelineDetails: "invalid" })).toBe("");
  });

  it("preserves unrelated resource and Pipeline metadata when saving a description", () => {
    expect(pipelineMetadataWithDescription({
      pipelineWorkspace: { localOutputs: [{ id: "output-one" }] },
      pipelineDetails: { ownerTeam: "maritime" }
    }, "  Updated description  ")).toEqual({
      pipelineWorkspace: { localOutputs: [{ id: "output-one" }] },
      pipelineDetails: {
        ownerTeam: "maritime",
        description: "Updated description"
      }
    });
  });

  it("derives only real governed output markings from persisted deployment artifacts", () => {
    expect(pipelineGovernedOutputMarkings({
      pipelineDeployment: {
        artifacts: [
          {
            provenance: {
              security: {
                markings: ["licensed", "oceans-x", "licensed", ""]
              }
            }
          },
          {
            provenance: {
              security: {
                markings: ["source:confirmed"]
              }
            }
          }
        ]
      }
    })).toEqual(["licensed", "oceans-x", "source:confirmed"]);
    expect(pipelineGovernedOutputMarkings({
      pipelineDeployment: { artifacts: [{ provenance: {} }] }
    })).toEqual([]);
  });
});
