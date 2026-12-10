import { ontologyLinkTypeCandidates, ontologyResourceBinding, type OntologyRegistryResponse, type OntologyResourceBinding } from "#shared/ontology";
import type {
  PlatformOntologyPromotionDraft,
  PlatformOntologyPromotionValidationIssue
} from "../promotion/platform_ontology_promotion_validation.js";
import type { OntologyProjectScopeFields } from "../promotion/platform_ontology_promotion_contract.js";
import { isOntologyDefinitionDeletionPayload } from "../promotion/platform_ontology_promotion_apply.js";
import { projectScopeFields } from "../promotion/platform_ontology_promotion_validation_payload.js";
import { analyzeOntologyLinkChange, type OntologyLinkChangeImpactResponse } from "./platform_ontology_link_change_impact.js";

type LinkResource = OntologyProjectScopeFields & { id: string };
type PublishedLinkChange = { impact: OntologyLinkChangeImpactResponse } | { issue: PlatformOntologyPromotionValidationIssue };

export function validateOntologyLinkChangeImpactSnapshots(
  draft: PlatformOntologyPromotionDraft,
  activeOntology: OntologyRegistryResponse
): PlatformOntologyPromotionValidationIssue[] {
  if (draft.kind !== "ontology") return [];
  const candidateLinks = recordArray(draft.payload.links)
    .filter((candidate) => !isOntologyDefinitionDeletionPayload(candidate));
  if (!candidateLinks.length) return [];
  const issues: PlatformOntologyPromotionValidationIssue[] = [];
  const payloadScope = projectScopeFields(draft.payload);

  for (const candidate of candidateLinks) {
    const linkTypeId = text(candidate.id);
    if (!linkTypeId) continue;
    const candidateScope = projectScopeFields(candidate, payloadScope);
    const assessment = assessPublishedLinkChange({ id: linkTypeId, ...candidateScope }, candidate, activeOntology);
    if (!assessment) continue;
    if ("issue" in assessment) {
      issues.push(assessment.issue);
      continue;
    }
    const current = assessment.impact;
    // Re-deploying an identical, declarative Link Type is idempotent. Requiring
    // a snapshot here would turn every full Pipeline deployment into a fake
    // governed update even though the active contract has not changed.
    if (current.status === "no_change") continue;

    const snapshot = impactSnapshotForLink(draft.payload, {
      id: linkTypeId, projectId: current.projectId, ...ontologyResourceBinding(current)
    });
    if (!snapshot) {
      issues.push(governanceIssue(
        linkTypeId,
        `Link Type ${linkTypeId} update requires a server-authoritative change-impact snapshot.`
      ));
      continue;
    }
    if (text(snapshot.baselineDigest) !== current.baselineDigest) {
      issues.push(governanceIssue(
        linkTypeId,
        `Link Type ${linkTypeId} active baseline changed after the impact snapshot was created.`
      ));
    }
    if (text(snapshot.candidateDigest) !== current.candidateDigest) {
      issues.push(governanceIssue(
        linkTypeId,
        `Link Type ${linkTypeId} candidate changed after the impact snapshot was created.`
      ));
    }
  }
  return issues;
}

function assessPublishedLinkChange(
  resource: LinkResource,
  candidate: Record<string, unknown>,
  registry: OntologyRegistryResponse,
  generatedAt?: string
): PublishedLinkChange | undefined {
  const { id: linkTypeId } = resource;
  const binding = ontologyResourceBinding(resource);
  const activeCandidates = ontologyLinkTypeCandidates(registry.links, linkTypeId, resource)
    .filter(link => bindingMatches(link, binding));
  if (!activeCandidates.length) return undefined;
  if (activeCandidates.length !== 1) {
    return { issue: governanceIssue(linkTypeId, `Link Type ${linkTypeId} resolves multiple active baselines; publication is blocked.`) };
  }
  const activeLink = activeCandidates[0]!;
  if (activeLink.developmentStatus === "active") {
    const changedApiNames = activeLinkApiNameChanges(activeLink, candidate);
    if (changedApiNames.length) {
      return { issue: governanceIssue(linkTypeId, `Active Link Type ${linkTypeId} API names are immutable: ${changedApiNames.join(", ")}.`) };
    }
  }
  const projectId = resource.projectId || projectScopeFields({ ...activeLink }).projectId;
  if (!projectId) {
    return { issue: governanceIssue(linkTypeId, `Link Type ${linkTypeId} change-impact validation requires an explicit project scope.`) };
  }
  const impact = analyzeOntologyLinkChange({ projectId, ...binding, linkTypeId, registry, candidate, generatedAt });
  return impact.ok ? { impact } : {
    issue: governanceIssue(linkTypeId, `Link Type ${linkTypeId} change-impact validation is blocked: ${impact.summary.blockers.join(" ")}`)
  };
}

