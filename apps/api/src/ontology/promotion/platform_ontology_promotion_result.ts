import type {
  PlatformOntologyDefinitions,
  PlatformOntologyPromotionDraft,
  PlatformOntologyPromotionPromoted,
  PlatformOntologyPromotionValidationIssue,
  PlatformOntologyPromotionValidationResult,
} from "./platform_ontology_promotion_contract.js";
import { uniqueStrings } from "./platform_ontology_payload_primitives.js";

export function createPlatformOntologyPromotionPromoted(): PlatformOntologyPromotionPromoted {
  return {
    objectTypeIds: [],
    linkIds: [],
    dataSourceIds: [],
    sourceMappingIds: [],
    queryPatternIds: [],
    sharedPropertyIds: [],
    groupIds: [],
    interfaceIds: [],
    valueTypeIds: [],
    ontologyCodeRepositoryIds: []
  };
}

export function validationResult(
  draft: PlatformOntologyPromotionDraft,
  candidate: PlatformOntologyDefinitions,
  promoted: PlatformOntologyPromotionPromoted,
  issues: PlatformOntologyPromotionValidationIssue[]
): PlatformOntologyPromotionValidationResult {
  const errors = issues.filter((item) => item.severity === "error").length;
  const warnings = issues.filter((item) => item.severity === "warning").length;
  return {
    ok: errors === 0,
    generatedAt: new Date().toISOString(),
    ...(draft.draftId ? { draftId: draft.draftId } : {}),
    draftKind: String(draft.kind),
    summary: {
      objectTypes: candidate.objectTypes.length,
      links: candidate.links.length,
      dataSources: candidate.dataSources.length,
      sourceMappings: candidate.sourceMappings?.length ?? 0,
      queryPatterns: candidate.queryPatterns.length,
      sharedProperties: candidate.sharedProperties.length,
      groups: candidate.groups.length,
      interfaces: candidate.interfaces.length,
      valueTypes: candidate.valueTypes.length,
      ontologyCodeRepositories: candidate.ontologyCodeRepositories.length,
      errors,
      warnings
    },
    promoted: dedupedPromotedIds(promoted),
    issues
  };
}

function dedupedPromotedIds(promoted: PlatformOntologyPromotionPromoted): PlatformOntologyPromotionPromoted {
  return {
    objectTypeIds: uniqueStrings(promoted.objectTypeIds),
    linkIds: uniqueStrings(promoted.linkIds),
    dataSourceIds: uniqueStrings(promoted.dataSourceIds),
    sourceMappingIds: uniqueStrings(promoted.sourceMappingIds),
    queryPatternIds: uniqueStrings(promoted.queryPatternIds),
    sharedPropertyIds: uniqueStrings(promoted.sharedPropertyIds),
    groupIds: uniqueStrings(promoted.groupIds),
    interfaceIds: uniqueStrings(promoted.interfaceIds),
    valueTypeIds: uniqueStrings(promoted.valueTypeIds),
    ontologyCodeRepositoryIds: uniqueStrings(promoted.ontologyCodeRepositoryIds)
  };
}

export function dedupePromotedIds(promoted: PlatformOntologyPromotionPromoted): void {
  Object.assign(promoted, dedupedPromotedIds(promoted));
}
