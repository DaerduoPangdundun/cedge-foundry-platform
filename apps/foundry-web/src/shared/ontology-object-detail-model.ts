import type {
  ActionType,
  DataSource,
  LinkType,
  ObjectDetailNavStats,
  ObjectType
} from "./types";
import { objectTypeProperties } from "./ontology-object-model";
import { isRelatedAction, isRelatedSource, objectRecordCount, objectRecordCountStatus, relatedOntologyLinks } from "./ontology-relations";
import { count } from "./utils";

export function buildObjectDetailNavStats({
  objectType,
  objectTypes = [],
  projectId,
  links,
  actionTypes,
  dataSources
}: {
  objectType: ObjectType;
  objectTypes?: readonly ObjectType[];
  projectId?: string | null;
  links: LinkType[];
  actionTypes: ActionType[];
  dataSources: DataSource[];
}): ObjectDetailNavStats {
  const generatedActionIds = new Set((objectType.generatedActionKinds ?? []).map((kind) => `${objectType.id}.${kind}`));
  const relatedDataSourceCount = dataSources.filter((source) => isRelatedSource(objectType, source)).length;
  return {
    properties: objectTypePropertyCount(objectType),
    links: relatedOntologyLinks(objectType, objectTypes, links, projectId).length,
    actions: actionTypes.filter((action) => isRelatedAction(objectType, action) && !generatedActionIds.has(action.id)).length + generatedActionIds.size,
    dataSources: relatedDataSourceCount || count(objectType.dataSources),
    objectCount: objectRecordCount(objectType),
    objectCountStatus: objectRecordCountStatus(objectType)
  };
}

function objectTypePropertyCount(objectType: ObjectType): number {
  return objectType.properties?.length ? objectType.properties.length : count(objectTypeProperties(objectType));
}
