import type { OntologyRegistryResponse } from "#shared/ontology";

type OntologySlice = Pick<OntologyRegistryResponse, "dataSources" | "objectTypes" | "links" | "queryPatterns">;

const WINDCHILL_DATA_SOURCE_ID = "ontology/windchill";
const WINDCHILL_OBJECT_DATA_SOURCE_IDS: Record<string, string> = {
  WindchillPart: "entityset:ProdMgmt/Parts",
  WindchillBomUsage: "entityset:ProdMgmt/PartUses",
  WindchillDocument: "entityset:DocMgmt/Documents",
  WindchillDocumentContent: "entityset:DocMgmt/DocumentContents",
  WindchillCadDocument: "entityset:CADDocumentMgmt/CADDocuments",
  WindchillCadRelationship: "entityset:CADDocumentMgmt/CADDocumentUses",
  WindchillChangeItem: "entityset:ChangeMgmt/ChangeRequests"
};
const WINDCHILL_LINK_DATA_SOURCE_IDS: Record<string, string> = {
  "windchill-bom-parent-part": "entityset:ProdMgmt/PartUses",
  "windchill-bom-child-part": "entityset:ProdMgmt/PartUses",
  "windchill-content-document": "entityset:DocMgmt/DocumentContents",
  "windchill-cad-related-part": "entityset:CADDocumentMgmt/CADDocuments",
  "windchill-cad-parent": "entityset:CADDocumentMgmt/CADDocumentUses",
  "windchill-cad-child": "entityset:CADDocumentMgmt/CADDocumentUses"
};
const WINDCHILL_TOOL = "windchill.connector_service";
const PLATFORM_ECHO_TOOL = "platform.echo";
const PLATFORM_RUNTIME_SCENARIO = "platform-runtime-smoke";

