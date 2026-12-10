import {cadModelComponentLimit} from '#shared/cad-model-preview';
import {cadReadModelMaterials, type CadSurfaceStyle} from './cadModelMaterials';
import {cadReadModelFaceMaterials} from './cadModelFaceMaterials';
import {cadReadMaterialLibrary} from '../materials/cadMaterialLibrary';
import {cadReadSceneLighting} from '../lighting/cadSceneLighting';
import {cadNormalizeModelObjectName} from './cadModelObjectName';
import {cadCameraPathSchema,type CadCameraPath} from '#shared/cad-camera-path';
import {cadValidateDrawingDocument,type CadDrawingDocument} from '../drawing/cadDrawingDocument';
import {cadValidateObjectAnnotations,type CadDraftObjectAnnotation} from '../drafting/cadDraftObjectAnnotations';
import type { CadModelDocument } from "./cadModelingParameters";
import {cadValidateDraftAnnotations,type CadDraftAnnotation} from '../drafting/cadDraftAnnotations';
import {cadValidateAlignedDimensions,type CadDraftAlignedDimension} from '../drafting/cadDraftDxfDimensions';
import {cadWallDimensionValid,type CadDraftWallDefaults} from './cadDraftShape';

/** Portable parameter document. Native modeling remains the geometry/schema authority. */
export type CadSceneView = "draft" | "model";
export type CadSceneDraftingState={cursor:[number,number];pivotMode:'geometry'|'bounds'|'active'|'cursor'|'individual';annotations?:CadDraftAnnotation[];dimensions?:CadDraftAlignedDimension[];objectAnnotations?:CadDraftObjectAnnotation[];wallDefaults?:CadDraftWallDefaults;drawing?:CadDrawingDocument};
function draftingState(value:unknown):CadSceneDraftingState{
  if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Invalid 2D cursor/pivot settings.');
  const state=value as Record<string,unknown>,cursor=state.cursor;
  if(!Array.isArray(cursor)||cursor.length!==2||![cursor[0],cursor[1]].every(coordinate=>typeof coordinate==='number'&&Number.isFinite(coordinate)&&Math.abs(coordinate)<=100000)||!['geometry','bounds','active','cursor','individual'].includes(state.pivotMode as string))throw new Error('Invalid 2D cursor/pivot settings.');
  const wallDefaults=state.wallDefaults as Partial<CadDraftWallDefaults>|undefined;
  if(wallDefaults!==undefined&&(!wallDefaults||!cadWallDimensionValid(wallDefaults.height)||!cadWallDimensionValid(wallDefaults.thickness)))throw new Error('Invalid 2D wall dimensions.');
  return {cursor:[cursor[0],cursor[1]],pivotMode:state.pivotMode as CadSceneDraftingState['pivotMode'],
    ...(wallDefaults?{wallDefaults:{height:wallDefaults.height!,thickness:wallDefaults.thickness!}}:{}),
    ...(state.drawing!==undefined?{drawing:cadValidateDrawingDocument(state.drawing)}:{}),
    ...(state.annotations!==undefined?{annotations:cadValidateDraftAnnotations(state.annotations)}:{}),
    ...(state.objectAnnotations!==undefined?{objectAnnotations:cadValidateObjectAnnotations(state.objectAnnotations)}:{}),
    ...(state.dimensions!==undefined?{dimensions:cadValidateAlignedDimensions(state.dimensions)}:{})};
}
export type CadScenePresentation = {style: CadSurfaceStyle; shadows: boolean};

