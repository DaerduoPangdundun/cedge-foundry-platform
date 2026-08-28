import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseWorkshopDraftImport } from "./workshopDraftImport";

const projectId = "project-item-5d38fcb6";
const hkObjectTypeIds = [
  "SchoolFamilyProfile",
  "StudentSupportProfile",
  "AdmissionsCommunication",
  "CrmProfileUpdateProposal",
  "SchoolPolicyDocument",
  "SchoolPolicyClause",
  "InternationalSchoolApplication",
  "ApplicationEvidenceItem",
  "OfficialInternationalSchoolRecord",
  "AgentAudioReviewProposal",
  "ComplexAdmissionsCase",
  "ComplexCaseEvidence",
];

describe("canonical Workshop draft import", () => {
  it("rejects malformed JSON", () => {
    expect(() => parseWorkshopDraftImport("not-json", { projectId }))
      .toThrow("Workshop draft is not valid JSON");
  });

  it("rejects retired flat Workshop exports instead of rebuilding a projection", () => {
    const maritime = readFileSync(new URL(
      "./__fixtures__/sg-maritime-integrated-decision-center-workshop-blueprint.json",
      import.meta.url,
    ), "utf8");
    const shrimp = readFileSync(new URL(
      "../../../../../../docs/demos/singapore-aquaculture/ontology-blueprints/lim-shrimp-workshop-demo-draft.json",
      import.meta.url,
    ), "utf8");

    expect(() => parseWorkshopDraftImport(maritime, {
      projectId: "project-singapore-port-call-readiness-graph-fe84136c",
    })).toThrow("Legacy Workshop field canvasSections is not accepted");
    expect(() => parseWorkshopDraftImport(shrimp, {
      projectId: "project-singapore-e57a8d12",
    })).toThrow("Legacy Workshop field canvasSections is not accepted");
  });

  it("validates the seven-page Hong Kong application as a native canonical module", () => {
    const text = readFileSync(new URL(
      "../../../../../../docs/workshop/hk-school-operations-workshop-draft.json",
      import.meta.url,
    ), "utf8");
    const preview = parseWorkshopDraftImport(text, {
      projectId,
      availableObjectTypeIds: hkObjectTypeIds,
    });

    expect(preview.summary).toEqual({
      pages: 7,
      sections: 23,
      variables: 21,
      dataSources: 0,
      widgets: 36,
    });
    expect(preview.warnings).toEqual([]);
    expect(preview.payload.id).toBe("hk-school-operations-workshop");
    expect(preview.payload.layout.pages[0]?.title).toBe("Family 360");
    expect(preview.payload.widgets).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "families-table", kind: "objectTable" }),
      expect.objectContaining({ id: "proposal-table", kind: "objectTable" }),
      expect.objectContaining({ id: "policy-table", kind: "objectTable" }),
    ]));
    expect(preview.payload.variables.filter((variable) =>
      variable.type.kind === "object_set" && variable.definition.kind === "ontology_object_set"
    )).toHaveLength(12);
  });

  it("rejects embedded foreign project metadata before parsing the module", () => {
    expect(() => parseWorkshopDraftImport(JSON.stringify({
      ...canonicalModule(),
      projectId: "foreign",
    }), { projectId })).toThrow("belongs to project foreign");
  });

  it("rejects unavailable canonical ontology object types", () => {
    const module = canonicalModule();
    module.variables = [{
      id: "assets",
      name: "Assets",
      type: { kind: "object_set", objectTypeIds: ["MissingObject"] },
      definition: { kind: "ontology_object_set", objectTypeIds: ["MissingObject"] },
    }];

    expect(() => parseWorkshopDraftImport(JSON.stringify(module), {
      projectId,
      availableObjectTypeIds: ["PortCall"],
    })).toThrow("unavailable object types: MissingObject");
  });

  it("rejects dangling canonical layout widget references", () => {
    const module = canonicalModule();
    module.layout.pages[0]!.root = { id: "missing:slot", kind: "widget", widgetId: "missing" };

    expect(() => parseWorkshopDraftImport(JSON.stringify(module), { projectId }))
      .toThrow("unknown widget missing");
  });
});

function canonicalModule(): any {
  return {
    schemaVersion: 1,
    id: "test-module",
    name: "Test module",
    description: "",
    variables: [],
    widgets: [],
    layout: {
      pages: [{
        id: "main",
        title: "Main",
        externalId: "main",
        root: {
          id: "main:section",
          kind: "section",
          title: "Main",
          content: { id: "main:content", kind: "container", direction: "columns", children: [] },
        },
      }],
      overlays: [],
    },
    events: [],
    settings: {
      defaultPageId: "main",
      routing: { enabled: true, preservePage: true },
      stateSaving: { enabled: false, preservePage: true },
      theme: "system",
    },
  };
}
