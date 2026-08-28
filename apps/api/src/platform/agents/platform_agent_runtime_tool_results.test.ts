import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { toolCallResultForModel, toolResultMessagePayload } from "./platform_agent_runtime_tool_results.js";

describe("Agent runtime tool-result model previews", () => {
  it("keeps bounded CAD layers, measurements, and the complete drawing SHA visible", () => {
    const layers = Array.from({ length: 13 }, (_, index) => ({ layerId: `layer-${index}`, name: `AI_${index}` }));
    const measurements = Array.from({ length: 12 }, (_, index) => ({
      summaryId: `cad-summary-${index}`,
      containerType: "layout",
      containerName: "Model",
      layer: `AI_${index}`,
      entityType: "LINE",
      definitionName: index === 0 ? "VALVE" : "",
      quantityScope: index === 0 ? "inserted_block_definition_geometry" : "placed_entity",
      metricKind: "length",
      normalizedValue: String(index + 1),
      normalizedUnit: "m",
      evidenceCount: 100,
      methodVersion: "container-aware-insert-expanded-aggregation-v3",
      evidenceEntityIdsJson: JSON.stringify(Array.from({ length: 100 }, (_, evidenceIndex) => `cad-entity-${index}-${evidenceIndex}`))
    }));
    const drawingSha = "3d2c597b1186461f77c85e68c5cef7c2b40786bc2acfa10909a0f792d0efe8e3";
    const call = {
      name: "agent.cad",
      permission: "read",
      ok: true,
      resultSummary: "Inspected governed CAD drawing.",
      resultPreview: {
        ok: true,
        kind: "agent_cad",
        operation: "inspect",
        drawingProfile: [{ drawingSourceSha256: drawingSha }],
        layers,
        semanticProfile: [{
          profileId: "cad-semantic-profile:test",
          drawingSourceSha256: drawingSha,
          entitiesScanned: "60279",
          entityTypeCounts: [{ entityType: "LINE", count: 22000 }],
          layerProfiles: Array.from({ length: 50 }, (_, index) => ({
            layer: index === 0 ? "W-PIPE" : `LAYER-${index}`,
            entityCount: 4000 - index,
            entityTypes: [{ entityType: "LINE", count: 3900 - index }]
          })),
          annotationVocabulary: Array.from({ length: 80 }, (_, index) => ({
            text: index === 0 ? "DN65" : `TEXT-${index}`,
            count: 80 - index,
            layers: [{ layer: "W-PIPE", count: 80 - index }]
          })),
          blockUsage: Array.from({ length: 50 }, (_, index) => ({
            blockName: index === 0 ? "VALVE" : `BLOCK-${index}`,
            count: 50 - index,
            layers: [{ layer: "W-EQUIP", count: 50 - index }]
          })),
          spatialRelationshipCount: "240",
          linkedAnnotationEntityCount: "60",
          unlinkedAnnotationEntityCount: "20",
          sameLayerRelationshipCount: "190",
          crossLayerRelationshipCount: "50",
          highConfidenceRelationshipCount: "140",
          relationshipTypeCounts: [{ relationship: "nearest_geometry_text_same_layer", count: 190 }],
          annotationPatternCounts: [{ annotationPattern: "diameter_literal", count: 120 }],
          relationSubjectEntityTypeCounts: [{ entityType: "LINE", count: 110 }],
          annotationRelationGroups: Array.from({ length: 30 }, (_, index) => ({
            annotationText: index === 0 ? "DN65" : index === 1 ? "De110" : `RELATION-${index}`,
            annotationPattern: index <= 1 ? "diameter_literal" : "general_literal",
            relationshipCount: 12,
            linkedAnnotationEntityCount: 2,
            confidenceAverage: 0.86,
            confidenceMax: 0.98,
            subjectEntityTypes: [{ entityType: "LINE", count: 8 }],
            subjectLayers: [{ layer: "W-RELATION-PIPE", count: 8 }],
            annotationLayers: [{ layer: "W-TEXT", count: 2 }]
          })),
          relationCoverage: {
            methodVersion: "geometry-nearest-v3",
            maxRelationsPerAnnotation: 8,
            candidateRelationshipCountBeforeAnnotationLimit: 280,
            selectedRelationshipCount: 240,
            annotationsTruncatedAtRelationLimit: 7,
            relationshipsDroppedByAnnotationLimit: 40,
            maximumCandidateRelationshipsForAnnotation: 22,
            candidateSelectionTruncated: true,
            arcDistanceApproximation: "arc_sweep_distance_with_endpoint_fallback",
            exhaustiveAllPossibleAssociations: false
          },
          topologyEntityCount: "43000",
          topologyComponentCount: "12000",
          connectedTopologyComponentCount: "7000",
          isolatedTopologyComponentCount: "5000",
          largestTopologyComponentEntityCount: "980",
          topologyEndpointNodeCount: "52000",
          topologyOpenEndpointCount: "18000",
          topologyJunctionNodeCount: "4200",
          endpointToSegmentTopologyContactCount: "3500",
          connectedBlockInstanceCount: "240",
          blockAnchorTopologyContactCount: "410",
          footprintConnectedBlockInstanceCount: "180",
          blockFootprintContactCandidateCount: "520",
          sameLayerBlockFootprintContactCandidateCount: "330",
          crossLayerBlockFootprintContactCandidateCount: "190",
          interiorSegmentIntersectionCandidateCount: "9800",
          sameLayerInteriorSegmentIntersectionCandidateCount: "6500",
          crossLayerInteriorSegmentIntersectionCandidateCount: "3300",
          crossComponentInteriorSegmentIntersectionCandidateCount: "7100",
          curveIntersectionCandidateCount: "640",
          straightCurveIntersectionCandidateCount: "500",
          curveCurveIntersectionCandidateCount: "140",
          sameLayerCurveIntersectionCandidateCount: "420",
          crossLayerCurveIntersectionCandidateCount: "220",
          crossComponentCurveIntersectionCandidateCount: "480",
          collinearOverlapCandidateCount: "310",
          sameLayerCollinearOverlapCandidateCount: "200",
          crossLayerCollinearOverlapCandidateCount: "110",
          crossComponentCollinearOverlapCandidateCount: "250",
          sameLayerTopologyConnectionCount: "31000",
          crossLayerTopologyConnectionCount: "900",
          topologyEntityTypeCounts: [{ entityType: "LINE", count: 39000 }],
          topologyLayerCounts: [{ layer: "W-TOPOLOGY-NET", count: 15000 }],
          largestTopologyComponents: [{
            componentRank: 1,
            containerName: "Model",
            entityCount: 980,
            endpointNodeCount: 1100,
            openEndpointCount: 45,
            junctionNodeCount: 70,
            endpointToSegmentContactCount: 35,
            connectedBlockInstanceCount: 18,
            blockAnchorContactCount: 31,
            sameLayerBlockAnchorContactCount: 9,
            crossLayerBlockAnchorContactCount: 22,
            footprintConnectedBlockInstanceCount: 15,
            blockFootprintContactCandidateCount: 44,
            sameLayerBlockFootprintContactCandidateCount: 29,
            crossLayerBlockFootprintContactCandidateCount: 15,
            blockNameCounts: [{ blockName: "VALVE", count: 12 }, { blockName: "RISER", count: 6 }],
            blockFamilyCounts: [{ blockFamily: "VALVE", count: 12 }, { blockFamily: "RISER", count: 6 }],
            interiorIntersectionCandidateCount: 230,
            sameLayerInteriorIntersectionCandidateCount: 150,
            crossLayerInteriorIntersectionCandidateCount: 80,
            crossComponentInteriorIntersectionCandidateCount: 170,
            curveIntersectionCandidateCount: 20,
            straightCurveIntersectionCandidateCount: 15,
            curveCurveIntersectionCandidateCount: 5,
            sameLayerCurveIntersectionCandidateCount: 12,
            crossLayerCurveIntersectionCandidateCount: 8,
            crossComponentCurveIntersectionCandidateCount: 14,
            collinearOverlapCandidateCount: 7,
            sameLayerCollinearOverlapCandidateCount: 5,
            crossLayerCollinearOverlapCandidateCount: 2,
            crossComponentCollinearOverlapCandidateCount: 6,
            sameLayerConnectionCount: 1050,
            crossLayerConnectionCount: 12,
            closedEntityCount: 0,
            totalLength: 123456,
            primaryLayer: "W-TOPOLOGY-NET",
            entityTypeCounts: [{ entityType: "LINE", count: 900 }, { entityType: "LWPOLYLINE", count: 80 }],
            layerCounts: [{ layer: "W-TOPOLOGY-NET", count: 950 }],
            connectionTolerance: 0.1
          }],
          modelSpaceTopologyComponents: [{
            componentRank: 39,
            containerName: "Model",
            entityCount: 49,
            endpointNodeCount: 50,
            openEndpointCount: 19,
            junctionNodeCount: 17,
            endpointToSegmentContactCount: 11,
            connectedBlockInstanceCount: 7,
            blockAnchorContactCount: 12,
            sameLayerBlockAnchorContactCount: 4,
            crossLayerBlockAnchorContactCount: 8,
            footprintConnectedBlockInstanceCount: 6,
            blockFootprintContactCandidateCount: 10,
            sameLayerBlockFootprintContactCandidateCount: 3,
            crossLayerBlockFootprintContactCandidateCount: 7,
            blockNameCounts: [{ blockName: "SPRINKLER", count: 7 }],
            blockFamilyCounts: [{ blockFamily: "SPRINKLER", count: 7 }],
            interiorIntersectionCandidateCount: 16,
            sameLayerInteriorIntersectionCandidateCount: 1,
            crossLayerInteriorIntersectionCandidateCount: 15,
            crossComponentInteriorIntersectionCandidateCount: 16,
            curveIntersectionCandidateCount: 4,
            straightCurveIntersectionCandidateCount: 3,
            curveCurveIntersectionCandidateCount: 1,
            sameLayerCurveIntersectionCandidateCount: 1,
            crossLayerCurveIntersectionCandidateCount: 3,
            crossComponentCurveIntersectionCandidateCount: 4,
            collinearOverlapCandidateCount: 2,
            sameLayerCollinearOverlapCandidateCount: 0,
            crossLayerCollinearOverlapCandidateCount: 2,
            crossComponentCollinearOverlapCandidateCount: 2,
            sameLayerConnectionCount: 65,
            crossLayerConnectionCount: 0,
            closedEntityCount: 0,
            totalLength: 38867,
            primaryLayer: "W-MODEL-PIPE",
            entityTypeCounts: [{ entityType: "LWPOLYLINE", count: 49 }],
            layerCounts: [{ layer: "W-MODEL-PIPE", count: 49 }],
            connectionTolerance: 0.17
          }],
          topologyCoverage: {
            methodVersion: "endpoint-segment-block-footprint-bulge-and-curve-intersection-candidates-v7",
            endpointCoincidenceOnly: false,
            endpointCoincidenceLayerPolicy: "cross_layer_allowed",
            endpointToSegmentContactsDetected: true,
            endpointToCurvedPathContactsDetected: false,
            endpointToSegmentLayerPolicy: "same_layer_only",
            crossLayerEndpointToSegmentCandidateCountExcluded: 27,
            endpointToSegmentSearchPolicy: "adaptive_sampled_segment_grid",
            segmentGridMaximumSamplesPerSegment: 2048,
            endpointToSegmentCandidateSearchExhaustive: false,
            interiorIntersectionsDetected: true,
            interiorIntersectionSemantics: "visual_candidate_only",
            interiorIntersectionLayerPolicy: "all_layers_reported_separately",
            interiorIntersectionsMergePathComponents: false,
            crossComponentInteriorIntersectionCandidatesReported: true,
            curveIntersectionsDetected: true,
            curveIntersectionSemantics: "visual_candidate_only",
            curveIntersectionTargetPairs: ["straight_segment-ARC", "straight_segment-CIRCLE"],
            curveCurveIntersectionsDetected: true,
            curveCoincidentOverlapsDetected: false,
            curveIntersectionsMergePathComponents: false,
            polylineBulgeArcsDetected: true,
            polylineBulgeArcCount: 23,
            polylineBulgePathEntityCount: 7,
            polylineSegmentGeometry: "straight_segments_and_exact_circular_bulge_arcs",
            curveIntersectionSearchPolicy: "adaptive_sampled_curve_against_segment_grid",
            curveMaximumSamplesPerCurve: 2048,
            curveMaximumSegmentPairsPerContainer: 1000000,
            curveSegmentPairsEvaluated: 1200,
            curveCurvePairsEvaluated: 45,
            curvePairBudgetExhaustedContainers: 0,
            curveSegmentPairBudgetExhaustedContainers: 0,
            curveCurvePairBudgetExhaustedContainers: 0,
            curveSampleTruncatedCount: 0,
            curveIntersectionCandidateSearchExhaustive: false,
            collinearOverlapsDetected: true,
            collinearOverlapSemantics: "visual_candidate_only",
            collinearOverlapTargetTypes: ["LINE", "LWPOLYLINE", "POLYLINE"],
            collinearOverlapsMergePathComponents: false,
            selfIntersectionsDetected: false,
            interiorIntersectionSearchPolicy: "adaptive_sampled_segment_grid",
            interiorIntersectionMaximumSegmentPairsPerContainer: 2000000,
            interiorIntersectionSegmentPairsEvaluated: 622051,
            interiorIntersectionPairBudgetExhaustedContainers: 0,
            interiorIntersectionCandidateSearchExhaustive: false,
            blockContactsDetected: true,
            blockContactGeometry: "insert_anchor_only",
            blockAnchorLayerPolicy: "cross_layer_allowed",
            blockAnchorMaximumContactsPerInstance: 16,
            blockAnchorInstancesWithTruncatedContacts: 0,
            blockContactsMergePathComponents: false,
            blockFootprintIntersectionsDetected: true,
            blockFootprintContactSemantics: "transformed_definition_envelope_visual_candidate_only",
            blockFootprintContactsMergePathComponents: false,
            professionalClassificationApplied: false
          },
          coverage: { scope: "all_parsed_entities", entitiesComplete: true }
        }],
        sceneIntegrity: {
          sceneId: "scene-one",
          integrityStatus: "partial",
          overallEntityCount: "141123",
          overallSupportedRecordCount: "140208",
          overallUnsupportedRecordCount: "915",
          overallCompletenessRatio: "0.993516",
          integrityIssues: ["unsupported entities present: 915"],
          unsupportedTypes: [{ entityType: "HATCH", count: 117 }],
          unsupportedBlockTypes: [{ entityType: "SOLID", count: 184 }],
          evidence: { integrityScope: "layout_and_block_definition_entities" }
        },
        externalReferences: {
          status: "partial",
          totalReferenceCount: 1,
          returnedReferenceCount: 1,
          foundReferenceCount: 0,
          missingReferenceCount: 1,
          truncated: false,
          references: [{
            drawingId: "drawing-one",
            blockName: "X_ARCH",
            handle: "A1",
            xrefPath: "missing/arch.dwg",
            flags: "4",
            fileFound: "false"
          }]
        },
        quantityCoverage: [{
          scope: "placed_entities_and_recursively_nested_insert_definition_geometry",
          methodVersion: "recursive-insert-affine-geometry-v4",
          placedEntityCount: 15500,
          directQuantityPrimitiveCount: 9974,
          insertInstanceCount: 2570,
          matchedDefinitionInstanceCount: 2560,
          unmatchedDefinitionInstanceCount: 10,
          expandedDefinitionEntityCount: 50000,
          expandedQuantityPrimitiveCount: 88543,
          expandedSourceQuantityPrimitiveCount: 326455,
          expandedLengthPrimitiveCount: 288098,
          expandedAreaPrimitiveCount: 12313,
          nonuniformScaleInstanceCount: 34,
          anisotropicLengthPrimitiveCount: 120,
          unsupportedAnisotropicLengthEntityCount: 2,
          arrayInsertInstanceCount: 3,
          nestedInsertReferenceCount: 26044,
          nestedInsertExpandedReferenceCount: 26044,
          nestedInsertUnmatchedReferenceCount: 0,
          nestedInsertCycleCount: 0,
          nestedInsertDepthTruncatedCount: 0,
          nestedInsertExpansionApplied: true,
          maximumNestedInsertDepth: 32,
          maximumNestedInsertDepthReached: 4,
          nestedQuantitySourcePrimitiveCount: 240518,
          nestedQuantityRollupRowCount: 2606,
          definitionLayerZeroInheritanceApplied: true,
          blockDefinitionTemplatesDirectlyCounted: false,
          definitionInstancesTruncated: 0,
          maximumExpandedInsertReferences: 250000,
          maximumExpandedSourcePrimitives: 1000000,
          maximumExpandedPrimitives: 250000,
          insertReferenceBudgetExhausted: false,
          sourcePrimitiveBudgetExhausted: false,
          primitiveBudgetExhausted: false,
          quantityExpansionComplete: false,
          quantityExpansionStatus: "partial",
          quantityIncompleteReasonCount: 2,
          quantityIncompleteReasonsJson: "[\"root_definition_unmatched\",\"anisotropic_length_geometry_unsupported\"]",
          quantityCompletenessMethodVersion: "quantity-expansion-completeness-v1"
        }],
        measurements,
        requiresHumanReview: true
      }
    } as const;
    const payload = toolCallResultForModel(call);

    const preview = payload.resultPreview as {
      layers?: unknown[];
      measurements?: Array<{ containerType?: string; containerName?: string; definitionName?: string; quantityScope?: string }>;
      measurementCoverage?: Record<string, unknown>;
      sceneIntegrity?: Record<string, unknown>;
      externalReferences?: {
        status?: string;
        totalReferenceCount?: number;
        references?: Array<Record<string, unknown>>;
      };
      drawingProfile?: Array<{ drawingSourceSha256?: string }>;
      semanticProfile?: Array<{
        secondarySemanticInventoriesOmittedForModel?: boolean;
        entitiesScanned?: string;
        spatialRelationshipCount?: string;
        relationCoverage?: {
          methodVersion?: string;
          relationshipsDroppedByAnnotationLimit?: number;
          candidateSelectionTruncated?: boolean;
        };
        allContainerTopologySummary?: { componentCount?: string; openEndpointCount?: string; endpointToSegmentContactCount?: string; connectedBlockInstanceCount?: string; blockAnchorContactCount?: string; footprintConnectedBlockInstanceCount?: string; blockFootprintContactCandidateCount?: string; sameLayerBlockFootprintContactCandidateCount?: string; crossLayerBlockFootprintContactCandidateCount?: string; interiorIntersectionCandidateCount?: string; sameLayerInteriorIntersectionCandidateCount?: string; crossLayerInteriorIntersectionCandidateCount?: string; crossComponentInteriorIntersectionCandidateCount?: string; curveIntersectionCandidateCount?: string; straightCurveIntersectionCandidateCount?: string; curveCurveIntersectionCandidateCount?: string; collinearOverlapCandidateCount?: string; polylineBulgeArcCount?: number; polylineBulgePathEntityCount?: number; curveSegmentPairsEvaluated?: number; curveCurvePairsEvaluated?: number; curveSegmentPairBudgetExhaustedContainers?: number; curveCurvePairBudgetExhaustedContainers?: number };
        modelSpaceLargestTopologyComponent?: { scope?: string; entityCount?: number; primaryLayer?: string; openEndpointCount?: number; endpointToSegmentContactCount?: number; connectedBlockInstanceCount?: number; blockAnchorContactCount?: number; footprintConnectedBlockInstanceCount?: number; blockFootprintContactCandidateCount?: number; sameLayerBlockFootprintContactCandidateCount?: number; crossLayerBlockFootprintContactCandidateCount?: number; blockNameSummary?: string; blockFamilySummary?: string; interiorIntersectionCandidateCount?: number; sameLayerInteriorIntersectionCandidateCount?: number; crossLayerInteriorIntersectionCandidateCount?: number; crossComponentInteriorIntersectionCandidateCount?: number; curveIntersectionCandidateCount?: number; straightCurveIntersectionCandidateCount?: number; curveCurveIntersectionCandidateCount?: number; collinearOverlapCandidateCount?: number };
        topologyCoverage?: {
          methodVersion?: string;
          endpointCoincidenceLayerPolicy?: string;
          endpointToCurvedPathContactsDetected?: boolean;
          endpointToSegmentLayerPolicy?: string;
          endpointToSegmentSearchPolicy?: string;
          endpointToSegmentCandidateSearchExhaustive?: boolean;
          interiorIntersectionsDetected?: boolean;
          interiorIntersectionSemantics?: string;
          interiorIntersectionsMergePathComponents?: boolean;
          interiorIntersectionPairBudgetExhaustedContainers?: number;
          curveCurveIntersectionsDetected?: boolean;
          curveCoincidentOverlapsDetected?: boolean;
          polylineBulgeArcsDetected?: boolean;
          polylineBulgeArcCount?: number;
          polylineBulgePathEntityCount?: number;
          polylineSegmentGeometry?: string;
          curveSegmentPairsEvaluated?: number;
          curveCurvePairsEvaluated?: number;
          curveSegmentPairBudgetExhaustedContainers?: number;
          curveCurvePairBudgetExhaustedContainers?: number;
          selfIntersectionsDetected?: boolean;
          blockContactsMergePathComponents?: boolean;
          blockFootprintContactSemantics?: string;
          blockFootprintContactsMergePathComponents?: boolean;
        };
        coverage?: { entitiesComplete?: boolean };
      }>;
    };
    assert.equal(preview.layers?.length, 13);
    assert.equal(preview.measurements?.length, 8);
    assert.equal(preview.measurements?.[0]?.containerName, "Model");
    assert.equal(preview.measurements?.[0]?.quantityScope, "inserted_block_definition_geometry");
    assert.deepEqual(preview.measurementCoverage, {
      scope: "placed_entities_and_recursively_nested_insert_definition_geometry",
      methodVersion: "recursive-insert-affine-geometry-v4",
      directQuantityPrimitiveCount: 9974,
      insertInstanceCount: 2570,
      unmatchedDefinitionInstanceCount: 10,
      expandedQuantityPrimitiveCount: 88543,
      expandedSourceQuantityPrimitiveCount: 326455,
      unsupportedAnisotropicLengthEntityCount: 2,
      nestedInsertReferenceCount: 26044,
      nestedInsertExpandedReferenceCount: 26044,
      nestedInsertUnmatchedReferenceCount: 0,
      nestedInsertCycleCount: 0,
      nestedInsertDepthTruncatedCount: 0,
      nestedInsertExpansionApplied: true,
      maximumNestedInsertDepth: 32,
      maximumNestedInsertDepthReached: 4,
      nestedQuantitySourcePrimitiveCount: 240518,
      nestedQuantityRollupRowCount: 2606,
      definitionLayerZeroInheritanceApplied: true,
      blockDefinitionTemplatesDirectlyCounted: false,
      definitionInstancesTruncated: 0,
      maximumExpandedInsertReferences: 250000,
      maximumExpandedSourcePrimitives: 1000000,
      maximumExpandedPrimitives: 250000,
      insertReferenceBudgetExhausted: false,
      sourcePrimitiveBudgetExhausted: false,
      primitiveBudgetExhausted: false,
      quantityExpansionComplete: false,
      quantityExpansionStatus: "partial",
      quantityIncompleteReasonCount: 2,
      quantityIncompleteReasonsJson: "[\"root_definition_unmatched\",\"anisotropic_length_geometry_unsupported\"]",
      quantityCompletenessMethodVersion: "quantity-expansion-completeness-v1"
    });
    assert.equal(preview.sceneIntegrity?.integrityStatus, "partial");
    assert.equal(preview.sceneIntegrity?.overallUnsupportedRecordCount, "915");
    assert.equal(preview.externalReferences?.status, "partial");
    assert.equal(preview.externalReferences?.totalReferenceCount, 1);
    assert.deepEqual(preview.externalReferences?.references?.[0], {
      blockName: "X_ARCH",
      handle: "A1",
      xrefPath: "missing/arch.dwg",
      flags: "4",
      fileFound: "false"
    });
    assert.equal(preview.drawingProfile?.[0]?.drawingSourceSha256, drawingSha);
    assert.equal(preview.semanticProfile?.[0]?.entitiesScanned, "60279");
    assert.equal(preview.semanticProfile?.[0]?.secondarySemanticInventoriesOmittedForModel, true);
    assert.equal(preview.semanticProfile?.[0]?.coverage?.entitiesComplete, true);
    assert.equal(preview.semanticProfile?.[0]?.spatialRelationshipCount, "240");
    assert.equal(preview.semanticProfile?.[0]?.relationCoverage?.methodVersion, "geometry-nearest-v3");
    assert.equal(preview.semanticProfile?.[0]?.relationCoverage?.relationshipsDroppedByAnnotationLimit, 40);
    assert.equal(preview.semanticProfile?.[0]?.relationCoverage?.candidateSelectionTruncated, true);
    assert.equal(preview.semanticProfile?.[0]?.allContainerTopologySummary?.componentCount, "12000");
    assert.equal(preview.semanticProfile?.[0]?.allContainerTopologySummary?.openEndpointCount, "18000");
    assert.equal(preview.semanticProfile?.[0]?.allContainerTopologySummary?.endpointToSegmentContactCount, "3500");
    assert.equal(preview.semanticProfile?.[0]?.allContainerTopologySummary?.connectedBlockInstanceCount, "240");
    assert.equal(preview.semanticProfile?.[0]?.allContainerTopologySummary?.blockAnchorContactCount, "410");
    assert.equal(preview.semanticProfile?.[0]?.allContainerTopologySummary?.footprintConnectedBlockInstanceCount, "180");
    assert.equal(preview.semanticProfile?.[0]?.allContainerTopologySummary?.blockFootprintContactCandidateCount, "520");
    assert.equal(preview.semanticProfile?.[0]?.allContainerTopologySummary?.sameLayerBlockFootprintContactCandidateCount, "330");
    assert.equal(preview.semanticProfile?.[0]?.allContainerTopologySummary?.crossLayerBlockFootprintContactCandidateCount, "190");
    assert.equal(preview.semanticProfile?.[0]?.allContainerTopologySummary?.interiorIntersectionCandidateCount, "9800");
    assert.equal(preview.semanticProfile?.[0]?.allContainerTopologySummary?.sameLayerInteriorIntersectionCandidateCount, "6500");
    assert.equal(preview.semanticProfile?.[0]?.allContainerTopologySummary?.crossLayerInteriorIntersectionCandidateCount, "3300");
    assert.equal(preview.semanticProfile?.[0]?.allContainerTopologySummary?.crossComponentInteriorIntersectionCandidateCount, "7100");
    assert.equal(preview.semanticProfile?.[0]?.allContainerTopologySummary?.curveIntersectionCandidateCount, "640");
    assert.equal(preview.semanticProfile?.[0]?.allContainerTopologySummary?.straightCurveIntersectionCandidateCount, "500");
    assert.equal(preview.semanticProfile?.[0]?.allContainerTopologySummary?.curveCurveIntersectionCandidateCount, "140");
    assert.equal(preview.semanticProfile?.[0]?.allContainerTopologySummary?.collinearOverlapCandidateCount, "310");
    assert.equal(preview.semanticProfile?.[0]?.allContainerTopologySummary?.polylineBulgeArcCount, 23);
    assert.equal(preview.semanticProfile?.[0]?.allContainerTopologySummary?.polylineBulgePathEntityCount, 7);
    assert.equal(preview.semanticProfile?.[0]?.allContainerTopologySummary?.curveSegmentPairsEvaluated, 1200);
    assert.equal(preview.semanticProfile?.[0]?.allContainerTopologySummary?.curveCurvePairsEvaluated, 45);
    assert.equal(preview.semanticProfile?.[0]?.allContainerTopologySummary?.curveSegmentPairBudgetExhaustedContainers, 0);
    assert.equal(preview.semanticProfile?.[0]?.allContainerTopologySummary?.curveCurvePairBudgetExhaustedContainers, 0);
    assert.equal(preview.semanticProfile?.[0]?.modelSpaceLargestTopologyComponent?.scope, "single_largest_component_in_container_Model");
    assert.equal(preview.semanticProfile?.[0]?.modelSpaceLargestTopologyComponent?.entityCount, 49);
    assert.equal(preview.semanticProfile?.[0]?.modelSpaceLargestTopologyComponent?.primaryLayer, "W-MODEL-PIPE");
    assert.equal(preview.semanticProfile?.[0]?.modelSpaceLargestTopologyComponent?.openEndpointCount, 19);
    assert.equal(preview.semanticProfile?.[0]?.modelSpaceLargestTopologyComponent?.endpointToSegmentContactCount, 11);
    assert.equal(preview.semanticProfile?.[0]?.modelSpaceLargestTopologyComponent?.connectedBlockInstanceCount, 7);
    assert.equal(preview.semanticProfile?.[0]?.modelSpaceLargestTopologyComponent?.blockAnchorContactCount, 12);
    assert.equal(preview.semanticProfile?.[0]?.modelSpaceLargestTopologyComponent?.footprintConnectedBlockInstanceCount, 6);
    assert.equal(preview.semanticProfile?.[0]?.modelSpaceLargestTopologyComponent?.blockFootprintContactCandidateCount, 10);
    assert.equal(preview.semanticProfile?.[0]?.modelSpaceLargestTopologyComponent?.sameLayerBlockFootprintContactCandidateCount, 3);
    assert.equal(preview.semanticProfile?.[0]?.modelSpaceLargestTopologyComponent?.crossLayerBlockFootprintContactCandidateCount, 7);
    assert.equal(preview.semanticProfile?.[0]?.modelSpaceLargestTopologyComponent?.blockNameSummary, "SPRINKLER=7");
    assert.equal(preview.semanticProfile?.[0]?.modelSpaceLargestTopologyComponent?.blockFamilySummary, "SPRINKLER=7");
    assert.equal(preview.semanticProfile?.[0]?.modelSpaceLargestTopologyComponent?.interiorIntersectionCandidateCount, 16);
    assert.equal(preview.semanticProfile?.[0]?.modelSpaceLargestTopologyComponent?.sameLayerInteriorIntersectionCandidateCount, 1);
    assert.equal(preview.semanticProfile?.[0]?.modelSpaceLargestTopologyComponent?.crossLayerInteriorIntersectionCandidateCount, 15);
    assert.equal(preview.semanticProfile?.[0]?.modelSpaceLargestTopologyComponent?.crossComponentInteriorIntersectionCandidateCount, 16);
    assert.equal(preview.semanticProfile?.[0]?.modelSpaceLargestTopologyComponent?.curveIntersectionCandidateCount, 4);
    assert.equal(preview.semanticProfile?.[0]?.modelSpaceLargestTopologyComponent?.straightCurveIntersectionCandidateCount, 3);
    assert.equal(preview.semanticProfile?.[0]?.modelSpaceLargestTopologyComponent?.curveCurveIntersectionCandidateCount, 1);
    assert.equal(preview.semanticProfile?.[0]?.modelSpaceLargestTopologyComponent?.collinearOverlapCandidateCount, 2);
    assert.equal(preview.semanticProfile?.[0]?.topologyCoverage?.methodVersion, "endpoint-segment-block-footprint-bulge-and-curve-intersection-candidates-v7");
    assert.equal(preview.semanticProfile?.[0]?.topologyCoverage?.curveCurveIntersectionsDetected, true);
    assert.equal(preview.semanticProfile?.[0]?.topologyCoverage?.curveCoincidentOverlapsDetected, false);
    assert.equal(preview.semanticProfile?.[0]?.topologyCoverage?.polylineBulgeArcsDetected, true);
    assert.equal(preview.semanticProfile?.[0]?.topologyCoverage?.polylineBulgeArcCount, 23);
    assert.equal(preview.semanticProfile?.[0]?.topologyCoverage?.polylineBulgePathEntityCount, 7);
    assert.equal(preview.semanticProfile?.[0]?.topologyCoverage?.polylineSegmentGeometry, "straight_segments_and_exact_circular_bulge_arcs");
    assert.equal(preview.semanticProfile?.[0]?.topologyCoverage?.curveSegmentPairsEvaluated, 1200);
    assert.equal(preview.semanticProfile?.[0]?.topologyCoverage?.curveCurvePairsEvaluated, 45);
    assert.equal(preview.semanticProfile?.[0]?.topologyCoverage?.curveSegmentPairBudgetExhaustedContainers, 0);
    assert.equal(preview.semanticProfile?.[0]?.topologyCoverage?.curveCurvePairBudgetExhaustedContainers, 0);
    assert.equal(preview.semanticProfile?.[0]?.topologyCoverage?.endpointCoincidenceLayerPolicy, "cross_layer_allowed");
    assert.equal(preview.semanticProfile?.[0]?.topologyCoverage?.endpointToCurvedPathContactsDetected, false);
    assert.equal(preview.semanticProfile?.[0]?.topologyCoverage?.endpointToSegmentLayerPolicy, "same_layer_only");
    assert.equal(preview.semanticProfile?.[0]?.topologyCoverage?.endpointToSegmentSearchPolicy, "adaptive_sampled_segment_grid");
    assert.equal(preview.semanticProfile?.[0]?.topologyCoverage?.endpointToSegmentCandidateSearchExhaustive, false);
    assert.equal(preview.semanticProfile?.[0]?.topologyCoverage?.interiorIntersectionsDetected, true);
    assert.equal(preview.semanticProfile?.[0]?.topologyCoverage?.interiorIntersectionSemantics, "visual_candidate_only");
    assert.equal(preview.semanticProfile?.[0]?.topologyCoverage?.interiorIntersectionsMergePathComponents, false);
    assert.equal(preview.semanticProfile?.[0]?.topologyCoverage?.interiorIntersectionPairBudgetExhaustedContainers, 0);
    assert.equal(preview.semanticProfile?.[0]?.topologyCoverage?.selfIntersectionsDetected, false);
    assert.equal(preview.semanticProfile?.[0]?.topologyCoverage?.blockContactsMergePathComponents, false);
    assert.equal(preview.semanticProfile?.[0]?.topologyCoverage?.blockFootprintContactSemantics, "transformed_definition_envelope_visual_candidate_only");
    assert.equal(preview.semanticProfile?.[0]?.topologyCoverage?.blockFootprintContactsMergePathComponents, false);
    assert.match(JSON.stringify(payload), /DN65/u);
    assert.match(JSON.stringify(payload), /diameterLiteralRelationHighlights/u);
    assert.match(JSON.stringify(payload), /De110/u);
    assert.doesNotMatch(JSON.stringify(payload), /more item\(s\) omitted/);
    assert.doesNotMatch(JSON.stringify(payload), /evidenceEntityIdsJson/);
    assert.ok(JSON.stringify(payload).length < 60_000);

    const message = toolResultMessagePayload(call);
    assert.doesNotMatch(message, /tool result preview omitted/u);
    assert.match(message, /De110/u);
    assert.match(message, /W-RELATION-PIPE/u);
    assert.match(message, /W-TOPOLOGY-NET/u);
    assert.match(message, /W-MODEL-PIPE/u);
    assert.match(message, /endpoint-segment-block-footprint-bulge-and-curve-intersection-candidates-v7/u);
    assert.match(message, /visual_candidate_only/u);
    assert.match(message, /SPRINKLER=7/u);
    assert.match(message, /single_largest_component_in_container_Model/u);
    assert.match(message, /all_supported_path_entities_across_all_containers/u);
    assert.ok(message.length < 16_000);
  });
});
