import { createHash } from "node:crypto";
import {
  ontologyLinkTypeCandidates,
  ontologyResourceBinding,
  type OntologyLinkDefinition,
  type OntologyRegistryResponse,
  type OntologyResourceBinding
} from "#shared/ontology";
import { isRecord, stringValue } from "../promotion/platform_ontology_payload_primitives.js";

export type OntologyLinkChangeSeverity = "none" | "low" | "medium" | "high" | "critical";
export type OntologyLinkChangeCategory =
  | "metadata"
  | "application_contract"
  | "runtime_contract"
  | "data_contract";

export interface OntologyLinkFieldChange {
  path: string;
  category: OntologyLinkChangeCategory;
  severity: Exclude<OntologyLinkChangeSeverity, "none">;
  before?: unknown;
  after?: unknown;
  breaking: boolean;
  requiresObjectIndexRematerialization: boolean;
}

export interface OntologyLinkChangeImpactResponse extends OntologyResourceBinding {
  ok: boolean;
  kind: "ontology_link_change_impact";
  generatedAt: string;
  projectId: string;
  linkTypeId: string;
  baselineDigest: string;
  candidateDigest: string;
  status: "no_change" | "ready" | "blocked";
  changes: OntologyLinkFieldChange[];
  summary: {
    changeCount: number;
    highestSeverity: OntologyLinkChangeSeverity;
    breaking: boolean;
    requiresObjectIndexRematerialization: boolean;
    requiresRuntimeRelationshipRebuild: boolean;
    publishable: boolean;
    blockers: string[];
    warnings: string[];
  };
}

type FieldPolicy = Omit<OntologyLinkFieldChange, "path" | "before" | "after"> & {
  path: string;
  setLike?: boolean;
};

const FIELD_POLICIES: FieldPolicy[] = [
  metadata("label"),
  metadata("description"),
  metadata("developmentStatus"),
  application("fromSide.displayName"),
  application("fromSide.pluralDisplayName"),
  application("fromSide.visibility"),
  application("toSide.displayName"),
  application("toSide.pluralDisplayName"),
  application("toSide.visibility"),
  runtime("fromSide.apiName", "high", true),
  runtime("toSide.apiName", "high", true),
  data("from", true),
  data("to", true),
  data("joinMethod", true),
  data("cardinality", true),
  data("sourceProperty", true),
  data("targetProperty", true),
  data("unresolvedTargetPolicy", false),
  data("datasetJoin", true),
  data("backingObject", true),
  runtime("dataSources", "high", true, true),
  runtime("resolverTools", "medium", false, true),
  runtime("typeClasses", "medium", false, true),
  runtime("implemented", "high", true)
];

export function analyzeOntologyLinkChange(input: {
  projectId: string;
  linkTypeId: string;
  registry: OntologyRegistryResponse;
  candidate: unknown;
  generatedAt?: string;
} & OntologyResourceBinding): OntologyLinkChangeImpactResponse {
  const blockers: string[] = [];
  const baselineCandidates = ontologyLinkTypeCandidates(input.registry.links, input.linkTypeId, input);
  if (baselineCandidates.length !== 1) {
    blockers.push(baselineCandidates.length
      ? "The Link Type ID resolves more than one baseline. Select its resource binding."
      : "The requested scope does not contain the Link Type baseline.");
  }
  const baseline = baselineCandidates.length === 1 ? baselineCandidates[0] : undefined;
  const binding = ontologyResourceBinding(baseline ?? input);
  const candidate = linkCandidate(input.candidate);
  if (!candidate) blockers.push("The candidate must contain one Link Type object.");
  if (candidate?.id !== input.linkTypeId) blockers.push("The candidate Link Type id must match the route id.");
  const scopeMatches = scopeMatchesEdit(input.candidate, input.projectId, binding) && scopeMatchesEdit(candidate, input.projectId, binding);
  if (!scopeMatches) {
    blockers.push("The candidate Link Type scope does not match the requested project and resource binding.");
  }
  if (candidate) blockers.push(...candidateContractBlockers(candidate, input.registry));

  const changes = baseline && candidate && scopeMatches
    ? FIELD_POLICIES.flatMap((policy) => fieldChange(policy, baseline, candidate))
    : [];
  const breaking = changes.some((change) => change.breaking);
  const requiresObjectIndexRematerialization = changes.some(
    (change) => change.requiresObjectIndexRematerialization
  );
  const highestSeverity = changes.reduce<OntologyLinkChangeSeverity>(
    (highest, change) => severityRank(change.severity) > severityRank(highest) ? change.severity : highest,
    "none"
  );
  const warnings = [
    ...(breaking ? ["This edit changes a published Link Type contract and requires explicit review."] : []),
    ...(requiresObjectIndexRematerialization
      ? ["Publishing requires rebuilding affected relationship projections in Object Index."]
      : [])
  ];
  return {
    ok: blockers.length === 0,
    kind: "ontology_link_change_impact",
    generatedAt: input.generatedAt ?? new Date().toISOString(),
    projectId: input.projectId,
    linkTypeId: input.linkTypeId,
    ...binding,
    baselineDigest: baseline ? linkContractDigest(baseline) : "",
    candidateDigest: candidate ? linkContractDigest(candidate) : "",
    status: blockers.length ? "blocked" : changes.length ? "ready" : "no_change",
    changes,
    summary: {
      changeCount: changes.length,
      highestSeverity,
      breaking,
      requiresObjectIndexRematerialization,
      requiresRuntimeRelationshipRebuild: changes.some((change) =>
        change.category === "runtime_contract" || change.category === "data_contract"
      ),
      publishable: blockers.length === 0,
      blockers,
      warnings
    }
  };
}

