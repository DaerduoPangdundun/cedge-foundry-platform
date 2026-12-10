import { MCP_LOGIC_PUBLICATION_SURFACE } from "../../../shared/types";
import type {
  ActionType,
  LogicDraftRecord,
  LogicFunctionDefinition,
  LogicPublicationSurface,
  OntologyRegistryResponse
} from "../../../shared/types";
import {
  defaultApiNameFromTitle,
  isLowerCamelCase,
  type LogicPublishConfiguration
} from "./publish/PublishConfigurationPanel";
import type { LogicUsagePublication } from "./usage/LogicUsagePanel";

export type PublishSuccessState = LogicUsagePublication & {
  draftId: string;
};

export function publishConfigurationFromDefinition(
  definition: LogicFunctionDefinition,
  title: string,
  documentation: string,
  defaultOntologySpaceId: string,
  actionTypes: readonly ActionType[] = []
): LogicPublishConfiguration {
  const candidateApiName = definition.apiName ?? definition.id;
  const fallbackApiName = isLowerCamelCase(candidateApiName)
    ? candidateApiName
    : defaultApiNameFromTitle(title, definition.id);
  const objectTypeIds = inferredPublicationObjectTypeIds(definition, actionTypes);
  const savedSurfaces = definition.publication?.surfaces?.length
    ? definition.publication.surfaces
    : defaultPublicationSurfaces(objectTypeIds);
  return {
    ontologySpaceId: definition.publication?.ontologySpaceId ?? ontologySpaceIdFromTags(definition.tags) ?? defaultOntologySpaceId,
    objectTypeIds,
    surfaces: normalizePublicationSurfaces(savedSurfaces, objectTypeIds),
    name: title,
    apiName: fallbackApiName,
    documentation,
    securityScope: definition.execution.scope === "project_scoped" ? "project" : "user"
  };
}

export function usagePublicationFromDraft(draft: LogicDraftRecord | null): LogicUsagePublication | null {
  if (!draft || draft.status !== "publish_ready" || !draft.publishedFunctionId) return null;
  return {
    functionId: draft.publishedFunctionId,
    publishedAt: draft.publishedAt ?? draft.updatedAt,
    title: plainLogicText(draft.definition.title) || plainLogicText(draft.title) || draft.publishedFunctionId,
    version: draft.definition.version || "1.0.0"
  };
}

export function usagePublicationFromDefinition(
  definition: LogicFunctionDefinition,
  title: string
): LogicUsagePublication | null {
  const published = definition.status !== "draft" ||
    Boolean(definition.publication) ||
    definition.tags.some((tag) => tag === "published-draft" || tag.startsWith("publish-surface:"));
  if (!published) return null;
  return {
    functionId: definition.id,
    publishedAt: definition.updatedAt,
    title,
    version: definition.version || "1.0.0"
  };
}

export function publishSuccessStateFromDraft(
  draft: LogicDraftRecord,
  fallbackDefinition: LogicFunctionDefinition
): PublishSuccessState {
  return {
    draftId: draft.draftId,
    functionId: draft.publishedFunctionId ?? draft.definition.id ?? fallbackDefinition.id,
    publishedAt: draft.publishedAt ?? draft.updatedAt,
    title: plainLogicText(draft.definition.title) || plainLogicText(fallbackDefinition.title) || draft.publishedFunctionId || draft.draftId,
    version: draft.definition.version || fallbackDefinition.version || "1.0.0"
  };
}

export function plainLogicText(value: LogicFunctionDefinition["title"] | LogicDraftRecord["title"] | undefined): string {
  if (!value) return "";
  return typeof value === "string" ? value : value.default;
}