export function windchillArtifactOntologySlice(): OntologySlice {
  return {
    dataSources: [{
      id: WINDCHILL_DATA_SOURCE_ID,
      label: "Windchill WRS/OData",
      kind: "data_connection",
      status: "ready",
      description: "Read-only Windchill REST Services artifacts persisted by Data Connection sync snapshots.",
      evidence: [
        "source-windchill-wrs-core",
        "sync-windchill-data-admin-metadata",
        "sync-windchill-parts-bom",
        "sync-windchill-documents-content",
        "sync-windchill-cad-relationships",
        "sync-windchill-change-traceability",
        "sync-windchill-principal-directory"
      ]
    }, ...Object.values(WINDCHILL_OBJECT_DATA_SOURCE_IDS).map((id) => ({
      id,
      label: `Windchill ${id.slice("entityset:".length)}`,
      kind: "data_connection" as const,
      status: "ready" as const,
      description: `Governed Windchill WRS entity-set projection for ${id}.`,
      evidence: [WINDCHILL_DATA_SOURCE_ID]
    }))],
    objectTypes: [
      objectType("WindchillPart", "Windchill Part", "A product part or assembly from ProdMgmt/Parts.", "plm.part", "number", "name", [
        property("number", "Number", "string", true, "Number"),
        property("name", "Name", "string", false, "Name"),
        property("state", "State", "string", false, "State"),
        property("version", "Version", "string", false, "Version"),
        property("defaultUnit", "Default unit", "string", false, "Default Unit"),
        property("source", "Source", "string", false, "Source"),
        property("view", "View", "string", false, "View"),
        property("endItem", "End item", "boolean", false, "End Item"),
        property("modifiedAt", "Modified at", "datetime", false, "Modified At"),
        property("rawType", "Raw type", "string", false, "@odata.type")
      ]),
      objectType("WindchillBomUsage", "Windchill BOM Usage", "A parent-to-child part usage row from ProdMgmt/PartUses.", "plm.bom", "objectId", "childPart", [
        property("objectId", "Object ID", "string", true, "Object ID"),
        property("parentPart", "Parent part", "string", true, "Parent Part"),
        property("childPart", "Child part", "string", true, "Child Part"),
        property("quantity", "Quantity", "number", false, "Quantity"),
        property("unit", "Unit", "string", false, "Unit"),
        property("findNumber", "Find number", "string", false, "Find Number"),
        property("lineNumber", "Line number", "string", false, "Line Number"),
        property("modifiedAt", "Modified at", "datetime", false, "Modified At"),
        property("rawType", "Raw type", "string", false, "@odata.type")
      ]),
      objectType("WindchillDocument", "Windchill Document", "A document master or revision from DocMgmt/Documents.", "plm.document", "number", "name", [
        property("number", "Number", "string", true, "Number"),
        property("name", "Name", "string", false, "Name"),
        property("state", "State", "string", false, "State"),
        property("version", "Version", "string", false, "Version"),
        property("documentType", "Document type", "string", false, "Document Type"),
        property("folder", "Folder", "string", false, "Folder"),
        property("lifeCycle", "Life cycle", "string", false, "Life Cycle"),
        property("modifiedAt", "Modified at", "datetime", false, "Modified At"),
        property("rawType", "Raw type", "string", false, "@odata.type")
      ]),
      objectType("WindchillDocumentContent", "Windchill Document Content", "A document content item from DocMgmt/DocumentContents.", "plm.document", "objectId", "fileName", [
        property("objectId", "Object ID", "string", true, "Object ID"),
        property("documentNumber", "Document number", "string", false, "Document Number"),
        property("fileName", "File name", "string", false, "File Name"),
        property("contentRole", "Content role", "string", false, "Content Role"),
        property("mimeType", "MIME type", "string", false, "Mime Type"),
        property("fileSize", "File size", "number", false, "File Size"),
        property("downloadUrl", "Download URL", "string", false, "Download URL"),
        property("modifiedAt", "Modified at", "datetime", false, "Modified At")
      ]),
      objectType("WindchillCadDocument", "Windchill CAD Document", "A CAD document from CADDocumentMgmt/CADDocuments.", "plm.cad", "number", "name", [
        property("number", "Number", "string", true, "Number"),
        property("name", "Name", "string", false, "Name"),
        property("state", "State", "string", false, "State"),
        property("version", "Version", "string", false, "Version"),
        property("cadType", "CAD type", "string", false, "CAD Type"),
        property("authoringApplication", "Authoring application", "string", false, "Authoring Application"),
        property("fileName", "File name", "string", false, "File Name"),
        property("relatedPart", "Related part", "string", false, "Related Part"),
        property("modifiedAt", "Modified at", "datetime", false, "Modified At"),
        property("rawType", "Raw type", "string", false, "@odata.type")
      ]),
      objectType("WindchillCadRelationship", "Windchill CAD Relationship", "A CAD parent-to-child dependency from CADDocumentMgmt/CADDocumentUses.", "plm.cad", "objectId", "childCad", [
        property("objectId", "Object ID", "string", true, "Object ID"),
        property("parentCad", "Parent CAD", "string", true, "Parent CAD"),
        property("childCad", "Child CAD", "string", true, "Child CAD"),
        property("relationshipType", "Relationship type", "string", false, "Relationship Type"),
        property("referenceDesignator", "Reference designator", "string", false, "Reference Designator"),
        property("modifiedAt", "Modified at", "datetime", false, "Modified At"),
        property("rawType", "Raw type", "string", false, "@odata.type")
      ]),
      objectType("WindchillChangeItem", "Windchill Change Item", "A change request, notice, or task from ChangeMgmt.", "plm.change", "number", "name", [
        property("number", "Number", "string", true, "Number"),
        property("name", "Name", "string", false, "Name"),
        property("state", "State", "string", false, "State"),
        property("version", "Version", "string", false, "Version"),
        property("category", "Category", "string", false, "Category"),
        property("priority", "Priority", "string", false, "Priority"),
        property("needDate", "Need date", "datetime", false, "Need Date"),
        property("affectedCount", "Affected count", "number", false, "Affected Count"),
        property("resultingCount", "Resulting count", "number", false, "Resulting Count"),
        property("modifiedAt", "Modified at", "datetime", false, "Modified At"),
        property("rawType", "Raw type", "string", false, "@odata.type"),
        property("entityRef", "Entity ref", "string", false, "entityRef")
      ])
    ],
    links: [
      link("windchill-bom-parent-part", "BOM usage parent part", "WindchillBomUsage", "WindchillPart", "many_to_one", "Connects a BOM usage row to its parent part.", {
        fromName: "BOM usage", fromPlural: "BOM usages", fromApiName: "parentBomUsages",
        toName: "Parent part", toApiName: "parentPart"
      }),
      link("windchill-bom-child-part", "BOM usage child part", "WindchillBomUsage", "WindchillPart", "many_to_one", "Connects a BOM usage row to its child part.", {
        fromName: "BOM usage", fromPlural: "BOM usages", fromApiName: "childBomUsages",
        toName: "Child part", toApiName: "childPart"
      }),
      link("windchill-content-document", "Document content belongs to document", "WindchillDocumentContent", "WindchillDocument", "many_to_one", "Connects a content item to its owning Windchill document.", {
        fromName: "Document content", fromPlural: "Document contents", fromApiName: "contentItems",
        toName: "Owning document", toApiName: "document"
      }),
      link("windchill-cad-related-part", "CAD document related part", "WindchillCadDocument", "WindchillPart", "many_to_one", "Connects a CAD document to its related part when WRS exposes the association.", {
        fromName: "CAD document", fromPlural: "CAD documents", fromApiName: "relatedCadDocuments",
        toName: "Related part", toApiName: "relatedPart"
      }),
      link("windchill-cad-parent", "CAD relationship parent", "WindchillCadRelationship", "WindchillCadDocument", "many_to_one", "Connects a CAD dependency row to its parent CAD document.", {
        fromName: "CAD relationship", fromPlural: "CAD relationships", fromApiName: "parentRelationships",
        toName: "Parent CAD document", toApiName: "parentCadDocument"
      }),
      link("windchill-cad-child", "CAD relationship child", "WindchillCadRelationship", "WindchillCadDocument", "many_to_one", "Connects a CAD dependency row to its child CAD document.", {
        fromName: "CAD relationship", fromPlural: "CAD relationships", fromApiName: "childRelationships",
        toName: "Child CAD document", toApiName: "childCadDocument"
      })
    ],
    queryPatterns: [{
      id: "windchill-product-traceability",
      label: "Windchill product traceability",
      description: "Trace parts through BOM usage, CAD dependencies, document content, and change items imported from Windchill sync artifacts.",
      startTypes: ["WindchillPart"],
      traverses: [
        "windchill-bom-parent-part",
        "windchill-bom-child-part",
        "windchill-cad-related-part",
        "windchill-content-document"
      ],
      tools: [WINDCHILL_TOOL, PLATFORM_ECHO_TOOL],
      scenarioIds: [PLATFORM_RUNTIME_SCENARIO],
      status: "ready"
    }]
  };
}

