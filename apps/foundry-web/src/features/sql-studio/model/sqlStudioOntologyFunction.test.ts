import { describe, expect, it } from "vitest";
import type { SqlStudioWorksheet } from "#shared/sql-studio";
import {
  isValidOntologyFunctionApiName,
  sqlStudioOntologyFunctionApiName,
  sqlStudioOntologyFunctionReadiness
} from "./sqlStudioOntologyFunction";

const worksheet: SqlStudioWorksheet = {
  id: "worksheet-animals",
  name: "Animals by type",
  scope: "project",
  location: "ontology",
  sql: "DECLARE @animalParam STRING = 'dog'; SELECT animal FROM Animals WHERE animalType = @animalParam;",
  version: 1,
  savedAt: "2026-07-30T00:00:00.000Z",
  versions: [{
    version: 1,
    sql: "DECLARE @animalParam STRING = 'dog'; SELECT animal FROM Animals WHERE animalType = @animalParam;",
    savedAt: "2026-07-30T00:00:00.000Z"
  }]
};

describe("SQL Studio Ontology Function model", () => {
  it("requires Object mode, a project worksheet, and a saved valid source", () => {
    expect(sqlStudioOntologyFunctionReadiness({
      sourceMode: "datasources",
      worksheet,
      worksheetDirty: false
    }).reason).toBe("object_mode");
    expect(sqlStudioOntologyFunctionReadiness({
      sourceMode: "objectTypes",
      worksheet: { ...worksheet, scope: "private" },
      worksheetDirty: false
    }).reason).toBe("project_worksheet");
    expect(sqlStudioOntologyFunctionReadiness({
      sourceMode: "objectTypes",
      worksheet,
      worksheetDirty: true
    }).reason).toBe("unsaved");
    expect(sqlStudioOntologyFunctionReadiness({
      sourceMode: "objectTypes",
      worksheet,
      worksheetDirty: false
    })).toMatchObject({
      ready: true,
      reason: "ready",
      source: { parameters: [{ name: "animalParam" }] }
    });
  });

  it("derives and validates the official lowerCamelCase API name", () => {
    expect(sqlStudioOntologyFunctionApiName("Animals by type")).toBe("animalsByType");
    expect(isValidOntologyFunctionApiName("animalsByType")).toBe(true);
    expect(isValidOntologyFunctionApiName("Animals by type")).toBe(false);
  });
});
