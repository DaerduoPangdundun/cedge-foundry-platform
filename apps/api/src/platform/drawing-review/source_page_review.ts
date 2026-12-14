import {reviewSourceAreaAnnotations,reviewSourceDimensionAnnotations,reviewSourcePipeAnnotations} from '../cad/cad_source_area_annotations.js';
import {reviewCadMechanicalDimensions} from '../cad/cad_mechanical_dimension_review.js';
import {reviewCadThreadedHoleAnnotations} from '../cad/cad_threaded_hole_review.js';
import {reviewCadHoleGeometry} from '../cad/cad_hole_geometry_review.js';
import {readCadExplicitModelLeaders} from '../cad/cad_model_leader_evidence.js';
import {readCadSlotAnnotations} from '../cad/cad_slot_annotations.js';
import {reviewCadSlotGeometry} from '../cad/cad_slot_geometry.js';
import {readCadSurfaceRoughnessAnnotations} from '../cad/cad_surface_roughness_review.js';
import {readCadModelEdgeContacts} from '../cad/cad_model_edge_contacts.js';
import {readCadWeldAnnotations,reviewCadWeldEdgeLengths} from '../cad/cad_weld_review.js';
import {readCadSheetMetalBendAnnotations,reviewCadBendLineGeometry} from '../cad/cad_sheet_metal_bend_review.js';
import {reviewCadRecessedHoleAnnotations} from '../cad/cad_recessed_hole_review.js';
import {readCadRadialDimensions,reviewCadRadialDimensions} from '../cad/cad_radial_dimension_review.js';
import {CAD_GEOMETRIC_TOLERANCE_TABLE,reviewCadGeometricTolerancePage} from '../cad/cad_geometric_tolerance_review.js';
import {reviewCadBendScheduleLinks,reviewCadSourceScheduleTables} from "../cad/cad_source_schedule_tables.js";
import {reviewCadSiteParking} from "../cad/cad_site_parking_review.js";
import {reviewCadSiteContours} from "../cad/cad_site_contour_review.js";
import {cadSitePlantingLayersOnPage,reviewCadSitePlanting} from "../cad/cad_site_planting_review.js";
import {cadSiteRoadLayersOnPage,reviewCadSiteRoads} from "../cad/cad_site_road_review.js";
import {reviewCadFlangeHoles} from "../cad/cad_flange_hole_review.js";
import {createCadModelGeometrySource,type CadModelGeometryRead} from "../cad/cad_source_model_geometry.js";
import {reviewSourceCableAnnotations} from './electrical/cable_annotations.js';

type DrawingSourcePage = {
  records: Record<string,string>[];
  sourceSha256: string;
  snapshotId: string;
  filters?: Record<string,string|string[]>;
  column(name: 'geometryJson' | 'evidenceJson'): (string|undefined)[] | undefined;
  readModelGeometry: CadModelGeometryRead;
};

// Only the source owner can perform follow-up reads. Keep each review bound to
// this exact page, including retries with a smaller response budget.
export function reviewDrawingSourcePage(table:string,page:DrawingSourcePage) {
  switch(table) {
    case 'texts': return reviewTextPage(page);
    case 'entities': return reviewEntityPage(page);
    case 'dimensions': return reviewDimensionPage(page);
    case CAD_GEOMETRIC_TOLERANCE_TABLE:
      return {sourceGeometricToleranceReview:reviewCadGeometricTolerancePage(
        page.records,page.column('evidenceJson')!,page.sourceSha256,page.snapshotId,page.filters)};
  }
}

