import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { OntologyObjectTypeDefinition, OntologyRegistryResponse } from "#shared/ontology";
import { withDerivedOntologyResources } from "../registry/ontology_resource_derivation.js";
import {
  applyPlatformOntologyPromotionDraft,
  createPlatformOntologyPromotionPromoted,
  validateOntologyDefinitions,
  validatePlatformOntologyPromotion,
  type PlatformOntologyDefinitions,
  type PlatformOntologyPromotionValidationIssue
} from "./platform_ontology_promotion_validation.js";
import {
  objectTypeDevelopmentStatusValue,
  sharedPropertyFromPayload,
  typeDevelopmentStatusValue
} from "./platform_ontology_promotion_validation_payload.js";

describe("platform ontology promotion validation", () => {
  it("keeps promoted object-only while accepting example on object, property, and link metadata", () => {
    assert.equal(objectTypeDevelopmentStatusValue("promoted"), "promoted");
    assert.equal(objectTypeDevelopmentStatusValue("example"), "example");
    assert.equal(typeDevelopmentStatusValue("promoted"), undefined);
    assert.equal(typeDevelopmentStatusValue("example"), "example");
  });

  it("blocks promoted arbitrary-property links and missing plural names on many sides", () => {
    const objectType = (id: string): OntologyObjectTypeDefinition => ({
      id,
      label: id,
      description: "",
      category: "operations",
      primaryKey: "id",
      displayField: "status",
      dataSources: [],
      properties: [
        { id: "id", label: "ID", type: "string", required: true },
        { id: "status", label: "Status", type: "string" }
      ],
      tools: []
    });
    const definitions: PlatformOntologyDefinitions = {
      ...definitionsWithObjectType(objectType("Asset")),
      objectTypes: [objectType("Asset"), objectType("WorkOrder")],
      links: [{
        id: "asset-status-work-order",
        label: "Asset status work order",
        description: "Legacy relationship",
        from: "Asset",
        to: "WorkOrder",
        joinMethod: "property",
        cardinality: "many_to_many",
        sourceProperty: "status",
        targetProperty: "status",
        dataSources: [],
        resolverTools: [],
        implemented: true,
        fromSide: {
          objectTypeId: "Asset",
          displayName: "Asset",
          apiName: "assets",
          visibility: "normal"
        },
        toSide: {
          objectTypeId: "WorkOrder",
          displayName: "Work order",
          apiName: "workOrders",
          visibility: "normal"
        }
      }]
    };
    const issues: PlatformOntologyPromotionValidationIssue[] = [];

    validateOntologyDefinitions(definitions, issues, new Set(["asset-status-work-order"]));

    assert.ok(issues.some((item) => item.severity === "error" && item.message.includes("legacy arbitrary-property relationship")));
    assert.ok(issues.some((item) => item.severity === "error" && item.message.includes("from side requires a plural display name")));
    assert.ok(issues.some((item) => item.severity === "error" && item.message.includes("to side requires a plural display name")));
  });

  it("enforces the official OSv2 column-wise contract for multi-datasource objects", () => {
    const definitions = multiDatasourceDefinitions();
    const validIssues: PlatformOntologyPromotionValidationIssue[] = [];
    validateOntologyDefinitions(definitions, validIssues);
    assert.equal(validIssues.some((item) => item.message.includes("Multi-datasource")), false);

    definitions.dataSources[1]!.objectStorageVersion = undefined;
    definitions.dataSources[1]!.objectBackingMode = "streaming";
    definitions.sourceMappings![1]!.fields[0]!.sourceType = "long";
    definitions.sourceMappings![1]!.fields.push({
      sourceField: "asset_name_copy",
      sourceType: "string",
      targetPropertyId: "name"
    });

    const invalidIssues: PlatformOntologyPromotionValidationIssue[] = [];
    validateOntologyDefinitions(definitions, invalidIssues);
    const messages = invalidIssues.map((item) => item.message).join("\n");
    assert.match(messages, /requires datasource source-b to declare objectStorageVersion osv2/);
    assert.match(messages, /requires datasource source-b to use dataset or restricted_view backing mode/);
    assert.match(messages, /primary key source type long is incompatible with Asset.id type string/);
    assert.match(messages, /property name must be mapped by exactly one datasource; found source-a, source-b/);
  });

  it("requires exactly one effective mapping for every datasource in a multi-datasource object", () => {
    const definitions = multiDatasourceDefinitions();
    definitions.sourceMappings = definitions.sourceMappings?.filter((mapping) => mapping.dataSourceId !== "source-b");
    const issues: PlatformOntologyPromotionValidationIssue[] = [];

    validateOntologyDefinitions(definitions, issues);

    assert.ok(issues.some((item) => item.message.includes(
      "requires exactly one effective source mapping for datasource source-b; found 0"
    )));
  });

  it("normalizes and validates property-owned fields for shared struct properties", () => {
    const parseIssues: PlatformOntologyPromotionValidationIssue[] = [];
    const sharedProperty = sharedPropertyFromPayload({
      id: "shared-property:address",
      apiName: "address",
      label: "Address",
      description: "Shared address",
      type: "struct",
      projectId: "project-1",
      objectTypeIds: [],
      propertyIds: [],
      structFields: [{ id: "street", apiName: "street", label: "Street", type: "string", mainField: true }]
    }, parseIssues);

    assert.equal(parseIssues.length, 0);
    assert.equal(sharedProperty?.projectId, "project-1");
    assert.equal(sharedProperty?.structFields?.[0]?.apiName, "street");
    assert.ok(sharedProperty?.structFields?.[0]?.rid);

    const definitions = definitionsWithObjectType(securedObjectType());
    definitions.sharedProperties.push({
      ...sharedProperty!,
      structFields: [
        sharedProperty!.structFields![0]!,
        { ...sharedProperty!.structFields![0]!, id: "street-copy", rid: "duplicate-rid" },
        { ...sharedProperty!.structFields![0]!, id: "street-third", rid: "duplicate-rid" }
      ]
    });
    const validationIssues: PlatformOntologyPromotionValidationIssue[] = [];
    validateOntologyDefinitions(definitions, validationIssues);
    const messages = validationIssues.map((item) => item.message).join("\n");
    assert.match(messages, /duplicate field API name: street/);
    assert.match(messages, /duplicate field RID: duplicate-rid/);
  });

  it("fails promotion for structurally invalid object and property security policies", () => {
    const missingObjectPolicy = securedObjectType();
    missingObjectPolicy.security!.objectPolicies = [];
    const primaryKeyProtected = securedObjectType();
    primaryKeyProtected.security!.propertyPolicies[0]!.propertyIds = ["id"];
    const overlappingProperty = securedObjectType();
    overlappingProperty.security!.propertyPolicies.push({
      id: "property-overlap",
      label: "Overlapping property policy",
      status: "ready",
      propertyIds: ["secret"]
    });

    const messages = [missingObjectPolicy, primaryKeyProtected, overlappingProperty].map((objectType) => {
      const issues: PlatformOntologyPromotionValidationIssue[] = [];
      validateOntologyDefinitions(definitionsWithObjectType(objectType), issues);
      return issues.map((issue) => issue.message).join("\n");
    });

    assert.match(messages[0]!, /requires at least one ready object security policy/i);
    assert.match(messages[1]!, /primary key id cannot be protected/i);
    assert.match(messages[2]!, /belongs to more than one active property security policy/i);

    const validIssues: PlatformOntologyPromotionValidationIssue[] = [];
    validateOntologyDefinitions(definitionsWithObjectType(securedObjectType()), validIssues);
    assert.equal(validIssues.some((issue) => issue.message.toLowerCase().includes("security policy")), false);
  });

  it("rejects duplicate property API names even when property ids differ", () => {
    const result = validatePlatformOntologyPromotion({
      kind: "ontology_object_type",
      payload: {
        id: "DuplicatePropertyApi",
        primaryKey: "part_number",
        displayField: "part_number",
        properties: [
          { id: "part_number", apiName: "recordId", label: "Part number", type: "string", required: true },
          { id: "display_id", apiName: "recordId", label: "Display ID", type: "string" }
        ]
      }
    }, emptyOntology());

    assert.equal(result.issues.some((item) => item.message.includes("duplicate property API name: recordId")), true);
    assert.equal(result.ok, false);
  });

  it("rejects incompatible object property value type and shared property contracts", () => {
    const issues: PlatformOntologyPromotionValidationIssue[] = [];
    validateOntologyDefinitions({
      ...emptyOntology(),
      objectTypes: [{
        id: "ContractedAsset",
        label: "Contracted asset",
        description: "",
        category: "operations",
        primaryKey: "amount",
        displayField: "amount",
        dataSources: [],
        properties: [
          {
            id: "amount",
            label: "Amount",
            type: "string",
            sharedPropertyId: "status",
            valueTypeId: "value-type:number"
          },
          {
            id: "code",
            label: "Code",
            type: "string",
            sharedPropertyId: "code",
            valueTypeId: "value-type:code-a"
          }
        ],
        tools: []
      }],
      sharedProperties: [{
        id: "shared-property:status",
        label: "Status",
        description: "",
        type: "number",
        objectTypeIds: ["ContractedAsset"],
        propertyIds: ["ContractedAsset.amount"],
        valueTypeId: "value-type:number",
        requiredCount: 0,
        status: "ready"
      }, {
        id: "shared-property:code",
        label: "Code",
        description: "",
        type: "string",
        objectTypeIds: ["ContractedAsset"],
        propertyIds: ["ContractedAsset.code"],
        valueTypeId: "value-type:code-b",
        requiredCount: 0,
        status: "ready"
      }],
      valueTypes: [{
        id: "value-type:number",
        apiName: "numberValue",
        label: "Number",
        description: "",
        baseType: "number",
        constraints: [],
        usedByProperties: [],
        status: "ready"
      }, {
        id: "value-type:code-a",
        apiName: "codeA",
        label: "Code A",
        description: "",
        baseType: "string",
        constraints: [],
        usedByProperties: [],
        status: "ready"
      }, {
        id: "value-type:code-b",
        apiName: "codeB",
        label: "Code B",
        description: "",
        baseType: "string",
        constraints: [],
        usedByProperties: [],
        status: "ready"
      }],
      groups: [],
      interfaces: [],
      ontologyCodeRepositories: []
    }, issues);

    assert.ok(issues.some((item) => item.message.includes("property amount type string is incompatible with value type value-type:number base type number")));
    assert.ok(issues.some((item) => item.message.includes("property amount type string is incompatible with shared property shared-property:status type number")));
    assert.ok(issues.some((item) => item.message.includes("property code value type value-type:code-a does not match shared property shared-property:code value type value-type:code-b")));
  });

  it("rejects duplicate interface property API names even when property ids differ", () => {
    const definitions: PlatformOntologyDefinitions = {
      objectTypes: [],
      links: [],
      dataSources: [],
      queryPatterns: [],
      sharedProperties: [],
      groups: [],
      interfaces: [{
        id: "DuplicateInterfacePropertyApi",
        apiName: "duplicateInterfacePropertyApi",
        label: "Duplicate interface property API",
        description: "",
        propertyIds: ["status", "status_copy"],
        propertyRequirements: [
          { propertyId: "status", apiName: "recordId", label: "Status", type: "string", required: true },
          { propertyId: "status_copy", apiName: "recordId", label: "Status copy", type: "string", required: false }
        ],
        actionTypeIds: [],
        implementedBy: [],
        status: "ready"
      }],
      valueTypes: [],
      ontologyCodeRepositories: []
    };
    const issues: PlatformOntologyPromotionValidationIssue[] = [];

    validateOntologyDefinitions(definitions, issues);

    assert.equal(issues.some((item) => item.message.includes("duplicate property API name: recordId")), true);
  });

  it("rejects incompatible interface value type and shared property contracts", () => {
    const issues: PlatformOntologyPromotionValidationIssue[] = [];
    validateOntologyDefinitions({
      ...emptyOntology(),
      objectTypes: [{
        id: "ContractedAsset",
        label: "Contracted asset",
        description: "",
        category: "operations",
        primaryKey: "amount",
        displayField: "amount",
        dataSources: [],
        properties: [{
          id: "amount",
          label: "Amount",
          type: "number",
          valueTypeId: "value-type:number"
        }],
        tools: []
      }],
      sharedProperties: [{
        id: "shared-property:amount",
        label: "Amount",
        description: "",
        type: "number",
        objectTypeIds: ["ContractedAsset"],
        propertyIds: ["ContractedAsset.amount"],
        valueTypeId: "value-type:number",
        requiredCount: 0,
        status: "ready"
      }],
      valueTypes: [{
        id: "value-type:number",
        apiName: "numberValue",
        label: "Number",
        description: "",
        baseType: "number",
        constraints: [],
        usedByProperties: [],
        status: "ready"
      }, {
        id: "value-type:text",
        apiName: "textValue",
        label: "Text",
        description: "",
        baseType: "string",
        constraints: [],
        usedByProperties: [],
        status: "ready"
      }],
      groups: [],
      interfaces: [{
        id: "amount-contract",
        apiName: "amountContract",
        label: "Amount contract",
        description: "",
        propertyIds: ["amount"],
        propertyRequirements: [{
          propertyId: "amount",
          type: "number",
          required: true,
          sharedPropertyId: "shared-property:amount",
          valueTypeId: "value-type:text"
        }],
        actionTypeIds: [],
        implementedBy: ["ContractedAsset"],
        implementations: [{
          objectTypeId: "ContractedAsset",
          propertyMappings: [{ interfacePropertyId: "amount", objectPropertyId: "amount" }],
          linkTypeMappings: [],
          actionTypeMappings: []
        }],
        status: "ready"
      }],
      ontologyCodeRepositories: []
    }, issues);

    assert.ok(issues.some((item) => item.message.includes("Interface amount-contract property amount type number is incompatible with value type value-type:text")));
    assert.ok(issues.some((item) => item.message.includes("value type value-type:text does not match shared property shared-property:amount value type value-type:number")));
    assert.ok(issues.some((item) => item.message.includes("requires value type value-type:text, but ContractedAsset.amount provides value-type:number")));
  });

  it("rejects duplicate effective API names when a blank value falls back to the property id", () => {
    const definitions: PlatformOntologyDefinitions = {
      objectTypes: [{
        id: "FallbackApiName",
        label: "Fallback API name",
        description: "",
        category: "operations",
        primaryKey: "part_number",
        displayField: "part_number",
        dataSources: [],
        properties: [
          { id: "part_number", apiName: "", label: "Part number", type: "string", required: true },
          { id: "display_id", apiName: "part_number", label: "Display ID", type: "string", required: false }
        ],
        tools: []
      }],
      links: [],
      dataSources: [],
      sourceMappings: [],
      queryPatterns: [],
      sharedProperties: [],
      groups: [],
      interfaces: [],
      valueTypes: [],
      ontologyCodeRepositories: []
    };
    const issues: PlatformOntologyPromotionValidationIssue[] = [];

    validateOntologyDefinitions(definitions, issues);

    assert.equal(issues.some((item) => item.message.includes("duplicate property API name: part_number")), true);
  });

  it("requires and preserves governed object type deprecation metadata", () => {
    const definitions: PlatformOntologyDefinitions = {
      objectTypes: [], links: [], dataSources: [], sourceMappings: [], queryPatterns: [], sharedProperties: [],
      groups: [], interfaces: [], valueTypes: [], ontologyCodeRepositories: []
    };
    const issues: PlatformOntologyPromotionValidationIssue[] = [];

    applyPlatformOntologyPromotionDraft(definitions, {
      kind: "ontology_object_type",
      payload: {
        id: "LegacyAsset",
        developmentStatus: "deprecated",
        primaryKey: "id",
        displayField: "id",
        properties: [{ id: "id", label: "ID", type: "string", required: true }]
      }
    }, createPlatformOntologyPromotionPromoted(), issues);
    assert.equal(issues.some((item) => item.message.includes("requires a reason and a valid deprecation deadline")), true);

    const governedIssues: PlatformOntologyPromotionValidationIssue[] = [];
    const governedDefinitions: PlatformOntologyDefinitions = {
      objectTypes: [], links: [], dataSources: [], sourceMappings: [], queryPatterns: [], sharedProperties: [],
      groups: [], interfaces: [], valueTypes: [], ontologyCodeRepositories: []
    };
    applyPlatformOntologyPromotionDraft(governedDefinitions, {
      kind: "ontology_object_type",
      payload: {
        id: "LegacyAsset",
        developmentStatus: "deprecated",
        deprecation: {
          reason: "Use GovernedAsset",
          deadline: "2026-12-31",
          replacementObjectTypeId: "GovernedAsset"
        },
        primaryKey: "id",
        displayField: "id",
        properties: [{ id: "id", label: "ID", type: "string", required: true }]
      }
    }, createPlatformOntologyPromotionPromoted(), governedIssues);
    assert.deepEqual(governedIssues, []);
    assert.deepEqual(governedDefinitions.objectTypes[0]?.deprecation, {
      reason: "Use GovernedAsset",
      deadline: "2026-12-31T00:00:00.000Z",
      replacementObjectTypeId: "GovernedAsset"
    });
  });

  it("normalizes blueprint-style hyphenated link cardinality", () => {
    const definitions: PlatformOntologyDefinitions = {
      objectTypes: [],
      links: [],
      dataSources: [],
      sourceMappings: [],
      queryPatterns: [],
      sharedProperties: [],
      groups: [],
      interfaces: [],
      valueTypes: [],
      ontologyCodeRepositories: []
    };
    const issues: PlatformOntologyPromotionValidationIssue[] = [];

    applyPlatformOntologyPromotionDraft(definitions, {
      kind: "ontology",
      payload: {
        links: [{
          id: "employee-company",
          from: "Employee",
          to: "Company",
          cardinality: "many-to-one",
          sourceProperty: "companyId",
          targetProperty: "id"
        }]
      }
    }, createPlatformOntologyPromotionPromoted(), issues);

    assert.equal(definitions.links[0]?.cardinality, "many_to_one");
  });

  it("preserves a governed per-datasource user edit conflict policy", () => {
    const definitions: PlatformOntologyDefinitions = {
      objectTypes: [], links: [], dataSources: [], queryPatterns: [], sharedProperties: [],
      groups: [], interfaces: [], valueTypes: [], ontologyCodeRepositories: []
    };
    const issues: PlatformOntologyPromotionValidationIssue[] = [];
    applyPlatformOntologyPromotionDraft(definitions, {
      kind: "ontology_object_type",
      payload: {
        id: "DemoTicket",
        primaryKey: "id",
        dataSources: ["ticket-source"],
        properties: [
          { id: "id", label: "ID", type: "string", required: true },
          {
            id: "priority",
            label: "Priority",
            type: "string",
            inlineEditActionTypeId: "update_ticket"
          }
        ],
        sourceBlueprint: {
          manualEditsAllowed: true,
          userEditPolicy: {
            historyEnabled: true,
            storeAllProperties: false,
            requireActionLogs: true,
            conflictResolution: [{
              dataSourceId: "ticket-source",
              propertyIds: ["priority"],
              strategy: "apply_most_recent"
            }]
          }
        }
      }
    }, createPlatformOntologyPromotionPromoted(), issues);

    assert.deepEqual(issues, []);
    assert.equal(definitions.objectTypes[0]?.apiName, "DemoTicket");
    assert.match(definitions.objectTypes[0]?.rid ?? "", /^ri\.ontology\.main\.object-type\.[a-f0-9]{32}$/);
    assert.equal(definitions.objectTypes[0]?.displayVisibility, "normal");
    assert.equal(definitions.objectTypes[0]?.developmentStatus, "experimental");
    const promotedProperties = definitions.objectTypes[0]?.properties ?? [];
    assert.deepEqual(promotedProperties.map((property) => ({
      apiName: property.apiName,
      displayVisibility: property.displayVisibility,
      developmentStatus: property.developmentStatus
    })), [
      {
        apiName: "id",
        displayVisibility: "normal",
        developmentStatus: "experimental"
      },
      {
        apiName: "priority",
        displayVisibility: "normal",
        developmentStatus: "experimental"
      }
    ]);
    assert.match(promotedProperties[0]?.rid ?? "", /^ri\.ontology\.main\.property\.[a-f0-9]{32}$/);
    assert.match(promotedProperties[1]?.rid ?? "", /^ri\.ontology\.main\.property\.[a-f0-9]{32}$/);
    assert.notEqual(promotedProperties[0]?.rid, promotedProperties[1]?.rid);
    assert.equal(promotedProperties[1]?.inlineEditActionTypeId, "update_ticket");
    assert.deepEqual(definitions.objectTypes[0]?.sourceBlueprint?.userEditPolicy, {
      historyEnabled: true,
      storeAllProperties: false,
      requireActionLogs: true,
      conflictResolution: [{
        dataSourceId: "ticket-source",
        propertyIds: ["priority"],
        strategy: "apply_most_recent"
      }]
    });
  });

  it("rejects user edit conflict policies that reference unknown data", () => {
    const definitions: PlatformOntologyDefinitions = {
      objectTypes: [], links: [], dataSources: [], queryPatterns: [], sharedProperties: [],
      groups: [], interfaces: [], valueTypes: [], ontologyCodeRepositories: []
    };
    const issues: PlatformOntologyPromotionValidationIssue[] = [];
    applyPlatformOntologyPromotionDraft(definitions, {
      kind: "ontology_object_type",
      payload: {
        id: "DemoTicket",
        primaryKey: "id",
        dataSources: ["ticket-source"],
        properties: [{ id: "id", label: "ID", type: "string", required: true }],
        sourceBlueprint: {
          userEditPolicy: {
            conflictResolution: [{
              dataSourceId: "missing-source",
              propertyIds: ["missing-property"],
              strategy: "apply_most_recent"
            }]
          }
        }
      }
    }, createPlatformOntologyPromotionPromoted(), issues);

    assert.deepEqual(issues.map((candidate) => candidate.message), [
      "Object type DemoTicket user edit policy references unknown datasource missing-source.",
      "Object type DemoTicket user edit policy references unknown property missing-property."
    ]);
  });

  it("preserves and validates versioned ObjectType spatial bindings", () => {
    const definitions: PlatformOntologyDefinitions = {
      objectTypes: [], links: [], dataSources: [], queryPatterns: [], sharedProperties: [],
      groups: [], interfaces: [], valueTypes: [], ontologyCodeRepositories: []
    };
    const issues: PlatformOntologyPromotionValidationIssue[] = [];
    applyPlatformOntologyPromotionDraft(definitions, {
      kind: "ontology_object_type",
      payload: {
        id: "MaritimeReportingPoint",
        primaryKey: "reportingPointId",
        properties: [
          { id: "reportingPointId", label: "ID", type: "string", required: true },
          { id: "longitude", label: "Longitude", type: "number", renderHints: ["searchable"] },
          { id: "latitude", label: "Latitude", type: "number", renderHints: ["searchable"] }
        ],
        spatial: { pointBindings: [{
          bindingId: "reported-position",
          longitudePropertyId: "longitude",
          latitudePropertyId: "latitude",
          spatialReference: { srid: 4326, axisOrder: "longitude_latitude" }
        }] }
      }
    }, createPlatformOntologyPromotionPromoted(), issues);

    assert.equal(issues.length, 0);
    assert.deepEqual(definitions.objectTypes[0]?.spatial?.pointBindings[0], {
      bindingId: "reported-position",
      longitudePropertyId: "longitude",
      latitudePropertyId: "latitude",
      searchable: true,
      spatialReference: { srid: 4326, axisOrder: "longitude_latitude" }
    });
  });

  it("preserves a validated projected-coordinate contract bound to a WGS84 point", () => {
    const definitions: PlatformOntologyDefinitions = {
      objectTypes: [], links: [], dataSources: [], queryPatterns: [], sharedProperties: [],
      groups: [], interfaces: [], valueTypes: [], ontologyCodeRepositories: []
    };
    const issues: PlatformOntologyPromotionValidationIssue[] = [];
    applyPlatformOntologyPromotionDraft(definitions, {
      kind: "ontology_object_type",
      payload: {
        id: "HongKongRegisteredSchoolAccommodation",
        primaryKey: "recordId",
        properties: [
          { id: "recordId", label: "ID", type: "string", required: true },
          { id: "easting", label: "Easting", type: "double" },
          { id: "northing", label: "Northing", type: "double" },
          { id: "longitude", label: "Longitude", type: "double" },
          { id: "latitude", label: "Latitude", type: "double" }
        ],
        coordinateTransforms: [{
          id: "hk1980-grid-to-wgs84",
          kind: "projected_point",
          source: {
            srid: 2326,
            proj4Definition: "+proj=tmerc +lat_0=22.31213333333334 +lon_0=114.1785555555556 +k=1 +x_0=836694.05 +y_0=819069.8 +ellps=intl +towgs84=-162.619,-276.959,-161.764,0.067753,-2.243649,-1.158827,-1.094246 +units=m +no_defs",
            eastingPropertyId: "easting",
            northingPropertyId: "northing",
            axisOrder: "easting_northing"
          },
          target: {
            srid: 4326,
            longitudePropertyId: "longitude",
            latitudePropertyId: "latitude",
            axisOrder: "longitude_latitude"
          }
        }],
        spatial: { pointBindings: [{
          bindingId: "accommodation-position",
          longitudePropertyId: "longitude",
          latitudePropertyId: "latitude",
          spatialReference: { srid: 4326, axisOrder: "longitude_latitude" }
        }] }
      }
    }, createPlatformOntologyPromotionPromoted(), issues);

    assert.deepEqual(issues, []);
    assert.equal(definitions.objectTypes[0]?.coordinateTransforms?.[0]?.source.srid, 2326);
    assert.equal(definitions.objectTypes[0]?.coordinateTransforms?.[0]?.target.longitudePropertyId, "longitude");
  });

  it("rejects a projected-coordinate contract with non-numeric or unbound properties", () => {
    const definitions: PlatformOntologyDefinitions = {
      objectTypes: [], links: [], dataSources: [], queryPatterns: [], sharedProperties: [],
      groups: [], interfaces: [], valueTypes: [], ontologyCodeRepositories: []
    };
    const issues: PlatformOntologyPromotionValidationIssue[] = [];
    applyPlatformOntologyPromotionDraft(definitions, {
      kind: "ontology_object_type",
      payload: {
        id: "InvalidProjectedObject",
        primaryKey: "id",
        properties: [
          { id: "id", label: "ID", type: "string", required: true },
          { id: "easting", label: "Easting", type: "string" },
          { id: "northing", label: "Northing", type: "double" },
          { id: "longitude", label: "Longitude", type: "double" },
          { id: "latitude", label: "Latitude", type: "double" }
        ],
        coordinateTransforms: [{
          id: "invalid-grid",
          kind: "projected_point",
          source: {
            srid: 2326,
            proj4Definition: "+proj=tmerc +lat_0=22.31213333333334 +lon_0=114.1785555555556 +k=1 +x_0=836694.05 +y_0=819069.8 +ellps=intl +units=m +no_defs",
            eastingPropertyId: "easting",
            northingPropertyId: "northing",
            axisOrder: "easting_northing"
          },
          target: {
            srid: 4326,
            longitudePropertyId: "longitude",
            latitudePropertyId: "latitude",
            axisOrder: "longitude_latitude"
          }
        }],
        spatial: { pointBindings: [] }
      }
    }, createPlatformOntologyPromotionPromoted(), issues);

    assert.equal(issues.some((candidate) => candidate.message.includes("requires numeric property easting")), true);
    assert.equal(issues.some((candidate) => candidate.message.includes("target must be published by a spatial point binding")), true);
    assert.equal(definitions.objectTypes[0]?.coordinateTransforms, undefined);
  });

  it("publishes a numeric Map radius property without making it spatially searchable", () => {
    const definitions: PlatformOntologyDefinitions = {
      objectTypes: [], links: [], dataSources: [], queryPatterns: [], sharedProperties: [],
      groups: [], interfaces: [], valueTypes: [], ontologyCodeRepositories: []
    };
    const issues: PlatformOntologyPromotionValidationIssue[] = [];
    applyPlatformOntologyPromotionDraft(definitions, {
      kind: "ontology_object_type",
      payload: {
        id: "ShrimpPond",
        primaryKey: "pondId",
        properties: [
          { id: "pondId", label: "Pond ID", type: "string", required: true },
          { id: "longitude", label: "Longitude", type: "number" },
          { id: "latitude", label: "Latitude", type: "number" },
          { id: "operatingRadiusMeters", label: "Operating radius", type: "double" }
        ],
        spatial: {
          pointBindings: [{
            bindingId: "pond-position",
            longitudePropertyId: "longitude",
            latitudePropertyId: "latitude"
          }],
          radiusPropertyId: "operatingRadiusMeters"
        }
      }
    }, createPlatformOntologyPromotionPromoted(), issues);

    assert.deepEqual(issues, []);
    assert.equal(definitions.objectTypes[0]?.spatial?.radiusPropertyId, "operatingRadiusMeters");
    assert.equal(definitions.objectTypes[0]?.spatial?.pointBindings[0]?.searchable, undefined);
  });

  it("rejects non-numeric Map radius properties", () => {
    const definitions: PlatformOntologyDefinitions = {
      objectTypes: [], links: [], dataSources: [], queryPatterns: [], sharedProperties: [],
      groups: [], interfaces: [], valueTypes: [], ontologyCodeRepositories: []
    };
    const issues: PlatformOntologyPromotionValidationIssue[] = [];
    applyPlatformOntologyPromotionDraft(definitions, {
      kind: "ontology_object_type",
      payload: {
        id: "InvalidRadius",
        primaryKey: "id",
        properties: [
          { id: "id", label: "ID", type: "string", required: true },
          { id: "position", label: "Position", type: "geopoint" },
          { id: "radius", label: "Radius", type: "string" }
        ],
        spatial: { pointBindings: [], radiusPropertyId: "radius" }
      }
    }, createPlatformOntologyPromotionPromoted(), issues);

    assert.deepEqual(issues.map((candidate) => candidate.message), [
      "Object type InvalidRadius radius property must reference a numeric property."
    ]);
  });

  it("publishes the official ObjectType event capability from timestamp properties", () => {
    const definitions: PlatformOntologyDefinitions = {
      objectTypes: [], links: [], dataSources: [], queryPatterns: [], sharedProperties: [],
      groups: [], interfaces: [], valueTypes: [], ontologyCodeRepositories: []
    };
    const issues: PlatformOntologyPromotionValidationIssue[] = [];
    applyPlatformOntologyPromotionDraft(definitions, {
      kind: "ontology_object_type",
      payload: {
        id: "VesselPositionObservation",
        primaryKey: "observationId",
        properties: [
          { id: "observationId", label: "ID", type: "string", required: true },
          { id: "observedAt", label: "Observed at", type: "datetime", required: true },
          { id: "clearedAt", label: "Cleared at", type: "timestamp" },
          { id: "severity", label: "Severity", type: "string" }
        ],
        event: {
          startTimePropertyId: "observedAt",
          endTimePropertyId: "clearedAt",
          intentPropertyId: "severity"
        }
      }
    }, createPlatformOntologyPromotionPromoted(), issues);

    assert.deepEqual(issues, []);
    assert.deepEqual(definitions.objectTypes[0]?.event, {
      startTimePropertyId: "observedAt",
      endTimePropertyId: "clearedAt",
      intentPropertyId: "severity"
    });
  });

  it("rejects event capabilities backed by unknown or non-temporal properties", () => {
    const definitions: PlatformOntologyDefinitions = {
      objectTypes: [], links: [], dataSources: [], queryPatterns: [], sharedProperties: [],
      groups: [], interfaces: [], valueTypes: [], ontologyCodeRepositories: []
    };
    const issues: PlatformOntologyPromotionValidationIssue[] = [];
    applyPlatformOntologyPromotionDraft(definitions, {
      kind: "ontology_object_type",
      payload: {
        id: "InvalidEvent",
        primaryKey: "id",
        properties: [
          { id: "id", label: "ID", type: "string", required: true },
          { id: "startedAt", label: "Started at", type: "string" }
        ],
        event: {
          startTimePropertyId: "startedAt",
          endTimePropertyId: "missingEnd",
          intentPropertyId: "missingIntent"
        }
      }
    }, createPlatformOntologyPromotionPromoted(), issues);

    assert.deepEqual(issues.map((candidate) => candidate.message), [
      "Object type InvalidEvent event start time must reference a timestamp property.",
      "Object type InvalidEvent event end time must reference a timestamp property.",
      "Object type InvalidEvent event intent references unknown property missingIntent."
    ]);
  });

  it("publishes a governed Panel Object View and default Map selection panel", () => {
    const definitions: PlatformOntologyDefinitions = {
      objectTypes: [], links: [], dataSources: [], queryPatterns: [], sharedProperties: [],
      groups: [], interfaces: [], valueTypes: [], ontologyCodeRepositories: []
    };
    const issues: PlatformOntologyPromotionValidationIssue[] = [];
    applyPlatformOntologyPromotionDraft(definitions, {
      kind: "ontology_object_type",
      payload: {
        id: "Vessel",
        primaryKey: "vesselId",
        properties: [
          { id: "vesselId", label: "Vessel ID", type: "string", required: true },
          { id: "status", label: "Status", type: "string" },
          { id: "tonnage", label: "Tonnage", type: "number" }
        ],
        panelObjectView: {
          id: "vessel-panel",
          title: "Vessel overview",
          sections: [{
            id: "operations",
            title: "Operations",
            propertyIds: ["status", "tonnage"],
            columns: 2
          }]
        },
        defaultSelectionPanel: "object_view"
      }
    }, createPlatformOntologyPromotionPromoted(), issues);

    assert.deepEqual(issues, []);
    assert.equal(definitions.objectTypes[0]?.defaultSelectionPanel, "object_view");
    assert.deepEqual(definitions.objectTypes[0]?.panelObjectView, {
      id: "vessel-panel",
      title: "Vessel overview",
      sections: [{
        id: "operations",
        title: "Operations",
        propertyIds: ["status", "tonnage"],
        columns: 2
      }]
    });
  });

  it("publishes and validates governed Search Around link merge capability", () => {
    const definitions: PlatformOntologyDefinitions = {
      objectTypes: [], links: [], dataSources: [], queryPatterns: [], sharedProperties: [],
      groups: [], interfaces: [], valueTypes: [], ontologyCodeRepositories: []
    };
    const parseIssues: PlatformOntologyPromotionValidationIssue[] = [];
    applyPlatformOntologyPromotionDraft(definitions, {
      kind: "ontology_object_type",
      payload: {
        id: "Inspection",
        projectId: "shrimp-project",
        primaryKey: "id",
        properties: [{ id: "id", label: "ID", type: "string", required: true }],
        searchAround: {
          incomingLinkTypeIdsToMerge: ["pond-inspection"],
          outgoingLinkTypeIdsToMerge: ["inspection-finding"]
        }
      }
    }, createPlatformOntologyPromotionPromoted(), parseIssues);
    assert.deepEqual(parseIssues, []);
    assert.deepEqual(definitions.objectTypes[0]?.searchAround, {
      incomingLinkTypeIdsToMerge: ["pond-inspection"],
      outgoingLinkTypeIdsToMerge: ["inspection-finding"]
    });
    definitions.links.push({
      id: "pond-inspection",
      label: "Foreign pond inspection",
      description: "Belongs to another project",
      from: "Inspection",
      to: "Inspection",
      cardinality: "one_to_many",
      dataSources: [],
      resolverTools: [],
      implemented: true,
      projectId: "other-project"
    } as PlatformOntologyDefinitions["links"][number], {
      id: "inspection-finding",
      label: "Foreign inspection finding",
      description: "Belongs to another project",
      from: "Inspection",
      to: "Inspection",
      cardinality: "one_to_many",
      dataSources: [],
      resolverTools: [],
      implemented: true,
      projectId: "other-project"
    } as PlatformOntologyDefinitions["links"][number]);

    const validationIssues: PlatformOntologyPromotionValidationIssue[] = [];
    validateOntologyDefinitions(definitions, validationIssues);
    assert.deepEqual(validationIssues.filter((item) => item.message.includes("Search Around")).map((item) => item.message), [
      "Object type Inspection Search Around references unknown link type: pond-inspection.",
      "Object type Inspection Search Around references unknown link type: inspection-finding."
    ]);
  });

  it("rejects invalid Panel Object View references and defaults", () => {
    const definitions: PlatformOntologyDefinitions = {
      objectTypes: [], links: [], dataSources: [], queryPatterns: [], sharedProperties: [],
      groups: [], interfaces: [], valueTypes: [], ontologyCodeRepositories: []
    };
    const issues: PlatformOntologyPromotionValidationIssue[] = [];
    applyPlatformOntologyPromotionDraft(definitions, {
      kind: "ontology_object_type",
      payload: {
        id: "Vessel",
        primaryKey: "vesselId",
        properties: [{ id: "vesselId", label: "Vessel ID", type: "string", required: true }],
        panelObjectView: {
          id: "vessel-panel",
          sections: [
            { id: "summary", propertyIds: ["missing", "missing"], columns: 3 },
            { id: "summary", propertyIds: [] }
          ]
        },
        defaultSelectionPanel: "object_view"
      }
    }, createPlatformOntologyPromotionPromoted(), issues);

    assert.deepEqual(issues.map((candidate) => candidate.message), [
      "Object type Vessel Panel Object View section summary contains duplicate properties.",
      "Object type Vessel Panel Object View section summary references unknown property missing.",
      "Object type Vessel Panel Object View section summary references unknown property missing.",
      "Object type Vessel Panel Object View section summary columns must be 1 or 2.",
      "Object type Vessel Panel Object View section id summary is duplicated.",
      "Object type Vessel Panel Object View section summary requires at least one property."
    ]);
  });

  it("publishes track geometry only from declared numeric time-series properties", () => {
    const definitions: PlatformOntologyDefinitions = {
      objectTypes: [], links: [], dataSources: [], queryPatterns: [], sharedProperties: [],
      groups: [], interfaces: [], valueTypes: [], ontologyCodeRepositories: []
    };
    const issues: PlatformOntologyPromotionValidationIssue[] = [];
    applyPlatformOntologyPromotionDraft(definitions, {
      kind: "ontology_object_type",
      payload: {
        id: "Vessel",
        primaryKey: "vesselId",
        properties: [
          { id: "vesselId", label: "Vessel ID", type: "string", required: true },
          { id: "latitudeSeries", label: "Latitude series", type: "number" },
          { id: "longitudeSeries", label: "Longitude series", type: "number" }
        ],
        timeSeriesProperties: [
          { propertyId: "latitudeSeries", valueType: "number" },
          { propertyId: "longitudeSeries", valueType: "number" }
        ],
        spatial: {
          trackBindings: [{
            bindingId: "reported-track",
            latitudeTimeSeriesPropertyId: "latitudeSeries",
            longitudeTimeSeriesPropertyId: "longitudeSeries"
          }]
        }
      }
    }, createPlatformOntologyPromotionPromoted(), issues);

    assert.equal(issues.length, 0);
    assert.deepEqual(definitions.objectTypes[0]?.timeSeriesProperties, [
      { propertyId: "latitudeSeries", valueType: "number" },
      { propertyId: "longitudeSeries", valueType: "number" }
    ]);
    assert.deepEqual(definitions.objectTypes[0]?.spatial, {
      pointBindings: [],
      trackBindings: [{
        bindingId: "reported-track",
        latitudeTimeSeriesPropertyId: "latitudeSeries",
        longitudeTimeSeriesPropertyId: "longitudeSeries",
        spatialReference: { srid: 4326, axisOrder: "longitude_latitude" }
      }]
    });
  });

  it("publishes WGS84 geoshape bindings only from declared properties", () => {
    const definitions: PlatformOntologyDefinitions = {
      objectTypes: [], links: [], dataSources: [], queryPatterns: [], sharedProperties: [],
      groups: [], interfaces: [], valueTypes: [], ontologyCodeRepositories: []
    };
    const issues: PlatformOntologyPromotionValidationIssue[] = [];
    applyPlatformOntologyPromotionDraft(definitions, {
      kind: "ontology_object_type",
      payload: {
        id: "PortZone",
        primaryKey: "zoneId",
        properties: [
          { id: "zoneId", label: "Zone ID", type: "string", required: true },
          { id: "boundary", label: "Boundary", type: "object" }
        ],
        spatial: {
          shapeBindings: [{
            bindingId: "boundary-shape",
            propertyId: "boundary"
          }]
        }
      }
    }, createPlatformOntologyPromotionPromoted(), issues);

    assert.deepEqual(issues, []);
    assert.deepEqual(definitions.objectTypes[0]?.spatial, {
      pointBindings: [],
      shapeBindings: [{
        bindingId: "boundary-shape",
        propertyId: "boundary",
        spatialReference: { srid: 4326, axisOrder: "longitude_latitude" }
      }]
    });
  });

  it("publishes H3 bindings only from declared string properties", () => {
    const definitions: PlatformOntologyDefinitions = {
      objectTypes: [], links: [], dataSources: [], queryPatterns: [], sharedProperties: [],
      groups: [], interfaces: [], valueTypes: [], ontologyCodeRepositories: []
    };
    const issues: PlatformOntologyPromotionValidationIssue[] = [];
    applyPlatformOntologyPromotionDraft(definitions, {
      kind: "ontology_object_type",
      payload: {
        id: "PondReading",
        primaryKey: "readingId",
        properties: [
          { id: "readingId", label: "Reading ID", type: "string", required: true },
          { id: "h3Cell", label: "H3 cell", type: "string" }
        ],
        spatial: {
          h3Bindings: [{ bindingId: "observation-grid", propertyId: "h3Cell" }]
        }
      }
    }, createPlatformOntologyPromotionPromoted(), issues);

    assert.deepEqual(issues, []);
    assert.deepEqual(definitions.objectTypes[0]?.spatial, {
      pointBindings: [],
      h3Bindings: [{ bindingId: "observation-grid", propertyId: "h3Cell" }]
    });
  });

  it("accepts uploaded project file datasets as object type backing data sources", () => {
    const result = validatePlatformOntologyPromotion({
      kind: "ontology_object_type",
      payload: {
        id: "Sales",
        name: "sales",
        primaryKey: "order_id",
        displayField: "order_id",
        dataSources: ["dataset:demo-manufacturing-ops:demo-manufacturing-ops-upload-files-dcb38ef6"],
        properties: [
          { id: "order_id", label: "order_id", type: "string", required: true }
        ]
      }
    }, emptyOntology());

    assert.equal(result.ok, true);
    assert.deepEqual(result.promoted.objectTypeIds, ["Sales"]);
    assert.deepEqual(result.promoted.dataSourceIds, ["dataset:demo-manufacturing-ops:demo-manufacturing-ops-upload-files-dcb38ef6"]);
    assert.equal(result.summary.errors, 0);
    assert.equal(result.issues.find((item) => item.message.includes("unknown data source")), undefined);
  });

  it("validates a project-dataset link against object types in the same pending workspace", () => {
    const dataSourceId = "dataset:project-one:project-one-data-pipeline-events";
    const result = validatePlatformOntologyPromotion({
      draftId: "link-draft",
      kind: "ontology",
      payload: {
        projectId: "project-one",
        links: [{
          id: "event-asset",
          label: "Event asset",
          from: "Event",
          to: "Asset",
          cardinality: "many_to_one",
          sourceProperty: "assetId",
          targetProperty: "assetId",
          fromSide: {
            objectTypeId: "Event",
            displayName: "Event",
            pluralDisplayName: "Events",
            apiName: "events",
            visibility: "normal"
          },
          toSide: {
            objectTypeId: "Asset",
            displayName: "Asset",
            apiName: "asset",
            visibility: "normal"
          },
          dataSources: [dataSourceId],
          implemented: true
        }]
      }
    }, {
      ...emptyOntology(),
      objectTypes: [{
        id: "Asset",
        label: "Asset",
        description: "Published asset",
        category: "test",
        primaryKey: "assetId",
        displayField: "assetId",
        dataSources: [],
        properties: [{ id: "assetId", label: "Asset ID", type: "string", required: true }],
        interfaces: [],
        tools: []
      }]
    }, [{
      draftId: "event-draft",
      kind: "ontology_object_type",
      payload: {
        id: "Event",
        name: "Event",
        primaryKey: "eventId",
        displayField: "eventId",
        dataSources: [dataSourceId],
        properties: [
          { id: "eventId", label: "Event ID", type: "string", required: true },
          { id: "assetId", label: "Asset ID", type: "string" }
        ],
        projectId: "project-one"
      }
    }]);

    assert.equal(result.ok, true);
    assert.deepEqual(result.promoted.linkIds, ["event-asset"]);
    assert.ok(result.promoted.dataSourceIds.includes(dataSourceId));
    assert.equal(result.issues.find((item) => item.message.includes("unknown from object type")), undefined);
    assert.equal(result.issues.find((item) => item.message.includes("unknown data source")), undefined);
  });

  it("publishes stable link identity and independent metadata for both traversal sides", () => {
    const definitions: PlatformOntologyDefinitions = {
      objectTypes: [{
        id: "Employee",
        label: "Employee",
        description: "Employee",
        category: "test",
        primaryKey: "id",
        displayField: "id",
        dataSources: [],
        properties: [{ id: "id", label: "ID", type: "string", required: true }],
        tools: []
      }, {
        id: "Company",
        label: "Company",
        description: "Company",
        category: "test",
        primaryKey: "id",
        displayField: "id",
        dataSources: [],
        properties: [{ id: "id", label: "ID", type: "string", required: true }],
        tools: []
      }],
      links: [], dataSources: [], queryPatterns: [], sharedProperties: [],
      groups: [], interfaces: [], valueTypes: [], ontologyCodeRepositories: []
    };
    const issues: PlatformOntologyPromotionValidationIssue[] = [];
    applyPlatformOntologyPromotionDraft(definitions, {
      kind: "ontology",
      payload: {
        links: [{
          id: "employee-employer",
          label: "Employee employer",
          from: "Employee",
          to: "Company",
          cardinality: "many_to_one",
          developmentStatus: "active",
          fromSide: {
            objectTypeId: "Employee",
            displayName: "Employee",
            pluralDisplayName: "Employees",
            apiName: "employees",
            visibility: "prominent"
          },
          toSide: {
            objectTypeId: "Company",
            displayName: "Employer",
            apiName: "employer",
            visibility: "normal"
          }
        }]
      }
    }, createPlatformOntologyPromotionPromoted(), issues);

    const link = definitions.links[0];
    assert.match(link?.rid ?? "", /^ri\.ontology\.main\.link-type\.[a-f0-9]{32}$/);
    assert.equal(link?.developmentStatus, "active");
    assert.deepEqual(link?.fromSide, {
      objectTypeId: "Employee",
      displayName: "Employee",
      pluralDisplayName: "Employees",
      apiName: "employees",
      visibility: "prominent"
    });
    assert.deepEqual(link?.toSide, {
      objectTypeId: "Company",
      displayName: "Employer",
      apiName: "employer",
      visibility: "normal"
    });
  });

  it("rejects duplicate link-side API names exposed from the same object type", () => {
    const result = validatePlatformOntologyPromotion({
      draftId: "duplicate-side-api",
      kind: "ontology",
      payload: {
        links: [{
          id: "employee-employer",
          from: "Employee",
          to: "Company",
          cardinality: "many_to_one",
          fromSide: { objectTypeId: "Employee", displayName: "Employee", apiName: "employees" },
          toSide: { objectTypeId: "Company", displayName: "Employer", apiName: "employer" }
        }, {
          id: "employee-payroll-company",
          from: "Employee",
          to: "Company",
          cardinality: "many_to_one",
          fromSide: { objectTypeId: "Employee", displayName: "Employee", apiName: "payrollEmployees" },
          toSide: { objectTypeId: "Company", displayName: "Payroll company", apiName: "employer" }
        }]
      }
    }, {
      ...emptyOntology(),
      objectTypes: [{
        id: "Employee",
        label: "Employee",
        description: "Employee",
        category: "test",
        primaryKey: "id",
        displayField: "id",
        dataSources: [],
        properties: [{ id: "id", label: "ID", type: "string", required: true }],
        tools: []
      }, {
        id: "Company",
        label: "Company",
        description: "Company",
        category: "test",
        primaryKey: "id",
        displayField: "id",
        dataSources: [],
        properties: [{ id: "id", label: "ID", type: "string", required: true }],
        tools: []
      }]
    }, []);

    assert.equal(result.ok, false);
    assert.ok(result.issues.some((item) =>
      item.message.includes("API name employer conflicts")
    ));
  });

  it("rejects foreign-key links that do not target a compatible primary key", () => {
    const result = validatePlatformOntologyPromotion({
      draftId: "invalid-foreign-key-link",
      kind: "ontology",
      payload: {
        links: [{
          id: "employee-employer",
          from: "Employee",
          to: "Company",
          cardinality: "one_to_many",
          sourceProperty: "companyId",
          targetProperty: "legacyId",
          fromSide: { objectTypeId: "Employee", displayName: "Employee", apiName: "employees" },
          toSide: { objectTypeId: "Company", displayName: "Employer", pluralDisplayName: "Employers", apiName: "employer" }
        }]
      }
    }, {
      ...emptyOntology(),
      objectTypes: [{
        id: "Employee",
        label: "Employee",
        description: "Employee",
        category: "test",
        primaryKey: "id",
        displayField: "id",
        dataSources: [],
        properties: [
          { id: "id", label: "ID", type: "string", required: true },
          { id: "companyId", label: "Company ID", type: "string", required: true }
        ],
        tools: []
      }, {
        id: "Company",
        label: "Company",
        description: "Company",
        category: "test",
        primaryKey: "id",
        displayField: "id",
        dataSources: [],
        properties: [
          { id: "id", label: "ID", type: "string", required: true },
          { id: "legacyId", label: "Legacy ID", type: "integer", required: true }
        ],
        tools: []
      }]
    }, []);

    assert.equal(result.ok, false);
    assert.ok(result.issues.some((item) => item.message.includes("target property must be the primary key id")));
    assert.ok(result.issues.some((item) => item.message.includes("only supports one-to-one or many-to-one")));
    assert.ok(result.issues.some((item) => item.message.includes("foreign-key property types must match")));
  });

  it("rejects many-to-many links without a backing datasource", () => {
    const result = validatePlatformOntologyPromotion({
      draftId: "invalid-many-to-many-link",
      kind: "ontology",
      payload: {
        links: [{
          id: "employee-project",
          from: "Employee",
          to: "Project",
          joinMethod: "dataset",
          cardinality: "many_to_many",
          fromSide: {
            objectTypeId: "Employee",
            displayName: "Employee",
            pluralDisplayName: "Employees",
            apiName: "employees"
          },
          toSide: {
            objectTypeId: "Project",
            displayName: "Project",
            pluralDisplayName: "Projects",
            apiName: "projects"
          }
        }]
      }
    }, {
      ...emptyOntology(),
      objectTypes: [{
        id: "Employee",
        label: "Employee",
        description: "Employee",
        category: "test",
        primaryKey: "id",
        displayField: "id",
        dataSources: [],
        properties: [{ id: "id", label: "ID", type: "string", required: true }],
        tools: []
      }, {
        id: "Project",
        label: "Project",
        description: "Project",
        category: "test",
        primaryKey: "id",
        displayField: "id",
        dataSources: [],
        properties: [{ id: "id", label: "ID", type: "string", required: true }],
        tools: []
      }]
    }, []);

    assert.equal(result.ok, false);
    assert.ok(result.issues.some((item) => item.message.includes("requires exactly one backing datasource")));
    assert.ok(result.issues.some((item) => item.message.includes("requires complete column and endpoint-property mappings")));
  });

  it("does not reinterpret a registry-native resolver link as a dataset join", () => {
    const definitions: PlatformOntologyDefinitions = {
      objectTypes: [{
        id: "Employee",
        label: "Employee",
        description: "Employee",
        category: "test",
        primaryKey: "id",
        displayField: "id",
        dataSources: ["employees"],
        properties: [{ id: "id", label: "ID", type: "string", required: true }],
        tools: []
      }, {
        id: "Company",
        label: "Company",
        description: "Company",
        category: "test",
        primaryKey: "id",
        displayField: "id",
        dataSources: ["companies"],
        properties: [{ id: "id", label: "ID", type: "string", required: true }],
        tools: []
      }],
      links: [{
        id: "employee-company-runtime",
        label: "Employee company",
        description: "Resolved by a runtime tool.",
        from: "Employee",
        to: "Company",
        cardinality: "many_to_one",
        dataSources: ["runtime-provenance"],
        resolverTools: ["company.lookup"],
        implemented: true
      }],
      dataSources: [],
      sourceMappings: [],
      queryPatterns: [],
      sharedProperties: [],
      groups: [],
      interfaces: [],
      valueTypes: [],
      ontologyCodeRepositories: []
    };
    const issues: PlatformOntologyPromotionValidationIssue[] = [];

    validateOntologyDefinitions(definitions, issues);

    assert.equal(issues.some((item) => item.message.includes("dataset relationship")), false);
  });

  it("allows a complete corrective draft to clear an invalid active registry", () => {
    const active = {
      ...emptyOntology(),
      objectTypes: [{
        id: "Employee",
        label: "Employee",
        description: "Employee",
        category: "test",
        primaryKey: "id",
        displayField: "id",
        dataSources: [],
        properties: [
          { id: "id", label: "ID", type: "string" as const, required: true },
          { id: "tags", label: "Tags", type: "array" as const }
        ],
        tools: []
      }],
      configuration: {
        ...emptyOntology().configuration,
        validation: {
          ok: false,
          errors: ["Object type Employee array property tags requires arrayItemType."],
          warnings: []
        }
      }
    };

    const result = validatePlatformOntologyPromotion({
      draftId: "repair-active-ontology",
      kind: "ontology",
      payload: {
        objectTypes: [{
          ...active.objectTypes[0],
          properties: [
            active.objectTypes[0]!.properties[0],
            { ...active.objectTypes[0]!.properties[1], arrayItemType: "string" }
          ]
        }]
      }
    }, active, []);

    assert.equal(result.ok, true);
    assert.ok(result.issues.some((item) =>
      item.severity === "warning"
      && item.message.includes("issue is absent from or governed by this candidate")
    ));
  });

  it("accepts complete dataset mappings and rejects invalid backing-object mappings", () => {
    const objectTypes: PlatformOntologyDefinitions["objectTypes"] = [{
      id: "Employee",
      label: "Employee",
      description: "Employee",
      category: "test",
      primaryKey: "id",
      displayField: "id",
      dataSources: [],
      properties: [{ id: "id", label: "ID", type: "string", required: true }],
      tools: []
    }, {
      id: "Project",
      label: "Project",
      description: "Project",
      category: "test",
      primaryKey: "id",
      displayField: "id",
      dataSources: [],
      properties: [{ id: "id", label: "ID", type: "string", required: true }],
      tools: []
    }, {
      id: "Assignment",
      label: "Assignment",
      description: "Assignment",
      category: "test",
      primaryKey: "assignmentId",
      displayField: "assignmentId",
      dataSources: [],
      properties: [
        { id: "assignmentId", label: "Assignment ID", type: "string", required: true },
        { id: "employeeId", label: "Employee ID", type: "string", required: true },
        { id: "projectCode", label: "Project code", type: "integer", required: true }
      ],
      tools: []
    }];
    const sides = {
      fromSide: { objectTypeId: "Employee", displayName: "Employee", pluralDisplayName: "Employees", apiName: "employees" },
      toSide: { objectTypeId: "Project", displayName: "Project", pluralDisplayName: "Projects", apiName: "projects" }
    };
    const datasetResult = validatePlatformOntologyPromotion({
      draftId: "valid-dataset-link",
      kind: "ontology",
      payload: {
        links: [{
          id: "employee-project",
          from: "Employee",
          to: "Project",
          joinMethod: "dataset",
          cardinality: "many_to_many",
          dataSources: ["assignments"],
          datasetJoin: {
            dataSourceId: "assignments",
            fromColumn: "employee_id",
            toColumn: "project_id",
            fromProperty: "id",
            toProperty: "id"
          },
          ...sides
        }]
      }
    }, {
      ...emptyOntology(),
      objectTypes,
      dataSources: [{
        id: "assignments",
        label: "Assignments",
        description: "Assignments",
        kind: "local_store",
        status: "ready",
        evidence: []
      }]
    }, []);
    assert.equal(datasetResult.ok, true);

    const backingResult = validatePlatformOntologyPromotion({
      draftId: "invalid-backing-object-link",
      kind: "ontology",
      payload: {
        links: [{
          id: "employee-project",
          from: "Employee",
          to: "Project",
          joinMethod: "object_type",
          cardinality: "many_to_many",
          backingObject: {
            objectTypeId: "Assignment",
            fromProperty: "employeeId",
            toProperty: "projectCode"
          },
          ...sides
        }]
      }
    }, {
      ...emptyOntology(),
      objectTypes
    }, []);
    assert.equal(backingResult.ok, false);
    assert.ok(backingResult.issues.some((item) => item.message.includes("backing target property type must match")));
  });

  it("accepts vector properties and maps creation interface and group ids", () => {
    const definitions: PlatformOntologyDefinitions = {
      objectTypes: [],
      links: [],
      dataSources: [],
      queryPatterns: [],
      sharedProperties: [],
      groups: [],
      interfaces: [],
      valueTypes: [],
      ontologyCodeRepositories: []
    };
    const promoted = createPlatformOntologyPromotionPromoted();
    const issues: PlatformOntologyPromotionValidationIssue[] = [];
    const payload = {
      id: "SupportRequest",
      name: "support request",
      primaryKey: "PrimaryKey",
      displayField: "PrimaryKey",
      groupIds: ["operations"],
      interfaceIds: ["embeddable-resource"],
      properties: [
        { id: "PrimaryKey", label: "Primary key", type: "string", required: true },
        { id: "Embedding", label: "Embedding", type: "vector" }
      ]
    };

    applyPlatformOntologyPromotionDraft(definitions, {
      kind: "ontology_object_type",
      payload
    }, promoted, issues);

    const result = validatePlatformOntologyPromotion({
      kind: "ontology_object_type",
      payload
    }, {
      ...emptyOntology(),
      groups: [{
        id: "operations",
        label: "Operations",
        description: "Operations",
        objectTypeIds: [],
        status: "ready"
      }],
      interfaces: [{
        id: "embeddable-resource",
        label: "Embeddable resource",
        description: "Resource with an embedding vector",
        propertyIds: ["Embedding"],
        actionTypeIds: [],
        implementedBy: [],
        status: "ready"
      }]
    });

    assert.equal(result.ok, true);
    assert.equal(result.summary.errors, 0);
    assert.equal(result.issues.find((item) => item.message.includes("unsupported type: vector")), undefined);
    assert.equal(result.issues.find((item) => item.message.includes("references unknown property: Embedding")), undefined);
    assert.deepEqual(definitions.objectTypes[0]?.groups, ["operations"]);
    assert.deepEqual(definitions.objectTypes[0]?.interfaces, ["embeddable-resource"]);
  });

  it("accepts short interface property ids when implemented object types provide them", () => {
    const result = validatePlatformOntologyPromotion({
      kind: "ontology",
      payload: {}
    }, {
      ...emptyOntology(),
      objectTypes: [{
        id: "MirroredRow",
        label: "Mirrored row",
        description: "Mirrored row",
        category: "mirror",
        primaryKey: "sourcePrimaryKey",
        displayField: "displayName",
        dataSources: [],
        properties: [
          { id: "sourcePrimaryKey", label: "Source primary key", type: "string", required: true },
          { id: "displayName", label: "Display name", type: "string", required: true }
        ],
        interfaces: ["mirrored-row"],
        tools: []
      }],
      interfaces: [{
        id: "mirrored-row",
        label: "Mirrored row",
        description: "Mirror interface",
        propertyIds: ["sourcePrimaryKey", "displayName"],
        actionTypeIds: [],
        implementedBy: [],
        status: "ready"
      }]
    });

    assert.equal(result.ok, true);
    assert.equal(result.issues.find((item) => item.message.includes("references unknown property")), undefined);
  });

  it("refreshes implicit category interfaces when an object type schema changes", () => {
    const active = withDerivedOntologyResources({
      ...emptyOntology(),
      objectTypes: [{
        id: "PortCall",
        label: "Port call",
        description: "Port call",
        category: "singapore_maritime",
        primaryKey: "portCallId",
        displayField: "portCallId",
        dataSources: [],
        properties: [
          { id: "portCallId", label: "Port call ID", type: "string", required: true },
          { id: "originPortId", label: "Origin port ID", type: "string" }
        ],
        interfaces: [],
        tools: []
      }]
    });
    const result = validatePlatformOntologyPromotion({
      kind: "ontology",
      payload: {
        objectTypes: [{
          ...active.objectTypes[0],
          properties: [
            { id: "portCallId", label: "Port call ID", type: "string", required: true },
            { id: "originLocationId", label: "Origin maritime location ID", type: "string" }
          ]
        }]
      }
    }, active);

    assert.equal(result.issues.some((item) => item.message.includes("originPortId")), false);
    assert.equal(result.issues.some((item) => item.message.includes("originLocationId")), false);
  });

  it("preserves project binding on promoted ontology definitions", () => {
    const definitions: PlatformOntologyDefinitions = {
      objectTypes: [],
      links: [],
      dataSources: [],
      queryPatterns: [],
      sharedProperties: [],
      groups: [],
      interfaces: [],
      valueTypes: [],
      ontologyCodeRepositories: []
    };
    applyPlatformOntologyPromotionDraft(definitions, {
      kind: "ontology",
      payload: {
        objectTypes: [{
          id: "SupportRequest",
          name: "Support request",
          dataSources: ["generated:/project/support_requests"],
          projectBinding: {
            projectId: "project-one",
            resourceId: "support-requests",
            resourceType: "foundry-file"
          },
          properties: [
            { id: "request_id", label: "Request ID", type: "string", required: true }
          ]
        }],
        links: [{
          id: "support-request-self",
          from: "SupportRequest",
          to: "SupportRequest",
          dataSources: ["generated:/project/support_requests"],
          projectBinding: {
            projectId: "project-one",
            resourceId: "support-requests",
            resourceType: "foundry-file"
          }
        }],
        dataSources: [{
          id: "generated:/project/support_requests",
          label: "Support requests",
          projectBinding: {
            projectId: "project-one",
            resourceId: "support-requests",
            resourceType: "foundry-file"
          }
        }]
      }
    }, createPlatformOntologyPromotionPromoted(), []);

    assert.deepEqual((definitions.objectTypes[0] as { projectBinding?: unknown }).projectBinding, {
      projectId: "project-one",
      resourceId: "support-requests",
      resourceType: "foundry-file"
    });
    assert.deepEqual((definitions.links[0] as { projectBinding?: unknown }).projectBinding, {
      projectId: "project-one",
      resourceId: "support-requests",
      resourceType: "foundry-file"
    });
    assert.deepEqual((definitions.dataSources[0] as { projectBinding?: unknown }).projectBinding, {
      projectId: "project-one",
      resourceId: "support-requests",
      resourceType: "foundry-file"
    });
  });

  it("keeps same-id project scoped definitions separate and deletes only the requested scope", () => {
    const createDefinitions = (): PlatformOntologyDefinitions => ({
      objectTypes: [{
        id: "Order",
        label: "Project one order",
        category: "custom",
        description: "Project one order object",
        primaryKey: "id",
        displayField: "id",
        dataSources: [],
        properties: [{ id: "id", label: "ID", type: "string", required: true }],
        tools: [],
        projectId: "project-one",
        projectBinding: { projectId: "project-one", resourceId: "orders-one", resourceType: "ontology-object" }
      } as PlatformOntologyDefinitions["objectTypes"][number], {
        id: "Order",
        label: "Project one resource two order",
        category: "custom",
        description: "Project one resource two order object",
        primaryKey: "id",
        displayField: "id",
        dataSources: [],
        properties: [{ id: "id", label: "ID", type: "string", required: true }],
        tools: [],
        projectId: "project-one",
        projectBinding: { projectId: "project-one", resourceId: "orders-two", resourceType: "ontology-object" }
      } as PlatformOntologyDefinitions["objectTypes"][number]],
      links: [{
        id: "order-self",
        label: "Order self",
        from: "Order",
        to: "Order",
        cardinality: "one_to_many",
        description: "Project one order self link",
        dataSources: [],
        resolverTools: [],
        implemented: true,
        projectId: "project-one",
        projectBinding: { projectId: "project-one", resourceId: "orders-one", resourceType: "ontology-link" }
      } as PlatformOntologyDefinitions["links"][number], {
        id: "order-self-r2",
        label: "Order self r2",
        from: "Order",
        to: "Order",
        cardinality: "one_to_many",
        description: "Project one resource two order self link",
        dataSources: [],
        resolverTools: [],
        implemented: true,
        projectId: "project-one",
        projectBinding: { projectId: "project-one", resourceId: "orders-two", resourceType: "ontology-link" }
      } as PlatformOntologyDefinitions["links"][number]],
      dataSources: [],
      queryPatterns: [{
        id: "order-query",
        label: "Order query",
        description: "Project one order query",
        startTypes: ["Order"],
        traverses: ["order-self"],
        tools: [],
        scenarioIds: [],
        status: "ready",
        projectId: "project-one",
        projectBinding: { projectId: "project-one", resourceId: "orders-one", resourceType: "ontology-query" }
      } as PlatformOntologyDefinitions["queryPatterns"][number], {
        id: "order-query-r2",
        label: "Order query r2",
        description: "Project one resource two order query",
        startTypes: ["Order"],
        traverses: ["order-self-r2"],
        tools: [],
        scenarioIds: [],
        status: "ready",
        projectId: "project-one",
        projectBinding: { projectId: "project-one", resourceId: "orders-two", resourceType: "ontology-query" }
      } as PlatformOntologyDefinitions["queryPatterns"][number]],
      sharedProperties: [],
      groups: [],
      interfaces: [],
      valueTypes: [],
      ontologyCodeRepositories: []
    });
    const definitions = createDefinitions();

    applyPlatformOntologyPromotionDraft(definitions, {
      kind: "ontology_object_type",
      payload: {
        id: "Order",
        name: "Project two order",
        projectBinding: { projectId: "project-two", resourceId: "orders-two", resourceType: "ontology-object" },
        properties: [{ id: "id", label: "ID", type: "string", required: true }]
      }
    }, createPlatformOntologyPromotionPromoted(), []);

    assert.deepEqual(definitions.objectTypes.map((item) => ({
      id: item.id,
      projectId: item.projectId,
      resourceId: item.projectBinding?.resourceId,
      label: item.label
    })), [
      { id: "Order", projectId: "project-one", resourceId: "orders-one", label: "Project one order" },
      { id: "Order", projectId: "project-one", resourceId: "orders-two", label: "Project one resource two order" },
      { id: "Order", projectId: "project-two", resourceId: "orders-two", label: "Project two order" }
    ]);

    applyPlatformOntologyPromotionDraft(definitions, {
      kind: "ontology",
      payload: {
        operation: "delete",
        projectBinding: { projectId: "project-one", resourceId: "orders-one", resourceType: "ontology-object" },
        objectTypes: [{ id: "Order", operation: "delete", deleted: true }]
      }
    }, createPlatformOntologyPromotionPromoted(), []);

    assert.deepEqual(definitions.objectTypes.map((item) => ({
      id: item.id,
      projectId: item.projectId,
      resourceId: item.projectBinding?.resourceId,
      label: item.label
    })), [
      { id: "Order", projectId: "project-one", resourceId: "orders-two", label: "Project one resource two order" },
      { id: "Order", projectId: "project-two", resourceId: "orders-two", label: "Project two order" }
    ]);
    assert.deepEqual(definitions.links.map((item) => ({
      id: item.id,
      projectId: item.projectId,
      resourceId: item.projectBinding?.resourceId
    })), [
      { id: "order-self-r2", projectId: "project-one", resourceId: "orders-two" }
    ]);
    assert.deepEqual(definitions.queryPatterns.map((item) => ({
      id: item.id,
      projectId: item.projectId,
      resourceId: item.projectBinding?.resourceId
    })), [
      { id: "order-query-r2", projectId: "project-one", resourceId: "orders-two" }
    ]);
  });

  it("deletes a project-only definition without deleting the same id inside a project resource", () => {
    const definitions: PlatformOntologyDefinitions = {
      objectTypes: [{
        id: "Vessel",
        label: "Core vessel",
        category: "custom",
        description: "Resource-scoped core vessel",
        primaryKey: "id",
        displayField: "id",
        dataSources: [],
        properties: [{ id: "id", label: "ID", type: "string", required: true }],
        tools: [],
        projectId: "project-one",
        projectBinding: { projectId: "project-one", resourceId: "maritime-core", resourceType: "ontology-object" }
      } as PlatformOntologyDefinitions["objectTypes"][number], {
        id: "Vessel",
        label: "Project vessel overlay",
        category: "custom",
        description: "Project-only vessel overlay",
        primaryKey: "id",
        displayField: "id",
        dataSources: [],
        properties: [{ id: "id", label: "ID", type: "string", required: true }],
        tools: [],
        projectId: "project-one",
        projectBinding: { projectId: "project-one" }
      } as PlatformOntologyDefinitions["objectTypes"][number]],
      links: [{
        id: "core-vessel-self",
        label: "Core vessel self",
        from: "Vessel",
        to: "Vessel",
        cardinality: "one_to_many",
        description: "Resource-scoped core vessel link",
        dataSources: [],
        resolverTools: [],
        implemented: true,
        projectId: "project-one",
        projectBinding: { projectId: "project-one", resourceId: "maritime-core", resourceType: "ontology-object" }
      } as PlatformOntologyDefinitions["links"][number], {
        id: "overlay-vessel-self",
        label: "Overlay vessel self",
        from: "Vessel",
        to: "Vessel",
        cardinality: "one_to_many",
        description: "Project-only vessel link",
        dataSources: [],
        resolverTools: [],
        implemented: true,
        projectId: "project-one",
        projectBinding: { projectId: "project-one" }
      } as PlatformOntologyDefinitions["links"][number]],
      dataSources: [],
      queryPatterns: [],
      sharedProperties: [],
      groups: [],
      interfaces: [],
      valueTypes: [],
      ontologyCodeRepositories: []
    };

    applyPlatformOntologyPromotionDraft(definitions, {
      kind: "ontology",
      payload: {
        operation: "delete",
        projectBinding: { projectId: "project-one" },
        objectTypes: [{ id: "Vessel", operation: "delete", deleted: true }]
      }
    }, createPlatformOntologyPromotionPromoted(), []);

    assert.deepEqual(definitions.objectTypes.map((item) => ({
      id: item.id,
      resourceId: item.projectBinding?.resourceId,
      label: item.label
    })), [
      { id: "Vessel", resourceId: "maritime-core", label: "Core vessel" }
    ]);
    assert.deepEqual(definitions.links.map((item) => item.id), ["core-vessel-self"]);
  });

  it("allows governed definition-source retirement through inherited errors but blocks new errors", () => {
    const active = emptyOntology();
    active.configuration.validation = {
      ok: false,
      errors: ["Legacy registry validation error."],
      warnings: []
    };
    active.objectTypes = [{
      id: "Vessel",
      label: "Core vessel",
      category: "custom",
      description: "Resource-scoped core vessel",
      primaryKey: "id",
      displayField: "id",
      dataSources: [],
      properties: [{ id: "id", label: "ID", type: "string", required: true }],
      tools: [],
      projectId: "project-one",
      projectBinding: { projectId: "project-one", resourceId: "maritime-core", resourceType: "ontology-object" }
    }, {
      id: "Vessel",
      label: "Project vessel overlay",
      category: "custom",
      description: "Project-only vessel overlay",
      primaryKey: "id",
      displayField: "id",
      dataSources: [],
      properties: [{ id: "id", label: "ID", type: "string", required: true }],
      tools: [],
      projectId: "project-one",
      projectBinding: { projectId: "project-one" }
    }];
    active.links = [{
      id: "broken-core-link",
      label: "Broken core link",
      from: "Vessel",
      to: "MissingType",
      cardinality: "many_to_one",
      description: "Pre-existing invalid resource link",
      dataSources: [],
      resolverTools: [],
      implemented: true,
      projectId: "project-one",
      projectBinding: { projectId: "project-one", resourceId: "maritime-core", resourceType: "ontology-object" }
    }];

    const result = validatePlatformOntologyPromotion({
      kind: "ontology",
      payload: {
        cleanupMode: "retire_definition_source",
        operation: "delete",
        projectBinding: { projectId: "project-one" },
        objectTypes: [{ id: "Vessel", operation: "delete", deleted: true }]
      }
    }, active);

    assert.equal(result.ok, true, JSON.stringify(result.issues));
    assert.equal(result.summary.objectTypes, 1);
    assert.ok(result.issues.some((item) =>
      item.severity === "warning"
      && item.message.includes("Legacy registry validation error")
    ));
    assert.ok(result.issues.some((item) =>
      item.severity === "warning"
      && item.message.includes("MissingType")
    ));

    const unsafe = validatePlatformOntologyPromotion({
      kind: "ontology",
      payload: {
        cleanupMode: "retire_definition_source",
        projectBinding: { projectId: "project-one" },
        links: [{
          id: "new-broken-link",
          from: "Vessel",
          to: "AnotherMissingType",
          cardinality: "many_to_one"
        }]
      }
    }, active);

    assert.equal(unsafe.ok, false);
    assert.ok(unsafe.issues.some((item) =>
      item.severity === "error"
      && item.message.includes("AnotherMissingType")
    ));
  });

  it("allows a resource-scoped definition-source merge through inherited errors", () => {
    const active = emptyOntology();
    active.configuration.validation = {
      ok: false,
      errors: ["Legacy registry validation error."],
      warnings: []
    };
    active.objectTypes = [{
      id: "PortTrafficStatistic",
      label: "Port traffic statistic",
      category: "custom",
      description: "Canonical maritime statistic",
      primaryKey: "statisticId",
      displayField: "periodLabel",
      dataSources: [],
      properties: [
        { id: "statisticId", label: "Statistic ID", type: "string", required: true },
        { id: "periodLabel", label: "Period", type: "string", required: true }
      ],
      tools: [],
      projectId: "project-one",
      projectBinding: { projectId: "project-one", resourceId: "maritime-core", resourceType: "ontology-object" }
    }];

    const result = validatePlatformOntologyPromotion({
      kind: "ontology",
      payload: {
        cleanupMode: "merge_definition_source",
        projectBinding: { projectId: "project-one", resourceId: "maritime-core", resourceType: "ontology-object" },
        objectTypes: [{
          id: "PortTrafficStatistic",
          label: "Port traffic statistic",
          category: "custom",
          description: "Canonical maritime statistic",
          primaryKey: "statisticId",
          displayField: "periodLabel",
          dataSources: [],
          properties: [
            { id: "statisticId", label: "Statistic ID", type: "string", required: true },
            { id: "periodLabel", label: "Period", type: "string", required: true },
            { id: "containerThroughput", label: "Container throughput", type: "double" }
          ],
          projectBinding: { projectId: "project-one", resourceId: "maritime-core", resourceType: "ontology-object" }
        }]
      }
    }, active);

    assert.equal(result.ok, true, JSON.stringify(result.issues));
    assert.equal(result.summary.objectTypes, 1);
    assert.ok(result.issues.some((item) =>
      item.severity === "warning"
      && item.message.includes("Legacy registry validation error")
    ));
  });

  it("allows a source-schema review through inherited errors without permitting mapping defects", () => {
    const active = emptyOntology();
    active.configuration.validation = {
      ok: false,
      errors: ["Legacy registry validation error."],
      warnings: []
    };
    active.dataSources = [{
      id: "source:asset",
      label: "Asset source",
      description: "Governed asset source",
      kind: "dataset",
      status: "ready",
      evidence: []
    }];
    active.objectTypes = [{
      id: "Asset",
      label: "Asset",
      category: "custom",
      description: "Governed asset",
      primaryKey: "id",
      displayField: "name",
      dataSources: ["source:asset"],
      properties: [
        { id: "id", label: "ID", type: "string", required: true },
        { id: "name", label: "Name", type: "string" }
      ],
      tools: []
    }];
    active.sourceMappings = [{
      id: "mapping:asset-source",
      label: "Asset mapping",
      description: "Governed asset source mapping",
      sourceId: "connection-1",
      artifactId: "artifact-1",
      entityId: "asset_table",
      dataSourceId: "source:asset",
      fieldFingerprint: "fields-v1",
      status: "review_required",
      targetObjectTypeId: "Asset",
      primaryKeyField: "asset_id",
      displayField: "asset_name",
      fields: [
        { sourceField: "asset_id", targetPropertyId: "id", nullable: false },
        { sourceField: "asset_name", targetPropertyId: "name", nullable: false }
      ],
      evidence: []
    }];

    const reviewedMapping = { ...active.sourceMappings[0]!, status: "mapped" as const };
    const result = validatePlatformOntologyPromotion({
      kind: "ontology",
      payload: {
        cleanupMode: "review_source_schema",
        sourceMappings: [reviewedMapping]
      }
    }, active);

    assert.equal(result.ok, true, JSON.stringify(result.issues));
    assert.deepEqual(result.promoted.sourceMappingIds, ["mapping:asset-source"]);
    assert.ok(result.issues.some((item) =>
      item.severity === "warning"
      && item.message.includes("Legacy registry validation error")
    ));

    const unsafe = validatePlatformOntologyPromotion({
      kind: "ontology",
      payload: {
        cleanupMode: "review_source_schema",
        sourceMappings: [{ ...reviewedMapping, fields: [] }]
      }
    }, active);
    assert.equal(unsafe.ok, false);
  });

  it("validates same-id ontology definitions independently across project scopes", () => {
    const definitions: PlatformOntologyDefinitions = {
      objectTypes: [{
        id: "Order",
        label: "Project one order",
        category: "custom",
        description: "Project one order object",
        primaryKey: "id",
        displayField: "id",
        dataSources: ["source.orders"],
        properties: [{ id: "id", label: "ID", type: "string", required: true }],
        tools: [],
        projectId: "project-one",
        projectBinding: { projectId: "project-one", resourceId: "orders-one", resourceType: "ontology-object" }
      } as PlatformOntologyDefinitions["objectTypes"][number], {
        id: "Order",
        label: "Project two order",
        category: "custom",
        description: "Project two order object",
        primaryKey: "id",
        displayField: "id",
        dataSources: ["source.orders"],
        properties: [{ id: "id", label: "ID", type: "string", required: true }],
        tools: [],
        projectId: "project-two",
        projectBinding: { projectId: "project-two", resourceId: "orders-one", resourceType: "ontology-object" }
      } as PlatformOntologyDefinitions["objectTypes"][number]],
      links: [],
      dataSources: [{
        id: "source.orders",
        label: "Project one orders",
        kind: "mirrored-dataset",
        status: "ready",
        description: "Project one orders source",
        evidence: [],
        projectId: "project-one",
        projectBinding: { projectId: "project-one", resourceId: "orders-one", resourceType: "dataset" }
      } as PlatformOntologyDefinitions["dataSources"][number], {
        id: "source.orders",
        label: "Project two orders",
        kind: "mirrored-dataset",
        status: "ready",
        description: "Project two orders source",
        evidence: [],
        projectId: "project-two",
        projectBinding: { projectId: "project-two", resourceId: "orders-one", resourceType: "dataset" }
      } as PlatformOntologyDefinitions["dataSources"][number]],
      queryPatterns: [{
        id: "order-review",
        label: "Project one order review",
        description: "Review project one orders",
        startTypes: ["Order"],
        traverses: [],
        tools: [],
        scenarioIds: [],
        status: "ready",
        projectId: "project-one",
        projectBinding: { projectId: "project-one", resourceId: "orders-one", resourceType: "ontology-query" }
      } as PlatformOntologyDefinitions["queryPatterns"][number], {
        id: "order-review",
        label: "Project two order review",
        description: "Review project two orders",
        startTypes: ["Order"],
        traverses: [],
        tools: [],
        scenarioIds: [],
        status: "ready",
        projectId: "project-two",
        projectBinding: { projectId: "project-two", resourceId: "orders-one", resourceType: "ontology-query" }
      } as PlatformOntologyDefinitions["queryPatterns"][number]],
      sharedProperties: [],
      groups: [],
      interfaces: [],
      valueTypes: [],
      ontologyCodeRepositories: []
    };
    const scopedIssues: PlatformOntologyPromotionValidationIssue[] = [];

    validateOntologyDefinitions(definitions, scopedIssues);

    assert.equal(scopedIssues.some((item) => item.message.includes("Duplicate ontology")), false);

    const duplicatedSameScope = {
      ...definitions.objectTypes[0]!,
      label: "Duplicate project one order"
    };
    const duplicateIssues: PlatformOntologyPromotionValidationIssue[] = [];

    validateOntologyDefinitions({
      ...definitions,
      objectTypes: [...definitions.objectTypes, duplicatedSameScope]
    }, duplicateIssues);

    assert.equal(duplicateIssues.some((item) => item.message === "Duplicate ontology object type id: Order"), true);
  });

  it("promotes shared properties, groups, interfaces, value types, and Ontology as Code repositories from ontology drafts", () => {
    const definitions: PlatformOntologyDefinitions = {
      objectTypes: [{
        id: "Asset",
        label: "Asset",
        category: "operations",
        description: "Asset object",
        primaryKey: "asset_id",
        displayField: "asset_id",
        dataSources: [],
        properties: [{
          id: "status",
          label: "Status",
          type: "enum",
          enumValues: ["active", "retired"],
          sharedPropertyId: "status",
          valueTypeId: "value-type:asset-status"
        }],
        tools: []
      }],
      links: [{
        id: "asset-parent",
        label: "Asset parent",
        from: "Asset",
        to: "Asset",
        cardinality: "many_to_one",
        description: "Asset hierarchy",
        dataSources: [],
        resolverTools: [],
        implemented: true
      }],
      dataSources: [],
      queryPatterns: [],
      sharedProperties: [],
      groups: [],
      interfaces: [],
      valueTypes: [],
      ontologyCodeRepositories: []
    };
    const promoted = createPlatformOntologyPromotionPromoted();
    const issues: PlatformOntologyPromotionValidationIssue[] = [];

    applyPlatformOntologyPromotionDraft(definitions, {
      kind: "ontology",
      payload: {
        sharedProperties: [{
          id: "shared-property:status",
          apiName: "status",
          label: "Status",
          description: "Shared lifecycle status",
          type: "enum",
          objectTypeIds: ["Asset"],
          propertyIds: ["Asset.status"],
          valueTypeId: "value-type:asset-status"
        }],
        groups: [{
          id: "operations",
          apiName: "operations",
          label: "Operations",
          description: "Operational asset model",
          objectTypeIds: ["Asset"],
          searchable: true,
          filterable: true
        }],
        interfaces: [{
          id: "trackable",
          apiName: "trackable",
          label: "Trackable",
          description: "Common trackable resource contract",
          propertyIds: ["Asset.status", "shared-property:status"],
          propertyRequirements: [{
            propertyId: "Asset.status",
            label: "Status",
            required: true,
            sharedPropertyId: "status",
            valueTypeId: "value-type:asset-status"
          }],
          linkTypeConstraints: [{
            id: "trackable:parent",
            label: "Parent asset",
            targetKind: "objectType",
            targetId: "Asset",
            cardinality: "many_to_one",
            required: false,
            fulfilledByLinkTypeIds: ["asset-parent"]
          }],
          actionTypeIds: [],
          implementedBy: ["Asset"]
        }],
        valueTypes: [{
          id: "value-type:asset-status",
          apiName: "assetStatus",
          label: "Asset status",
          description: "Asset lifecycle status",
          baseType: "enum",
          constraints: ["enum:active|retired"],
          constraintDefinitions: [{
            kind: "enum",
            values: ["active", "retired"]
          }],
          previewValue: "active",
          usedByProperties: ["Asset.status"]
        }],
        ontologyCodeRepositories: [{
          id: "ontology-as-code:operations",
          apiName: "operationsOntologyCode",
          label: "Operations ontology code",
          description: "Code repository importing operations ontology entities",
          repositoryId: "operations-ontology",
          branch: "main",
          source: "code_repository",
          filePaths: ["src/ontology/asset.ts"],
          ontologyImports: {
            objectTypeIds: ["Asset"],
            linkTypeIds: ["asset-parent"],
            interfaceIds: ["trackable"]
          }
        }]
      }
    }, promoted, issues);

    assert.deepEqual(promoted.sharedPropertyIds, ["shared-property:status"]);
    assert.deepEqual(promoted.groupIds, ["operations"]);
    assert.deepEqual(promoted.interfaceIds, ["trackable"]);
    assert.deepEqual(promoted.valueTypeIds, ["value-type:asset-status"]);
    assert.deepEqual(promoted.ontologyCodeRepositoryIds, ["ontology-as-code:operations"]);
    assert.deepEqual(definitions.sharedProperties.map((item) => item.id), ["shared-property:status"]);
    assert.deepEqual(definitions.groups.map((item) => item.id), ["operations"]);
    assert.deepEqual(definitions.interfaces.map((item) => item.id), ["trackable"]);
    assert.deepEqual(definitions.valueTypes.map((item) => item.id), ["value-type:asset-status"]);
    assert.deepEqual(definitions.ontologyCodeRepositories.map((item) => item.id), ["ontology-as-code:operations"]);
    assert.equal(issues.length, 0);
  });

  it("validates advanced value type constraint references and base type compatibility", () => {
    const definitions: PlatformOntologyDefinitions = {
      objectTypes: [],
      links: [],
      dataSources: [],
      queryPatterns: [],
      sharedProperties: [],
      groups: [],
      interfaces: [],
      valueTypes: [{
        id: "value-type:uuid",
        apiName: "uuid",
        label: "UUID",
        description: "UUID value",
        baseType: "string",
        constraints: [],
        constraintDefinitions: [{ id: "uuid", kind: "uuid" }],
        usedByProperties: [],
        status: "ready"
      }, {
        id: "value-type:tags",
        apiName: "tags",
        label: "Tags",
        description: "Unique tag list",
        baseType: "list",
        constraints: [],
        constraintDefinitions: [
          { id: "unique", kind: "array_unique" },
          { id: "nested", kind: "array_nested", nestedValueTypeId: "value-type:uuid" }
        ],
        usedByProperties: [],
        status: "ready"
      }, {
        id: "value-type:location",
        apiName: "location",
        label: "Location",
        description: "Location struct",
        baseType: "struct",
        constraints: [],
        constraintDefinitions: [{
          id: "fields",
          kind: "struct_fields",
          fieldValueTypeIds: { latitude: "value-type:uuid" }
        }],
        usedByProperties: [],
        status: "ready"
      }],
      ontologyCodeRepositories: []
    };
    const validIssues: PlatformOntologyPromotionValidationIssue[] = [];
    validateOntologyDefinitions(definitions, validIssues);
    assert.equal(validIssues.length, 0);

    const invalidIssues: PlatformOntologyPromotionValidationIssue[] = [];
    validateOntologyDefinitions({
      ...definitions,
      valueTypes: [{
        ...definitions.valueTypes[1]!,
        baseType: "string",
        constraintDefinitions: [{
          id: "nested",
          kind: "array_nested",
          nestedValueTypeId: "value-type:missing"
        }]
      }]
    }, invalidIssues);
    assert.equal(invalidIssues.some((item) => item.message.includes("array_nested constraint requires an array base type")), true);
    assert.equal(invalidIssues.some((item) => item.message.includes("references unknown value type: value-type:missing")), true);

    const cyclicIssues: PlatformOntologyPromotionValidationIssue[] = [];
    validateOntologyDefinitions({
      ...definitions,
      valueTypes: [{
        ...definitions.valueTypes[1]!,
        constraintDefinitions: [{
          id: "self",
          kind: "array_nested",
          nestedValueTypeId: "value-type:tags"
        }]
      }, {
        ...definitions.valueTypes[2]!,
        constraintDefinitions: [{
          id: "self",
          kind: "struct_fields",
          fieldValueTypeIds: { parent: "value-type:location" }
        }]
      }]
    }, cyclicIssues);
    assert.ok(cyclicIssues.some((item) => item.message.includes("value-type:tags -> value-type:tags")));
    assert.ok(cyclicIssues.some((item) => item.message.includes("value-type:location -> value-type:location")));
  });

  it("enforces value type version governance for immutable validation rules", () => {
    const definitions: PlatformOntologyDefinitions = {
      objectTypes: [{
        id: "Asset",
        label: "Asset",
        category: "operations",
        description: "Asset object",
        primaryKey: "asset_id",
        displayField: "asset_id",
        dataSources: [],
        properties: [{
          id: "status",
          label: "Status",
          type: "enum",
          valueTypeId: "value-type:asset-status"
        }],
        tools: []
      }],
      links: [],
      dataSources: [],
      queryPatterns: [],
      sharedProperties: [{
        id: "shared-property:status",
        label: "Status",
        description: "Shared lifecycle status",
        type: "enum",
        objectTypeIds: ["Asset"],
        propertyIds: ["Asset.status"],
        valueTypeId: "value-type:asset-status",
        requiredCount: 1,
        status: "ready"
      }],
      groups: [],
      interfaces: [{
        id: "trackable",
        label: "Trackable",
        description: "Trackable contract",
        propertyIds: ["Asset.status"],
        propertyRequirements: [{
          propertyId: "Asset.status",
          required: true,
          valueTypeId: "value-type:asset-status"
        }],
        actionTypeIds: [],
        implementedBy: ["Asset"],
        status: "ready"
      }],
      valueTypes: [{
        id: "value-type:asset-status",
        apiName: "assetStatus",
        label: "Asset status",
        description: "Asset lifecycle status",
        version: "1.0.0",
        baseType: "enum",
        constraints: ["enum:active|retired"],
        constraintDefinitions: [{ id: "enum", kind: "enum", values: ["active", "retired"] }],
        usedByProperties: ["Asset.status"],
        status: "ready"
      }],
      ontologyCodeRepositories: []
    };
    const createDefinitions = (): PlatformOntologyDefinitions =>
      JSON.parse(JSON.stringify(definitions)) as PlatformOntologyDefinitions;
    const promoted = createPlatformOntologyPromotionPromoted();
    const issues: PlatformOntologyPromotionValidationIssue[] = [];

    applyPlatformOntologyPromotionDraft(createDefinitions(), {
      kind: "ontology",
      payload: {
        valueTypes: [{
          id: "value-type:asset-status",
          apiName: "assetStatus",
          label: "Asset lifecycle status",
          description: "Metadata-only update",
          version: "1.0.0",
          baseType: "enum",
          constraints: ["enum:active|retired"],
          usedByProperties: ["Asset.status"]
        }]
      }
    }, promoted, issues);

    assert.equal(issues.length, 0);

    applyPlatformOntologyPromotionDraft(createDefinitions(), {
      kind: "ontology",
      payload: {
        valueTypes: [{
          id: "value-type:asset-status",
          apiName: "assetStatus",
          label: "Asset status",
          description: "Adds maintenance state",
          version: "1.0.0",
          baseType: "enum",
          constraints: ["enum:active|retired|maintenance"],
          usedByProperties: ["Asset.status"]
        }]
      }
    }, promoted, issues);

    assert.ok(issues.some((item) =>
      item.severity === "error" && item.message.includes("must publish a newer version")
    ));
    assert.ok(issues.some((item) =>
      item.severity === "warning" && item.message.includes("consumer reference")
    ));
    issues.length = 0;

    applyPlatformOntologyPromotionDraft(createDefinitions(), {
      kind: "ontology",
      payload: {
        valueTypes: [{
          id: "value-type:asset-status",
          apiName: "assetStatus",
          label: "Asset status",
          description: "Adds maintenance state",
          version: "1.1.0",
          baseType: "enum",
          constraints: ["enum:active|retired|maintenance"],
          usedByProperties: ["Asset.status"]
        }]
      }
    }, promoted, issues);

    assert.equal(issues.find((item) => item.message.includes("must publish a newer version")), undefined);
    assert.ok(issues.some((item) =>
      item.severity === "warning" && item.message.includes("consumer reference")
    ));
    issues.length = 0;

    applyPlatformOntologyPromotionDraft(definitions, {
      kind: "ontology",
      payload: {
        valueTypes: [{
          id: "value-type:asset-status",
          apiName: "assetStatus",
          label: "Asset status",
          description: "Changes base type",
          version: "2.0.0",
          baseType: "string",
          constraints: ["enum:active|retired|maintenance"],
          usedByProperties: ["Asset.status"]
        }]
      }
    }, promoted, issues);

    assert.ok(issues.some((item) =>
      item.severity === "error" && item.message.includes("base type is immutable")
    ));
  });

  it("isolates value type identity, updates, and deletion by space", () => {
    const definitions: PlatformOntologyDefinitions = {
      objectTypes: [],
      links: [],
      dataSources: [],
      sourceMappings: [],
      queryPatterns: [],
      sharedProperties: [],
      groups: [],
      interfaces: [],
      valueTypes: [],
      ontologyCodeRepositories: []
    };
    const promoted = createPlatformOntologyPromotionPromoted();
    const issues: PlatformOntologyPromotionValidationIssue[] = [];

    for (const [spaceId, label] of [["space-a", "Asset status A"], ["space-b", "Asset status B"]]) {
      applyPlatformOntologyPromotionDraft(definitions, {
        kind: "ontology",
        payload: {
          valueTypes: [{
            id: "value-type:asset-status",
            apiName: "assetStatus",
            label,
            description: label,
            spaceId,
            version: "1.0.0",
            baseType: "string",
            constraints: [],
            usedByProperties: []
          }]
        }
      }, promoted, issues);
    }

    assert.equal(issues.length, 0);
    assert.deepEqual(
      definitions.valueTypes.map((item) => [item.spaceId, item.label]),
      [["space-a", "Asset status A"], ["space-b", "Asset status B"]]
    );

    applyPlatformOntologyPromotionDraft(definitions, {
      kind: "ontology",
      payload: {
        valueTypes: [{
          id: "value-type:asset-status",
          apiName: "assetStatus",
          label: "Asset status A updated",
          description: "Metadata-only update",
          spaceId: "space-a",
          version: "1.0.0",
          baseType: "string",
          constraints: [],
          usedByProperties: []
        }]
      }
    }, promoted, issues);

    assert.deepEqual(
      definitions.valueTypes.map((item) => [item.spaceId, item.label]),
      [["space-a", "Asset status A updated"], ["space-b", "Asset status B"]]
    );

    applyPlatformOntologyPromotionDraft(definitions, {
      kind: "ontology",
      payload: {
        valueTypes: [{
          id: "value-type:asset-status",
          spaceId: "space-a",
          operation: "delete",
          deleted: true
        }]
      }
    }, promoted, issues);

    assert.deepEqual(
      definitions.valueTypes.map((item) => [item.spaceId, item.label]),
      [["space-b", "Asset status B"]]
    );
    assert.equal(issues.length, 0);
  });

  it("deletes non-object ontology definitions and cleans dependent references", () => {
    const definitions: PlatformOntologyDefinitions = {
      objectTypes: [{
        id: "Asset",
        label: "Asset",
        category: "operations",
        description: "Asset object",
        primaryKey: "asset_id",
        displayField: "asset_id",
        dataSources: [],
        groups: ["operations"],
        interfaces: ["trackable"],
        properties: [{
          id: "status",
          label: "Status",
          type: "enum",
          enumValues: ["active", "retired"],
          sharedPropertyId: "shared-property:status",
          valueTypeId: "value-type:asset-status"
        }],
        tools: []
      } as PlatformOntologyDefinitions["objectTypes"][number]],
      links: [{
        id: "asset-parent",
        label: "Asset parent",
        from: "Asset",
        to: "Asset",
        cardinality: "many_to_one",
        description: "Asset hierarchy",
        dataSources: [],
        resolverTools: [],
        implemented: true
      } as PlatformOntologyDefinitions["links"][number]],
      dataSources: [],
      queryPatterns: [{
        id: "asset-query",
        label: "Asset query",
        description: "Asset traversal query",
        startTypes: ["Asset"],
        traverses: ["asset-parent"],
        tools: [],
        scenarioIds: [],
        status: "ready"
      } as PlatformOntologyDefinitions["queryPatterns"][number]],
      sharedProperties: [{
        id: "shared-property:status",
        apiName: "status",
        label: "Status",
        description: "Shared lifecycle status",
        type: "enum",
        objectTypeIds: ["Asset"],
        propertyIds: ["Asset.status"],
        valueTypeId: "value-type:asset-status"
      } as PlatformOntologyDefinitions["sharedProperties"][number]],
      groups: [{
        id: "operations",
        apiName: "operations",
        label: "Operations",
        description: "Operational asset model",
        objectTypeIds: ["Asset"],
        searchable: true,
        filterable: true
      } as PlatformOntologyDefinitions["groups"][number]],
      interfaces: [{
        id: "trackable",
        apiName: "trackable",
        label: "Trackable",
        description: "Common trackable resource contract",
        propertyIds: ["Asset.status", "shared-property:status"],
        propertyRequirements: [{
          propertyId: "Asset.status",
          label: "Status",
          required: true,
          sharedPropertyId: "shared-property:status",
          valueTypeId: "value-type:asset-status"
        }],
        linkTypeConstraints: [{
          id: "trackable:parent",
          label: "Parent asset",
          targetKind: "objectType",
          targetId: "Asset",
          cardinality: "many_to_one",
          required: false,
          fulfilledByLinkTypeIds: ["asset-parent"]
        }],
        actionTypeIds: [],
        implementedBy: ["Asset"],
        status: "ready"
      } as PlatformOntologyDefinitions["interfaces"][number]],
      valueTypes: [{
        id: "value-type:asset-status",
        apiName: "assetStatus",
        label: "Asset status",
        description: "Asset lifecycle status",
        baseType: "enum",
        constraints: ["enum:active|retired"],
        constraintDefinitions: [{
          kind: "enum",
          values: ["active", "retired"]
        }],
        previewValue: "active",
        usedByProperties: ["Asset.status"]
      } as PlatformOntologyDefinitions["valueTypes"][number]],
      ontologyCodeRepositories: [{
        id: "ontology-as-code:operations",
        apiName: "operationsOntologyCode",
        label: "Operations ontology code",
        description: "Code repository importing operations ontology entities",
        repositoryId: "operations-ontology",
        branch: "main",
        source: "code_repository",
        filePaths: ["src/ontology/asset.ts"],
        ontologyImports: {
          objectTypeIds: ["Asset"],
          linkTypeIds: ["asset-parent"],
          interfaceIds: ["trackable"]
        }
      } as PlatformOntologyDefinitions["ontologyCodeRepositories"][number]]
    };
    const promoted = createPlatformOntologyPromotionPromoted();
    const issues: PlatformOntologyPromotionValidationIssue[] = [];

    applyPlatformOntologyPromotionDraft(definitions, {
      kind: "ontology",
      payload: {
        deletedLinkIds: ["asset-parent"],
        sharedProperties: [{ id: "shared-property:status", operation: "delete" }],
        deletions: {
          groups: ["operations"],
          interfaceIds: ["trackable"],
          valueTypes: [{ id: "value-type:asset-status" }],
          ontologyCodeRepositories: [{ id: "ontology-as-code:operations" }]
        }
      }
    }, promoted, issues);

    assert.deepEqual(definitions.links, []);
    assert.deepEqual(definitions.sharedProperties, []);
    assert.deepEqual(definitions.groups, []);
    assert.deepEqual(definitions.interfaces, []);
    assert.deepEqual(definitions.valueTypes, []);
    assert.deepEqual(definitions.ontologyCodeRepositories, []);
    assert.deepEqual(definitions.queryPatterns[0]?.traverses, []);
    assert.deepEqual(definitions.objectTypes[0]?.groups, []);
    assert.deepEqual(definitions.objectTypes[0]?.interfaces, []);
    assert.equal(definitions.objectTypes[0]?.properties[0]?.sharedPropertyId, undefined);
    assert.equal(definitions.objectTypes[0]?.properties[0]?.valueTypeId, undefined);
    assert.deepEqual(promoted.linkIds, ["asset-parent"]);
    assert.deepEqual(promoted.sharedPropertyIds, ["shared-property:status"]);
    assert.deepEqual(promoted.groupIds, ["operations"]);
    assert.deepEqual(promoted.interfaceIds, ["trackable"]);
    assert.deepEqual(promoted.valueTypeIds, ["value-type:asset-status"]);
    assert.deepEqual(promoted.ontologyCodeRepositoryIds, ["ontology-as-code:operations"]);
    assert.equal(issues.length, 0);
  });

  it("deletes auxiliary ontology definitions and clears dependent references", () => {
    const definitions: PlatformOntologyDefinitions = {
      objectTypes: [{
        id: "Asset",
        label: "Asset",
        category: "operations",
        description: "Asset object",
        primaryKey: "asset_id",
        displayField: "asset_id",
        dataSources: [],
        groups: ["operations"],
        interfaces: ["trackable"],
        properties: [{
          id: "status",
          label: "Status",
          type: "enum",
          enumValues: ["active", "retired"],
          sharedPropertyId: "shared-property:status",
          valueTypeId: "value-type:asset-status"
        }],
        tools: []
      }],
      links: [{
        id: "asset-parent",
        label: "Asset parent",
        from: "Asset",
        to: "Asset",
        cardinality: "many_to_one",
        description: "Asset hierarchy",
        dataSources: [],
        resolverTools: [],
        implemented: true
      }],
      dataSources: [],
      queryPatterns: [{
        id: "asset-query",
        label: "Asset query",
        description: "Asset traversal",
        startTypes: ["Asset"],
        traverses: ["asset-parent"],
        tools: [],
        scenarioIds: [],
        status: "ready"
      }],
      sharedProperties: [{
        id: "shared-property:status",
        apiName: "status",
        label: "Status",
        description: "Shared lifecycle status",
        type: "enum",
        objectTypeIds: ["Asset"],
        propertyIds: ["Asset.status"],
        valueTypeId: "value-type:asset-status",
        requiredCount: 1,
        status: "ready"
      }],
      groups: [{
        id: "operations",
        apiName: "operations",
        label: "Operations",
        description: "Operational assets",
        objectTypeIds: ["Asset"],
        searchable: true,
        filterable: true,
        status: "ready"
      }],
      interfaces: [{
        id: "trackable",
        apiName: "trackable",
        label: "Trackable",
        description: "Common trackable resource contract",
        propertyIds: ["Asset.status", "shared-property:status"],
        propertyRequirements: [{
          propertyId: "Asset.status",
          required: true,
          sharedPropertyId: "shared-property:status",
          valueTypeId: "value-type:asset-status"
        }],
        linkTypeConstraints: [{
          id: "trackable:parent",
          targetKind: "objectType",
          targetId: "Asset",
          cardinality: "many_to_one",
          required: false,
          fulfilledByLinkTypeIds: ["asset-parent"]
        }],
        actionTypeIds: [],
        implementedBy: ["Asset"],
        status: "ready"
      }],
      valueTypes: [{
        id: "value-type:asset-status",
        apiName: "assetStatus",
        label: "Asset status",
        description: "Asset lifecycle status",
        baseType: "enum",
        constraints: ["enum:active|retired"],
        usedByProperties: ["Asset.status"],
        status: "ready"
      }],
      ontologyCodeRepositories: [{
        id: "ontology-as-code:operations",
        apiName: "operationsOntologyCode",
        label: "Operations ontology code",
        description: "Code repository importing operations ontology entities",
        repositoryId: "operations-ontology",
        branch: "main",
        source: "code_repository",
        filePaths: ["src/ontology/asset.ts"],
        ontologyImports: {
          objectTypeIds: ["Asset"],
          linkTypeIds: ["asset-parent"],
          interfaceIds: ["trackable"]
        },
        status: "ready"
      }]
    };
    const promoted = createPlatformOntologyPromotionPromoted();
    const issues: PlatformOntologyPromotionValidationIssue[] = [];

    applyPlatformOntologyPromotionDraft(definitions, {
      kind: "ontology",
      payload: {
        links: [{ id: "asset-parent", operation: "delete", deleted: true }],
        queryPatterns: [{ id: "asset-query", operation: "delete", deleted: true }],
        sharedProperties: [{ id: "shared-property:status", operation: "delete", deleted: true }],
        groups: [{ id: "operations", operation: "delete", deleted: true }],
        interfaces: [{ id: "trackable", operation: "delete", deleted: true }],
        valueTypes: [{ id: "value-type:asset-status", operation: "delete", deleted: true }],
        ontologyCodeRepositories: [{ id: "ontology-as-code:operations", operation: "delete", deleted: true }]
      }
    }, promoted, issues);

    assert.deepEqual(definitions.links, []);
    assert.deepEqual(definitions.queryPatterns, []);
    assert.deepEqual(definitions.sharedProperties, []);
    assert.deepEqual(definitions.groups, []);
    assert.deepEqual(definitions.interfaces, []);
    assert.deepEqual(definitions.valueTypes, []);
    assert.deepEqual(definitions.ontologyCodeRepositories, []);
    assert.deepEqual(definitions.objectTypes[0]?.groups, []);
    assert.deepEqual(definitions.objectTypes[0]?.interfaces, []);
    assert.equal(definitions.objectTypes[0]?.properties[0]?.sharedPropertyId, undefined);
    assert.equal(definitions.objectTypes[0]?.properties[0]?.valueTypeId, undefined);
    assert.deepEqual(promoted.linkIds, ["asset-parent"]);
    assert.deepEqual(promoted.queryPatternIds, ["asset-query"]);
    assert.deepEqual(promoted.sharedPropertyIds, ["shared-property:status"]);
    assert.deepEqual(promoted.groupIds, ["operations"]);
    assert.deepEqual(promoted.interfaceIds, ["trackable"]);
    assert.deepEqual(promoted.valueTypeIds, ["value-type:asset-status"]);
    assert.deepEqual(promoted.ontologyCodeRepositoryIds, ["ontology-as-code:operations"]);
    assert.equal(issues.length, 0);
  });

  it("promotes a governed source mapping only when its target and key mappings are valid", () => {
    const result = validatePlatformOntologyPromotion({
      kind: "ontology",
      payload: {
        dataSources: [{
          id: "source:asset",
          label: "Asset source",
          kind: "dataset",
          status: "ready"
        }],
        objectTypes: [{
          id: "Asset",
          label: "Asset",
          primaryKey: "id",
          displayField: "name",
          dataSources: ["source:asset"],
          properties: [
            { id: "id", label: "ID", type: "string", required: true },
            { id: "name", label: "Name", type: "string" }
          ]
        }],
        sourceMappings: [{
          id: "mapping:asset-source",
          label: "Asset mapping",
          sourceId: "connection-1",
          artifactId: "artifact-1",
          entityId: "asset_table",
          dataSourceId: "source:asset",
          fieldFingerprint: "fields-v1",
          status: "active",
          targetObjectTypeId: "Asset",
          primaryKeyField: "asset_id",
          displayField: "asset_name",
          fields: [
            { sourceField: "asset_id", targetPropertyId: "id", nullable: false },
            { sourceField: "asset_name", targetPropertyId: "name", nullable: false }
          ]
        }]
      }
    }, emptyOntology());

    assert.equal(result.ok, true);
    assert.deepEqual(result.promoted.sourceMappingIds, ["mapping:asset-source"]);
    assert.equal(result.summary.sourceMappings, 1);
    assert.equal(result.issues.find((item) => item.field === "sourceMappings"), undefined);
  });

  it("rejects a source mapping that does not establish the target primary key", () => {
    const result = validatePlatformOntologyPromotion({
      kind: "ontology",
      payload: {
        dataSources: [{ id: "source:asset", label: "Asset source" }],
        objectTypes: [{
          id: "Asset",
          label: "Asset",
          primaryKey: "id",
          displayField: "name",
          dataSources: ["source:asset"],
          properties: [
            { id: "id", label: "ID", type: "string", required: true },
            { id: "name", label: "Name", type: "string" }
          ]
        }],
        sourceMappings: [{
          id: "mapping:asset-source",
          sourceId: "connection-1",
          artifactId: "artifact-1",
          entityId: "asset_table",
          dataSourceId: "source:asset",
          fieldFingerprint: "fields-v1",
          status: "active",
          targetObjectTypeId: "Asset",
          fields: [{ sourceField: "asset_name", targetPropertyId: "name" }]
        }]
      }
    }, emptyOntology());

    assert.equal(result.ok, false);
    assert.ok(result.issues.some((item) => item.message.includes("must map one source field to primary key id")));
  });

  it("blocks retired property types from every new publication", () => {
    for (const type of ["number", "datetime", "enum", "object"]) {
      const result = validatePlatformOntologyPromotion({
        kind: "ontology_object_type",
        payload: {
          id: `Legacy${type}`,
          label: `Legacy ${type}`,
          primaryKey: "id",
          displayField: "legacy",
          dataSources: [],
          properties: [
            { id: "id", label: "ID", type: "string", required: true },
            { id: "legacy", label: "Legacy", type }
          ]
        }
      }, emptyOntology());
      assert.equal(result.ok, false);
      assert.ok(result.issues.some((item) => item.message.includes(`retired type ${type}`)));
    }
  });
});

