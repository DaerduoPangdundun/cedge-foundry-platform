import type {
  OntologyCodeRepositoryDefinition,
  OntologyDataSourceDefinition,
  OntologyGroupDefinition,
  OntologyInterfaceDefinition,
  OntologyLinkDefinition,
  OntologyObjectTypeDefinition,
  OntologyQueryPattern,
  OntologySharedPropertyDefinition,
  OntologySourceMappingDefinition,
  OntologyValueTypeDefinition
} from "#shared/ontology";
import type {
  FoundryConfigOntologyPromotionValidationField,
  FoundryConfigOntologyPromotionValidationIssue
} from "#shared/foundry-config";

export type PlatformOntologyPromotionDraftKind = "ontology_object_type" | "ontology";

export type PlatformOntologyPromotionValidationField = FoundryConfigOntologyPromotionValidationField;
export type PlatformOntologyPromotionValidationIssue = FoundryConfigOntologyPromotionValidationIssue;

export interface PlatformOntologyPromotionDraft {
  draftId?: string;
  kind: PlatformOntologyPromotionDraftKind | string;
  payload: Record<string, unknown>;
}

export interface PlatformOntologyWorkspaceDraft extends PlatformOntologyPromotionDraft {
  hasNonPromotionErrors?: boolean;
}

export interface PlatformOntologyPromotionValidationResult {
  ok: boolean;
  generatedAt: string;
  draftId?: string;
  draftKind: string;
  summary: {
    objectTypes: number;
    links: number;
    dataSources: number;
    sourceMappings: number;
    queryPatterns: number;
    sharedProperties: number;
    groups: number;
    interfaces: number;
    valueTypes: number;
    ontologyCodeRepositories: number;
    errors: number;
    warnings: number;
  };
  promoted: {
    objectTypeIds: string[];
    linkIds: string[];
    dataSourceIds: string[];
    sourceMappingIds: string[];
    queryPatternIds: string[];
    sharedPropertyIds: string[];
    groupIds: string[];
    interfaceIds: string[];
    valueTypeIds: string[];
    ontologyCodeRepositoryIds: string[];
  };
  issues: PlatformOntologyPromotionValidationIssue[];
}

export type PlatformOntologyDefinitions = {
  objectTypes: OntologyObjectTypeDefinition[];
  links: OntologyLinkDefinition[];
  dataSources: OntologyDataSourceDefinition[];
  sourceMappings?: OntologySourceMappingDefinition[];
  queryPatterns: OntologyQueryPattern[];
  sharedProperties: OntologySharedPropertyDefinition[];
  groups: OntologyGroupDefinition[];
  interfaces: OntologyInterfaceDefinition[];
  valueTypes: OntologyValueTypeDefinition[];
  ontologyCodeRepositories: OntologyCodeRepositoryDefinition[];
};

export type OntologyProjectScopeFields = {
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  resourceName?: string;
  projectBinding?: {
    projectId: string;
    resourceId?: string;
    resourceType?: string;
    resourceName?: string;
  };
};

export type OntologyValueTypeScopeFields = OntologyProjectScopeFields & {
  spaceId?: string;
};

export type PlatformOntologyPromotionPromoted = PlatformOntologyPromotionValidationResult["promoted"];

export interface PlatformOntologyPromotionApplyOptions {
  publishedValueTypeBaseline?: Pick<PlatformOntologyDefinitions, "valueTypes" | "objectTypes" | "sharedProperties" | "interfaces"> & { spaceId?: string };
  changedObjectTypeKeys?: Set<string>;
  changedLinkKeys?: Set<string>;
  replayPublished?: boolean;
}
