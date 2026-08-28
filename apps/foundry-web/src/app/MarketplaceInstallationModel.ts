import {
  draftActionTypesFromWorkspace,
  draftObjectsFromWorkspace
} from "../shared/foundry-draft-model";
import type {
  ActionTypeRegistryResponse,
  FoundryConfigDraftRecord,
  FoundryConfigWorkspaceResponse,
  MarketplaceInstallation,
  OntologyRegistryResponse,
  Selection
} from "../shared/types";

export function marketplaceInstallationDraftIds(installation: MarketplaceInstallation): string[] {
  return [
    ...(installation.activation?.activeDraftIds ?? []),
    ...(installation.activation?.pendingDraftIds ?? []),
    ...installation.generatedDraftIds
  ].filter((draftId, index, draftIds) => draftId && draftIds.indexOf(draftId) === index);
}

export function marketplaceInstallationDraft(
  installation: MarketplaceInstallation,
  workspace: FoundryConfigWorkspaceResponse | null
): FoundryConfigDraftRecord | null {
  const draftIds = new Set(marketplaceInstallationDraftIds(installation));
  return workspace?.drafts.find((draft) => draftIds.has(draft.draftId)) ?? null;
}

export function marketplaceInstallationSelection(
  installation: MarketplaceInstallation,
  workspace: FoundryConfigWorkspaceResponse | null,
  ontologyRegistry?: OntologyRegistryResponse | null,
  actionTypeRegistry?: ActionTypeRegistryResponse | null,
): Selection {
  const materializedObjectTypeIds = new Set(
    (installation.resourceStates ?? [])
      .filter((resource) => resource.kind === "ontology_object_type" && resource.status === "materialized")
      .flatMap((resource) => [resource.resolvedResourceId, resource.resourceId].filter((id): id is string => Boolean(id))),
  );
  const publishedObjectType = ontologyRegistry?.objectTypes.find((objectType) =>
    materializedObjectTypeIds.has(objectType.id)
    || materializedObjectTypeIds.has(objectType.apiName ?? ""),
  );
  if (publishedObjectType) {
    return { type: "objectType", id: publishedObjectType.id, payload: publishedObjectType };
  }

  const materializedActionTypeIds = new Set(
    (installation.resourceStates ?? [])
      .filter((resource) => resource.kind === "action_type" && resource.status === "materialized")
      .flatMap((resource) => [resource.resolvedResourceId, resource.resourceId].filter((id): id is string => Boolean(id))),
  );
  const publishedActionType = actionTypeRegistry?.actionTypes.find((actionType) =>
    materializedActionTypeIds.has(actionType.id),
  );
  if (publishedActionType) {
    return { type: "actionType", id: publishedActionType.id, payload: publishedActionType };
  }

  const draftIds = new Set(marketplaceInstallationDraftIds(installation));
  const objectType = draftObjectsFromWorkspace(workspace).find((item) => item.draftId && draftIds.has(item.draftId));
  if (objectType) {
    return { type: "objectType", id: objectType.id, payload: objectType };
  }
  const actionType = draftActionTypesFromWorkspace(workspace).find((item) => item.draftId && draftIds.has(item.draftId));
  if (actionType) {
    return { type: "actionType", id: actionType.id, payload: actionType };
  }
  const draft = marketplaceInstallationDraft(installation, workspace);
  if (draft) {
    return { type: "foundryConfigDraft", id: draft.draftId, payload: draft };
  }
  return { type: "marketplaceInstallation", id: installation.installationId, payload: installation };
}
