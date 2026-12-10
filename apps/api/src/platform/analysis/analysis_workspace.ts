import type {AnalysisObjectMetric, AnalysisRelationshipMetric, AnalysisWorkspaceResponse} from "#shared/analysis";
import type {PlatformAnalysisServiceDependencies} from "./platform_analysis.js";
import type {AnalysisReadAggregation, AnalysisReadEvidence, AnalysisReadRelationships, PlatformAnalysisService, PlatformAnalysisWorkspaceOptions} from "./analysis_read_contract.js";
import {analysisReadDenied, analysisReadSource} from "./analysis_read_source.js";
import {ontologyPublicType} from "../../ontology/sources/ontology_read_metadata.js";
import {mapWithConcurrency} from "../../core/limits/platform_concurrency.js";

/** Legacy UI projection of native read snapshots. It cannot create saved ObjectSets or dispatch a model. */
export async function analysisWorkspace(deps: PlatformAnalysisServiceDependencies, read: NonNullable<PlatformAnalysisService["read"]>,
  options: PlatformAnalysisWorkspaceOptions): Promise<AnalysisWorkspaceResponse> {
  if (options.persistObjectSets) return analysisReadDenied("Analysis reads cannot persist ObjectSets; use a separately authorized write operation.", 400);
  const scope = {access: options, projectAccess: {}}, source = await analysisReadSource(deps, scope);
  const warnings: string[] = [], types = [...source.metadata.types.values()];
  const objectMetrics = await mapWithConcurrency(types, 4, async type => {
    const response = await read({action: "objectAggregate", objectTypeId: type.id, metric: {operation: "count"}}, source.scope);
    if (response.sourceRevision !== source.revision) return analysisReadDenied("Analysis source changed while computing the workspace.", 409);
    const count = (response.value as AnalysisReadAggregation).totalObjects;
    const links = source.metadata.links.filter(link => link.from === type.id || link.to === type.id);
    const metric: AnalysisObjectMetric = {objectTypeId: type.id, label: type.label, description: type.description,
      category: type.category, propertyCount: ontologyPublicType(type, source.scope.access).properties.length, linkCount: links.length, implementedLinkCount: links.length,
      sourceCount: new Set(type.dataSources).size, sampleCount: count, dataSourceIds: [], queryPatternIds: [], scenarioIds: [],
      linkTypeIds: links.map(link => link.id), objectSet: {sourceObjectSetId: `analysis-read:${type.id}`,
        objectTypeId: type.id, total: count, membershipVersion: source.revision}};
    return metric;
  });
  const relationshipMetrics = await mapWithConcurrency(source.metadata.links, 4, async link => {
    const evidence = await read({action: "evidence", objectTypeId: link.from, limit: 100}, source.scope);
    const selection = evidence.value as AnalysisReadEvidence;
    const response = await read({action: "relationshipAggregate", objectTypeId: link.from, linkTypeId: link.id,
      objectIds: selection.records.map(record => record.objectId)}, source.scope);
    if (evidence.sourceRevision !== source.revision || response.sourceRevision !== source.revision)
      return analysisReadDenied("Analysis source changed while computing relationships.", 409);
    if (selection.selection.truncated) warnings.push(`Relationship ${link.id} is measured over the first 100 authorized source Objects.`);
    const metric: AnalysisRelationshipMetric = {linkTypeId: link.id, label: link.label, description: link.description,
      fromObjectTypeId: link.from, toObjectTypeId: link.to, cardinality: link.cardinality, implemented: true,
      sampleCount: (response.value as AnalysisReadRelationships).groups.reduce((sum, group) => sum + group.objectCount, 0),
      dataSourceIds: [], queryPatternIds: [], scenarioIds: []};
    return metric;
  });
  const current = await analysisReadSource(deps, source.scope);
  if (current.revision !== source.revision || current.authorityRevision !== source.authorityRevision) return analysisReadDenied("Analysis source changed before delivery.", 409);
  return {ok: true, kind: "analysis_workspace", generatedAt: new Date().toISOString(), ontologyVersion: source.metadata.registry.version,
    summary: {objectTypes: objectMetrics.length, links: relationshipMetrics.length,
      dataSources: new Set(types.flatMap(type => type.dataSources)).size, queryPatterns: 0, scenarios: 0, savedObjectSets: 0,
      totalSamples: objectMetrics.reduce((sum, metric) => sum + metric.sampleCount, 0)},
    objectMetrics, relationshipMetrics, scenarioMetrics: [], objects: objectMetrics, relationships: relationshipMetrics, scenarios: [], warnings};
}
