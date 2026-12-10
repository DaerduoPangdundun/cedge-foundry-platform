import type { DataConnectionConnectorAdapter } from "../adapter.js";
import type { DataConnectionProjectScope } from "../../scope/project_scope.js";
import type { PlatformProjectService } from "../../../platform/projects/platform_project_contract.js";
import { projectCadUnitPolicyLease } from "../../../platform/projects/model/platform_project_cad_units.js";
import { CAD_TAKEOFF_SOURCE_TYPE_ID } from "./config.js";
import type { DataConnectionConnectorRequestBase } from "#shared/data-connection";

export function withProjectCadUnitPolicy(
  adapter: DataConnectionConnectorAdapter,
  projects: Pick<PlatformProjectService, "getProject"> | undefined,
  scope: DataConnectionProjectScope
): DataConnectionConnectorAdapter {
  if (adapter.manifest.sourceTypeId !== CAD_TAKEOFF_SOURCE_TYPE_ID) return adapter;
  async function run<T extends DataConnectionConnectorRequestBase, R>(request: T, execute: (request: T) => R | Promise<R>): Promise<R> {
    const lease = scope.projectId ? await projectCadUnitPolicyLease(projects, scope.projectId, scope, scope.cadUnitPolicyIdentity) : undefined;
    const result = await execute({ ...request, config: { ...request.config, projectUnitPolicy: lease?.policy ?? null } });
    await lease?.assertCurrent();
    return result;
  }
  return {
    ...adapter,
    ...(adapter.testConnection ? { testConnection: (request, options) => run(request, value => adapter.testConnection!(value, options)) } : {}),
    ...(adapter.discoverSources ? { discoverSources: (request, options) => run(request, value => adapter.discoverSources!(value, options)) } : {}),
    ...(adapter.inspectSchema ? { inspectSchema: (request, options) => run(request, value => adapter.inspectSchema!(value, options)) } : {}),
    ...(adapter.previewRecords ? { previewRecords: (request, options) => run(request, value => adapter.previewRecords!(value, options)) } : {}),
    ...(adapter.sync ? { sync: {
      ...adapter.sync,
      ...(adapter.sync.plan ? { plan: (request, options) => run(request, value => adapter.sync!.plan!(value, options)) } : {}),
      ...(adapter.sync.run ? { run: (request, options) => run(request, value => adapter.sync!.run!(value, options)) } : {})
    } } : {})
  };
}
