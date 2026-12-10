import type {
  DataSource,
  LocalizedText,
  ObjectType,
  OntologyCatalogHealthIssue
} from "../../../shared/types";
import type {
  OntologyCleanupAction,
  OntologyCleanupFlagId,
  OntologyCleanupFlagSetting,
  OntologyCleanupPriority,
  OntologyCleanupSettings,
  OntologyCleanupUsage,
  OntologyCleanupCandidate,
  OntologyObjectTypeDefinition
} from "#shared/ontology";
import { ontologyResourceBinding, ontologyScopedResourceKey } from "#shared/ontology";

export type CleanupPriority = OntologyCleanupPriority;
export type CleanupFlagId = OntologyCleanupFlagId;
export type CleanupAction = OntologyCleanupAction;
export type CleanupFlagSetting = OntologyCleanupFlagSetting;
export type CleanupSettings = OntologyCleanupSettings;
export type CleanupObjectType = Omit<ObjectType, "pluralName"> & Pick<OntologyObjectTypeDefinition, "pluralName">;

export type CleanupCandidateFlag = {
  id: CleanupFlagId;
  priority: CleanupPriority;
};

export type CleanupCandidate = {
  objectType: CleanupObjectType;
  flags: CleanupCandidateFlag[];
  priority: CleanupPriority;
  usage?: OntologyCleanupUsage;
  snoozedUntil?: string;
  lastAction?: CleanupAction;
};

export function cleanupQueueCandidates(candidates: OntologyCleanupCandidate[], objectTypes: CleanupObjectType[]): CleanupCandidate[] {
  const byKey = new Map<string, CleanupObjectType>();
  const byId = new Map<string, CleanupObjectType[]>();
  for (const objectType of objectTypes) {
    const key = ontologyScopedResourceKey(objectType);
    if (byKey.has(key)) continue;
    byKey.set(key, objectType);
    const matches = byId.get(objectType.id);
    if (matches) matches.push(objectType);
    else byId.set(objectType.id, [objectType]);
  }
  return candidates.flatMap(candidate => {
    if (candidate.objectTypeReference) {
      const objectType = byKey.get(ontologyScopedResourceKey(candidate.objectTypeReference));
      return objectType ? [{ ...candidate, objectType }] : [];
    }
    const matches = byId.get(candidate.objectTypeId)?.filter(objectType => {
      const { resourceId, resourceType } = ontologyResourceBinding(objectType);
      return !candidate.objectTypeBinding || (resourceId === candidate.objectTypeBinding.resourceId
        && resourceType === candidate.objectTypeBinding.resourceType);
    });
    return matches?.length === 1 ? [{ ...candidate, objectType: matches[0]! }] : [];
  });
}

export function cleanupCandidateKey(candidate: CleanupCandidate): string {
  return ontologyScopedResourceKey(candidate.objectType);
}

export const DEFAULT_CLEANUP_SETTINGS: CleanupSettings = {
  mode: "optimized",
  flags: [
    { id: "unused", enabled: true, priority: "high", days: 30 },
    { id: "past_deprecation", enabled: true, priority: "high" },
    { id: "trashed_datasource", enabled: true, priority: "high" },
    { id: "deindexed", enabled: true, priority: "high" },
    { id: "stale_datasource", enabled: true, priority: "medium", days: 90 },
    { id: "missing_description", enabled: false, priority: "low" },
    { id: "name_regex", enabled: false, priority: "low", pattern: "\\[test|deprecated\\]" }
  ]
};

export type CleanupSettingsValidation = {
  valid: boolean;
  invalidNamePattern: boolean;
  invalidStaleDays: boolean;
};

export function validateCleanupSettings(settings: CleanupSettings): CleanupSettingsValidation {
  const stale = settings.flags.find((flag) => flag.id === "stale_datasource");
  const namePattern = settings.flags.find((flag) => flag.id === "name_regex");
  const invalidStaleDays = settings.mode === "custom"
    && Boolean(stale?.enabled)
    && (
      typeof stale?.days !== "number"
      || !Number.isFinite(stale.days)
      || !Number.isInteger(stale.days)
      || stale.days < 1
      || stale.days > 3_650
    );
  const pattern = namePattern?.pattern?.trim() ?? "";
  const invalidNamePattern = settings.mode === "custom"
    && Boolean(namePattern?.enabled)
    && (!pattern || pattern.length > 200 || !isValidRegex(pattern));
  return {
    valid: !invalidStaleDays && !invalidNamePattern,
    invalidNamePattern,
    invalidStaleDays
  };
}

