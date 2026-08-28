import { useMemo } from "react";
import type { DataConnectionSourceAccessRecord } from "#shared/data-connection";
import type { DataConnectionRegistryResponse } from "../../../../shared/types";
import type { Source } from "../domain/sourceCreationModel";

export const dataConnectionHomeViews = ["recent", "all"] as const;
export type DataConnectionHomeView = (typeof dataConnectionHomeViews)[number];

export function useDataConnectionHomeController({
  projectId,
  sourceAccesses,
  registry
}: {
  projectId: string | null;
  sourceAccesses: DataConnectionSourceAccessRecord[];
  registry: DataConnectionRegistryResponse;
}) {
  const recentSources = useMemo(
    () => dataConnectionHomeSources({ projectId, sourceAccesses, sources: registry.sources }),
    [projectId, sourceAccesses, registry.sources]
  );
  const allSources = useMemo(
    () => dataConnectionAllHomeSources({ projectId, sourceAccesses, sources: registry.sources }),
    [projectId, sourceAccesses, registry.sources]
  );

  return {
    allSources,
    defaultView: (recentSources.length ? "recent" : "all") as DataConnectionHomeView,
    recentSources
  };
}

export function dataConnectionHomeSources({
  projectId,
  sourceAccesses,
  sources
}: {
  projectId: string | null;
  sourceAccesses: DataConnectionSourceAccessRecord[];
  sources: Source[];
}): DataConnectionHomeSourceRow[] {
  const sourceById = new Map(sources.map((source) => [source.id, source]));
  const selected = new Map<string, DataConnectionHomeSourceRow>();

  for (const access of sourceAccesses) {
    if (access.projectId !== projectId) continue;
    const source = sourceById.get(access.sourceId);
    if (source && sourceVisibleInProjectHome(source, projectId) && !selected.has(source.id)) {
      selected.set(source.id, { source, lastViewedAt: access.lastViewedAt });
    }
  }

  return Array.from(selected.values());
}

export function dataConnectionAllHomeSources({
  projectId,
  sourceAccesses,
  sources
}: {
  projectId: string | null;
  sourceAccesses: DataConnectionSourceAccessRecord[];
  sources: Source[];
}): DataConnectionHomeSourceRow[] {
  const accessBySourceId = new Map(sourceAccesses
    .filter((access) => access.projectId === projectId)
    .map((access) => [access.sourceId, access]));
  return sources
    .filter((source) => sourceVisibleInProjectHome(source, projectId))
    .sort((left, right) =>
      left.name.localeCompare(right.name) ||
      left.id.localeCompare(right.id)
    )
    .map((source) => ({
      source,
      ...(accessBySourceId.get(source.id)?.lastViewedAt
        ? { lastViewedAt: accessBySourceId.get(source.id)!.lastViewedAt }
        : {})
    }));
}

function sourceVisibleInProjectHome(source: Source, projectId: string | null): boolean {
  const bindings = source.projectBindings ?? [];
  if (!bindings.length) return true;
  return Boolean(projectId && bindings.some((binding) => binding.projectId === projectId));
}

export interface DataConnectionHomeSourceRow {
  source: Source;
  lastViewedAt?: string;
}