async function reviewEntityPage({records,sourceSha256,snapshotId,filters,column,readModelGeometry}:DrawingSourcePage) {
  const scheduleGeometry=filters?.entityType==='ACAD_TABLE'?column('geometryJson'):undefined;
  const plantingLayers=cadSitePlantingLayersOnPage(records,filters);
  const roadLayers=cadSiteRoadLayersOnPage(records,filters);
  const modelGeometry=plantingLayers.length||roadLayers.length?createCadModelGeometrySource(sourceSha256,readModelGeometry):undefined;
  const plantingReview=modelGeometry&&plantingLayers.length?await reviewCadSitePlanting(plantingLayers,sourceSha256,modelGeometry):undefined;
  const roadReview=modelGeometry&&roadLayers.length?await reviewCadSiteRoads(roadLayers,sourceSha256,modelGeometry):undefined;
  return {
    ...(scheduleGeometry?{sourceScheduleTableReview:reviewCadSourceScheduleTables(records,scheduleGeometry,sourceSha256,snapshotId)}:{}),
    ...(plantingReview?{sourceSitePlantingReview:plantingReview}:{}),
    ...(roadReview?{sourceSiteRoadReview:roadReview}:{}),
  };
}

async function reviewDimensionPage({records,sourceSha256,snapshotId,column,readModelGeometry}:DrawingSourcePage) {
  const dimensionGeometry=column('geometryJson')??[];
  const radialDimensions=readCadRadialDimensions(records,dimensionGeometry);
  const mechanicalDimensionReview=reviewCadMechanicalDimensions(records,sourceSha256,snapshotId,'dimensions',dimensionGeometry);
  const radialDimensionReview=radialDimensions.length?await reviewCadRadialDimensions(radialDimensions,
    sourceSha256,snapshotId,createCadModelGeometrySource(sourceSha256,readModelGeometry),readModelGeometry):undefined;
  return {
    ...(mechanicalDimensionReview?{sourceMechanicalDimensionReview:mechanicalDimensionReview}:{}),
    ...(radialDimensionReview?{sourceRadialDimensionReview:radialDimensionReview}:{}),
  };
}

