import type { PlatformObjectRecord } from "#shared/objects";
import type {
  VertexGraphDocumentEnvelope,
  VertexGraphLayer,
  VertexGraphRelationship,
  VertexGraphTraversalDefinition,
  VertexGraphTraversalStep
} from "#shared/vertex";
import { useCallback, type Dispatch, type SetStateAction } from "react";
import type { OntologyRegistryResponse, PlatformProjectResourceRecord } from "../../../shared/types";
import { localizedText } from "../../../shared/localized-text";
import {
  deleteVertexObjectSet,
  saveVertexObjectSet,
  traverseVertexLink
} from "../client/vertexClient";
import { layoutVertexNodes } from "../domain/vertexGraphModel";
import { useI18n } from "../../../i18n/context";

type RecordsSetter = Dispatch<SetStateAction<Map<string, PlatformObjectRecord[]>>>;

export function useVertexRelationshipRuntime(input: {
  activeResource: PlatformProjectResourceRecord | null;
  canWrite: boolean;
  document: VertexGraphDocumentEnvelope | null;
  ontology: OntologyRegistryResponse | null;
  projectId: string;
  recordsByLayer: Map<string, PlatformObjectRecord[]>;
  selectedNodeId: string | null;
  setDocument: Dispatch<SetStateAction<VertexGraphDocumentEnvelope | null>>;
  setLinkedIds: Dispatch<SetStateAction<Map<string, Set<string>>>>;
  setLiveRecordsByLayer: RecordsSetter;
  setNotice: Dispatch<SetStateAction<string>>;
  setRecordsByLayer: RecordsSetter;
  setSaving: Dispatch<SetStateAction<boolean>>;
}) {
  const i18n = useI18n();
  const {
    activeResource, canWrite, document, ontology, projectId, recordsByLayer, selectedNodeId,
    setDocument, setLinkedIds, setLiveRecordsByLayer, setNotice, setRecordsByLayer, setSaving
  } = input;

  const addRelationship = useCallback(async (linkTypeId: string) => {
    if (!selectedNodeId || !activeResource || !document || !ontology) return;
    const sourceNode = layoutVertexNodes(document.graph, recordsByLayer, 1200, 720).find((node) => node.id === selectedNodeId);
    const sourceLayer = sourceNode ? document.graph.layers.find((layer) => layer.id === sourceNode.layerId) : null;
    const link = ontology.links.find((candidate) => candidate.id === linkTypeId);
    if (!sourceNode?.record || !sourceLayer || !link) return;
    if (link.from !== sourceLayer.objectTypeId) {
      setNotice(i18n.t("vertex.incomingLinkUnsupported"));
      return;
    }
    const targetType = link.to;
    setSaving(true);
    try {
      const preview = await traverseVertexLink({
        projectId,
        resourceId: activeResource.resourceId,
        objectTypeId: sourceNode.record.objectTypeId,
        objectId: sourceNode.record.objectId,
        linkTypeId,
        direction: "outgoing"
      });
      const existingTarget = document.graph.layers.find((layer) => layer.objectTypeId === targetType);
      let targetLayer = existingTarget;
      if (!targetLayer) {
        const targetLabel = localizedText(ontology.objectTypes.find((type) => type.id === targetType)?.label, i18n.locale) ?? targetType;
        const saved = await saveVertexObjectSet({
          projectId,
          resourceId: activeResource.resourceId,
          name: `${targetLabel} - ${localizedText(link.label, i18n.locale) ?? link.id}`,
          objectTypeId: targetType,
          sourceObjectSetId: sourceLayer.savedObjectSetId,
          linkTypeId
        });
        targetLayer = {
          id: `layer-${Date.now().toString(36)}`,
          name: targetLabel,
          objectTypeId: targetType,
          savedObjectSetId: saved.objectSet.objectSetId,
          display: "node",
          colorMode: "object-type",
          color: ontology.objectTypes.find((type) => type.id === targetType)?.iconColor ?? "#238551",
          badgePropertyIds: []
        };
        setLiveRecordsByLayer((current) => new Map(current).set(targetLayer!.id, saved.records));
        setRecordsByLayer((current) => new Map(current).set(targetLayer!.id, saved.records));
      }
      const relationship: VertexGraphRelationship = {
        id: `relationship-${Date.now().toString(36)}`,
        sourceLayerId: sourceLayer.id,
        targetLayerId: targetLayer.id,
        linkTypeId,
        direction: "outgoing",
        lineShape: "curved",
        color: "#738091",
        labelVisible: true
      };
      setDocument((current) => current ? {
        ...current,
        graph: {
          ...current.graph,
          layers: existingTarget ? current.graph.layers : [...current.graph.layers, targetLayer!],
          relationships: [...current.graph.relationships, relationship]
        }
      } : current);
      setLinkedIds((current) => new Map(current).set(`${relationship.id}:${sourceNode.record!.objectId}`, new Set(preview.objectIds)));
      setNotice(i18n.t("vertex.relatedFound", { count: preview.total }));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : i18n.t("vertex.searchFailed"));
    } finally {
      setSaving(false);
    }
  }, [activeResource, document, i18n, ontology, projectId, recordsByLayer, selectedNodeId, setDocument, setLinkedIds, setLiveRecordsByLayer, setNotice, setRecordsByLayer, setSaving]);

  const runTraversal = useCallback(async (name: string, sourceLayerId: string, linkTypeIds: string[]) => {
    if (!activeResource || !document || !ontology || !canWrite || !linkTypeIds.length) return;
    const sourceLayer = document.graph.layers.find((layer) => layer.id === sourceLayerId);
    if (!sourceLayer) return;
    const traversalLinks = [] as typeof ontology.links;
    let validationObjectTypeId = sourceLayer.objectTypeId;
    for (const [index, linkTypeId] of linkTypeIds.entries()) {
      const link = ontology.links.find((candidate) => candidate.id === linkTypeId);
      if (!link || link.from !== validationObjectTypeId) {
        setNotice(i18n.t("vertex.traversalInvalid", { step: index + 1, type: validationObjectTypeId }));
        return;
      }
      traversalLinks.push(link);
      validationObjectTypeId = link.to;
    }
    const traversalId = `traversal-${Date.now().toString(36)}`;
    const steps: VertexGraphTraversalStep[] = [];
    const layers: VertexGraphLayer[] = [];
    const relationships: VertexGraphRelationship[] = [];
    const loadedRecords = new Map<string, PlatformObjectRecord[]>();
    const createdObjectSets: Array<{ objectSetId: string; membershipVersion: string }> = [];
    let previousLayer = sourceLayer;
    let previousObjectSetId = sourceLayer.savedObjectSetId;
    let currentObjectTypeId = sourceLayer.objectTypeId;
    setSaving(true);
    try {
      for (const [index, linkTypeId] of linkTypeIds.entries()) {
        const link = traversalLinks[index]!;
        const stepId = `${traversalId}-step-${index + 1}`;
        const targetType = link.to;
        const targetLabel = localizedText(ontology.objectTypes.find((type) => type.id === targetType)?.label, "en-US") ?? targetType;
        const saved = await saveVertexObjectSet({
          projectId,
          resourceId: activeResource.resourceId,
          name: `${name} - ${index + 1} - ${targetLabel}`,
          objectTypeId: targetType,
          sourceObjectSetId: previousObjectSetId,
          linkTypeId
        });
        createdObjectSets.push({ objectSetId: saved.objectSet.objectSetId, membershipVersion: saved.objectSet.membershipVersion });
        const targetLayer: VertexGraphLayer = {
          id: `${traversalId}-layer-${index + 1}`,
          name: targetLabel,
          objectTypeId: targetType,
          savedObjectSetId: saved.objectSet.objectSetId,
          display: "node",
          colorMode: "object-type",
          color: ontology.objectTypes.find((type) => type.id === targetType)?.iconColor ?? "#238551",
          badgePropertyIds: []
        };
        const step: VertexGraphTraversalStep = {
          id: stepId,
          linkTypeId,
          direction: "outgoing",
          sourceObjectTypeId: currentObjectTypeId,
          targetObjectTypeId: targetType
        };
        layers.push(targetLayer);
        steps.push(step);
        relationships.push({
          id: `${traversalId}-relationship-${index + 1}`,
          sourceLayerId: previousLayer.id,
          targetLayerId: targetLayer.id,
          linkTypeId,
          direction: "outgoing",
          lineShape: "curved",
          color: "#738091",
          labelVisible: true,
          traversalDefinitionId: traversalId,
          traversalStepId: stepId
        });
        loadedRecords.set(targetLayer.id, saved.records);
        previousLayer = targetLayer;
        previousObjectSetId = saved.objectSet.objectSetId;
        currentObjectTypeId = targetType;
      }
      const definition: VertexGraphTraversalDefinition = { id: traversalId, name: name.trim() || "Search Around", sourceLayerId, steps };
      setDocument((current) => current ? {
        ...current,
        graph: {
          ...current.graph,
          layers: [...current.graph.layers, ...layers],
          relationships: [...current.graph.relationships, ...relationships],
          traversals: [...current.graph.traversals, definition]
        }
      } : current);
      setLiveRecordsByLayer((current) => new Map([...current, ...loadedRecords]));
      setRecordsByLayer((current) => new Map([...current, ...loadedRecords]));
      setNotice(i18n.t("vertex.traversalComplete", { count: steps.length, name: definition.name }));
    } catch (error) {
      let rollbackFailures = 0;
      for (const saved of [...createdObjectSets].reverse()) {
        try {
          await deleteVertexObjectSet({
            projectId,
            resourceId: activeResource.resourceId,
            objectSetId: saved.objectSetId,
            expectedMembershipVersion: saved.membershipVersion
          });
        } catch {
          rollbackFailures++;
        }
      }
      const reason = error instanceof Error ? error.message : "The multi-step Search Around could not be executed.";
      setNotice(rollbackFailures ? i18n.t("vertex.cleanupReview", { reason, count: rollbackFailures }) : reason);
    } finally {
      setSaving(false);
    }
  }, [activeResource, canWrite, document, i18n, ontology, projectId, setDocument, setLiveRecordsByLayer, setNotice, setRecordsByLayer, setSaving]);

  return { addRelationship, runTraversal };
}
