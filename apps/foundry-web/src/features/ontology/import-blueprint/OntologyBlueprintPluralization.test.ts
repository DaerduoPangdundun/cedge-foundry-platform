import { describe, expect, it } from "vitest";
import { parseOntologyBlueprintImport } from "./OntologyBlueprintImportModel";

describe("ontology blueprint plural display names", () => {
  it("keeps a mixed-language display name unchanged when no plural is declared", () => {
    const projectId = "project-test";
    const preview = parseOntologyBlueprintImport(JSON.stringify({
      projectId,
      policy: {
        publishMode: "draft_then_approval",
        productionWriteback: false
      },
      objects: [{
        apiName: "StraitrepSector",
        displayName: "STRAITREP 扇区",
        primaryKey: "sectorId",
        titleProperty: "sectorId",
        properties: [{
          id: "sectorId",
          label: "Sector ID",
          type: "string",
          required: true,
          sourceField: "sectorId"
        }],
        source: {
          kind: "pipeline_output",
          outputName: "straitrepSector",
          deploymentStatus: "deployed",
          dataClass: "governed"
        }
      }],
      links: []
    }), { projectId });

    expect(preview.draft.payload.objectTypes).toEqual([
      expect.objectContaining({
        id: "StraitrepSector",
        name: "STRAITREP 扇区",
        pluralName: "STRAITREP 扇区"
      })
    ]);
  });

  it("creates complete relationship-side metadata from object display names", () => {
    const projectId = "project-test";
    const source = (outputName: string) => ({
      kind: "pipeline_output",
      outputName,
      deploymentStatus: "deployed",
      dataClass: "governed"
    });
    const object = (apiName: string, displayName: string, pluralDisplayName: string) => ({
      apiName,
      displayName,
      pluralDisplayName,
      primaryKey: "id",
      titleProperty: "id",
      properties: [{ id: "id", label: "ID", type: "string", required: true, sourceField: "id" }],
      source: source(apiName)
    });
    const preview = parseOntologyBlueprintImport(JSON.stringify({
      projectId,
      policy: { publishMode: "draft_then_approval", productionWriteback: false },
      objects: [
        object("SchoolFamilyProfile", "School Family Profile", "School Family Profiles"),
        object("InternationalSchoolApplication", "International School Application", "International School Applications")
      ],
      links: [{
        apiName: "FamilyHasApplications",
        displayName: "Family has applications",
        sourceObject: "SchoolFamilyProfile",
        sourceProperty: "id",
        targetObject: "InternationalSchoolApplication",
        targetProperty: "id",
        cardinality: "one-to-many"
      }]
    }), { projectId });

    expect(preview.draft.payload.links).toEqual([
      expect.objectContaining({
        fromSide: {
          objectTypeId: "SchoolFamilyProfile",
          displayName: "International School Application",
          pluralDisplayName: "International School Applications",
          apiName: "familyHasApplications",
          visibility: "normal"
        },
        toSide: {
          objectTypeId: "InternationalSchoolApplication",
          displayName: "School Family Profile",
          pluralDisplayName: "School Family Profiles",
          apiName: "inverseFamilyHasApplications",
          visibility: "normal"
        }
      })
    ]);
  });
});
