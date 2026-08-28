export function sourceWithoutComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

export const PLATFORM_ROUTE_REGISTRY_FILE = "apps/api/src/http/platform_route_registry.ts";
export const PLATFORM_ROUTE_CONTRIBUTION_FILE = "apps/api/src/http/platform_core_route_contributions.ts";
export const PLATFORM_ROUTE_TYPES_FILE = "apps/api/src/http/platform_route_types.ts";

export function isPlatformRouteRegistryFile(file) {
  return file === PLATFORM_ROUTE_REGISTRY_FILE;
}

export function isPlatformRouteContributionSource(file) {
  return file === PLATFORM_ROUTE_CONTRIBUTION_FILE;
}

export function isPlatformRouteTypesFile(file) {
  return file === PLATFORM_ROUTE_TYPES_FILE;
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function sourceContainsToken(source, token) {
  if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(token)) {
    return new RegExp(`(^|[^A-Za-z0-9_$])${escapeRegExp(token)}($|[^A-Za-z0-9_$])`).test(source);
  }
  return source.includes(token);
}

export function requireProjectScopedRouteAccess(file, source, errors, area, writeTokens = []) {
  for (const token of [
    "requireRouteProjectAccess",
    "projectContextFiltersFromUrl",
    "requires projectId",
    "access.accessOptions"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: ${area} route must keep project-scoped auth access through requireRouteProjectAccess (${token})`);
    }
  }
  for (const token of writeTokens) {
    if (!source.includes(token)) {
      errors.push(`${file}: ${area} route write operations must require project write access (${token})`);
    }
  }
}
