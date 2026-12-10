export type AipLogicRouteTarget = {
  projectId: string;
  resourceId: string;
  workingDraft?: { functionId: string; branchName?: string };
};
export type AipLogicPublishedSourceTarget = {
  projectId: string;
  resourceId: string;
  functionId: string;
  version: string;
  branchName?: string;
};
export type AipLogicRouteMode = "home" | "builder";

const AIP_LOGIC_PATH_SEGMENT = "aip logic";
const publishedSourceParams = ["logicFunctionId", "logicVersion", "logicSourceBranch"] as const;
const workingDraftParam = "workingDraft";

export function parseAipLogicRouteTarget(urlLike: string | URL): AipLogicRouteTarget | null {
  const url = typeof urlLike === "string" ? new URL(urlLike, "http://foundry.local") : urlLike;
  const segments = url.pathname.split("/").filter(Boolean).map(decodePathSegment);
  if (segments[0]?.trim().toLowerCase() === "foundry") return null;
  const draftFunctionId = url.searchParams.get(workingDraftParam)?.trim();
  const branchName = url.searchParams.get("draftBranch")?.trim();
  for (let index = 1; index < segments.length - 1; index += 1) {
    if (segments[index].trim().toLowerCase() !== AIP_LOGIC_PATH_SEGMENT) continue;
    return {
      projectId: segments[index - 1],
      resourceId: segments[index + 1],
      ...(draftFunctionId ? { workingDraft: { functionId: draftFunctionId, ...(branchName ? { branchName } : {}) } } : {})
    };
  }
  return null;
}

export function aipLogicResourcePath(projectId: string, resourceId: string): string {
  return `/${encodeURIComponent(projectId)}/AIP%20Logic/${encodeURIComponent(resourceId)}`;
}

export function aipLogicPublishedSourcePath(target: AipLogicPublishedSourceTarget): string {
  const params = new URLSearchParams({ logicFunctionId: target.functionId, logicVersion: target.version });
  if (target.branchName) params.set("logicSourceBranch", target.branchName);
  return `${aipLogicResourcePath(target.projectId, target.resourceId)}?${params}`;
}

export function aipLogicPublishedSourceTarget(href: string): AipLogicPublishedSourceTarget | null | undefined {
  const url = new URL(href, "http://foundry.local");
  const target = parseAipLogicRouteTarget(url);
  if (!target || !publishedSourceParams.some(key => url.searchParams.has(key))) return undefined;
  const functionId = url.searchParams.get("logicFunctionId")?.trim();
  const version = url.searchParams.get("logicVersion")?.trim();
  if (!functionId || !version) return null;
  return { projectId: target.projectId, resourceId: target.resourceId, functionId, version,
    branchName: url.searchParams.get("logicSourceBranch")?.trim() || undefined };
}

export function aipLogicWorkingDraftPath({ projectId, resourceId, functionId, branchName }: Omit<AipLogicPublishedSourceTarget, "version">): string {
  const query = new URLSearchParams({ [workingDraftParam]: functionId });
  if (branchName) query.set("draftBranch", branchName);
  return `${aipLogicResourcePath(projectId, resourceId)}?${query}`;
}

export function clearAipLogicSourceRouteTarget(url: URL): void {
  for (const key of publishedSourceParams) url.searchParams.delete(key);
  url.searchParams.delete(workingDraftParam);
  url.searchParams.delete("draftBranch");
}

export function aipLogicModeFromUrl(urlLike: string | URL): AipLogicRouteMode {
  const url = typeof urlLike === "string" ? new URL(urlLike, "http://foundry.local") : urlLike;
  if (parseAipLogicRouteTarget(url)) return "builder";
  return url.searchParams.get("mode") === "builder" ? "builder" : "home";
}

export function aipLogicModeUrl(urlLike: string | URL, mode: AipLogicRouteMode): string {
  const url = typeof urlLike === "string" ? new URL(urlLike, "http://foundry.local") : new URL(urlLike.href);
  if (mode === "home") {
    const target = parseAipLogicRouteTarget(url);
    if (target?.workingDraft) {
      url.pathname = "/foundry/";
      url.searchParams.set("section", "aipLogic");
      url.searchParams.set("projectId", target.projectId);
      clearAipLogicSourceRouteTarget(url);
    }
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
