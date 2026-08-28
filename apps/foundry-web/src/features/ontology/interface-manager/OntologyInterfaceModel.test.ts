import { describe, expect, it } from "vitest";
import type { ActionType, ObjectType, OntologyInterface } from "../../../shared/types";
import {
  emptyInterfacePropertyRequirement,
  compatibleActionParameters,
  compatibleObjectProperties,
  interfaceCanExtend,
  interfaceContract,
  interfaceDraft,
  interfaceImplementationComplete,
  interfaceImplementationCount,
  interfaceImplementationDraft,
  interfaceImplementationLimit,
  interfaceImplementationSelectionComplete,
  interfacePropertyIdentifiersConflict
} from "./OntologyInterfaceModel";

/*
 * These fixtures are deliberately limited snapshots of resources that exist in
 * the current Singapore Maritime registry. They do not add imagined extensions,
 * Link constraints, Action constraints, or implementations.
 */
const singaporeMaritimeResource: OntologyInterface = {
  id: "singapore-maritime-resource",
  apiName: "singaporeMaritimeResource",
  label: "Singapore Maritime Resource",
  description: "Interface implemented by ontology object types that share the Singapore Maritime Resource shape.",
  propertyIds: ["sourceId"],
  propertyRequirements: [{
    propertyId: "sourceId",
    apiName: "sourceId",
    label: "Source ID",
    type: "string",
    required: true
  }],
  linkTypeConstraints: [],
  actionTypeConstraints: [],
  actionTypeIds: [],
  implementedBy: [
    "ActionProposal",
    "Approval",
    "AuditEvent",
    "Certificate",
    "Conflict",
    "Document",
    "Evidence",
    "PortCall",
    "PortTrafficStatistic",
    "Requirement",
    "Vessel",
    "Voyage",
    "MaritimeReportingPoint",
    "MaritimeReportingFunction",
    "StraitrepSector",
    "VesselTrafficInformationStation",
    "Country",
    "MaritimeLocation",
    "Port",
    "WeatherForecast",
    "VesselPositionObservation"
  ],
  searchable: true,
  status: "ready"
};

describe("interface property identifier conflicts", () => {
  const properties = singaporeMaritimeResource.propertyRequirements ?? [];

  it("rejects a shared property whose API name collides with a local property", () => {
    expect(interfacePropertyIdentifiersConflict("shared-property:source-primary-key", "sourceId", properties)).toBe(true);
  });

  it("rejects canonical and short forms of the same shared property id", () => {
    const sharedProperties = [{
      propertyId: "shared-property:vessel-id",
      sharedPropertyId: "shared-property:vessel-id",
      apiName: "vesselId",
      label: "Vessel ID",
      type: "string",
      required: false
    }];
    expect(interfacePropertyIdentifiersConflict("vessel-id", "differentApiName", sharedProperties)).toBe(true);
  });

  it("allows a shared property with unique stable identifiers", () => {
    expect(interfacePropertyIdentifiersConflict("shared-property:status", "status", properties)).toBe(false);
  });
});

const singaporeMaritimeGovernanceResource: OntologyInterface = {
  id: "singapore-maritime-governance-resource",
  apiName: "singaporeMaritimeGovernanceResource",
  label: "Singapore Maritime Governance Resource",
  description: "Interface implemented by ontology object types that share the Singapore Maritime Governance Resource shape.",
  propertyIds: ["dataClass"],
  propertyRequirements: [{
    propertyId: "dataClass",
    apiName: "dataClass",
    label: "Data class",
    type: "string",
    required: true
  }],
  linkTypeConstraints: [],
  actionTypeConstraints: [],
  actionTypeIds: [],
  implementedBy: ["PortCallReadinessLabel"],
  status: "ready"
};

const portCallReadinessLabel: ObjectType = {
  id: "PortCallReadinessLabel",
  apiName: "PortCallReadinessLabel",
  name: "Port call readiness label",
  label: "Port call readiness label",
  description: "A governed readiness label for a Singapore Maritime port call.",
  category: "event",
  primaryKey: "labelId",
  displayField: "labelId",
  dataSources: [],
  properties: [
    { id: "labelId", name: "Label ID", label: "Label ID", type: "string", required: true },
    { id: "dataClass", name: "Data class", label: "Data class", type: "string", required: true }
  ],
  tools: [],
  interfaces: ["singapore-maritime-governance-resource"]
};