function fieldChange(
  policy: FieldPolicy,
  baseline: OntologyLinkDefinition,
  candidate: OntologyLinkDefinition
): OntologyLinkFieldChange[] {
  const before = canonicalFieldValue(valueAtPath(baseline, policy.path), policy.setLike);
  const after = canonicalFieldValue(valueAtPath(candidate, policy.path), policy.setLike);
  if (stableJson(before) === stableJson(after)) return [];
  return [{
    path: policy.path,
    category: policy.category,
    severity: policy.severity,
    breaking: policy.breaking,
    requiresObjectIndexRematerialization: policy.requiresObjectIndexRematerialization,
    ...(before !== undefined ? { before } : {}),
    ...(after !== undefined ? { after } : {})
  }];
}

function candidateContractBlockers(
  candidate: OntologyLinkDefinition,
  registry: OntologyRegistryResponse
): string[] {
  const blockers: string[] = [];
  if (!candidate.id?.trim()) blockers.push("Link Type id is required.");
  if (!candidate.from?.trim() || !candidate.to?.trim()) blockers.push("Both Link Type endpoints are required.");
  const objectTypeIds = new Set(registry.objectTypes.map((objectType) => objectType.id));
  if (candidate.from && !objectTypeIds.has(candidate.from)) blockers.push("The source Object Type is unavailable.");
  if (candidate.to && !objectTypeIds.has(candidate.to)) blockers.push("The target Object Type is unavailable.");
  if (!candidate.fromSide?.apiName || !candidate.toSide?.apiName) {
    blockers.push("Both Link Type side API names are required.");
  }
  if (candidate.from === candidate.to && candidate.fromSide?.apiName === candidate.toSide?.apiName) {
    blockers.push("A self-referencing Link Type requires distinct side API names.");
  }
  if ((candidate.joinMethod === "foreign_key" || candidate.joinMethod === "property") && (!candidate.sourceProperty || !candidate.targetProperty)) {
    blockers.push(`A ${candidate.joinMethod} Link Type requires source and target properties.`);
  }
  if (candidate.joinMethod === "dataset" && !candidate.datasetJoin) {
    blockers.push("A dataset Link Type requires an explicit dataset join mapping.");
  }
  if (candidate.joinMethod === "object_type" && !candidate.backingObject) {
    blockers.push("An object-type Link Type requires an explicit backing Object Type mapping.");
  }
  return blockers;
}

function linkCandidate(value: unknown): OntologyLinkDefinition | null {
  if (!isRecord(value)) return null;
  if (Array.isArray(value.links) && value.links.length !== 1) return null;
  const candidate = Array.isArray(value.links) ? value.links[0] : value.link ?? value;
  return isRecord(candidate) ? candidate as unknown as OntologyLinkDefinition : null;
}

function scopeMatchesEdit(value: unknown, projectId: string, binding: OntologyResourceBinding): boolean {
  if (!isRecord(value)) return true;
  const expected = { projectId, resourceId: binding.resourceId, resourceType: binding.resourceType };
  return [value, isRecord(value.projectBinding) ? value.projectBinding : {}].every(scope =>
    Object.entries(expected).every(([field, expectedValue]) => {
      const supplied = stringValue(scope[field]);
      return !supplied || supplied === expectedValue;
    })
  );
}

function valueAtPath(value: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((current, segment) =>
    current && typeof current === "object" ? (current as Record<string, unknown>)[segment] : undefined,
  value);
}

function canonicalFieldValue(value: unknown, setLike = false): unknown {
  if (setLike && Array.isArray(value)) {
    return value.map((item) => canonicalFieldValue(item)).sort((left, right) =>
      stableJson(left).localeCompare(stableJson(right))
    );
  }
  if (Array.isArray(value)) return value.map((item) => canonicalFieldValue(item));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => [key, canonicalFieldValue(item)]));
  }
  return value;
}

function linkContractDigest(link: OntologyLinkDefinition): string {
  const contract = {
    id: link.id,
    rid: link.rid,
    projectId: link.projectId,
    projectBinding: link.projectBinding ? {
      projectId: link.projectBinding.projectId,
      resourceId: link.projectBinding.resourceId,
      resourceType: link.projectBinding.resourceType
    } : undefined,
    fields: Object.fromEntries(FIELD_POLICIES.map((policy) => [
      policy.path,
      canonicalFieldValue(valueAtPath(link, policy.path), policy.setLike)
    ]))
  };
  return createHash("sha256").update(stableJson(canonicalFieldValue(contract))).digest("hex");
}

function stableJson(value: unknown): string {
  return JSON.stringify(value) ?? "undefined";
}

function metadata(path: string): FieldPolicy {
  return { path, category: "metadata", severity: "low", breaking: false, requiresObjectIndexRematerialization: false };
}

function application(path: string): FieldPolicy {
  return { path, category: "application_contract", severity: "medium", breaking: false, requiresObjectIndexRematerialization: false };
}

function runtime(
  path: string,
  severity: "medium" | "high",
  breaking: boolean,
  setLike = false
): FieldPolicy {
  return { path, category: "runtime_contract", severity, breaking, setLike, requiresObjectIndexRematerialization: false };
}

function data(path: string, breaking: boolean): FieldPolicy {
  return { path, category: "data_contract", severity: "critical", breaking, requiresObjectIndexRematerialization: true };
}

function severityRank(severity: OntologyLinkChangeSeverity): number {
  return ["none", "low", "medium", "high", "critical"].indexOf(severity);
}