function emptyOntology(): OntologyRegistryResponse {
  return {
    ok: true,
    kind: "ontology_registry",
    generatedAt: "2026-05-27T00:00:00.000Z",
    version: "test",
    summary: {
      nodeTypes: 0,
      linkTypes: 0,
      dataSources: 0,
      queryPatterns: 0,
      implementedLinks: 0,
      sampleNodes: 0
    },
    objectTypes: [],
    links: [],
    dataSources: [],
    sourceMappings: [],
    queryPatterns: [],
    sharedProperties: [],
    groups: [],
    interfaces: [],
    valueTypes: [],
    ontologyCodeRepositories: [],
    configuration: {
      configured: false,
      root: "",
      mode: "configuration_required",
      files: [],
      validation: {
        ok: true,
        errors: [],
        warnings: ["Ontology configuration is required."]
      }
    },
    governance: {
      configurable: true,
      graphDatabase: false,
      versionedDefinitions: true,
      approvalRequiredForChanges: false,
      notes: []
    },
    gaps: [],
    nextActions: []
  };
}

function securedObjectType(): OntologyObjectTypeDefinition {
  return {
    id: "SecuredAsset",
    label: "Secured asset",
    description: "",
    category: "operations",
    primaryKey: "id",
    displayField: "name",
    dataSources: [],
    properties: [
      { id: "id", label: "ID", type: "string", required: true },
      { id: "name", label: "Name", type: "string" },
      { id: "secret", label: "Secret", type: "string" }
    ],
    tools: [],
    security: {
      inheritance: "override",
      objectPolicies: [{ id: "object-read", label: "Object read", status: "ready" }],
      propertyPolicies: [{
        id: "property-secret",
        label: "Secret property",
        status: "ready",
        propertyIds: ["secret"]
      }]
    }
  };
}

