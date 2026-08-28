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
  createMapResource,
  updateMapResource
} from "../runtime/services/mapResourceService";

export function persistMapResource({
  currentResource,
  defaultFolderId,
  name,
  projectId,
  state,
  templateConfiguration
}: {
  currentResource: PlatformProjectResourceRecord | null;
  defaultFolderId?: string;
  name: string;
  projectId: string;
  state: SavedMapState;
  templateConfiguration?: MapTemplateSaveConfiguration;
}) {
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
    ...(currentResource?.metadata ?? {}),
    source: "map",
    mapState: state,
    ...(!currentResource && parentFolderId ? { parentFolderId } : {})
  };
  if (!templateConfiguration && currentResource) {
    return updateMapResource(projectId, currentResource.resourceId, {
      name,
      kind: "workspace",
      resourceType: MAP_RESOURCE_TYPE,
      status: "active",
      icon: "map",
      section: "map",
      metadata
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