/** Refresh evidence only for a Link Type whose conflict was explicitly resolved. */
export function refreshResolvedOntologyLinkChangeImpact(
  payload: Record<string, unknown>,
  resource: LinkResource,
  candidate: Record<string, unknown> | undefined,
  registry: OntologyRegistryResponse,
  resolvedAt: string
): Record<string, unknown> {
  const assessment = candidate && !isOntologyDefinitionDeletionPayload(candidate)
    ? assessPublishedLinkChange(resource, candidate, registry, resolvedAt)
    : undefined;
  const impact = assessment && "impact" in assessment && assessment.impact.status === "ready" ? assessment.impact : undefined;
  const target = { ...resource, projectId: resource.projectId ?? impact?.projectId };
  const previous = impact && impactSnapshotForLink(payload, target);
  if (impact && previous?.baselineDigest === impact.baselineDigest && previous.candidateDigest === impact.candidateDigest) return payload;
  const allowsLegacyBinding = recordArray(payload.links).filter(link => text(link.id) === resource.id).length === 1;
  const replaces = (snapshot: Record<string, unknown>) => snapshotTargetsLink(snapshot, target, allowsLegacyBinding);
  const replaceSingle = isRecord(payload.linkChangeImpact) && replaces(payload.linkChangeImpact);
  const replaceBranch = isRecord(payload.branchLinkChangeImpact) && replaces(payload.branchLinkChangeImpact);
  const snapshots = recordArray(payload.linkChangeImpacts);
  const retained: unknown[] = snapshots.filter(snapshot => !replaces(snapshot));
  if (!impact && !replaceSingle && !replaceBranch && retained.length === snapshots.length) return payload;

  const next = { ...payload };
  if (replaceSingle) {
    if (impact) next.linkChangeImpact = impact;
    else delete next.linkChangeImpact;
  } else if (impact) {
    retained.push(impact);
  }
  if (Array.isArray(payload.linkChangeImpacts) || retained.length) next.linkChangeImpacts = retained;
  if (replaceBranch) delete next.branchLinkChangeImpact;
  return next;
}

function activeLinkApiNameChanges(
  active: OntologyRegistryResponse["links"][number],
  candidate: Record<string, unknown>
): string[] {
  const changes: string[] = [];
  const candidateApiName = text(candidate.apiName);
  if (candidateApiName && active.apiName && candidateApiName !== active.apiName) changes.push("link apiName");
  const candidateFromSide = isRecord(candidate.fromSide) ? candidate.fromSide : null;
  const candidateToSide = isRecord(candidate.toSide) ? candidate.toSide : null;
  const candidateFromApiName = text(candidateFromSide?.apiName);
  const candidateToApiName = text(candidateToSide?.apiName);
  if (candidateFromApiName && active.fromSide?.apiName && candidateFromApiName !== active.fromSide.apiName) {
    changes.push("from-side apiName");
  }
  if (candidateToApiName && active.toSide?.apiName && candidateToApiName !== active.toSide.apiName) {
    changes.push("to-side apiName");
  }
  return changes;
}

function impactSnapshotForLink(
  payload: Record<string, unknown>,
  resource: LinkResource
): Record<string, unknown> | null {
  const single = isRecord(payload.linkChangeImpact) ? payload.linkChangeImpact : undefined;
  if (single && snapshotTargetsLink(single, resource)) return single;
  const snapshots = recordArray(payload.linkChangeImpacts);
  const exact = snapshots.filter(snapshot => snapshotTargetsLink(snapshot, resource));
  if (exact.length) return exact.length === 1 ? exact[0]! : null;
  // Older snapshots omitted the binding. Their digests still have to match the scoped baseline.
  if (single && snapshotTargetsLink(single, resource, true)) return single;
  const sameId = snapshots.filter(snapshot => text(snapshot.linkTypeId) === resource.id);
  const legacy = sameId.length === 1 ? sameId[0] : undefined;
  return legacy && snapshotTargetsLink(legacy, resource, true) ? legacy : null;
}

function snapshotTargetsLink(snapshot: Record<string, unknown>, resource: LinkResource, allowUnbound = false): boolean {
  if (text(snapshot.linkTypeId) !== resource.id) return false;
  const scope = projectScopeFields(snapshot, { projectId: resource.projectId });
  return scope.projectId === resource.projectId && (bindingMatches(scope, resource)
    || (allowUnbound && !scope.resourceId && !scope.resourceType));
}

function bindingMatches(value: Parameters<typeof ontologyResourceBinding>[0], binding: OntologyResourceBinding): boolean {
  const actual = ontologyResourceBinding(value);
  return actual.resourceId === binding.resourceId && actual.resourceType === binding.resourceType;
}

function governanceIssue(
  value: string,
  message: string
): PlatformOntologyPromotionValidationIssue {
  return { severity: "error", field: "governance", value, message };
}

function recordArray(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