export function serializeCadScene(document: CadModelDocument, names: Record<string, string>, projectId: string, view?: CadSceneView, drafting?:CadSceneDraftingState, cameraPath?: CadCameraPath | null, presentation?: CadScenePresentation) {
  const portableDrafting=drafting||document.draftAnnotations?.drawing?{cursor:[0,0] as [number,number],pivotMode:'geometry' as const,...drafting,...(document.draftAnnotations?.drawing?{drawing:document.draftAnnotations.drawing}:{})}:undefined;
  return JSON.stringify({ format: "cedge-cad-scene", version: 1, projectId, document: { parameters: document.parameters, ...(document.source ? { source: document.source } : {}), ...(document.materials ? {materials: document.materials} : {}), ...(document.faceMaterials ? {faceMaterials: document.faceMaterials} : {}), ...(document.materialLibrary ? {materialLibrary: document.materialLibrary} : {}), ...(document.lighting ? {lighting: document.lighting} : {}) }, names, ...(view ? { view } : {}),...(portableDrafting?{drafting:draftingState(portableDrafting)}:{}),
    ...(presentation ? {presentation} : {}),
    ...(cameraPath ? {cameraPath:cadCameraPathSchema.parse(cameraPath)} : {}) }, null, 2);
}

export function parseCadScene(text: string, projectId: string): { document: CadModelDocument; names: Record<string, string>; view?: CadSceneView;drafting?:CadSceneDraftingState;cameraPath?:CadCameraPath;presentation?:CadScenePresentation } {
  if (text.length > 25_000_000) throw new Error("Model file exceeds 25 MB.");
  const value: unknown = JSON.parse(text);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid CEDGE model file.");
  const envelope = value as Record<string, unknown>;
  if (envelope.format !== "cedge-cad-scene" || envelope.version !== 1) throw new Error("Unsupported model file format/version.");
  const document = envelope.document as CadModelDocument | undefined;
  if (!document?.parameters || document.parameters.units !== "m" || !Array.isArray(document.parameters.components)
    || document.parameters.composition !== undefined && document.parameters.composition !== 'assembly'
    || document.parameters.components.length > cadModelComponentLimit(document.source ? undefined : document.parameters.composition)
    || document.parameters.components.some(component => !component || typeof component.id !== 'string')) throw new Error("Invalid model parameters.");
  if (document.source && envelope.projectId !== projectId) throw new Error("Source-linked models must be opened in their original project.");
  const names: Record<string, string> = Object.create(null);
  if (envelope.names && typeof envelope.names === "object" && !Array.isArray(envelope.names)) {
    const raw = envelope.names as Record<string, unknown>;
    for (const component of document.parameters.components) {
      if (!component || typeof component.id !== "string") throw new Error("Invalid component identity.");
      if (typeof raw[component.id] === "string") names[component.id] = cadNormalizeModelObjectName(raw[component.id] as string);
    }
  }
  const {materials: rawMaterials, faceMaterials:rawFaceMaterials, materialLibrary: rawLibrary, lighting: rawLighting, ...portableDocument} = document;
  delete portableDocument.draftAnnotations;
  const materialLibrary = cadReadMaterialLibrary(rawLibrary);
  const lighting = cadReadSceneLighting(rawLighting);
  const materials = cadReadModelMaterials(rawMaterials, document.parameters.components, materialLibrary);
  const faceMaterials = cadReadModelFaceMaterials(rawFaceMaterials, document.parameters.components, materialLibrary);
  const presentation = envelope.presentation as Partial<CadScenePresentation> | undefined;
  if (presentation !== undefined && (!presentation || !['textured', 'shaded', 'monochrome'].includes(presentation.style ?? '')
    || typeof presentation.shadows !== 'boolean')) throw Error('Invalid CAD viewport presentation.');
  return { document:{...portableDocument, ...(materials ? {materials} : {}), ...(faceMaterials ? {faceMaterials} : {}), ...(materialLibrary ? {materialLibrary} : {}), ...(lighting ? {lighting} : {})}, names, ...(envelope.view === "draft" || envelope.view === "model" ? { view: envelope.view } : {}),...(envelope.drafting!==undefined?{drafting:draftingState(envelope.drafting)}:{}),
    ...(presentation ? {presentation: {style: presentation.style!, shadows: presentation.shadows!}} : {}),
    ...(envelope.cameraPath!==undefined?{cameraPath:cadCameraPathSchema.parse(envelope.cameraPath)}:{}) };
}
