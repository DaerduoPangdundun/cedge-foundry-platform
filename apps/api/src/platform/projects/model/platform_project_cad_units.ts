import { normalizeCadProjectUnitPolicy, type CadProjectUnitPolicy } from "#shared/projects";
import { createHash } from "node:crypto";
import type { PlatformProjectAccessOptions, PlatformProjectService } from "../platform_project_contract.js";

export class ProjectCadUnitPolicyChangedError extends Error {
  readonly status=409;
  constructor(){super("CAD project unit confirmation changed; restart this analysis");}
}

export async function readProjectCadUnitPolicy(
  projects: Pick<PlatformProjectService, "getProject"> | undefined,
  projectId: string,
  access: PlatformProjectAccessOptions
): Promise<CadProjectUnitPolicy | null> {
  if (!projects) throw Error("CAD project units require the authorized project service");
  const { project } = await projects.getProject(projectId, access);
  // The project service reads under the supplied tenant scope and applies membership.
  if (!project || project.projectId !== projectId) throw Error("CAD project is unavailable to this actor and tenant");
  if (project.cadUnitPolicy === undefined) return null;
  const policy = normalizeCadProjectUnitPolicy(project.cadUnitPolicy);
  if (policy.projectId !== projectId) throw Error("CAD unit confirmation belongs to another project");
  return policy;
}

/** Pin a multi-table read to one project confirmation; reject a concurrent edit or withdrawal. */
export async function projectCadUnitPolicyLease(
  projects: Pick<PlatformProjectService, "getProject"> | undefined,
  projectId: string,
  access: PlatformProjectAccessOptions,
  expectedIdentity?: string
) {
  const policy = await readProjectCadUnitPolicy(projects, projectId, access);
  const fingerprint = (value: CadProjectUnitPolicy | null) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
  const identity = fingerprint(policy);
  if (expectedIdentity !== undefined && identity !== expectedIdentity)
    throw new ProjectCadUnitPolicyChangedError();
  return { policy, identity, assertCurrent: async () => {
    if (fingerprint(await readProjectCadUnitPolicy(projects, projectId, access)) !== identity)
      throw new ProjectCadUnitPolicyChangedError();
  } };
}
