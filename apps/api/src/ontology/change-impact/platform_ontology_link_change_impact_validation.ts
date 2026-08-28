import type { OntologyRegistryResponse } from "#shared/ontology";
import type {
  PlatformOntologyPromotionDraft,
  PlatformOntologyPromotionValidationIssue
} from "../promotion/platform_ontology_promotion_validation.js";
import { analyzeOntologyLinkChange } from "./platform_ontology_link_change_impact.js";

export function validateOntologyLinkChangeImpactSnapshots(
  draft: PlatformOntologyPromotionDraft,
  activeOntology: OntologyRegistryResponse
): PlatformOntologyPromotionValidationIssue[] {
  if (draft.kind !== "ontology") return [];
  const candidateLinks = recordArray(draft.payload.links)
    .filter((candidate) => !isDeletion(candidate));
  if (!candidateLinks.length) return [];
  const issues: PlatformOntologyPromotionValidationIssue[] = [];
  const payloadProjectId = projectIdFromRecord(draft.payload);

  for (const candidate of candidateLinks) {
    const linkTypeId = text(candidate.id);
    if (!linkTypeId) continue;
    const activeCandidates = activeOntology.links.filter((link) =>
      link.id === linkTypeId
      && (!payloadProjectId || !projectIdFromRecord(link) || projectIdFromRecord(link) === payloadProjectId)
    );
    if (!activeCandidates.length) continue;
    if (activeCandidates.length !== 1) {
      issues.push(governanceIssue(
        linkTypeId,
        `Link Type ${linkTypeId} resolves multiple active baselines; publication is blocked.`
      ));
      continue;
    }
    const activeLink = activeCandidates[0]!;
    if (activeLink.developmentStatus === "active") {
      const changedApiNames = activeLinkApiNameChanges(activeLink, candidate);
      if (changedApiNames.length) {
        issues.push(governanceIssue(
          linkTypeId,
          `Active Link Type ${linkTypeId} API names are immutable: ${changedApiNames.join(", ")}.`
        ));
        continue;
      }
    }

    const snapshot = impactSnapshotForLink(draft.payload, linkTypeId);
    if (!snapshot) {
      issues.push(governanceIssue(
        linkTypeId,
        `Link Type ${linkTypeId} update requires a server-authoritative change-impact snapshot.`
      ));
      continue;
    }
    const projectId = payloadProjectId || projectIdFromRecord(activeCandidates[0]) || "";
    if (!projectId) {
      issues.push(governanceIssue(
        linkTypeId,
        `Link Type ${linkTypeId} change-impact validation requires an explicit project scope.`
      ));
      continue;
    }
    const current = analyzeOntologyLinkChange({
      projectId,
      linkTypeId,
      registry: activeOntology,
      candidate
    });
    if (!current.ok) {
      issues.push(governanceIssue(
        linkTypeId,
        `Link Type ${linkTypeId} change-impact validation is blocked: ${current.summary.blockers.join(" ")}`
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
  linkTypeId: string
): Record<string, unknown> | null {
  if (isRecord(payload.linkChangeImpact) && text(payload.linkChangeImpact.linkTypeId) === linkTypeId) {
    return payload.linkChangeImpact;
  }
  return recordArray(payload.linkChangeImpacts)
    .find((candidate) => text(candidate.linkTypeId) === linkTypeId) ?? null;
}

function governanceIssue(
  value: string,
  message: string
): PlatformOntologyPromotionValidationIssue {
  return { severity: "error", field: "governance", value, message };
}

function projectIdFromRecord(value: unknown): string {
  if (!isRecord(value)) return "";
  if (text(value.projectId)) return text(value.projectId);
  return isRecord(value.projectBinding) ? text(value.projectBinding.projectId) : "";
}

function isDeletion(value: Record<string, unknown>): boolean {
  return value.deleted === true || text(value.operation) === "delete";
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
