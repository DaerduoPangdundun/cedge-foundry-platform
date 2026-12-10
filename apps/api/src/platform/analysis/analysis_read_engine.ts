import type {PlatformAnalysisServiceDependencies} from "./platform_analysis.js";
import type {AnalysisReadRequest, AnalysisReadResponse, AnalysisReadScope, AnalysisReadEvidence} from "./analysis_read_contract.js";
import {analysisReadSource, analysisReadDenied, refreshAnalysisReadScope} from "./analysis_read_source.js";
import {ontologyPublicType, ontologyPublicLink, ontologyPublicRecord, requireOntologyType} from "../../ontology/sources/ontology_read_metadata.js";
import {withOntologyObjectSourceAuthority} from "../../ontology/sources/ontology_object_source_authority.js";

/** Native analytics over authorized, current Object Index rows; no session, sample or ObjectSet writes. */
export function createAnalysisReadEngine(deps: PlatformAnalysisServiceDependencies) {
  return async (request: AnalysisReadRequest, inputScope: AnalysisReadScope): Promise<AnalysisReadResponse> => {
    if (!deps.projects || !deps.objects) return analysisReadDenied("Native Analysis read dependencies are unavailable.", 503);
    const selected = request.action === "catalog" ? undefined : {objectTypeId: request.objectTypeId,
      ...("savedObjectSetId" in request && request.savedObjectSetId ? {savedObjectSetId: request.savedObjectSetId} : {})};
    const source = await analysisReadSource(deps, inputScope, selected), {metadata, membership} = source;
    const objects = deps.objects, access = source.scope.access;
    const nativeScope = {projectId: access.projectId!, ...(access.resourceId ? {resourceId: access.resourceId, resourceType: access.resourceType} : {}), scope: "project" as const};
    const limit = "limit" in request ? request.limit ?? 25 : 25;
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) return analysisReadDenied("Analysis selection limit must be between 1 and 100.", 400);
    const execute = async (): Promise<AnalysisReadResponse["value"]> => {
      const fresh = await refreshAnalysisReadScope(deps, source.scope), currentAccess = fresh.access;
      if (request.action === "catalog") return {objects: [...metadata.types.values()].map(type => ({...ontologyPublicType(type, currentAccess), sourceCount: new Set(type.dataSources).size})),
        relationships: metadata.links.map(ontologyPublicLink), sourceCount: new Set([...metadata.types.values()].flatMap(type => type.dataSources)).size};
      const type = requireOntologyType(metadata, request.objectTypeId), publicType = ontologyPublicType(type, currentAccess);
      if (request.action === "inspect") return {object: {...publicType, sourceCount: new Set(type.dataSources).size}, ...(membership ? {membership} : {})};
      const memberSelection = membership ? {kind: "scope" as const, scope: {sourceObjectSetId: membership.objectSetId, sourceObjectTypeId: request.objectTypeId, traversal: []}} : undefined;
      if (request.action === "objectAggregate") {
        const aggregation = {...nativeScope, objectTypeId: request.objectTypeId, metric: request.metric, limit,
          ...(request.groupBy ? {groupBy: request.groupBy} : {}), ...(request.segmentBy ? {segmentBy: request.segmentBy} : {}), ...(request.filterExpression ? {filterExpression: request.filterExpression} : {})};
        const result = memberSelection ? await (objects.aggregateBySavedObjectSetMembership ?? (() => analysisReadDenied("Native membership aggregation is unavailable.", 503)))({
          membership: memberSelection, targetIdentity: {kind: "object_id"}, aggregation}, currentAccess)
          : await (objects.aggregate ?? (() => analysisReadDenied("Native aggregation is unavailable.", 503)))(aggregation, currentAccess);
        if (result.objectTypeId !== request.objectTypeId) return analysisReadDenied("Analysis aggregate returned a different Object type.", 502);
        return {objectTypeId: result.objectTypeId, metric: result.metric, totalObjects: result.totalObjects, buckets: result.buckets,
          ...(result.value !== undefined ? {value: result.value} : {}), ...(membership ? {membership} : {})};
      }
      if (request.action === "relationshipAggregate") {
        if (!Array.isArray(request.objectIds) || request.objectIds.length > 100 || new Set(request.objectIds).size !== request.objectIds.length)
          return analysisReadDenied("Relationship analysis requires at most 100 distinct source Object IDs.", 400);
        const direction = request.direction ?? "outgoing", link = metadata.links.find(link => link.id === request.linkTypeId
          && (direction === "outgoing" ? link.from : link.to) === request.objectTypeId);
        if (!link || !objects.aggregateLinks) return analysisReadDenied("Native relationship aggregation is unavailable for this typed source.", 404);
        const target = direction === "outgoing" ? link.to : link.from;
        requireOntologyType(metadata, target);
        const result = await objects.aggregateLinks({...nativeScope, objectTypeId: request.objectTypeId, objectIds: request.objectIds,
          linkTypeId: link.id, linkedObjectTypeId: target, direction}, currentAccess);
        if (result.objectTypeId !== request.objectTypeId || result.linkTypeId !== link.id || result.linkedObjectTypeId !== target
          || result.groups.some(group => !request.objectIds.includes(group.sourceObjectId))) return analysisReadDenied("Relationship results exceeded their typed selection.", 502);
        return {objectTypeId: result.objectTypeId, linkedObjectTypeId: result.linkedObjectTypeId, linkTypeId: result.linkTypeId, direction: result.direction, groups: result.groups};
      }
      const query = {...nativeScope, objectTypeId: request.objectTypeId, limit,
        ...(request.filterExpression ? {filterExpression: request.filterExpression} : {})};
      const result = memberSelection ? await (objects.queryBySavedObjectSetMembership ?? (() => analysisReadDenied("Native membership queries are unavailable.", 503)))({
        membership: memberSelection, targetIdentity: {kind: "object_id"}, query}, currentAccess, {maximumResponseRecords: 100})
        : await objects.query(query, currentAccess, {maximumResponseRecords: 100});
      if (result.items.length > limit || result.items.some(record => record.objectTypeId !== request.objectTypeId)) return analysisReadDenied("Evidence exceeded its typed bounded selection.", 502);
      const value: AnalysisReadEvidence = {objectTypeId: request.objectTypeId, records: result.items.map(ontologyPublicRecord), total: result.total,
        ...(result.totalMode ? {totalMode: result.totalMode} : {}),
        selection: {limit, returned: result.items.length, truncated: result.totalMode === "lower_bound" || Boolean(result.page.nextCursor) || result.total > result.items.length}, ...(membership ? {membership} : {})};
      return value;
    };
    const selectedTypes = request.action === "catalog" ? [...metadata.types.values()] : request.action === "relationshipAggregate" ? [...metadata.types.values()] : [requireOntologyType(metadata, request.objectTypeId)];
    const value = ["catalog", "inspect"].includes(request.action) ? await execute() : await withOntologyObjectSourceAuthority({objects, projects: deps.projects},
      {registry: {...metadata.registry, links: metadata.links}, types: selectedTypes, access, projectAccess: source.scope.projectAccess}, execute);
    const fresh = await analysisReadSource(deps, source.scope, selected);
    if (fresh.revision !== source.revision || fresh.authorityRevision !== source.authorityRevision) return analysisReadDenied("Analysis source or saved membership changed during the read.", 409);
    return {kind: "analysis_read", action: request.action, sourceRevision: source.revision, value};
  };
}
