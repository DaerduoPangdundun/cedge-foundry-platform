export type CodeRepositoryRouteTarget = {
  projectId: string;
  repoId?: string;
  resourceId?: string;
  filePath?: string;
  branch?: string;
  buildId?: string;
  artifactSha256?: string;
  entrypoint?: string;
};

const repoIdParam = "codeRepoId";
const resourceIdParam = "codeResourceId";
const filePathParam = "codeFilePath";
const branchParam = "codeBranch";
const buildIdParam = "codeBuildId";
const artifactSha256Param = "codeArtifactSha256";
const entrypointParam = "codeEntrypoint";

export function codeRepositoryResourcePath(target: CodeRepositoryRouteTarget): string {
  const params = new URLSearchParams({ section: "code", projectId: target.projectId });
  if (target.repoId) params.set(repoIdParam, target.repoId);
  if (target.resourceId) params.set(resourceIdParam, target.resourceId);
  if (target.filePath) params.set(filePathParam, target.filePath);
  if (target.branch) params.set(branchParam, target.branch);
  if (target.buildId) params.set(buildIdParam, target.buildId);
  if (target.artifactSha256) params.set(artifactSha256Param, target.artifactSha256);
  if (target.entrypoint) params.set(entrypointParam, target.entrypoint);
  return `/foundry/?${params}`;
}

export function codeRepositoryRouteTarget(href: string): CodeRepositoryRouteTarget | null {
  const { searchParams } = new URL(href, "http://foundry.local");
  const projectId = searchParams.get("projectId")?.trim();
  const repoId = searchParams.get(repoIdParam)?.trim() || undefined;
  const resourceId = searchParams.get(resourceIdParam)?.trim() || undefined;
  if (searchParams.get("section") !== "code" || !projectId || (!repoId && !resourceId)) return null;
  return {
    projectId, repoId, resourceId,
    filePath: searchParams.get(filePathParam) || undefined,
    branch: searchParams.get(branchParam)?.trim() || undefined,
    buildId: searchParams.get(buildIdParam)?.trim() || undefined,
    artifactSha256: searchParams.get(artifactSha256Param)?.trim() || undefined,
    entrypoint: searchParams.get(entrypointParam) || undefined
  };
}

export function clearCodeRepositoryRouteTarget(url: URL): void {
  [repoIdParam, resourceIdParam, filePathParam, branchParam, buildIdParam, artifactSha256Param, entrypointParam]
    .forEach((param) => url.searchParams.delete(param));
}