describe("OntologyInterfaceModel with current Singapore Maritime registry resources", () => {
  it("starts a newly added interface property without fabricated names", () => {
    expect(emptyInterfacePropertyRequirement()).toEqual({
      propertyId: "",
      apiName: "",
      label: "",
      type: "string",
      required: true,
      primaryKeyConstraint: "allowed",
      visibility: "normal"
    });
  });

  it("keeps the current governance contract free of invented constraints and extensions", () => {
    const contract = interfaceContract(
      singaporeMaritimeGovernanceResource,
      [singaporeMaritimeGovernanceResource, singaporeMaritimeResource]
    );
    expect(contract.propertyRequirements.map((property) => property.propertyId)).toEqual(["dataClass"]);
    expect(contract.linkTypeConstraints).toEqual([]);
    expect(contract.actionTypeConstraints).toEqual([]);
    expect(singaporeMaritimeGovernanceResource.extendsInterfaceIds ?? []).toEqual([]);
  });

  it("requires the real Data class mapping for the maritime governance implementation", () => {
    const contract = interfaceContract(
      singaporeMaritimeGovernanceResource,
      [singaporeMaritimeGovernanceResource, singaporeMaritimeResource]
    );
    expect(interfaceImplementationComplete(contract, {
      objectTypeId: "PortCallReadinessLabel",
      propertyMappings: [{ interfacePropertyId: "dataClass", objectPropertyId: "dataClass" }],
      linkTypeMappings: [],
      actionTypeMappings: []
    })).toBe(true);
    expect(interfaceImplementationSelectionComplete(contract, {
      objectTypeId: "PortCallReadinessLabel",
      propertyMappings: [{ interfacePropertyId: "dataClass", objectPropertyId: "dataClass" }],
      linkTypeMappings: [],
      actionTypeMappings: []
    })).toBe(true);
    expect(interfaceImplementationComplete(contract, {
      objectTypeId: "PortCallReadinessLabel",
      propertyMappings: [{ interfacePropertyId: "dataClass", objectPropertyId: "" }],
      linkTypeMappings: [],
      actionTypeMappings: []
    })).toBe(false);
  });

  it("requires parameter mappings after an optional action constraint is selected", () => {
    const contract = {
      propertyRequirements: [],
      linkTypeConstraints: [],
      actionTypeConstraints: [{
        id: "propose",
        label: "Propose",
        required: false,
        parameterConstraints: [{ id: "rationale", label: "Rationale", type: "string", required: true }],
        fulfilledByActionTypeIds: []
      }]
    };
    const implementation = {
      objectTypeId: "PortCall",
      propertyMappings: [],
      linkTypeMappings: [],
      actionTypeMappings: [{
        constraintId: "propose",
        actionTypeId: "propose-reporting-point",
        parameterMappings: []
      }]
    };
    expect(interfaceImplementationSelectionComplete(contract, implementation)).toBe(true);
    expect(interfaceImplementationComplete(contract, implementation)).toBe(false);
    expect(interfaceImplementationComplete(contract, {
      ...implementation,
      actionTypeMappings: [{
        ...implementation.actionTypeMappings[0],
        parameterMappings: [{ constraintParameterId: "rationale", actionParameterId: "rationale" }]
      }]
    })).toBe(true);
  });

  it("offers only type-compatible governed action parameters", () => {
    const action: Pick<ActionType, "parameters"> = {
      parameters: [
        { id: "rationale", label: "Rationale", type: "string", required: true },
        { id: "priority", label: "Priority", type: "number", required: false }
      ]
    };
    expect(compatibleActionParameters(action, {
      id: "reason",
      label: "Reason",
      type: "string",
      required: true
    }).map((parameter) => parameter.id)).toEqual(["rationale"]);
    expect(compatibleActionParameters(action, {
      id: "priority",
      label: "Priority",
      type: "integer",
      required: false
    }).map((parameter) => parameter.id)).toEqual(["priority"]);
  });

  it("filters implementation property mappings by Value Type and Shared Property contracts", () => {
    const objectType: ObjectType = {
      ...portCallReadinessLabel,
      properties: [
        { id: "status", name: "Status", label: "Status", type: "string", valueTypeId: "value-type:text", required: true },
        { id: "amount", name: "Amount", label: "Amount", type: "number", valueTypeId: "value-type:number", required: true },
        { id: "sharedStatus", name: "Shared status", label: "Shared status", type: "string", sharedPropertyId: "shared-property:status", valueTypeId: "value-type:text", required: true }
      ]
    };
    const registry = {
      valueTypes: [
        { id: "value-type:text", apiName: "text", label: "Text", description: "", baseType: "string", constraints: [], usedByProperties: [], status: "ready" as const },
        { id: "value-type:number", apiName: "number", label: "Number", description: "", baseType: "number", constraints: [], usedByProperties: [], status: "ready" as const }
      ],
      sharedProperties: [{
        id: "shared-property:status",
        label: "Status",
        description: "",
        type: "string",
        objectTypeIds: [],
        propertyIds: [],
        valueTypeId: "value-type:text",
        requiredCount: 0,
        status: "ready" as const
      }]
    };
    expect(compatibleObjectProperties(objectType, {
      propertyId: "status",
      type: "string",
      valueTypeId: "value-type:text",
      required: true
    }, registry).map((property) => property.id)).toEqual(["status", "sharedStatus"]);
    expect(compatibleObjectProperties(objectType, {
      propertyId: "status",
      type: "string",
      sharedPropertyId: "shared-property:status",
      valueTypeId: "value-type:text",
      required: true
    }, registry).map((property) => property.id)).toEqual(["sharedStatus"]);
  });

  it("writes the current PortCallReadinessLabel implementation in one governed draft", () => {
    const draft = interfaceImplementationDraft({
      implementation: {
        objectTypeId: "PortCallReadinessLabel",
        propertyMappings: [{ interfacePropertyId: "dataClass", objectPropertyId: "dataClass" }],
        linkTypeMappings: [],
        actionTypeMappings: []
      },
      ontologyInterface: singaporeMaritimeGovernanceResource,
      objectType: portCallReadinessLabel,
      projectBinding: { projectId: "project-singapore-maritime-operations-english-86949451" }
    });
    expect(draft.payload.interfaces).toEqual([expect.objectContaining({
      implementedBy: ["PortCallReadinessLabel"],
      implementations: [expect.objectContaining({ objectTypeId: "PortCallReadinessLabel" })]
    })]);
    expect(draft.payload.objectTypes).toEqual([expect.objectContaining({
      interfaces: ["singapore-maritime-governance-resource"]
    })]);
  });

  it("writes an interface draft to the project selected in the create wizard", () => {
    const draft = interfaceDraft({
      id: "projectPickerRegression",
      apiName: "projectPickerRegression",
      icon: "widget",
      label: "Project picker regression",
      description: "",
      propertyRequirements: [],
      linkTypeConstraints: [],
      actionTypeConstraints: [],
      extendsInterfaceIds: [],
      visibility: "project"
    }, {
      projectId: "project-item-3988f41b",
      resourceName: "微创医疗场景",
      source: "ontology-interface-wizard"
    });

    expect(draft.payload).toEqual(expect.objectContaining({
      projectId: "project-item-3988f41b",
      projectBinding: {
        projectId: "project-item-3988f41b",
        resourceName: "微创医疗场景",
        source: "ontology-interface-wizard"
      }
    }));
    expect(draft.payload.interfaces).toEqual([
      expect.objectContaining({
        id: "projectPickerRegression",
        projectId: "project-item-3988f41b",
        projectBinding: {
          projectId: "project-item-3988f41b",
          resourceName: "微创医疗场景",
          source: "ontology-interface-wizard"
        }
      })
    ]);
  });

  it("evaluates extension eligibility without claiming an extension exists", () => {
    const interfaces = [singaporeMaritimeGovernanceResource, singaporeMaritimeResource];
    expect(interfaceCanExtend(
      "singapore-maritime-resource",
      singaporeMaritimeGovernanceResource,
      interfaces
    )).toBe(true);
    expect(interfaceCanExtend(
      "singapore-maritime-governance-resource",
      singaporeMaritimeGovernanceResource,
      interfaces
    )).toBe(false);
  });

  it("keeps the current maritime interface snapshots within the official searchable limit", () => {
    expect(interfaceImplementationCount(singaporeMaritimeResource)).toBe(21);
    expect(interfaceImplementationCount(singaporeMaritimeGovernanceResource)).toBe(1);
    expect(interfaceImplementationLimit(singaporeMaritimeResource.searchable ?? true)).toBe(50);
    expect(interfaceImplementationLimit(singaporeMaritimeGovernanceResource.searchable ?? true)).toBe(50);
  });
});
