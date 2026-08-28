import {
  isPlatformRouteContributionSource,
  requireProjectScopedRouteAccess,
  sourceWithoutComments
} from "./platform_feature_check_helpers.mjs";

export function checkOntologyCreationBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  const ontologyRegistryRoute = file === "apps/api/src/routes/ontology/ontology_registry_routes.ts";
  if (ontologyRegistryRoute) {
    for (const token of ["ontologyObjectTypeCreationService", "previewObjectTypeCreation", "ontologyObjectTypeCreationPreviewRequestBodySchema", "/api/ontology/object-types/creation-preview"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Ontology object type creation route must delegate creation preview HTTP handling through the backend service (${token})`);
      }
    }
    for (const token of ["object_type_creation_model", "buildOntologyObjectTypeCreationPreview", "readCreationPreviewRequest"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Ontology object type creation route must not bypass the service/model boundary (${token})`);
      }
    }
    for (const token of [
      "/api/ontology/catalog",
      "buildOntologyCatalogRouteResponse",
      "buildOntologyConfigurationRouteResponse",
      "buildOntologyValidationRouteResponse",
      "buildOntologyObjectTypesRouteResponse",
      "buildOntologyObjectTypeRouteResponse",
      "buildOntologyLinksRouteResponse",
      "ontologyValidationStatus",
      "findOntologyObjectType"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Ontology registry routes must delegate response shaping through the backend route model (${token})`);
      }
    }
    if (!source.includes("../ontology/registry/registry_route_model.js")
      && !source.includes("../../ontology/registry/registry_route_model.js")) {
      errors.push(`${file}: Ontology registry routes must delegate response shaping through the backend route model (registry_route_model import)`);
    }
    if (!source.includes("../ontology/registry/ontology_catalog_model.js")
      && !source.includes("../../ontology/registry/ontology_catalog_model.js")) {
      errors.push(`${file}: Ontology registry routes must delegate response shaping through the backend route model (ontology_catalog_model import)`);
    }
    for (const token of [
      "configuration: ontology.configuration",
      "validation: ontology.configuration.validation",
      "objectTypes: ontology.objectTypes",
      "links: ontology.links",
      "ontology.objectTypes.find"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Ontology registry routes must not inline registry response shaping (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/sync/mirror_projection_ontology.ts") {
    for (const token of ["OntologySourceMappingDefinition", 'definitionType: "source_mapping"', "mirroredDatasetOntologySourceMappingId"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection mirrors must project physical artifacts as owned ontology source mappings (${token})`);
      }
    }
    for (const token of ['definitionType: "object_type"', 'definitionType: "query_pattern"']) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection mirror projection must not publish physical artifacts into semantic ontology definitions (${token})`);
      }
    }
  }
  if (file === "apps/api/src/ontology/registry_route_model.ts") {
    for (const token of [
      "#shared/ontology",
      "buildOntologyConfigurationRouteResponse",
      "buildOntologyValidationRouteResponse",
      "buildOntologyObjectTypesRouteResponse",
      "buildOntologyObjectTypeRouteResponse",
      "buildOntologyLinksRouteResponse",
      "ontologyValidationStatus",
      "findOntologyObjectType"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Ontology registry route model must own API response projection helpers (${token})`);
      }
    }
    for (const token of ["readJsonBody", "sendJson", "sendRouteError", "../route_helpers", "../http", "IncomingMessage", "ServerResponse"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Ontology registry route model must stay independent from HTTP route handling (${token})`);
      }
    }
  }
  if (file === "apps/api/src/ontology/object_type_creation_service.ts") {
    for (const token of ["readCreationPreviewRequest", "buildOntologyObjectTypeCreationPreview", "OntologyObjectTypeCreationService", "previewObjectTypeCreation"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Ontology object type creation service must validate API input before model normalization (${token})`);
      }
    }
    for (const token of ["readJsonBody", "sendJson", "sendRouteError", "../route_helpers", "../http"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Ontology object type creation service must not own HTTP route handling (${token})`);
      }
    }
  }
  if (file === "apps/api/src/ontology/object_type_creation_model.ts") {
    for (const token of ["#shared/ontology", "buildOntologyObjectTypeCreationPreview", "OntologyObjectTypeCreationPreviewResponse", "provenance"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Ontology object type creation model must own the backend preview contract normalization (${token})`);
      }
    }
    for (const token of ["readJsonBody", "sendJson", "sendRouteError", "../route_helpers", "../http"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Ontology object type creation model must stay independent from HTTP route helpers (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/ontology/create-object-type/CreateObjectTypeDialog.tsx") {
    for (const token of ["useCreateObjectTypeWizardState", "CreateObjectTypeStepContent", "CreateObjectTypeWizardProgress", "CreateObjectTypeWizardFooter"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Object type creation dialog must delegate wizard state and step rendering through focused creation components (${token})`);
      }
    }
    for (const token of ["apiPost", "fetch("]) {
      if (source.includes(token)) {
        errors.push(`${file}: Object type creation dialog must not call the preview API directly; keep API orchestration in wizard preview hooks (${token})`);
      }
    }
    for (const token of ["CreateObjectTypeDatasourceStep", "CreateObjectTypeMetadataStep", "CreateObjectTypePropertiesStep", "CreateObjectTypeActionsStep"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Object type creation dialog must not inline individual step components; keep active step rendering in CreateObjectTypeStepContent (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/ontology/create-object-type/CreateObjectTypePropertiesStep.tsx") {
    for (const token of ["CreateObjectTypePropertiesInterfaceStrip", "CreateObjectTypePropertiesTable", "CreateObjectTypeTitlePropertyFields"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Object type properties step must compose focused property subcomponents (${token})`);
      }
    }
    for (const token of ["object-wizard-property-row", "object-wizard-title-menu", "formatCreateObjectTypePropertyType"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Object type properties step must not inline property table or title picker rendering (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/ontology/create-object-type/CreateObjectTypeDatasourceStep.tsx") {
    for (const token of ["buildCreateObjectTypeDatasourceOptions", "selectedCreateObjectTypeDatasourceLabel"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Object type datasource step must delegate datasource option derivation to CreateObjectTypeModel (${token})`);
      }
    }
    for (const token of ["sourceDisplayName", "../../foundry/model"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Object type datasource step must not derive datasource names directly from foundry model helpers (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/ontology/create-object-type/useCreateObjectTypeWizardState.ts") {
    for (const token of ["#shared/ontology", "/api/ontology/object-types/creation-preview", "useCreateObjectTypeCreationPreviewState"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Object type creation wizard state must delegate preview request sequencing through useCreateObjectTypeCreationPreviewState (${token})`);
      }
    }
    for (const token of ["apiPost", "fetch("]) {
      if (source.includes(token)) {
        errors.push(`${file}: Object type creation wizard state must not call the preview API directly; keep HTTP in useCreateObjectTypeCreationPreviewState (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/ontology/create-object-type/useCreateObjectTypeCreationPreviewState.ts") {
    for (const token of ["#shared/ontology", "apiPost", "creationPreviewEndpoint", "nextCreationPreviewRequestSeq", "nextSubmitRequestSeq"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Object type creation preview state must own shared preview API sequencing (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/ontology/create-object-type/CreateObjectTypeModel.ts") {
    for (const token of ["apiPost", "fetch(", "useState", "useEffect", "from \"react\"", "/api/ontology/object-types/creation-preview"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Object type creation model must stay pure; keep API and React state in hooks/components (${token})`);
      }
    }
  }
}

export function checkOntologyFrontendModelBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/foundry-web/src/app/hooks/useFoundryRuntimeData.ts") {
    for (const token of ["/api/ontology/catalog", "OntologyCatalogResponse", "ontologyCatalog"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Ontology Manager runtime loading must consume the backend-owned canonical catalog (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/ontology/app/Ontology.tsx") {
    for (const token of ["./OntologyModel", "buildOntologyViewState", "buildOntologyCatalogRowModel"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Ontology app shell must delegate catalog filtering and row derivation to OntologyModel (${token})`);
      }
    }
    for (const lazyModule of [
      "../action-detail/ActionTypeDetail",
      "../auxiliary-resource-editor/OntologyAuxiliaryResourceEditor",
      "../function-detail/OntologyFunctionDetail",
      "../interface-manager/OntologyInterfacesWorkspace",
      "../link-detail/LinkTypeDetail",
      "../object-detail/ObjectTypeDetail",
      "../overview/OntologyOverview"
    ]) {
      if (!source.includes(`import("${lazyModule}")`)) {
        errors.push(`${file}: heavy Ontology route surfaces must remain interaction-gated lazy chunks (${lazyModule})`);
      }
      if (new RegExp(`import\\s*\\{[^}]*\\}\\s*from\\s*["']${lazyModule.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["']`, "u").test(source)) {
        errors.push(`${file}: heavy Ontology route surfaces must not return to eager value imports (${lazyModule})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/ontology/app/OntologyModel.ts") {
    for (const token of ["@blueprintjs", "from \"react\"", "from 'react'", "useState", "useEffect", "fetch(", "apiGet", "apiPost", ".css"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Ontology app model must stay pure; keep React, Blueprint, styles, and API calls in components/hooks (${token})`);
      }
    }
    if (/export\s*\{[\s\S]*?(?:isOntologyResourceSelection|ontologyResourceCategoryForSelection|selectedObjectTypeForSelection|selectedActionTypeForSelection|selectedFunctionForSelection)/.test(source)) {
      errors.push(`${file}: Ontology app model must not bridge shared selection helpers; import shared/selection-model directly from callers`);
    }
  }
  if (file === "apps/foundry-web/src/features/ontology/auxiliary-resource-editor/OntologyAuxiliaryResourceModel.ts") {
    if (/export\s+type\s*\{[\s\S]*?(?:OntologyAuxiliaryResourceDraft|OntologyAuxiliaryResourceEditorKind)/.test(source)) {
      errors.push(`${file}: Ontology auxiliary resource model must not re-export shared draft/editor types; import shared/ontology-auxiliary-resource-model directly from callers`);
    }
  }
  if (file === "apps/foundry-web/src/features/ontology/graph/OntologyGraph.tsx") {
    for (const token of ["./OntologyGraphModel", "buildOntologyGraphModel"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Ontology graph must delegate visible node/link derivation to OntologyGraphModel (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/ontology/graph/OntologyGraphModel.ts") {
    for (const token of ["@blueprintjs", "from \"react\"", "from 'react'", "useState", "useEffect", "fetch(", "apiGet", "apiPost", ".css"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Ontology graph model must stay pure; keep React, Blueprint, styles, and API calls in components/hooks (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/ontology/overview/OntologyOverview.tsx") {
    for (const token of ["./OntologyOverviewModel", "buildOntologyDiscoverGroups", "buildOntologyHistoryRows"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Ontology overview must delegate discover grouping and history row derivation to OntologyOverviewModel (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/ontology/overview/OntologyOverviewModel.ts") {
    for (const token of ["@blueprintjs", "from \"react\"", "from 'react'", "useState", "useEffect", "fetch(", "apiGet", "apiPost", ".css"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Ontology overview model must stay pure; keep React, Blueprint, styles, and API calls in components/hooks (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/ontology/object-detail/ObjectOverviewTab.tsx") {
    for (const token of ["./ObjectTypeDetailModel", "buildObjectOverviewModel"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Object overview tab must delegate overview row derivation to ObjectTypeDetailModel (${token})`);
      }
    }
    for (const token of ["businessCapabilitiesForObjectType", "objectTypeDescription", "isLocalDraftObject", "pluralizeObjectName", "linkName("]) {
      if (source.includes(token)) {
        errors.push(`${file}: Object overview tab must not own object overview derivation; keep it in ObjectTypeDetailModel (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/ontology/object-detail/ObjectPropertiesTab.tsx" || file === "apps/foundry-web/src/features/ontology/object-detail/PropertyEditorDetails.tsx") {
    for (const token of ["detail.registry", "detail.systemGenerated"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Object property views must consume ObjectPropertyRow mapping metadata instead of comparing localized source labels (${token})`);
      }
    }
  }
  const objectDetailTabModels = {
    "apps/foundry-web/src/features/ontology/object-detail/ObjectDataTab.tsx": "buildObjectDataTabModel",
    "apps/foundry-web/src/features/ontology/object-detail/ObjectLinksTab.tsx": "buildObjectLinkRows",
    "apps/foundry-web/src/features/ontology/object-detail/ObjectUsageTab.tsx": "buildObjectUsageModel",
    "apps/foundry-web/src/features/ontology/object-detail/ObjectSecurityTab.tsx": "buildObjectSecurityControls"
  };
  if (file in objectDetailTabModels && !source.includes(objectDetailTabModels[file])) {
    errors.push(`${file}: Object detail resource tab must delegate derived display state to ObjectTypeDetailModel (${objectDetailTabModels[file]})`);
  }
  if (file === "apps/foundry-web/src/features/ontology/object-detail/ObjectLinksTab.tsx" || file === "apps/foundry-web/src/features/ontology/object-detail/ObjectUsageTab.tsx") {
    for (const token of ["objectLinkDirection", "patternDisplayName", "patternDescription", "linkName("]) {
      if (source.includes(token)) {
        errors.push(`${file}: Object detail resource tabs must not derive link/query display rows directly; keep them in ObjectTypeDetailModel (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/ontology/object-detail/ObjectTypeDetailModel.ts") {
    for (const token of ["@blueprintjs", "from \"react\"", "from 'react'", "useState", "useEffect", "fetch(", "apiGet", "apiPost", ".css"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Object type detail model must stay pure; keep React, Blueprint, styles, and API calls in components/hooks (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/ontology/review-changes/ReviewChangesDialog.tsx") {
    for (const token of ["./ReviewChangesModel", "../../../shared/ontology-review-model", "pendingReviewDrafts", "countFoundryReviewEdits"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Review changes dialog must import shared draft review helpers directly and keep local display derivation in ReviewChangesModel (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/ontology/review-changes/ReviewChangesModel.ts") {
    for (const token of ["../../../shared/ontology-review-model", "countFoundryReviewEdits", "pendingReviewDrafts", "isPendingOntologyDraft"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Review changes model must not bridge shared review helpers; import shared helpers directly from callers (${token})`);
      }
    }
    for (const token of ["@blueprintjs", "from \"react\"", "from 'react'", "useState", "useEffect", "fetch(", "apiGet", "apiPost", ".css"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Review changes model must stay pure; keep React, Blueprint, styles, and API calls in components/hooks (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/ontology/delete-preflight/DeleteObjectTypePreflightDialog.tsx") {
    for (const token of ["./DeleteObjectTypePreflightModel", "buildDeleteObjectTypePreflightSummary", "policyItemLabel"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Delete object type preflight dialog must delegate summary and policy display helpers to DeleteObjectTypePreflightModel (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/ontology/delete-preflight/DeleteObjectTypePreflightModel.ts") {
    for (const token of ["@blueprintjs", "from \"react\"", "from 'react'", "useState", "useEffect", "fetch(", "apiGet", "apiPost", ".css"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Delete object type preflight model must stay pure; keep React, Blueprint, styles, and API calls in components/hooks (${token})`);
      }
    }
  }
}

export function checkOntologyOverlayPromotionFrontendBoundary(file, text, errors) {
  if (file !== "apps/foundry-web/src/features/governance/Governance.tsx") return;
  const source = sourceWithoutComments(text);
  for (const token of [
    "/api/foundry-config/ontology-overlays/export",
    "/api/foundry-config/ontology-overlays/preview",
    "/api/foundry-config/ontology-overlays/approve",
    "/api/foundry-config/ontology-overlays/import",
    "requireSignature: true",
    "requireApproval: true",
    "approvalId",
    "signatureVerified",
    "diff.summary"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Governance UI must consume backend signed ontology overlay promotion preview/import contract (${token})`);
    }
  }
}
