import type {CadDraftAnnotation} from "../drafting/cadDraftAnnotations";
import type {CadDraftAlignedDimension} from "../drafting/cadDraftDxfDimensions";
export type CadModelDraftAnnotations={annotations:CadDraftAnnotation[];dimensions:CadDraftAlignedDimension[];drawing?:import('../drawing/cadDrawingDocument').CadDrawingDocument;objectAnnotations?:import('../drafting/cadDraftObjectAnnotations').CadDraftObjectAnnotation[]};
import type { CadModelComponent, CadModelParameters, CadSourceModelInput } from "./cadModelingContracts";
import type {CadModelMaterials} from './cadModelMaterials';
import type {CadModelFaceMaterials} from './cadModelFaceMaterials';
import type {CadMaterialLibrary} from '../materials/cadMaterialLibrary';
import type {CadSceneLighting} from '../lighting/cadSceneLighting';

export type CadModelDocument={parameters:CadModelParameters;source?:CadSourceModelInput;label?:string;names?:Record<string,string>;draftAnnotations?:CadModelDraftAnnotations;materials?:CadModelMaterials;faceMaterials?:CadModelFaceMaterials;materialLibrary?:CadMaterialLibrary;lighting?:CadSceneLighting};

/** A generated component base is absolute metres; source.base remains an offset from the original source Z. */
export function updateCadModelComponent(document:CadModelDocument,component:CadModelComponent):CadModelDocument{
  const previous=document.parameters.components.find(item=>item.id===component.id);
  if(!previous)return document;
  return {...document,
    parameters:{...document.parameters,components:document.parameters.components.map(item=>item.id===component.id?component:item)},
    ...(document.source?.kind==='wall'&&previous.kind==="wall"&&component.kind==="wall"?{source:{...document.source,
      base:document.source.base+(component.base-previous.base),height:component.height,thickness:component.thickness}}:
      document.source?.kind==='profile_extrusion'&&previous.kind==='profile_extrusion'&&component.kind==='profile_extrusion'?{source:{...document.source,
        base:document.source.base+(component.base-previous.base),height:component.height}}:
      document.source?.kind==='circle_extrusion'&&previous.kind==='primitive'&&previous.primitive==='cylinder'&&component.kind==='primitive'&&component.primitive==='cylinder'?{source:{...document.source,
        base:document.source.base+((component.transform?.location[2]??0)-(component.depth??0)/2)-((previous.transform?.location[2]??0)-(previous.depth??0)/2),height:component.depth!}}:{})};
}