function objectType(
  id: string,
  label: string,
  description: string,
  category: string,
  primaryKey: string,
  displayField: string,
  properties: OntologyRegistryResponse["objectTypes"][number]["properties"]
): OntologyRegistryResponse["objectTypes"][number] {
  return {
    id,
    label,
    description,
    category,
    primaryKey,
    displayField,
    dataSources: [WINDCHILL_OBJECT_DATA_SOURCE_IDS[id] ?? WINDCHILL_DATA_SOURCE_ID],
    properties,
    tools: [WINDCHILL_TOOL],
    sampleCount: 0
  };
}

function property(
  id: string,
  label: string,
  type: OntologyRegistryResponse["objectTypes"][number]["properties"][number]["type"],
  required: boolean,
  sourceField: string
): OntologyRegistryResponse["objectTypes"][number]["properties"][number] {
  return {
    id,
    label,
    type,
    ...(required ? { required } : {}),
    sourceField
  };
}

function link(
  id: string,
  label: string,
  from: string,
  to: string,
  cardinality: OntologyRegistryResponse["links"][number]["cardinality"],
  description: string,
  sides: {
    fromName: string;
    fromPlural: string;
    fromApiName: string;
    toName: string;
    toApiName: string;
  }
): OntologyRegistryResponse["links"][number] {
  return {
    id,
    label,
    from,
    to,
    cardinality,
    fromSide: {
      objectTypeId: from,
      displayName: sides.fromName,
      pluralDisplayName: sides.fromPlural,
      apiName: sides.fromApiName,
      visibility: "normal"
    },
    toSide: {
      objectTypeId: to,
      displayName: sides.toName,
      apiName: sides.toApiName,
      visibility: "normal"
    },
    description,
    dataSources: [WINDCHILL_LINK_DATA_SOURCE_IDS[id] ?? WINDCHILL_DATA_SOURCE_ID],
    resolverTools: [WINDCHILL_TOOL],
    implemented: true,
    sampleCount: 0
  };
}
