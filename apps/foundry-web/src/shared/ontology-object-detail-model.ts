import type {
  ActionType,
  DataSource,
  LinkType,
  ObjectDetailNavStats,
  ObjectType
} from "./types";
import { objectTypeProperties } from "./ontology-object-model";
import { isRelatedAction, isRelatedLink, isRelatedSource, objectRecordCount, objectRecordCountStatus } from "./ontology-relations";
import { count } from "./utils";

export function buildObjectDetailNavStats({
  objectType,
  links,
  actionTypes,
  dataSources
}: {
  objectType: ObjectType;
  links: LinkType[];
  actionTypes: ActionType[];
  dataSources: DataSource[];
}): ObjectDetailNavStats {
  const generatedActionIds = new Set((objectType.generatedActionKinds ?? []).map((kind) => `${objectType.id}.${kind}`));
  const relatedDataSourceCount = dataSources.filter((source) => isRelatedSource(objectType, source)).length;
  return {
    properties: objectTypePropertyCount(objectType),
    links: links.filter((link) => isRelatedLink(objectType, link)).length,
    actions: actionTypes.filter((action) => isRelatedAction(objectType, action) && !generatedActionIds.has(action.id)).length + generatedActionIds.size,
    dataSources: relatedDataSourceCount || count(objectType.dataSources),
    objectCount: objectRecordCount(objectType),
    objectCountStatus: objectRecordCountStatus(objectType)
  };
}

function objectTypePropertyCount(objectType: ObjectType): number {
  return objectType.properties?.length ? objectType.properties.length : count(objectTypeProperties(objectType));
}
