import {loadCadMcpEntityGeometryEvidence,type LoadCadMcpEntityGeometryEvidenceInput} from '../native/cadMcpEntityGeometryEvidence';
import {cadDrawingLimits} from './cadDrawingDocument';
import {cadDrawingBlockSourceKey} from './cadDrawingBlockSourceEvidence';
import {cadReadDrawingSourcePolylineGeometry,cadDrawingSourceEvidenceMap,type CadDrawingSourcePolylineEvidence,type CadDrawingSourceEvidenceUnsupported} from './cadDrawingSourceEvidence';

/** Original native definition geometry has its own entity identity. It carries
 * no quantity-row identity or quantity visibility certificate. */
export type CadDrawingSourceNestedPolylineEvidence = Omit<CadDrawingSourcePolylineEvidence,'quantityIds'> & {
  readonly rootInsertHandle:string;
  readonly rootEntityId:string;
  readonly definitionBlockName:string;
  readonly definitionEntityId:string;
};

export async function loadCadDrawingNestedPolylineBlockSourceEvidence(input:LoadCadMcpEntityGeometryEvidenceInput){
  const selection=()=>({
    projectId:input.projectId,file:input.file,binding:input.binding,
    requests:input.requests,entityType:input.entityType,maximumEvidenceBytes:input.maximumEvidenceBytes,rootMetadata:input.rootMetadata,definitionInventory:input.definitionInventory,
  });
  const captured=structuredClone(selection());
  const identity=JSON.stringify(captured),signal=input.signal;
  const current=()=>{
    signal?.throwIfAborted();
    if(JSON.stringify(selection())!==identity)throw Error('Nested source request changed while loading');
  };
  current();
  if((input.entityType??'LWPOLYLINE')!=='LWPOLYLINE'
    ||input.requests.some(request=>(request.entityType??'LWPOLYLINE')!=='LWPOLYLINE')){
    throw Error('Nested source requests must identify LWPOLYLINE definitions');
  }
  const binding=captured.binding;
  if(!Number.isFinite(binding.scaleToMetres)||binding.scaleToMetres<=0
    ||!Number.isInteger(binding.unitsCode)||binding.unitsCode<1||binding.unitsCode>24
    ||!['insunits','project_default','project_source_override'].includes(binding.unitSource)){
    throw Error('Invalid nested polyline source unit binding');
  }
  const result=await loadCadMcpEntityGeometryEvidence({
    ...captured,entityType:'LWPOLYLINE',signal,
    onProgress:(completed,total)=>{
      current();input.onProgress?.(completed,total);current();
    },
  });
  current();
  const polylines=new Map<string,CadDrawingSourceNestedPolylineEvidence>();
  const unsupported=new Map<string,CadDrawingSourceEvidenceUnsupported>();
  const definitions=new Map<string,{json:string;geometry:ReturnType<typeof cadReadDrawingSourcePolylineGeometry>}>();
  let vertices=0;
  for(const [key,record]of result.records){
    current();
    if(record.entityType!==undefined&&record.entityType!=='LWPOLYLINE'){
      throw Error('Nested source geometry must identify an original LWPOLYLINE');
    }
    if(key!==cadDrawingBlockSourceKey(record.rootInsertHandle,record.definitionHandle,record.definitionBlockName)){
      throw Error('Nested polyline member identity changed');
    }
    const prior=definitions.get(record.definitionEntityId);
    if(prior&&prior.json!==record.geometryJson)throw Error('Nested source definition changed across occurrences');
    const geometry=prior?.geometry??cadReadDrawingSourcePolylineGeometry(record.geometryJson);
    if(!prior)definitions.set(record.definitionEntityId,{json:record.geometryJson,geometry});
    if('reason'in geometry){unsupported.set(key,geometry);continue;}
    vertices+=geometry.points.length;
    if(vertices>cadDrawingLimits.vertices)throw Error('Nested source polylines exceed the drawing vertex budget');
    polylines.set(key,Object.freeze({
      ...geometry,handle:record.definitionHandle,entityId:record.definitionEntityId,layer:record.definitionLayer,
      scaleToMetres:binding.scaleToMetres,unitSource:binding.unitSource,
      rootInsertHandle:record.rootInsertHandle,rootEntityId:record.rootEntityId,
      definitionBlockName:record.definitionBlockName,definitionEntityId:record.definitionEntityId,
    }));
  }
  current();
  return Object.freeze({evidenceBytes:result.evidenceBytes,polylines:cadDrawingSourceEvidenceMap(polylines),unsupported:cadDrawingSourceEvidenceMap(unsupported)});
}
