import type { OntologyLinkDefinition } from "#shared/ontology";
import type { PlatformPersistenceWriteOperation } from "../../core/persistence/platform_persistence_service.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import { propagatedProjectAccessElevation } from "../../platform/projects/access/platform_project_access_elevation.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { PlatformOntologyPromotionDraft } from "./platform_ontology_promotion_validation.js";
import {
  isRecord,
  linkFromPayload,
  recordArray,
  stringValue
} from "./platform_ontology_promotion_validation_payload.js";

export interface PlatformOntologyGeneratedJoinTablePlan {
  linkId: string;
  projectId: string;
  resourceId: string;
  resourceName: string;
  dataSourceId: string;
  fromColumn: string;
  toColumn: string;
}

export interface PlatformOntologyGeneratedJoinTableContext {
  projects?: Pick<PlatformProjectService, "getResource" | "getResourceCreateOperations">;
}

export function platformOntologyGeneratedJoinTablePlans(
  draft: PlatformOntologyPromotionDraft
): PlatformOntologyGeneratedJoinTablePlan[] {
  if (draft.kind !== "ontology") return [];
  const issues: Parameters<typeof linkFromPayload>[1] = [];
  const links = recordArray(draft.payload.links)
    .map((payload) => linkFromPayload(payload, issues))
    .filter((link): link is OntologyLinkDefinition => Boolean(link));
  if (issues.some((issue) => issue.severity === "error")) {
    throw new Error("Generated join table planning requires a valid ontology link payload.");
  }
  const plans = links.flatMap((link) => {
    const mapping = link.datasetJoin;
    const resource = mapping?.generatedResource;
    if (link.joinMethod !== "dataset" || !mapping || !resource) return [];
    return [{
      linkId: link.id,
      projectId: resource.projectId,
      resourceId: resource.resourceId,
      resourceName: resource.resourceName,
      dataSourceId: mapping.dataSourceId,
      fromColumn: mapping.fromColumn,
      toColumn: mapping.toColumn
    }];
  });
  const identities = new Set<string>();
  for (const plan of plans) {
    const identity = `${plan.projectId}\u0000${plan.resourceId}`;
    if (identities.has(identity)) {
      throw new Error(`Generated join table resource ${plan.projectId}/${plan.resourceId} is requested more than once.`);
    }
    identities.add(identity);
  }
  return plans;
}

export async function platformOntologyGeneratedJoinTableOperations(input: {
  draft: PlatformOntologyPromotionDraft;
  actor: string;
  access?: PlatformProjectAccessOptions;
  tenant?: PlatformTenantScope;
  context?: PlatformOntologyGeneratedJoinTableContext;
}): Promise<PlatformPersistenceWriteOperation[]> {
  const plans = platformOntologyGeneratedJoinTablePlans(input.draft);
  if (!plans.length) return [];
  const projects = input.context?.projects;
  if (!projects?.getResource || !projects.getResourceCreateOperations) {
    throw new Error("Project resource persistence is required to generate an ontology join table.");
  }
  if (input.access?.actor && input.access.actor !== input.actor) {
    throw new Error("Generated join table project access actor does not match the publication actor.");
  }
  const access: PlatformProjectAccessOptions = {
    ...(input.access?.actorGroups?.length ? { actorGroups: input.access.actorGroups } : {}),
    ...(input.tenant ?? {}),
    ...propagatedProjectAccessElevation(input.access ?? {}),
    actor: input.actor
  };
  const operations: PlatformPersistenceWriteOperation[] = [];
  for (const plan of plans) {
    const existing = await existingResource(projects, plan, access);
    if (existing) {
      assertExistingResourceMatchesPlan(existing, plan);
      continue;
    }
    const created = await projects.getResourceCreateOperations(plan.projectId, {
      resourceId: plan.resourceId,
      name: plan.resourceName,
      kind: "file",
      resourceType: "upload-files",
      icon: "th",
      status: "active",
      section: "files",
      ...access,
      tags: ["ontology", "join-table", "generated"],
      metadata: {
        generatedJoinTable: {
          version: 1,
          linkId: plan.linkId,
          dataSourceId: plan.dataSourceId,
          columns: [plan.fromColumn, plan.toColumn]
        }
      },
    });
    operations.push(...created.operations);
  }
  return operations;
}

async function existingResource(
  projects: NonNullable<PlatformOntologyGeneratedJoinTableContext["projects"]>,
  plan: PlatformOntologyGeneratedJoinTablePlan,
  access: PlatformProjectAccessOptions
): Promise<Record<string, unknown> | null> {
  try {
    const response = await projects.getResource!(plan.projectId, plan.resourceId, access);
    return response.resource as unknown as Record<string, unknown>;
  } catch (error) {
    if (isRecord(error) && error.status === 404) return null;
    throw error;
  }
}

function assertExistingResourceMatchesPlan(
  resource: Record<string, unknown>,
  plan: PlatformOntologyGeneratedJoinTablePlan
): void {
  const metadata = isRecord(resource.metadata) ? resource.metadata : {};
  const generated = isRecord(metadata.generatedJoinTable) ? metadata.generatedJoinTable : {};
  const columns = Array.isArray(generated.columns)
    ? generated.columns.map((column) => stringValue(column)).filter(Boolean)
    : [];
  if (
    stringValue(resource.resourceType) !== "upload-files"
    || stringValue(generated.linkId) !== plan.linkId
    || stringValue(generated.dataSourceId) !== plan.dataSourceId
    || columns.length !== 2
    || columns[0] !== plan.fromColumn
    || columns[1] !== plan.toColumn
  ) {
    throw new Error(
      `Generated join table resource ${plan.projectId}/${plan.resourceId} already exists with a different contract.`
    );
  }
}
