import { apiGet, apiPost } from "../../../../shared/api";
import type {
  CodeNpmDependenciesResponse,
  CodeNpmDependencyInstallRequest,
  CodeNpmDependencyInstallResponse
} from "../../../../shared/types";
import { withProjectQuery, type CodeProjectQueryContext } from "../../domain/codeUtils";

function dependencyUrl(repoId: string, context: CodeProjectQueryContext): string {
  return withProjectQuery(
    `/api/code/repos/${encodeURIComponent(repoId)}/dependencies`,
    context.projectContext
  );
}

export function loadCodeNpmDependencies(repoId: string, context: CodeProjectQueryContext) {
  return apiGet<CodeNpmDependenciesResponse>(dependencyUrl(repoId, context));
}

export function installCodeNpmDependency(
  repoId: string,
  context: CodeProjectQueryContext,
  request: CodeNpmDependencyInstallRequest
) {
  return apiPost<CodeNpmDependencyInstallResponse>(dependencyUrl(repoId, context), request);
}