async function reviewTextPage({records,sourceSha256,snapshotId,readModelGeometry}:DrawingSourcePage) {
  const threadedHoleReview=reviewCadThreadedHoleAnnotations(records,sourceSha256,snapshotId);
  const recessedHoleReview=reviewCadRecessedHoleAnnotations(records,sourceSha256,snapshotId);
  const slotReview=readCadSlotAnnotations(records,sourceSha256,snapshotId);
  const surfaceReview=readCadSurfaceRoughnessAnnotations(records,sourceSha256,snapshotId);
  const weldReview=readCadWeldAnnotations(records,sourceSha256,snapshotId);
  const bendReview=readCadSheetMetalBendAnnotations(records,sourceSha256,snapshotId);
  const modelGeometry=createCadModelGeometrySource(sourceSha256,readModelGeometry);
  const parkingReview=await reviewCadSiteParking(records,sourceSha256,snapshotId,modelGeometry);
  const contourReview=await reviewCadSiteContours(records,sourceSha256,snapshotId,modelGeometry);
  const flangeReview=await reviewCadFlangeHoles(records,sourceSha256,snapshotId,modelGeometry);
  const mechanicalDimensionReview=reviewCadMechanicalDimensions(records,sourceSha256,snapshotId,'texts');
  const holeAnnotations=[...(threadedHoleReview?.items??[]),...(recessedHoleReview?.items??[])];
  const edgeAnnotations=[...(surfaceReview?.items??[]),...(weldReview?.items??[]),...(bendReview?.items??[])];
  const leaderAnnotations=[...holeAnnotations,...(slotReview?.items??[]),...edgeAnnotations];
  const leaders=leaderAnnotations.length?await readCadExplicitModelLeaders(leaderAnnotations,
    sourceSha256,modelGeometry,readModelGeometry):undefined;
  const holeGeometry=leaders&&holeAnnotations.length?await reviewCadHoleGeometry(holeAnnotations,leaders,modelGeometry):undefined;
  const slotGeometry=leaders&&slotReview?await reviewCadSlotGeometry(slotReview.items,leaders,modelGeometry):undefined;
  const edgeContacts=leaders&&edgeAnnotations.length?await readCadModelEdgeContacts(edgeAnnotations,leaders,modelGeometry):undefined;
  const edgeContactsFor=(annotations:readonly {entityId:string|null}[])=>{
    if(!edgeContacts)return;
    const ids=new Set(annotations.map(annotation=>annotation.entityId));
    return {...edgeContacts,items:edgeContacts.items.filter(item=>ids.has(item.annotationEntityId))};
  };
  const surfaceGeometry=surfaceReview?edgeContactsFor(surfaceReview.items):undefined;
  const weldContacts=weldReview?edgeContactsFor(weldReview.items):undefined;
  const bendContacts=bendReview?edgeContactsFor(bendReview.items):undefined;
  const edgeUnits=[weldContacts,bendContacts].some(contact=>contact?.items.some(item=>item.linkedArrows.some(arrow=>'edge' in arrow)))
    ?await modelGeometry.readDrawingUnits():undefined;
  const edgeScale=edgeUnits&&!edgeUnits.unitConflictDetected&&edgeUnits.unitSource!=='unknown'?edgeUnits.scaleToMeters:null;
  const weldGeometry=weldReview&&weldContacts?reviewCadWeldEdgeLengths(weldReview.items,weldContacts,
    edgeScale):undefined;
  const bendGeometry=bendReview&&bendContacts?reviewCadBendLineGeometry(bendReview.items,bendContacts,edgeScale):undefined;
  const bendScheduleLinks=bendReview?await reviewCadBendScheduleLinks(bendReview.items,sourceSha256,readModelGeometry):undefined;
  const holeGeometryFor=(annotations:readonly {entityId:string|null}[])=>{
    if(!holeGeometry)return {};
    const ids=new Set(annotations.map(annotation=>annotation.entityId));
    return {geometryReview:{...holeGeometry,items:holeGeometry.items.filter(item=>ids.has(item.annotationEntityId))}};
  };
  return {
    sourceAreaAnnotationReview:reviewSourceAreaAnnotations(records,sourceSha256,snapshotId),
    sourceDimensionAnnotationReview:reviewSourceDimensionAnnotations(records,sourceSha256,snapshotId),
    sourceCableAnnotationReview:reviewSourceCableAnnotations(records,sourceSha256,snapshotId),
    sourcePipeAnnotationReview:reviewSourcePipeAnnotations(records,sourceSha256,snapshotId),
    ...(parkingReview?{sourceSiteParkingReview:parkingReview}:{}),
    ...(contourReview?{sourceSiteContourReview:contourReview}:{}),
    ...(flangeReview?{sourceFlangeHoleReview:flangeReview}:{}),
    ...(mechanicalDimensionReview?{sourceMechanicalDimensionReview:mechanicalDimensionReview}:{}),
    ...(threadedHoleReview?{sourceThreadedHoleReview:{...threadedHoleReview,...holeGeometryFor(threadedHoleReview.items)}}:{}),
    ...(recessedHoleReview?{sourceRecessedHoleReview:{...recessedHoleReview,...holeGeometryFor(recessedHoleReview.items)}}:{}),
    ...(slotReview?{sourceSlotReview:{...slotReview,...(slotGeometry?{geometryReview:slotGeometry}:{})}}:{}),
    ...(surfaceReview?{sourceSurfaceRoughnessReview:{...surfaceReview,...(surfaceGeometry?{geometryReview:surfaceGeometry}:{})}}:{}),
    ...(weldReview?{sourceWeldReview:{...weldReview,...(weldGeometry?{geometryReview:{...weldGeometry,unitWitness:edgeUnits??null}}:{})}}:{}),
    ...(bendReview?{sourceSheetMetalBendReview:{...bendReview,
      ...(bendGeometry?{geometryReview:{...bendGeometry,unitWitness:edgeUnits??null}}:{}),
      ...(bendScheduleLinks?{scheduleReview:bendScheduleLinks}:{})}}:{}),
  };
}