export function definitionWithPublishConfiguration(
  definition: LogicFunctionDefinition,
  config: LogicPublishConfiguration,
  actionTypes: readonly ActionType[] = []
): LogicFunctionDefinition {
  const objectTypeIds = inferredPublicationObjectTypeIds(definition, actionTypes);
  const surfaces = normalizePublicationSurfaces(config.surfaces, objectTypeIds);
  const normalizedConfig = { ...config, objectTypeIds, surfaces };
  return {
    ...definition,
    id: config.apiName.trim(),
    apiName: config.apiName.trim(),
    title: config.name.trim(),
    description: config.documentation.trim(),
    ...(definition.source?.kind === "code_repository" ? {
      source: {
        ...definition.source,
        ontologyImports: Array.from(new Set([
          ...(definition.source.ontologyImports ?? []),
          config.ontologySpaceId
        ].filter(Boolean)))
      }
    } : {}),
    ontologyBinding: {
      ...definition.ontologyBinding,
      objectTypeIds,
      linkTypeIds: Array.from(new Set([
        ...(definition.ontologyBinding.linkTypeIds ?? []),
        ...definition.blocks.map((block) => block.objectQuery?.searchAround?.linkTypeId).filter((value): value is string => Boolean(value))
      ]))
    },
    publication: {
      ontologySpaceId: config.ontologySpaceId,
      objectTypeIds,
      surfaces
    },
    execution: {
      ...definition.execution,
      scope: config.securityScope === "project" ? "project_scoped" : "user_scoped"
    },
    tags: tagsWithPublication(withoutLegacySecurityTags(definition.tags), normalizedConfig),
    updatedAt: new Date().toISOString()
  };
}

export function inferredPublicationObjectTypeIds(
  definition: LogicFunctionDefinition,
  actionTypes: readonly ActionType[] = []
): string[] {
  const actionTypesById = new Map(actionTypes.map((action) => [action.id, action]));
  const actionObjectTypeIds = new Set<string>();
  for (const block of definition.blocks) {
    if (block.kind !== "apply_action" || !block.actionTypeId) continue;
    const action = actionTypesById.get(block.actionTypeId);
    for (const objectTypeId of objectTypeIdsFromAction(action)) actionObjectTypeIds.add(objectTypeId);
  }
  const objectTypeIds = [
    ...actionObjectTypeIds,
    ...(definition.publication?.objectTypeIds ?? []),
    ...definition.ontologyBinding.objectTypeIds,
    ...definition.inputs.map((input) => input.objectTypeId),
    ...definition.outputs.map((output) => output.objectTypeId),
    ...definition.blocks.map((block) => block.objectQuery?.objectTypeId)
  ].filter((value): value is string => Boolean(value));
  return Array.from(new Set(objectTypeIds));
}

function objectTypeIdsFromAction(action: ActionType | undefined): string[] {
  if (!action) return [];
  return [
    ...(action.objectTypes ?? []),
    action.ontology?.primaryObjectType,
    ...(action.ontology?.affectedObjectTypes ?? []),
    ...(action.ontology?.effectObjectTypes ?? [])
  ].filter((value): value is string => Boolean(value));
}

export function ontologySpaceIdFromRegistry(ontology: OntologyRegistryResponse | null): string {
  return ontology?.version || "";
}

function ontologySpaceIdFromTags(tags: readonly string[]): string | null {
  const tag = tags.find((item) => item.startsWith("ontology:"));
  return tag ? tag.slice("ontology:".length).trim() || null : null;
}

function defaultPublicationSurfaces(objectTypeIds: readonly string[]): LogicPublicationSurface[] {
  return objectTypeIds.length
    ? ["object_action", "automate", "workshop", "api", "agent_tool", MCP_LOGIC_PUBLICATION_SURFACE]
    : ["automate", "workshop", "api", "agent_tool", MCP_LOGIC_PUBLICATION_SURFACE];
}

function normalizePublicationSurfaces(
  surfaces: readonly LogicPublicationSurface[],
  objectTypeIds: readonly string[]
): LogicPublicationSurface[] {
  const normalized = Array.from(new Set(surfaces))
    .filter((surface) => surface !== "object_action" || objectTypeIds.length);
  return normalized;
}

function withoutLegacySecurityTags(tags: readonly string[]): string[] {
  return tags.filter((tag) => !tag.startsWith("security:"));
}

function tagsWithPublication(
  tags: readonly string[],
  config: LogicPublishConfiguration
): string[] {
  const next = tags.filter((tag) =>
    !tag.startsWith("ontology:") &&
    !tag.startsWith("publish-surface:")
  );
  if (config.ontologySpaceId) next.push(`ontology:${config.ontologySpaceId}`);
  for (const surface of config.surfaces) next.push(`publish-surface:${surface}`);
  return Array.from(new Set(next));
}
