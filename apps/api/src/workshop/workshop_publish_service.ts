import { prepareWorkshopPublication } from "./workshop_publication_sealing.js";
import type {
  WorkshopDraftPublishErrorResponse,
  WorkshopDraftPublishRequest,
  WorkshopDraftPublishResponse,
  WorkshopDraftRecord,
  WorkshopPublishValidationResult
} from "#shared/workshop";
import type { OntologyObjectTypeDefinition } from "#shared/ontology";
import type {
  PlatformActionService,
  PlatformLogicService,
  PlatformObjectService,
  PlatformObjectSetAccessRequest,
  PlatformOntologyService,
  PlatformToolService,
  PlatformWorkshopService
} from "../core/runtime/platform_runtime_services.js";
import type { PlatformProjectContextFilters } from "../platform/projects/access/project_context_filtering.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectService,
} from "../platform/projects/platform_project_contract.js";
import type { PlatformPersistenceWriteOperation } from "../core/persistence/platform_persistence_service.js";
import { WorkshopDraftError } from "./workshop.js";
import { validateWorkshopPublishPayload } from "./workshop_publish_validation.js";

export type WorkshopPublishServiceContext = {
  workshop: PlatformWorkshopService;
  filters?: PlatformProjectContextFilters;
  objects?: PlatformObjectService;
  objectSetAccess?: PlatformObjectSetAccessRequest;
  ontology?: PlatformOntologyService;
  candidateObjectTypes?: OntologyObjectTypeDefinition[];
  actions?: PlatformActionService;
  logic?: PlatformLogicService;
  tools?: PlatformToolService;
  projects?: PlatformProjectService;
  projectAccess?: PlatformProjectAccessOptions;
  additionalOperations?: PlatformPersistenceWriteOperation[];
};

export type WorkshopPublishServiceResult =
  | { status: 200; body: WorkshopDraftPublishResponse }
  | { status: 422; body: WorkshopDraftPublishErrorResponse };

export type WorkshopPublishValidationServiceResult =
  | { status: 200; validation: WorkshopPublishValidationResult }
  | { status: 422; body: WorkshopDraftPublishErrorResponse };

export async function validateWorkshopDraftForPublish(
  draft: Pick<WorkshopDraftRecord, "payload" | "projectId">,
  context: Omit<WorkshopPublishServiceContext, "workshop" | "filters">
): Promise<WorkshopPublishValidationServiceResult> {
  const validation = await validateWorkshopPublishPayload(draft.payload, {
    requireAuthoritativeServices: true,
    projectId: draft.projectId,
    objects: context.objects,
    objectSetAccess: context.objectSetAccess,
    ontology: context.ontology,
    candidateObjectTypes: context.candidateObjectTypes,
    actions: context.actions,
    logic: context.logic,
    tools: context.tools,
    projects: context.projects,
    projectAccess: context.projectAccess
  });

  if (!validation.ok) {
    return {
      status: 422,
      body: {
        ok: false,
        error: "workshop publish validation failed",
        validation
      }
    };
  }

  return { status: 200, validation };
}

export async function publishValidatedWorkshopDraft(
  draftId: string,
  request: WorkshopDraftPublishRequest,
  context: WorkshopPublishServiceContext
): Promise<WorkshopPublishServiceResult> {
  const draft = await context.workshop.getDraft(draftId, context.filters);
  if (!draft) {
    throw new WorkshopDraftError("workshop draft not found", 404);
  }

  const validationResult = await validateWorkshopDraftForPublish(draft, context);
  if (validationResult.status === 422) return validationResult;

  const preparedPublication = await prepareWorkshopPublication(draft, { workshop: context.workshop, actions: context.actions, logic: context.logic, objects: context.objects,
    objectAccess: context.objectSetAccess, principal: context.objectSetAccess?.principal,
    organizationId: context.objectSetAccess?.organizationId ?? context.projectAccess?.organizationId,
    spaceId: context.objectSetAccess?.spaceId ?? context.projectAccess?.spaceId });
  return {
    status: 200,
    body: {
      ok: true,
      validation: validationResult.validation,
      published: await context.workshop.publishDraft(
        draftId,
        { ...request, validation: validationResult.validation },
        context.filters,
        { additionalOperations: context.additionalOperations, preparedPublication }
      )
    }
  };
}
