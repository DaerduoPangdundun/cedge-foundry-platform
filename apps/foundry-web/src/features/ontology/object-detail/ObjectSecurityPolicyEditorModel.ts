import type {
  OntologyObjectSecurityMetadata,
  OntologyObjectSecurityPolicySummary,
  OntologySecurityConditionExpression
} from "#shared/ontology";

export type ObjectSecurityPolicyKind = "object" | "property";

export interface ObjectSecurityPolicyDraft {
  policy: Omit<OntologyObjectSecurityPolicySummary, "condition">;
  conditionText: string;
}

export interface ObjectSecurityEditorDraft {
  inheritance: OntologyObjectSecurityMetadata["inheritance"];
  objectPolicies: ObjectSecurityPolicyDraft[];
  propertyPolicies: ObjectSecurityPolicyDraft[];
}

export function createObjectSecurityEditorDraft(
  security: OntologyObjectSecurityMetadata | undefined
): ObjectSecurityEditorDraft {
  return {
    inheritance: security?.inheritance ?? "datasource",
    objectPolicies: (security?.objectPolicies ?? []).map(policyDraft),
    propertyPolicies: (security?.propertyPolicies ?? []).map(policyDraft)
  };
}

export function createObjectSecurityPolicyDraft(
  kind: ObjectSecurityPolicyKind,
  existingCount: number
): ObjectSecurityPolicyDraft {
  const id = `${kind === "object" ? "object-policy" : "property-policy"}-${existingCount + 1}`;
  return {
    policy: {
      id,
      label: id,
      status: "ready",
      ...(kind === "property" ? { propertyIds: [] } : {})
    },
    conditionText: ""
  };
}

export function securityIdList(value: string): string[] {
  return [...new Set(value.split(/[\n,]/).map((item) => item.trim()).filter(Boolean))];
}

export function updateSecurityPolicyLabel(
  value: OntologyObjectSecurityPolicySummary["label"],
  locale: string,
  next: string
): OntologyObjectSecurityPolicySummary["label"] {
  if (typeof value === "string") return next;
  const translations = { ...(value.translations ?? {}) };
  if (Object.prototype.hasOwnProperty.call(translations, locale)) {
    translations[locale] = next;
    return { ...value, translations };
  }
  const language = locale.split("-")[0];
  const languageKey = Object.keys(translations).find((key) => key.split("-")[0] === language);
  if (languageKey) {
    translations[languageKey] = next;
    return { ...value, translations };
  }
  return { ...value, default: next };
}

export function buildObjectSecurityMetadata(
  draft: ObjectSecurityEditorDraft,
  primaryKey?: string
): { metadata?: OntologyObjectSecurityMetadata; error?: string } {
  const allPolicies = [...draft.objectPolicies, ...draft.propertyPolicies];
  const ids = new Set<string>();
  for (const entry of allPolicies) {
    const id = entry.policy.id.trim();
    if (!id) return { error: "Every security policy requires an ID." };
    if (ids.has(id)) return { error: `Security policy ID ${id} is duplicated.` };
    ids.add(id);
    if (!localizedLabelPresent(entry.policy.label)) {
      return { error: `Security policy ${id} requires a label.` };
    }
  }
  if (draft.inheritance === "override"
    && !draft.objectPolicies.some((entry) => entry.policy.status === "ready")) {
    return { error: "Object-policy mode requires at least one ready object policy." };
  }
  if (draft.inheritance !== "override"
    && draft.propertyPolicies.some((entry) => entry.policy.status === "ready")) {
    return { error: "Ready property policies require object-policy mode." };
  }
  for (const entry of draft.propertyPolicies.filter((item) => item.policy.status === "ready")) {
    if (!entry.policy.propertyIds?.length) {
      return { error: `Property policy ${entry.policy.id} requires at least one property.` };
    }
    if (primaryKey && entry.policy.propertyIds.includes(primaryKey)) {
      return { error: `Primary key ${primaryKey} cannot be protected by a property policy.` };
    }
  }
  const propertyOwners = new Map<string, string>();
  for (const entry of draft.propertyPolicies.filter((item) => item.policy.status === "ready")) {
    for (const propertyId of entry.policy.propertyIds ?? []) {
      const owner = propertyOwners.get(propertyId);
      if (owner) return { error: `Property ${propertyId} belongs to both ${owner} and ${entry.policy.id}.` };
      propertyOwners.set(propertyId, entry.policy.id);
    }
  }

  const objectPolicies = buildPolicies(draft.objectPolicies);
  if (objectPolicies.error) return { error: objectPolicies.error };
  const propertyPolicies = buildPolicies(draft.propertyPolicies);
  if (propertyPolicies.error) return { error: propertyPolicies.error };
  return {
    metadata: {
      inheritance: draft.inheritance,
      objectPolicies: objectPolicies.policies ?? [],
      propertyPolicies: propertyPolicies.policies ?? []
    }
  };
}

function policyDraft(policy: OntologyObjectSecurityPolicySummary): ObjectSecurityPolicyDraft {
  const { condition, ...rest } = cloneJson(policy);
  return {
    policy: rest,
    conditionText: condition ? JSON.stringify(condition, null, 2) : ""
  };
}

function buildPolicies(entries: ObjectSecurityPolicyDraft[]): {
  policies?: OntologyObjectSecurityPolicySummary[];
  error?: string;
} {
  const policies: OntologyObjectSecurityPolicySummary[] = [];
  for (const entry of entries) {
    const condition = parseCondition(entry.conditionText, entry.policy.id);
    if (condition.error) return { error: condition.error };
    policies.push({
      ...cloneJson(entry.policy),
      id: entry.policy.id.trim(),
      ...(condition.value ? { condition: condition.value } : {})
    });
  }
  return { policies };
}

function parseCondition(
  text: string,
  policyId: string
): { value?: OntologySecurityConditionExpression; error?: string } {
  if (!text.trim()) return {};
  try {
    const value = JSON.parse(text) as unknown;
    if (!value || typeof value !== "object" || Array.isArray(value)
      || !("kind" in value) || !["comparison", "group", "not"].includes(String(value.kind))) {
      return { error: `Security policy ${policyId} has an invalid condition expression.` };
    }
    return { value: value as OntologySecurityConditionExpression };
  } catch {
    return { error: `Security policy ${policyId} condition is not valid JSON.` };
  }
}

function localizedLabelPresent(value: unknown): boolean {
  if (typeof value === "string") return Boolean(value.trim());
  return Boolean(value && typeof value === "object"
    && Object.values(value as Record<string, unknown>).some((item) => typeof item === "string" && item.trim()));
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
