import { useMemo, useState } from "react";
import type { I18nApi } from "../../../i18n";
import type {
  AiDesignResponse,
  FileExplorerRecord,
  OntologyRegistryResponse,
  Selection
} from "../../../shared/types";
import { isRelatedLink } from "../../../shared/ontology-relations";
import { isRelatedPattern, objectTypeDescription, objectTypeDisplayName } from "../../../shared/foundry-model";
import { matchesQuery } from "../../../shared/utils";
import {
  buildObjectMetrics,
  type AnalysisTab,
  type ObjectType
} from "../AnalysisViewModel";
import { useAnalysisWorkspace } from "./useAnalysisWorkspace";

export function useAnalysisExplorerController({
  design,
  i18n,
  ontology,
  projectContext,
  query,
  onSelect
}: {
  design: AiDesignResponse | null;
  i18n: I18nApi;
  ontology: OntologyRegistryResponse | null;
  projectContext: FileExplorerRecord | null;
  query: string;
  onSelect: (selection: Selection) => void;
}) {
  const [tab, setTab] = useState<AnalysisTab>("objects");
  const [localQuery, setLocalQuery] = useState("");
  const [activeObjectId, setActiveObjectId] = useState<string | null>(null);
  const [showObjectExplorer, setShowObjectExplorer] = useState(false);
  const analysisWorkspace = useAnalysisWorkspace({
    locale: i18n.locale,
    ontologyVersion: ontology?.version,
    projectId: projectContext?.id
  });
  const effectiveQuery = [query, localQuery].filter(Boolean).join(" ");
  const metrics = useMemo(() => buildObjectMetrics(ontology, analysisWorkspace), [ontology, analysisWorkspace]);
  const filteredMetrics = metrics.filter((metric) =>
    matchesQuery(
      effectiveQuery,
      metric.object.id,
      metric.object.name,
      objectTypeDisplayName(metric.object, i18n),
      objectTypeDescription(metric.object, i18n),
      metric.object.dataSources,
      metric.savedObjectSetId,
      metric.sourceObjectSetId
    )
  );
  const objects = ontology?.objectTypes ?? [];
  const links = ontology?.links ?? [];
  const queryPatterns = ontology?.queryPatterns ?? [];
  const scenarios = design?.scenarios ?? [];
  const activeObject = objects.find((object) => object.id === activeObjectId)
    ?? filteredMetrics[0]?.object
    ?? objects[0]
    ?? null;
  const activeMetric = activeObject
    ? metrics.find((metric) => metric.object.id === activeObject.id) ?? null
    : null;
  const activeLinks = activeObject ? links.filter((link) => isRelatedLink(activeObject, link)) : [];
  const activePatterns = activeObject ? queryPatterns.filter((pattern) => isRelatedPattern(activeObject, pattern)) : [];
  const maxSampleCount = Math.max(1, ...metrics.map((metric) => metric.sampleCount));
  const maxLinkCount = Math.max(1, ...metrics.map((metric) => metric.linkCount));

  function selectObject(object: ObjectType) {
    const metric = metrics.find((item) => item.object.id === object.id);
    setActiveObjectId(object.id);
    onSelect({
      type: "analysisObjectType",
      id: object.id,
      payload: metric
        ? {
            ...object,
            analysis: metric.backendMetric,
            savedObjectSetId: metric.savedObjectSetId,
            membershipVersion: metric.membershipVersion
          }
        : object
    });
  }

  return {
    activeLinks,
    activeMetric,
    activeObject,
    activePatterns,
    analysisWorkspace,
    effectiveQuery,
    filteredMetrics,
    links,
    localQuery,
    maxLinkCount,
    maxSampleCount,
    metrics,
    objects,
    scenarios,
    selectObject,
    setLocalQuery,
    setShowObjectExplorer,
    setTab,
    showObjectExplorer,
    tab
  };
}