function definitionsWithObjectType(objectType: OntologyObjectTypeDefinition): PlatformOntologyDefinitions {
  return {
    objectTypes: [objectType],
    links: [],
    dataSources: [],
    sourceMappings: [],
    queryPatterns: [],
    sharedProperties: [],
    groups: [],
    interfaces: [],
    valueTypes: [],
    ontologyCodeRepositories: []
  };
}

function multiDatasourceDefinitions(): PlatformOntologyDefinitions {
  return {
    objectTypes: [{
      id: "Asset",
      label: "Asset",
      description: "",
      category: "operations",
      primaryKey: "id",
      displayField: "name",
      dataSources: ["source-a", "source-b"],
      properties: [
        { id: "id", label: "ID", type: "string", required: true },
        { id: "name", label: "Name", type: "string" },
        { id: "status", label: "Status", type: "string" }
      ],
      tools: []
    }],
    links: [],
    dataSources: [{
      id: "source-a",
      label: "Source A",
      kind: "dataset",
      status: "ready",
      description: "",
      evidence: [],
      objectBackingMode: "dataset",
      objectStorageVersion: "osv2"
    }, {
      id: "source-b",
      label: "Source B",
      kind: "restricted-view",
      status: "ready",
      description: "",
      evidence: [],
      objectBackingMode: "restricted_view",
      objectStorageVersion: "osv2"
    }],
    sourceMappings: [{
      id: "mapping-a",
      label: "Mapping A",
      description: "",
      sourceId: "source-a",
      artifactId: "artifact-a",
      entityId: "asset-a",
      dataSourceId: "source-a",
      fieldFingerprint: "fields-a",
      status: "active",
      targetObjectTypeId: "Asset",
      primaryKeyField: "asset_id",
      displayField: "asset_name",
      fields: [
        { sourceField: "asset_id", sourceType: "string", targetPropertyId: "id" },
        { sourceField: "asset_name", sourceType: "string", targetPropertyId: "name" }
      ],
      evidence: []
    }, {
      id: "mapping-b",
      label: "Mapping B",
      description: "",
      sourceId: "source-b",
      artifactId: "artifact-b",
      entityId: "asset-b",
      dataSourceId: "source-b",
      fieldFingerprint: "fields-b",
      status: "active",
      targetObjectTypeId: "Asset",
      primaryKeyField: "asset_id",
      fields: [
        { sourceField: "asset_id", sourceType: "string", targetPropertyId: "id" },
        { sourceField: "asset_status", sourceType: "string", targetPropertyId: "status" }
      ],
      evidence: []
    }],
    queryPatterns: [],
    sharedProperties: [],
    groups: [],
    interfaces: [],
    valueTypes: [],
    ontologyCodeRepositories: []
  };
}