const PRIORITY_RANK: Record<CleanupPriority, number> = { high: 3, medium: 2, low: 1 };

export function cleanupCandidates(input: {
  objectTypes: ObjectType[];
  dataSources: DataSource[];
  healthIssues: OntologyCatalogHealthIssue[];
  settings: CleanupSettings;
  now?: Date;
}): CleanupCandidate[] {
  const now = input.now ?? new Date();
  const dataSources = new Map(input.dataSources.map((source) => [source.id, source]));
  const healthByResource = new Map<string, OntologyCatalogHealthIssue[]>();
  for (const issue of input.healthIssues) {
    const items = healthByResource.get(issue.resourceId) ?? [];
    items.push(issue);
    healthByResource.set(issue.resourceId, items);
  }
  const enabled = new Map(input.settings.flags.filter((flag) => flag.enabled).map((flag) => [flag.id, flag]));

  return input.objectTypes.flatMap((objectType) => {
    const cleanupMetadata = objectType;
    const flags: CleanupCandidateFlag[] = [];
    const add = (id: CleanupFlagId, matches: boolean) => {
      const setting = enabled.get(id);
      if (setting && matches) flags.push({ id, priority: setting.priority });
    };
    const objectIssues = healthByResource.get(objectType.id) ?? [];
    const linkedSources = (objectType.dataSources ?? []).map((id) => dataSources.get(id)).filter(Boolean) as DataSource[];
    const linkedIssues = (objectType.dataSources ?? []).flatMap((id) => healthByResource.get(id) ?? []);

    add(
      "past_deprecation",
      cleanupMetadata.developmentStatus === "deprecated"
        && Boolean(cleanupMetadata.deprecation?.deadline)
        && Number.isFinite(new Date(cleanupMetadata.deprecation?.deadline ?? "").getTime())
        && new Date(cleanupMetadata.deprecation?.deadline ?? "").getTime() <= now.getTime()
    );
    add(
      "trashed_datasource",
      linkedSources.some((source) =>
        source.status === "blocked"
        && [source.description, ...(source.evidence ?? [])]
          .map((value) => localizedText(value).toLowerCase())
          .some((value) => /\b(trashed|deleted|removed)\b/u.test(value))
      )
    );
    const staleDays = enabled.get("stale_datasource")?.days ?? 90;
    const staleCutoff = now.getTime() - staleDays * 86_400_000;
    add(
      "stale_datasource",
      [...objectIssues, ...linkedIssues].some((issue) => issue.code === "source_stale")
        || linkedSources.some((source) => {
          const observedAt = source.kernel?.activeView?.generatedAt
            ?? source.kernel?.activeView?.transactionCommittedAt;
          return Boolean(observedAt) && new Date(observedAt ?? "").getTime() < staleCutoff;
        })
    );
    add("missing_description", localizedText(objectType.description).length === 0);
    const pattern = enabled.get("name_regex")?.pattern;
    add("name_regex", Boolean(pattern) && safeRegexMatches(pattern ?? "", localizedText(objectType.label) || objectType.name || objectType.id));
    add("deindexed", objectIssues.some((issue) => issue.code === "indexing_failed"));

    if (!flags.length) return [];
    flags.sort((left, right) => PRIORITY_RANK[right.priority] - PRIORITY_RANK[left.priority]);
    return [{
      objectType,
      flags,
      priority: flags[0]?.priority ?? "low"
    }];
  }).sort((left, right) =>
    PRIORITY_RANK[right.priority] - PRIORITY_RANK[left.priority]
    || objectLabel(left.objectType).localeCompare(objectLabel(right.objectType))
  );
}

export function objectLabel(objectType: Pick<ObjectType, "id" | "label" | "name">): string {
  return localizedText(objectType.label) || objectType.name || objectType.id;
}

export function localizedText(value: LocalizedText | undefined): string {
  if (typeof value === "string") return value.trim();
  return value?.default?.trim() ?? "";
}

function safeRegexMatches(pattern: string, value: string): boolean {
  if (!isValidRegex(pattern)) return false;
  return new RegExp(pattern, "iu").test(value);
}

function isValidRegex(pattern: string): boolean {
  try {
    new RegExp(pattern, "iu");
    return true;
  } catch {
    return false;
  }
}
