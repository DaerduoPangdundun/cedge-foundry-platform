import type { OntologyArrayItemType } from "../../ontology_property_types.js";
import type {
  OntologyObjectTypeDevelopmentStatus, OntologyStructFieldDefinition,
  OntologyTypeDevelopmentStatus, OntologyTypeDisplayVisibility
} from "./ontology_storage_contracts.js";

export type OntologyGeneratedActionKind = "create" | "modify" | "delete";
export type OntologyActionSubmitterScope = "organization" | "group" | "user";

export interface OntologyObjectTypeCreationProperty {
  id: string;
  apiName?: string;
  label?: string;
  type: string;
  arrayItemType?: OntologyArrayItemType;
  structTypeId?: string;
  structFields?: OntologyStructFieldDefinition[];
  mediaSourceRid?: string;
  required: boolean;
  sourceField?: string;
  developmentStatus?: OntologyTypeDevelopmentStatus;
  displayVisibility?: OntologyTypeDisplayVisibility;
}

export interface OntologyActionSubmitterOption {
  scope: OntologyActionSubmitterScope;
  principalId: string;
  icon: string;
}

export interface OntologyObjectTypeCreationPreviewRequest {
  backingMode?: "generated" | "existing";
  datasourceId?: string;
  backingDatasetName?: string;
  backingDatasetLocation?: string;
  permissionDatasetLocation?: string;
  name?: string;
  pluralName?: string;
  icon?: string;
  iconColor?: string;
  developmentStatus?: OntologyObjectTypeDevelopmentStatus;
  displayVisibility?: OntologyTypeDisplayVisibility;
  groupIds?: string[];
  id?: string;
  description?: string;
  properties?: OntologyObjectTypeCreationProperty[];
  primaryKey?: string;
  titleProperty?: string;
  interfaceIds?: string[];
  generatedActionKinds?: OntologyGeneratedActionKind[];
  actionSubmission?: {
    scope: OntologyActionSubmitterScope;
    principalId?: string;
  };
}

export interface OntologyGeneratedActionPreview {
  kind: OntologyGeneratedActionKind;
  id: string;
  objectTypeId: string;
  objectName: string;
  propertyIds: string[];
  primaryKey?: string;
}

export interface OntologyObjectTypeCreationPreviewResponse {
  ok: true;
  kind: "ontology_object_type_creation_preview";
  generatedAt: string;
  defaults: {
    properties: OntologyObjectTypeCreationProperty[];
    backingDatasetName: string;
    backingDatasetLocation: string;
    backingDatasetLocations: string[];
    developmentStatus: OntologyObjectTypeDevelopmentStatus;
    displayVisibility: OntologyTypeDisplayVisibility;
    groupIds: string[];
    interfaceIds: string[];
    generatedActionKinds: OntologyGeneratedActionKind[];
    submitterScopes: OntologyActionSubmitterOption[];
  };
  normalized: Required<Pick<OntologyObjectTypeCreationPreviewRequest, "backingMode" | "name" | "id" | "description">> & {
    datasourceId?: string;
    backingDatasetName?: string;
    backingDatasetLocation?: string;
    permissionDatasetLocation?: string;
    pluralName: string;
    icon: string;
    iconColor: string;
    developmentStatus: OntologyObjectTypeDevelopmentStatus;
    displayVisibility: OntologyTypeDisplayVisibility;
    groupIds: string[];
    properties: OntologyObjectTypeCreationProperty[];
    primaryKey?: string;
    titleProperty?: string;
    interfaceIds: string[];
    generatedActionKinds: OntologyGeneratedActionKind[];
    actionSubmission: {
      scope: OntologyActionSubmitterScope;
      principalId: string;
    };
    actionIds: string[];
  };
  generatedActions: OntologyGeneratedActionPreview[];
  provenance: {
    provider: "ontology_creation_policy";
    diagnostics: string[];
  };
}
