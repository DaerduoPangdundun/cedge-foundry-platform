// @vitest-environment happy-dom

import { beforeEach, describe, expect, it } from "vitest";
import {
  ONTOLOGY_INTERFACE_OVERVIEW_HIDDEN_STORAGE_KEY,
  duplicateInterfacePropertyIdIndexes,
  duplicateInterfacePropertyIndexes,
  incompleteInterfacePropertyIndexes,
  ontologyInterfaceInitialStep,
  ontologyInterfaceOverviewHidden,
  setOntologyInterfaceOverviewHidden
} from "./OntologyInterfaceCreateWizard";
import { interfaceApiNameAlreadyExists } from "./OntologyInterfaceModel";

describe("Ontology interface overview preference", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("defaults to showing the overview", () => {
    expect(ontologyInterfaceOverviewHidden()).toBe(false);
  });

  it("persists the user's request to skip the overview on future creates", () => {
    setOntologyInterfaceOverviewHidden(true);

    expect(ontologyInterfaceOverviewHidden()).toBe(true);
    expect(window.localStorage.getItem(ONTOLOGY_INTERFACE_OVERVIEW_HIDDEN_STORAGE_KEY)).toBe("true");

    setOntologyInterfaceOverviewHidden(false);

    expect(ontologyInterfaceOverviewHidden()).toBe(false);
    expect(window.localStorage.getItem(ONTOLOGY_INTERFACE_OVERVIEW_HIDDEN_STORAGE_KEY)).toBe("false");
  });

  it("starts new interfaces on metadata only after the overview is hidden", () => {
    expect(ontologyInterfaceInitialStep(null)).toBe(0);

    setOntologyInterfaceOverviewHidden(true);

    expect(ontologyInterfaceInitialStep(null)).toBe(1);
  });
});

describe("Ontology interface creation validation", () => {
  it("identifies every property row participating in an API-name collision", () => {
    expect(duplicateInterfacePropertyIndexes([
      { propertyId: "status", apiName: "status", label: "Status", type: "string", required: true },
      { propertyId: "name", apiName: "name", label: "Name", type: "string", required: true },
      { propertyId: "status-copy", apiName: "status", label: "Status copy", type: "string", required: false }
    ])).toEqual([0, 2]);
  });

  it("ignores blank property rows until required-field validation handles them", () => {
    expect(duplicateInterfacePropertyIndexes([
      { propertyId: "", apiName: "", label: "", type: "string", required: true },
      { propertyId: "", apiName: "", label: "", type: "string", required: true }
    ])).toEqual([]);
    expect(incompleteInterfacePropertyIndexes([
      { propertyId: "", apiName: "", label: "", type: "string", required: true },
      { propertyId: "", apiName: "", label: "", type: "string", required: true }
    ], "en-US")).toEqual([0, 1]);
  });

  it("identifies every property row participating in a property-ID collision", () => {
    expect(duplicateInterfacePropertyIdIndexes([
      { propertyId: "status", apiName: "status", label: "Status", type: "string", required: true },
      { propertyId: "name", apiName: "name", label: "Name", type: "string", required: true },
      { propertyId: "status", apiName: "statusCopy", label: "Status copy", type: "string", required: false }
    ])).toEqual([0, 2]);
  });

  it("blocks an API name owned by another interface while allowing the edited interface", () => {
    const interfaces = [{
      id: "maritime-resource",
      apiName: "maritimeResource",
      label: "Maritime resource",
      description: "",
      propertyIds: [],
      actionTypeIds: [],
      implementedBy: [],
      status: "ready" as const
    }];
    expect(interfaceApiNameAlreadyExists("maritimeResource", interfaces)).toBe(true);
    expect(interfaceApiNameAlreadyExists("maritime-resource", interfaces)).toBe(true);
    expect(interfaceApiNameAlreadyExists("maritimeResource", interfaces, "maritime-resource")).toBe(false);
    expect(interfaceApiNameAlreadyExists("uniqueResource", interfaces)).toBe(false);
  });
});
