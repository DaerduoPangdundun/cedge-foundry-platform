import type { MapOverlayDefinition } from "./mapOverlays";

export type MapOverlayDiscoveryFilters = {
  createdBy: string;
  path: string;
  query: string;
  tags: ReadonlySet<string>;
};

export type MapOverlayDiscoveryFacet = {
  value: string;
  count: number;
};

export function filterMapOverlayDefinitions(
  available: readonly MapOverlayDefinition[],
  filters: MapOverlayDiscoveryFilters,
  locale: string
): MapOverlayDefinition[] {
  const query = normalized(filters.query, locale);
  const path = normalized(filters.path, locale);
  return available.filter((overlay) => {
    if (query && !normalized(overlay.name, locale).includes(query)) return false;
    if (filters.createdBy && overlay.discovery?.createdBy !== filters.createdBy) return false;
    if (path) {
      const resourcePath = overlay.discovery?.path;
      if (!resourcePath || !normalized(resourcePath, locale).includes(path)) return false;
    }
    if (filters.tags.size) {
      const tags = new Set(overlay.tags.map((tag) => normalized(tag, locale)));
      if (![...filters.tags].every((tag) => tags.has(normalized(tag, locale)))) return false;
    }
    return true;
  });
}

export function mapOverlayTagFacets(
  available: readonly MapOverlayDefinition[],
  locale: string
): MapOverlayDiscoveryFacet[] {
  return facets(available.flatMap((overlay) => overlay.tags), locale, false);
}

export function mapOverlayCreatorFacets(
  available: readonly MapOverlayDefinition[],
  locale: string
): MapOverlayDiscoveryFacet[] {
  return facets(available.flatMap((overlay) => (
    overlay.discovery?.createdBy ? [overlay.discovery.createdBy] : []
  )), locale, true);
}

function facets(
  values: readonly string[],
  locale: string,
  identitySensitive: boolean
): MapOverlayDiscoveryFacet[] {
  const counts = new Map<string, MapOverlayDiscoveryFacet>();
  values.forEach((value) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    const key = identitySensitive ? trimmed : normalized(trimmed, locale);
    const current = counts.get(key);
    if (current) current.count += 1;
    else counts.set(key, { value: trimmed, count: 1 });
  });
  return [...counts.values()].sort((left, right) => (
    left.value.localeCompare(right.value, locale)
  ));
}

function normalized(value: string, locale: string): string {
  return value.trim().toLocaleLowerCase(locale);
}
