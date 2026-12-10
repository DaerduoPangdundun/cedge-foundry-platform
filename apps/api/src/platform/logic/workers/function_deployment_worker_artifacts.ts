import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import type { CodeBuildArtifact } from "#shared/code";
import type { LogicFunctionDeploymentRecord } from "#shared/logic";
import { readVerifiedCodeBuildBundle } from "../../../code/build/code_build_artifact.js";
import { materializeVerifiedCodeBuildBundle } from "../../../code/runtime/code_build_container_runtime.js";
import type { PlatformBlobStore } from "../../../core/persistence/platform_blob_store.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import type {
  FunctionDeploymentWorkerArtifact,
  FunctionDeploymentWorkerArtifactProvider
} from "./function_deployment_worker_fleet.js";

export function createFunctionDeploymentWorkerArtifactProvider(
  blobStore: PlatformBlobStore,
  options: { workRoot?: string } = {}
): FunctionDeploymentWorkerArtifactProvider {
  return {
    async prepare(
      deployment: LogicFunctionDeploymentRecord,
      descriptor: CodeBuildArtifact,
      _tenantScope: PlatformTenantScope
    ): Promise<FunctionDeploymentWorkerArtifact> {
      if (descriptor.sha256 !== deployment.artifactSha256) {
        throw new Error("Function worker artifact digest does not match the deployment");
      }
      const bundle = await readVerifiedCodeBuildBundle(descriptor, blobStore);
      if (bundle.repoId !== deployment.repositoryId) {
        throw new Error("Function worker artifact repository does not match the deployment");
      }
      const root = resolve(options.workRoot?.trim() || tmpdir());
      await mkdir(root, { recursive: true });
      const workspace = await mkdtemp(join(root, "foundry-deployed-function-"));
      try {
        await materializeVerifiedCodeBuildBundle(workspace, bundle);
      } catch (error) {
        await removeWorkerWorkspace(workspace, root);
        throw error;
      }
      let released = false;
      return {
        descriptor,
        workspace,
        async release() {
          if (released) return;
          released = true;
          await removeWorkerWorkspace(workspace, root);
        }
      };
    }
  };
}

async function removeWorkerWorkspace(workspace: string, workRoot: string): Promise<void> {
  const target = resolve(workspace);
  const temp = resolve(workRoot);
  if (
    !target.startsWith(`${temp}${sep}`)
    || !target.slice(temp.length + 1).startsWith("foundry-deployed-function-")
  ) {
    throw new Error("refusing to remove an unverified deployed Function workspace");
  }
  await rm(target, { recursive: true, force: true });
}
