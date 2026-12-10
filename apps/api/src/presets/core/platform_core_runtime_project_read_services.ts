import type {PlatformStorageOptions} from "../../core/persistence/platform_storage.js";
import type {PlatformPersistenceService} from "../../core/persistence/platform_persistence_service.js";
import type {PlatformAiService, PlatformObjectService, PlatformOntologyService} from "../../core/runtime/platform_runtime_services.js";
import type {PlatformProjectService} from "../../platform/projects/platform_project_contract.js";
import {createPlatformAnalysisService} from "../../platform/analysis/platform_analysis.js";
import {createPlatformResourceManagementService} from "../../platform/resource-management/platform_resource_management.js";
import {createPlatformDocumentContentService} from "../../platform/document-content/platform_document_content.js";

export interface PlatformCoreProjectReadServiceDependencies {
  storage?: PlatformStorageOptions;
  persistence?: PlatformPersistenceService;
  projects?: PlatformProjectService;
  ontology: PlatformOntologyService;
  objects: PlatformObjectService;
  ai?: PlatformAiService;
}

/** Project application composition supplies native ports; transport authority remains request-owned. */
export function createPlatformCoreProjectReadServices(dependencies: PlatformCoreProjectReadServiceDependencies) {
  const {projects, ontology, objects, ai, storage, persistence} = dependencies;
  return {
    resourceManagement: createPlatformResourceManagementService({storage, persistence, projects: () => projects}),
    analysis: createPlatformAnalysisService({ontology, objects, ai, projects}),
    documentContent: projects ? createPlatformDocumentContentService({projects}) : undefined
  };
}
