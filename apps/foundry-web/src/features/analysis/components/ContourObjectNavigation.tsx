import { createContext, useContext, type ReactNode } from "react";
import type { OntologyRegistryResponse, PlatformProjectResourceRecord } from "../../../shared/types";
import { objectExplorerRecordRoute } from "../../object-explorer/public/objectExplorerPublic";

type Binding = { projectId: string; objectTypeId: string; columnId: string };
const ObjectBinding = createContext<Binding | null>(null);

export function useContourObjectBinding() { return useContext(ObjectBinding); }

export function contourSourceObjectBinding(
  resource: Pick<PlatformProjectResourceRecord, "projectId" | "resourceId">,
  types: ReadonlyArray<{
    id: string; projectId?: string; primaryKey?: string; dataSources: readonly string[];
    properties: ReadonlyArray<{ id: string; sourceField?: string }>;
  }>
): Binding | null {
  const source = `dataset:${encodeURIComponent(resource.projectId)}:${encodeURIComponent(resource.resourceId)}`;
  const matches = types.filter(type => type.projectId === resource.projectId && type.dataSources.includes(source));
  if (matches.length !== 1) return null;
  const type = matches[0];
  const primary = type.properties.find(property => property.id === type.primaryKey);
  if (!primary) return null;
  return { projectId: resource.projectId, objectTypeId: type.id, columnId: primary.sourceField || primary.id };
}

export function ContourObjectNavigationProvider({ resource, types, children }: {
  resource: PlatformProjectResourceRecord;
  types: OntologyRegistryResponse["objectTypes"];
  children: ReactNode;
}) {
  return <ObjectBinding.Provider value={contourSourceObjectBinding(resource, types)}>{children}</ObjectBinding.Provider>;
}

export function ContourObjectCell({ columnId, value }: { columnId: string; value: string }) {
  const binding = useContext(ObjectBinding);
  if (!binding || columnId !== binding.columnId || !value.trim() || value.length > 2048) return <>{value}</>;
  return <a href={objectExplorerRecordRoute(window.location.href, {
    projectId: binding.projectId, objectTypeId: binding.objectTypeId, objectId: value
  })} target="_blank" rel="noopener noreferrer">{value}</a>;
}
