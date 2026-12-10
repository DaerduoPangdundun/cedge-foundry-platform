import type { PlatformProjectResourceRecord } from "#shared/projects";
import type { MapTemplateSaveConfiguration } from "../components/dialogs/MapTemplateSaveDialog";
import {
  MAP_RESOURCE_TYPE,
  type SavedMapState
} from "../model/resource/mapResource";
import {
  MAP_TEMPLATE_RESOURCE_TYPE,
  buildMapTemplateState
} from "../model/templates/mapTemplate";
import {
  copyMapResource,
  createMapResource,
  updateMapResource
} from "../runtime/services/mapResourceService";

export function persistMapResource({
  copyFromResourceId,
  currentResource,
  defaultFolderId,
  name,
  projectId,
  state,
  templateConfiguration
}: {
  copyFromResourceId?: string;
  currentResource: PlatformProjectResourceRecord | null;
  defaultFolderId?: string;
  name: string;
  projectId: string;
  state: SavedMapState;
  templateConfiguration?: MapTemplateSaveConfiguration;
}) {
  if (copyFromResourceId) return copyMapResource(projectId, copyFromResourceId, { name, mapState: state });
  const parentFolderId = defaultFolderId?.trim();
  const metadata = templateConfiguration ? {
    source: "map-template",
    mapTemplate: buildMapTemplateState(
      state,
      templateConfiguration.layerModes,
      templateConfiguration.interfaceConfiguration,
      templateConfiguration.parameters,
      templateConfiguration.searchArounds
    ),
    ...(parentFolderId ? { parentFolderId } : {})
  } : {
    source: "map",
    mapState: state,
    ...(!currentResource && parentFolderId ? { parentFolderId } : {})
  };
  if (!templateConfiguration && currentResource) {
    if (currentResource.projectId !== projectId || currentResource.resourceType !== MAP_RESOURCE_TYPE || !currentResource.updatedAt) {
      throw new Error("Map resource changed. Reopen the map before saving.");
    }
    return updateMapResource(projectId, currentResource.resourceId, {
      expectedUpdatedAt: currentResource.updatedAt,
      name,
      metadataPatch: metadata
    });
  }
  return createMapResource(projectId, {
    name,
    kind: "workspace",
    resourceType: templateConfiguration ? MAP_TEMPLATE_RESOURCE_TYPE : MAP_RESOURCE_TYPE,
    status: "active",
    icon: "map",
    section: "map",
    tags: templateConfiguration ? ["map", "template"] : ["map"],
    metadata
  });
}
