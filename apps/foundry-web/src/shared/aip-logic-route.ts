export type AipLogicRouteTarget = {
  projectId: string;
  resourceId: string;
};
export type AipLogicRouteMode = "home" | "builder";

const AIP_LOGIC_PATH_SEGMENT = "aip logic";

export function parseAipLogicRouteTarget(urlLike: string | URL): AipLogicRouteTarget | null {
  const url = typeof urlLike === "string" ? new URL(urlLike, "http://foundry.local") : urlLike;
  const segments = url.pathname.split("/").filter(Boolean).map(decodePathSegment);
  if (segments[0]?.trim().toLowerCase() === "foundry") return null;
  for (let index = 1; index < segments.length - 1; index += 1) {
    if (segments[index].trim().toLowerCase() !== AIP_LOGIC_PATH_SEGMENT) continue;
    return {
      projectId: segments[index - 1],
      resourceId: segments[index + 1]
    };
  }
  return null;
}

export function aipLogicResourcePath(projectId: string, resourceId: string): string {
  return `/${encodeURIComponent(projectId)}/AIP%20Logic/${encodeURIComponent(resourceId)}`;
}

export function aipLogicModeFromUrl(urlLike: string | URL): AipLogicRouteMode {
  const url = typeof urlLike === "string" ? new URL(urlLike, "http://foundry.local") : urlLike;
  if (parseAipLogicRouteTarget(url)) return "builder";
  return url.searchParams.get("mode") === "builder" ? "builder" : "home";
}

export function aipLogicModeUrl(urlLike: string | URL, mode: AipLogicRouteMode): string {
  const url = typeof urlLike === "string" ? new URL(urlLike, "http://foundry.local") : new URL(urlLike.href);
  if (mode === "home") {
    url.searchParams.set("mode", "home");
  } else {
    url.searchParams.delete("mode");
  }
  return `${url.pathname}${url.search}${url.hash}`;
}

export function aipLogicRouteTargetCanFail({
  currentProjectId,
  logicLoaded,
  loadingProjectLogic,
  projectLogicLoadedFor
}: {
  currentProjectId: string | null;
  logicLoaded: boolean;
  loadingProjectLogic: boolean;
  projectLogicLoadedFor: string | null;
}): boolean {
  return Boolean(logicLoaded && currentProjectId && !loadingProjectLogic && projectLogicLoadedFor === currentProjectId);
}

function decodePathSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}
