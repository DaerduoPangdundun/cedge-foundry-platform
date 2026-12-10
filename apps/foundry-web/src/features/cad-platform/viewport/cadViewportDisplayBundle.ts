import {cadCreateViewportTransformPreviewState,type CadViewportMemberPreview} from './cadViewportTransformPreviewState';
import {cadCreateArchitecturalMaterial,cadCreateViewportSurfaceMaterial} from './cadViewportSurfaceMaterial';
import {cadCreateViewportNamedMaterial,cadViewportImageTexture,cadViewportMaterialStudio} from './cadViewportNamedMaterial';
import {cadMaterialChannels} from '../materials/cadMaterialLibrary';
import {cadEmptyLightMask,cadLightMaskHasBits,type CadLightMask} from '../lighting/cadLightLinks';
import type {CadViewportMaterials} from './useCadViewportMaterials';
import type {CadDisplacedMesh} from './cadDisplacementMesh';
import {cadCreateViewportDisplacedGeometry,cadSetViewportDisplacedGeometry,cadViewportRenderGeometry} from './cadViewportDisplacedGeometry';
import {cadBatchViewportMeshes,type CadViewportMeshPart} from './cadViewportMeshBatch';
import {cadCreateMaterialTexture} from './cadViewportMaterialTextures';
import {cadEmptyModelMaterials,type CadMaterialPreset,type CadModelMaterials,type CadObjectMaterial,type CadSurfaceStyle} from '../modeling/cadModelMaterials';
import {cadFaceAtTriangle,cadFaceLayout,type CadFaceLayout} from '#shared/cad-model-preview';
import {cadFaceAssignments,type CadComponentFace,type CadFaceSelection,type CadModelFaceMaterials} from '../modeling/cadModelFaceMaterials';
import {cadDisposeViewportFaceSubset,cadViewportFaceSubset,cadViewportMaterialSpans,cadViewportSelectedFaceSpans} from './cadViewportFaceGeometry';
import {cadPinViewportSurfaceOpacity} from './cadViewportSurfaceOpacity';
import {cadValidateViewportBufferMeshes,cadValidateViewportBufferMeshesAsync} from './cadViewportBufferValidation';
import * as THREE from "three";
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import type { CadModelMesh } from "../modeling/cadModelingContracts";
import {cadComponentMeshId} from "./cadViewportComponentIds";
import {cadDefaultBounds} from "./cadViewportCamera";
import type {CadViewportModel,CadViewportBufferMesh} from "./cadViewportDisplayModel";
import {cadValidateViewportLines,cadValidateViewportLinesAsync} from "./cadViewportLines";
import {cadPopulateViewportLines,cadPopulateViewportLinesAsync,CAD_VIEWPORT_LINE_BATCH_MIN_PARTS} from "./cadViewportLineCollection";
import type {CadViewportLinePointer} from "./cadViewportLinePicking";
import {cadMeshGeometry,cadMeshGeometryAsync,cadBufferMeshGeometry,cadBufferMeshGeometryAsync,cadBufferMeshEdges} from "./cadViewportMeshGeometry";
import {cadPopulateViewportPoints,cadPopulateViewportPointsAsync} from "./cadViewportPointCollection";
import {cadValidateViewportPoints,cadValidateViewportPointsAsync} from "./cadViewportPointValidation";
import {cadViewportBoxMeshAsync,CadViewportMeshBoxQueryInvalidatedError,type CadViewportMeshBoxQueryOptions} from './cadViewportMeshBoxQuery';
import {cadNormalizeViewportBoxRect,cadViewportBoxMesh,type CadViewportBoxRect} from './cadViewportBoxGeometry';
import {cadCreateViewportQueryWork,type CadViewportQueryOptions} from './cadViewportQueryWork';
import {cadCreateViewportTaskYield} from './cadViewportTaskYield';
import {cadCaptureViewportArrayIdentity,cadRunViewportConstruction,cadRunViewportConstructionAsync} from './cadViewportConstruction';
import {cadCreateViewportHighlights} from './cadViewportHighlights';
import {cadBindViewportLightShapes,cadBindViewportLightReceivers,
 type CadViewportLightLinkPresentation,type CadViewportLightUniforms} from './cadViewportLightLinkShader';
import {cadFusedLightObject} from '../lighting/cadLightLinks';
import {cadPickViewportMeshAsync,type CadViewportMeshPickingOptions} from './cadViewportMeshPicking';
export {cadMeshGeometry} from "./cadViewportMeshGeometry";
export {cadDisposeGroup} from "./cadViewportResources";
export type {CadViewportModel} from "./cadViewportDisplayModel";
/** Logical mesh/line targets; batched point identities use the separate pickPoints/availableIds port. */
export type CadViewportTarget=THREE.Mesh|THREE.LineSegments;
export type CadViewportMeshHit={id:string;distance:number;face?:CadComponentFace};
type FaceDraw=THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>;
/** Accepted meshes and independent source segments stay distinct; lines never synthesize faces. */
export function createCadViewportDisplayBundle(lightUniforms?:CadViewportLightUniforms, floatTextureLinear=false){
 let scene=new THREE.Scene(),retired=false;
 let preparedBindingCheck=()=>{},declaredBindingCheck=()=>{};
 const declaredIds=new Set<string>();
 let fusedLightObject:string|undefined;
 const declaredSteps=function*(accepted:CadViewportModel|null):Generator<number,void,void>{
  declaredIds.clear();const parameters=accepted?.parameters,source=parameters?.components,count=source?.length??0,pins:Array<{component:{readonly id:string};id:string}>=[];
  fusedLightObject=parameters?.composition==='assembly'||!count?undefined:count===1?source?.[0].id:cadFusedLightObject;
  for(let index=0;index<count;index++){const component=source![index],id=component.id;declaredIds.add(id);pins.push({component,id});yield 1;}
  declaredBindingCheck=()=>{if(accepted?.parameters!==parameters||parameters?.components!==source||source?.length!==count&&source!==undefined)throw new CadViewportMeshBoxQueryInvalidatedError();for(let index=0;index<pins.length;index++)if(source![index]!==pins[index].component||pins[index].component.id!==pins[index].id)throw new CadViewportMeshBoxQueryInvalidatedError();};
 };
 const aggregate=new THREE.Group(),aggregateEdges=new THREE.Group(),components=new THREE.Group(),componentEdges=new THREE.Group(),lines=new THREE.Group(),highlight=new THREE.Group(),points=new THREE.Group();
 const highlightOwner=cadCreateViewportHighlights(highlight);
 const batches=new THREE.Group();
 const groups=[aggregate,aggregateEdges,components,componentEdges,lines,highlight,points,batches];scene.add(...groups.filter(group=>group!==points&&group!==batches));
 let model:CadViewportModel|null=null,targets:CadViewportTarget[]=[],isolated="",selected="",selection:string[]=[],wire=false,showMeshEdges=true;let bounds=cadDefaultBounds();
 const previewState=cadCreateViewportTransformPreviewState();
 let previewId="",previewMatrix:THREE.Matrix4|null=null,previewIds=new Set<string>();
 const refreshPreview=()=>{const legacy=previewState.legacy();previewId=legacy.id;previewMatrix=legacy.matrix;previewIds=new Set(previewState.ids());};
 let lineDisplay:ReturnType<typeof cadPopulateViewportLines>|null=null;
 let pointDisplay:ReturnType<typeof cadPopulateViewportPoints>|null=null;
 let selectionPresentationFailed=false;
 let meshTargets:THREE.Mesh[]=[],acceptedIds:string[]=[];
 let hidden=new Set<string>(),localSet:ReadonlySet<string>|null=null,effectiveMask:ReadonlySet<string>|null=null;
 // One stable display mask owns every primitive. Null is global, an empty Set
 // deliberately draws nothing, and unhidden Local membership reuses its own Set.
 const refreshMask=()=>{
  if(!hidden.size){effectiveMask=localSet;return;}
  const membership=localSet??acceptedIds,next=new Set<string>();let removed=false;
  for(const id of membership)if(hidden.has(id))removed=true;else next.add(id);
  if(localSet&&!removed){effectiveMask=localSet;return;}
  if(effectiveMask&&effectiveMask.size===next.size&&[...next].every(id=>effectiveMask!.has(id)))return;
  effectiveMask=next;
 };
 const isVisible=(id:string)=>effectiveMask===null||effectiveMask.has(id);
 let queryRevision=0,queryLifetime=new AbortController(),surfaceLifetime=new AbortController();
 const invalidateQuery=()=>{queryRevision++;queryLifetime.abort(new CadViewportMeshBoxQueryInvalidatedError());queryLifetime=new AbortController();};
 let displayRevision=0,cachedRevision=-1,cachedWorld="",cachedVisible:THREE.Box3|null=null;
 const filteredBounds=(requested:readonly string[])=>{
  for(const group of groups)group.updateWorldMatrix(true,false);
  lineDisplay?.syncWorld();
  const wanted=new Set(requested),box=new THREE.Box3();
  for(const target of meshTargets)if(wanted.has(String(target.userData.componentId))&&isVisible(String(target.userData.componentId))){target.updateWorldMatrix(true,false);if(!target.geometry.boundingBox)target.geometry.computeBoundingBox();if(target.geometry.boundingBox)box.union(target.geometry.boundingBox.clone().applyMatrix4(target.matrixWorld));}
  const lineBounds=lineDisplay?.bounds(requested),pointBounds=pointDisplay?.bounds(requested);
  if(lineBounds)box.union(lineBounds);if(pointBounds)box.union(pointBounds);
  return box.isEmpty()?null:box;
 };
 const visibleBounds=()=>{
  if(!model)return null;
  if(!hidden.size&&!localSet&&!previewState.has())return bounds.clone();
  for(const group of groups)group.updateWorldMatrix(true,false);
  const world=groups.map(group=>group.matrixWorld.elements.join(',')).join(';');
  if(cachedRevision!==displayRevision||world!==cachedWorld){cachedVisible=filteredBounds(acceptedIds.filter(isVisible));cachedRevision=displayRevision;cachedWorld=world;}
  return cachedVisible?.clone()??null;
 };
 // Mesh identity is object reference within one accepted model, never its id/content.
 const geometries=new Map<CadModelMesh|CadViewportBufferMesh,{surface:THREE.BufferGeometry;edges:THREE.BufferGeometry}>();
 const duplicateEdges=new WeakMap<THREE.Mesh,THREE.LineSegments>();
 const edgesBySurface=new Map<THREE.BufferGeometry,THREE.BufferGeometry>();
 const ownedGeometries=new Set<THREE.BufferGeometry>(),ownedMaterials=new Set<THREE.Material>();
 const nativeParts:Array<CadViewportMeshPart & {meshId:string; base:THREE.MeshStandardMaterial; baseEdge:THREE.LineBasicMaterial; component:boolean;
   displaced?:CadDisplacedMesh; rendered?:THREE.BufferGeometry;
   layout?:CadFaceLayout;faceAssignments?:Readonly<Record<number,string>>;draws?:Map<string|null,FaceDraw>}>=[];
 const borrowedFaceGeometry=new WeakSet<THREE.BufferGeometry>();
 const faceDraws=new WeakMap<THREE.Mesh,ReadonlyMap<string|null,FaceDraw>>();
 const textures=new Map<CadMaterialPreset,THREE.Texture>();
 let surfaceStyle:CadSurfaceStyle|undefined, assignments=cadEmptyModelMaterials, useBatches=false;
 let namedMaterials:CadViewportMaterials|undefined, uploadedImages=new Map<string,THREE.Texture>(), studio:THREE.Texture|undefined;
 let sceneEnvironment=false, lightLinks:CadViewportLightLinkPresentation|undefined;
 let styledMaterials=new Map<string,THREE.MeshStandardMaterial>(), styledEdge:THREE.LineBasicMaterial|undefined;
 let renderBatches:ReturnType<typeof cadBatchViewportMeshes>=[], drawnInBatches=false, batchedSurfaces=false;
 let selectionOutline:THREE.LineSegments|undefined;
 let faceSelection:CadFaceSelection|undefined,faceOverlay:THREE.Mesh<THREE.BufferGeometry,THREE.MeshBasicMaterial>|undefined;
 let faceOverlayMaterial:THREE.MeshBasicMaterial|undefined,faceMaterials:CadModelFaceMaterials|undefined;
 let displacedMeshes:ReadonlyMap<string,CadDisplacedMesh>|undefined;
 let hasAssignments=false;
 const usesComponents=()=>effectiveMask!==null||previewIds.size>0||Boolean(faceSelection)||Boolean(surfaceStyle &&
  (model?.parameters?.composition==='assembly' || surfaceStyle!=='monochrome'&&hasAssignments));
 const observedGeometry=new WeakSet<THREE.BufferGeometry>(),observedMaterial=new WeakSet<THREE.Material>(),trackedGeometry=new WeakSet<THREE.BufferGeometry>(),trackedMaterial=new WeakSet<THREE.Material>();
 const retirementErrors:unknown[]=[];
 const ownGeometry=<T extends THREE.BufferGeometry>(value:T):T=>{ownedGeometries.add(value);if(!trackedGeometry.has(value)){trackedGeometry.add(value);value.addEventListener('dispose',()=>{observedGeometry.add(value);ownedGeometries.delete(value);});}return value;};
 const ownMaterial=<T extends THREE.Material>(value:T):T=>{ownedMaterials.add(value);if(!trackedMaterial.has(value)){trackedMaterial.add(value);value.addEventListener('dispose',()=>{observedMaterial.add(value);ownedMaterials.delete(value);});}return value;};
 const registerNode=(object:THREE.Object3D)=>{if(object instanceof THREE.Mesh||object instanceof THREE.LineSegments||object instanceof THREE.Points){ownGeometry(object.geometry);for(const material of Array.isArray(object.material)?object.material:[object.material])ownMaterial(material);}};
 const retire=(run:()=>void)=>{try{run();}catch(cause){retirementErrors.push(cause);}};
 const retireGeometry=(geometry:THREE.BufferGeometry)=>retire(()=>borrowedFaceGeometry.has(geometry)
   ?cadDisposeViewportFaceSubset(geometry):geometry.dispose());
 const showBatches=(show:boolean)=>{
  const drawSurfaces=show&&!wire;
  if(drawnInBatches!==show||batchedSurfaces!==drawSurfaces){
   drawnInBatches=show;batchedSurfaces=drawSurfaces;
   for(const batch of renderBatches)for(const {mesh,edge} of batch.members){
    if(drawSurfaces)mesh.layers.disable(0);else mesh.layers.enable(0);
    if(show)edge.layers.disable(0);else edge.layers.enable(0);
   }
  }
  for(const {mesh,edge} of renderBatches){mesh.visible=drawSurfaces;edge.visible=show&&(wire||showMeshEdges);}
 };
 const clearBatches=()=>{
  showBatches(false);
  batches.clear();
  for(const {mesh,edge} of renderBatches){retire(()=>mesh.geometry.dispose());retire(()=>edge.geometry.dispose());}
  renderBatches=[];
 };
 const refreshBatches=()=>{
  clearBatches();
  if(useBatches&&surfaceStyle&&model?.parameters?.composition==='assembly'&&meshTargets.length>=128){
   const visible=nativeParts.filter(part=>part.component&&!part.draws&&isVisible(String(part.mesh.userData.componentId)));
   if(visible.length>=128)renderBatches=cadBatchViewportMeshes(visible,bounds);
   for(const {mesh,edge} of renderBatches){ownGeometry(mesh.geometry);ownGeometry(edge.geometry);batches.add(mesh,edge);}
  }
  if(renderBatches.length){if(batches.parent!==scene)scene.add(batches);}else batches.removeFromParent();
 };
 const clearGroups=()=>{
  // Snapshot before any listener can clear a subtree or a collection fails.
  for(const group of groups)group.traverse(registerNode);for(const target of lineDisplay?.targets??[])registerNode(target);
  const retiringGeometries=[...ownedGeometries],retiringMaterials=[...ownedMaterials];
  // Borrowed overlays detach before their model-owned geometry retires.
  retire(()=>highlightOwner.clear());retire(()=>lineDisplay?.dispose());retire(()=>pointDisplay?.dispose());
  for(const group of groups){const children=[...group.children];retire(()=>group.clear());for(const child of children)if(child.parent===group)child.parent=null;group.children=[];}
  for(const geometry of retiringGeometries)if(!observedGeometry.has(geometry))retireGeometry(geometry);
  for(const material of retiringMaterials)if(!observedMaterial.has(material))retire(()=>material.dispose());
  ownedGeometries.clear();ownedMaterials.clear();geometries.clear();edgesBySurface.clear();
  nativeParts.length=0;renderBatches=[];drawnInBatches=false;batchedSurfaces=false;selectionOutline=undefined;styledMaterials.clear();styledEdge=undefined;
  surfaceStyle=undefined;assignments=cadEmptyModelMaterials;useBatches=false;hasAssignments=false;
  faceSelection=undefined;faceOverlay=undefined;faceOverlayMaterial=undefined;faceMaterials=undefined;displacedMeshes=undefined;
  for(const texture of textures.values())retire(()=>texture.dispose());
  textures.clear();
  for(const texture of uploadedImages.values())retire(()=>texture.dispose());
  uploadedImages.clear();namedMaterials=undefined;sceneEnvironment=false;lightLinks=undefined;
  if(studio){const environment=studio;retire(()=>environment.dispose());studio=undefined;}
 };
 const append=(part:CadModelMesh|CadViewportBufferMesh,group:THREE.Group,edgeGroup:THREE.Group,cached:{surface:THREE.BufferGeometry;edges:THREE.BufferGeometry})=>{
  const material=ownMaterial(cadCreateViewportSurfaceMaterial('positions' in part?part.surfaceOpacity:undefined));
  cadBindViewportLightShapes(material,lightUniforms);
  const mesh=new THREE.Mesh(cached.surface,material);mesh.userData.componentId='positions' in part?part.id:cadComponentMeshId(part.id,declaredIds);group.add(mesh);
  mesh.userData.cadLightObjectId=fusedLightObject??mesh.userData.componentId;
  const edgeMaterial=ownMaterial(new THREE.LineBasicMaterial({color:0x393939,transparent:true,opacity:.75,depthTest:true}));
  const edge=new THREE.LineSegments(cached.edges,edgeMaterial);edge.userData.componentId=mesh.userData.componentId;edgeGroup.add(edge);duplicateEdges.set(mesh,edge);
  if(!('positions' in part)){
   const component=group===components;
   const layout=component&&cadFaceLayout(part.faceLayout,part.triangles.length)?part.faceLayout:undefined;
   if(layout)mesh.userData.cadFaceLayout=layout;
   mesh.userData.cadNativeMeshId=part.id;
   nativeParts.push({mesh,edge,meshId:part.id,base:material,baseEdge:edgeMaterial,component,layout});
  }
  return mesh;
 };
 const add=(part:CadModelMesh|CadViewportBufferMesh,group:THREE.Group,edgeGroup:THREE.Group)=>{
  let cached=geometries.get(part);
  if(!cached){const surface=ownGeometry('positions' in part?cadBufferMeshGeometry(part):cadMeshGeometry(part)),edges=ownGeometry('positions' in part&&part.edgeIndices!==undefined?cadBufferMeshEdges(surface,part.edgeIndices):new THREE.EdgesGeometry(surface,24));cached={surface,edges};geometries.set(part,cached);edgesBySurface.set(surface,edges);}
  return append(part,group,edgeGroup,cached);
 };
 const addAsync=async(part:CadModelMesh|CadViewportBufferMesh,group:THREE.Group,edgeGroup:THREE.Group,options:CadViewportQueryOptions)=>{
  let cached=geometries.get(part);
  if(!cached){const surface=ownGeometry(await ('positions' in part?cadBufferMeshGeometryAsync(part,options):cadMeshGeometryAsync(part,options)));options.assertCurrent?.();if(options.signal?.aborted)throw options.signal.reason;
   const edges=ownGeometry('positions' in part&&part.edgeIndices!==undefined?cadBufferMeshEdges(surface,part.edgeIndices):new THREE.EdgesGeometry(surface,24));cached={surface,edges};geometries.set(part,cached);edgesBySurface.set(surface,edges);}
  return append(part,group,edgeGroup,cached);
 };
 const present=()=>{const individual=usesComponents();aggregate.visible=!individual&&!wire;aggregateEdges.visible=!individual&&(wire||showMeshEdges);components.visible=individual&&!wire;componentEdges.visible=individual&&(wire||showMeshEdges);highlight.visible=!faceSelection;for(const object of [...components.children,...componentEdges.children])object.visible=isVisible(String(object.userData.componentId));for(const object of highlight.children)if(object instanceof THREE.Mesh)(object.material as THREE.MeshBasicMaterial).wireframe=wire;
  if(!wire&&displacedMeshes?.size)for(const part of nativeParts)if(part.rendered)part.edge.visible=false;
  showBatches(individual&&previewIds.size===0);
  if(selectionOutline)selectionOutline.visible=previewIds.size===0;
  lineDisplay?.present(effectiveMask,previewId,previewMatrix);
  pointDisplay?.present(effectiveMask,previewId,previewMatrix);
  for(const object of [...components.children,...componentEdges.children,...highlight.children]){const preview=previewState.copyTo(String(object.userData.componentId),object.matrix);object.matrixAutoUpdate=!preview;if(!preview){object.position.set(0,0,0);object.rotation.set(0,0,0);object.scale.set(1,1,1);object.updateMatrix();}object.matrixWorldNeedsUpdate=true;}scene.updateMatrixWorld(true);
 };
 return {
  roots:()=>groups as readonly THREE.Group[],
  assertPreparedCurrent(){if(retired)throw Error('CAD prepared display was retired.');preparedBindingCheck();declaredBindingCheck();},
  takeRetirementErrors(){return retirementErrors.splice(0);},
  /** Reparent complete candidate roots only; preserve non-owner scene children. */
  attach(target:THREE.Scene,replacing:readonly THREE.Group[]=[]){
   const presentRoots=groups.filter(group=>group.parent===scene),before=[...target.children],oldRoles=new Map(replacing.map((group,index)=>[group,index]));
   const nextRoots=new Set(presentRoots),inserted=new Set<THREE.Group>(),ordered:THREE.Object3D[]=[];
   for(const child of before){const role=oldRoles.get(child as THREE.Group);if(role===undefined)ordered.push(child);else{const next=groups[role];if(nextRoots.has(next)){ordered.push(next);inserted.add(next);}}}
   for(const group of presentRoots)if(!inserted.has(group))ordered.push(group);
   const staging=scene;
   // Publish parent/child facts without arbitrary listeners observing half a swap.
   // All arrays are prepared before these bounded owner-root assignments.
   const detached=staging.children.filter(child=>!nextRoots.has(child as THREE.Group));
   for(const group of replacing)if(group.parent===target)group.parent=null;
   staging.children=detached;for(const group of presentRoots)group.parent=target;
   target.children=ordered;scene=target;
   return ()=>{
    for(const group of replacing)if(before.includes(group)){retire(()=>group.dispatchEvent({type:'removed'}));retire(()=>target.dispatchEvent({type:'childremoved',child:group}));}
    for(const group of presentRoots){retire(()=>group.dispatchEvent({type:'added'}));retire(()=>target.dispatchEvent({type:'childadded',child:group}));}
   };

  },
  async buildModelAsync(accepted:CadViewportModel|null,options:CadViewportQueryOptions={}){
   const nested={...options,yield:options.yield??cadCreateViewportTaskYield()},work=cadCreateViewportQueryWork(nested,()=>{},[],'scene');work.check();if(accepted===model)return false;
   if(model)throw Error('CAD display preparation requires an empty bundle.');
   if(accepted){
    const parts=accepted.parts,components=accepted.componentMeshes,buffers=accepted.bufferMeshes,linesInput=accepted.lineSegments,pointsInput=accepted.pointSets,boundsInput=accepted.geometry.boundsMetres,boundsValues=boundsInput.length===6?[...boundsInput]:[],pins:Array<()=>void>=[];
    const containers=[parts,components,buffers,linesInput,pointsInput],lengths=containers.map(value=>value?.length);
    const rootCurrent=()=>{if(accepted.parts!==parts||accepted.componentMeshes!==components||accepted.bufferMeshes!==buffers||accepted.lineSegments!==linesInput||accepted.pointSets!==pointsInput||containers.some((value,index)=>value?.length!==lengths[index])||accepted.geometry.boundsMetres!==boundsInput||boundsInput.length!==boundsValues.length||boundsInput.some((value,index)=>value!==boundsValues[index]))throw new CadViewportMeshBoxQueryInvalidatedError();};
    // Build only metadata pins cooperatively. The final seal is a synchronous
    // O(parts) metadata pass, never another vertex/index scan.
    await work.pause({phase:'query',stage:'collect',processed:0,total:(buffers?.length??0)});
    for(let index=0;index<(buffers?.length??0);index++){
     work.check();rootCurrent();const part=buffers![index],id=part.id;
     const views=(['positions','indices','normals','edgeIndices'] as const).map(key=>{const view=part[key],buffer=view?.buffer;return{key,view,buffer,offset:view?.byteOffset,bytes:view?.byteLength,length:view?.length,bufferBytes:buffer?.byteLength,resizable:buffer instanceof ArrayBuffer?(buffer as ArrayBuffer&{resizable?:boolean}).resizable:undefined};});
     const opacity=cadPinViewportSurfaceOpacity(()=>part.surfaceOpacity);pins.push(()=>{opacity();if(buffers![index]!==part||part.id!==id)throw new CadViewportMeshBoxQueryInvalidatedError();for(const pin of views){const view=part[pin.key];if(view!==pin.view||view?.buffer!==pin.buffer||view?.byteOffset!==pin.offset||view?.byteLength!==pin.bytes||view?.length!==pin.length||pin.buffer?.byteLength!==pin.bufferBytes||pin.buffer instanceof ArrayBuffer&&(pin.buffer as ArrayBuffer&{resizable?:boolean}).resizable!==pin.resizable)throw new CadViewportMeshBoxQueryInvalidatedError();if(pin.buffer instanceof ArrayBuffer){try{new Uint8Array(pin.buffer);}catch{throw new CadViewportMeshBoxQueryInvalidatedError();}}}});
     if(work.due())await work.pause({phase:'query',stage:'collect',processed:index+1,total:buffers!.length});
    }
    preparedBindingCheck=()=>{rootCurrent();for(const pin of pins)pin();};
   }
   await cadRunViewportConstructionAsync(declaredSteps(accepted),nested);
   if(accepted){await cadValidateViewportBufferMeshesAsync(accepted,nested);await cadValidateViewportLinesAsync(accepted,nested);await cadValidateViewportPointsAsync(accepted,nested);}work.check();model=accepted;
   if(accepted){
    let processed=0;const total=accepted.parts.length+accepted.componentMeshes.length+(accepted.bufferMeshes?.length??0);
    for(const part of accepted.parts){work.check();await addAsync(part,aggregate,aggregateEdges,nested);processed++;if(work.due(32))await work.pause({phase:'query',stage:'collect',processed,total});}
    for(const part of accepted.componentMeshes){work.check();targets.push(await addAsync(part,components,componentEdges,nested));processed++;if(work.due(32))await work.pause({phase:'query',stage:'collect',processed,total});}
    for(const part of accepted.bufferMeshes??[]){work.check();await addAsync(part,aggregate,aggregateEdges,nested);targets.push(await addAsync(part,components,componentEdges,nested));processed++;if(work.due(32))await work.pause({phase:'query',stage:'collect',processed,total});}
    lineDisplay=await cadPopulateViewportLinesAsync(lines,accepted.lineSegments??[],nested);
    for(let i=0;i<lineDisplay.targets.length;i++){work.check();registerNode(lineDisplay.targets[i]);targets.push(lineDisplay.targets[i]);if(work.due())await work.pause({phase:'query',stage:'collect',processed:i+1,total:lineDisplay.targets.length});}
    const pendingNodes:THREE.Object3D[]=[lines];while(pendingNodes.length){work.check();const node=pendingNodes.pop()!;registerNode(node);for(const child of node.children)pendingNodes.push(child);if(work.due())await work.pause({phase:'query',stage:'collect',processed:0,total:0});}
    const b=accepted.geometry.boundsMetres;bounds=new THREE.Box3(new THREE.Vector3(b[0],b[1],b[2]),new THREE.Vector3(b[3],b[4],b[5]));
    if(accepted.pointSets?.length){scene.add(points);pointDisplay=await cadPopulateViewportPointsAsync(points,accepted.pointSets,nested);points.traverse(registerNode);}
   }
   const unique=new Set<string>();
   for(let i=0;i<targets.length;i++){work.check();const target=targets[i];if(target instanceof THREE.Mesh)meshTargets.push(target);unique.add(String(target.userData.componentId));if(work.due())await work.pause({phase:'query',stage:'collect',processed:i+1,total:targets.length});}
   if(pointDisplay)for(const id of pointDisplay.ids){work.check();unique.add(id);if(work.due())await work.pause({phase:'query',stage:'collect',processed:unique.size,total:0});}
   acceptedIds=[];for(const id of unique){acceptedIds.push(id);if(work.due())await work.pause({phase:'query',stage:'output',processed:acceptedIds.length,total:unique.size});}
   // Fresh nodes already have identity transforms and global membership. Avoid a
   // second unbounded presentation walk before detached preparation completes.
   aggregate.visible=!wire;aggregateEdges.visible=true;components.visible=false;componentEdges.visible=false;work.check();preparedBindingCheck();declaredBindingCheck();return true;
  },
  setModel(accepted:CadViewportModel|null){
  if(accepted===model)return false;cadRunViewportConstruction(declaredSteps(accepted));if(accepted){const buffers=accepted.bufferMeshes,rootPin=cadCaptureViewportArrayIdentity(()=>[accepted.parts,accepted.componentMeshes,accepted.bufferMeshes,accepted.lineSegments,accepted.pointSets,accepted.geometry.boundsMetres]);const pins=(buffers??[]).map((part,index)=>{const opacity=cadPinViewportSurfaceOpacity(()=>part.surfaceOpacity),id=part.id,arrays=cadCaptureViewportArrayIdentity(()=>[part.positions,part.indices,part.normals,part.edgeIndices],true);return()=>{opacity();if(buffers![index]!==part||part.id!==id)throw new CadViewportMeshBoxQueryInvalidatedError();arrays();};});preparedBindingCheck=()=>{rootPin();for(const pin of pins)pin();};}if(accepted){cadValidateViewportBufferMeshes(accepted);cadValidateViewportLines(accepted);cadValidateViewportPoints(accepted);}localSet=null;effectiveMask=null;invalidateQuery();displayRevision++;clearGroups();model=accepted;targets=[];meshTargets=[];acceptedIds=[];hidden=new Set();lineDisplay=null;pointDisplay=null;isolated="";selected="";selection=[];previewState.clear();refreshPreview();
  if(accepted){for(const part of accepted.parts)add(part,aggregate,aggregateEdges);for(const part of accepted.componentMeshes)targets.push(add(part,components,componentEdges));for(const part of accepted.bufferMeshes??[]){add(part,aggregate,aggregateEdges);targets.push(add(part,components,componentEdges));}lineDisplay=cadPopulateViewportLines(lines,accepted.lineSegments??[]);lines.traverse(registerNode);for(const target of lineDisplay.targets){registerNode(target);targets.push(target);}const b=accepted.geometry.boundsMetres;bounds=new THREE.Box3(new THREE.Vector3(b[0],b[1],b[2]),new THREE.Vector3(b[3],b[4],b[5]));}else bounds=cadDefaultBounds();
  if(accepted?.pointSets?.length){scene.add(points);pointDisplay=cadPopulateViewportPoints(points,accepted.pointSets);points.traverse(registerNode);}else points.removeFromParent();
  meshTargets=targets.filter((target):target is THREE.Mesh=>target instanceof THREE.Mesh);acceptedIds=Array.from(new Set([...targets.map(target=>String(target.userData.componentId)),...(pointDisplay?.ids??[])]));
  refreshMask();scene.updateMatrixWorld(true);present();return true;
 },select(id:string,ids?:readonly string[],force=false){
  const requested=new Set(ids??(id?[id]:[])),valid=targets.filter(target=>requested.has(String(target.userData.componentId)));
  const next=acceptedIds.filter(value=>requested.has(value)&&!hidden.has(value)),active=acceptedIds.includes(id)?id:"";
  if(!force&&!selectionPresentationFailed&&selected===active&&JSON.stringify(selection)===JSON.stringify(next))return;
  // A fallible overlay build must not turn the cached selection into a no-op
  // on retry. Publish successful presentation only after all owners flush.
  selectionPresentationFailed=true;
  selected=active;selection=next;highlightOwner.clear();selectionOutline=undefined;
  pointDisplay?.setSelection(next);
  const visible=valid.filter(target=>isVisible(String(target.userData.componentId)));
  const selectedLines=visible.filter((target):target is THREE.LineSegments=>target instanceof THREE.LineSegments);
  const batchHighlights=selectedLines.length>=CAD_VIEWPORT_LINE_BATCH_MIN_PARTS;
  const manySolids=useBatches&&model?.parameters?.composition==='assembly'&&visible.length-selectedLines.length>100;
  const selectedEdges:THREE.BufferGeometry[]=[];
  for(const target of visible){
   const color=target.userData.componentId===active?0xe89736:0xd9ae62;
   if(target instanceof THREE.LineSegments){
    if(batchHighlights)continue;
    const line=new THREE.LineSegments(highlightOwner.borrowGeometry(target.geometry),ownMaterial(new THREE.LineBasicMaterial({color,depthTest:true,depthWrite:false,transparent:true,opacity:.95,toneMapped:false})));
    line.userData.componentId=target.userData.componentId;line.renderOrder=12;highlight.add(line);continue;
   }
   const edges=edgesBySurface.get(target.geometry)!;
   if(manySolids&&target.userData.componentId!==active){selectedEdges.push(edges);continue;}
   const surface=new THREE.Mesh(highlightOwner.borrowGeometry(target.geometry),ownMaterial(new THREE.MeshBasicMaterial({color,transparent:true,opacity:.055,depthWrite:false,depthTest:true,polygonOffset:true,polygonOffsetFactor:-1,side:THREE.DoubleSide,wireframe:wire})));surface.userData.componentId=target.userData.componentId;highlight.add(surface);
   const outline=new THREE.LineSegments(highlightOwner.borrowGeometry(edges),ownMaterial(new THREE.LineBasicMaterial({color,depthTest:true,depthWrite:false,transparent:true,opacity:.95,toneMapped:false})));outline.userData.componentId=target.userData.componentId;outline.renderOrder=12;highlight.add(outline);
  }
  if(selectedEdges.length){
   const geometry=mergeGeometries(selectedEdges);
   if(geometry){
    selectionOutline=new THREE.LineSegments(ownGeometry(geometry),ownMaterial(new THREE.LineBasicMaterial({color:0xd9ae62,depthWrite:false,transparent:true,opacity:.95,toneMapped:false})));
    selectionOutline.renderOrder=12;highlight.add(selectionOutline);
   }
  }
  // Recreate lightweight marker draws after mesh overlays so transparent equal-depth
  // object-id ties retain the original order; model-owned GPU buffers stay alive.
  lineDisplay?.setSelection(selectedLines.map(target=>String(target.userData.componentId)),active,batchHighlights,true);
  present();selectionPresentationFailed=false;
 },
 selectFaces(next?:CadFaceSelection){
  if(next===faceSelection)return;
  const wasIndividual=usesComponents();
  faceSelection=next;
  if(faceOverlay){
   faceOverlay.removeFromParent();
   retireGeometry(faceOverlay.geometry);
   faceOverlay=undefined;
  }
  const part=next&&nativeParts.find(item=>item.component&&item.mesh.userData.componentId===next.id&&item.layout?.stamp===next.stamp);
  const layout=part?.displaced?.faceLayout??part?.layout;
  if(next&&part&&layout&&next.faces.length){
   const geometry=cadViewportFaceSubset(cadViewportRenderGeometry(part.mesh),cadViewportSelectedFaceSpans(layout,next.faces));
   if(geometry){
    borrowedFaceGeometry.add(ownGeometry(geometry));
    faceOverlayMaterial??=ownMaterial(new THREE.MeshBasicMaterial({color:0xffaa4d,transparent:true,opacity:.45,
     depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2,toneMapped:false,side:THREE.DoubleSide}));
    faceOverlay=new THREE.Mesh(geometry,faceOverlayMaterial);
    faceOverlay.name='CAD selected faces';
    faceOverlay.renderOrder=2;
    part.mesh.add(faceOverlay);
   }
  }
  if(wasIndividual!==usesComponents())invalidateQuery();
  displayRevision++;
  present();
 },
 surfaceStyle(style:CadSurfaceStyle|undefined, materials:CadModelMaterials=cadEmptyModelMaterials, batching=false, named?:CadViewportMaterials, environment=false,
  links?:CadViewportLightLinkPresentation, faces?:CadModelFaceMaterials, displacement?:ReadonlyMap<string,CadDisplacedMesh>){
  batching=Boolean(style&&batching);
  if(surfaceStyle===style&&assignments===materials&&useBatches===batching&&namedMaterials===named&&sceneEnvironment===environment&&lightLinks===links&&faceMaterials===faces&&displacedMeshes===displacement)return false;
  const wasIndividual=usesComponents();
  surfaceStyle=style;assignments=materials;faceMaterials=faces;useBatches=batching;displacedMeshes=displacement;
  hasAssignments=Object.keys(materials).length>0||Object.values(faces??{}).some(part=>Object.keys(part.faces).length>0);
  namedMaterials=named;sceneEnvironment=environment;lightLinks=links;
  clearBatches();
  const nextMaterials=new Map<string,THREE.MeshStandardMaterial>();
  const nextImages=new Map<string,THREE.Texture>();
  let refreshFaceOverlay=false;
  let changedRenderGeometry=false;
  let studioUsed=false;
  const ownVariant=(material:THREE.MeshStandardMaterial, receivers:CadLightMask)=>{
   cadBindViewportLightShapes(material,lightUniforms);
   if(links&&cadLightMaskHasBits(receivers))cadBindViewportLightReceivers(material,links.uniforms,{value:new Uint32Array(receivers)});
   return ownMaterial(material);
  };
  if(style&&!styledEdge)styledEdge=ownMaterial(new THREE.LineBasicMaterial({color:0x302e2a,transparent:true,opacity:.84,depthTest:true,depthWrite:false,toneMapped:false}));
  const materialFor=(base:THREE.MeshStandardMaterial,finish:CadObjectMaterial|undefined,receivers:CadLightMask)=>{
   if(!style)return base;
    const preset=finish&&'preset' in finish?finish:undefined;
    const custom=finish&&'materialId' in finish?named?.get(finish.materialId):undefined;
    const styleKey=custom?`${style}:${environment}:${custom.key}`:JSON.stringify([style,preset?.preset,preset?.tint,style==='textured'?preset?.scale:1]);
    const key=cadLightMaskHasBits(receivers)?`${styleKey}:receivers:${receivers}`:styleKey;
    let variant=nextMaterials.get(key);
    if(!variant){
     variant=styledMaterials.get(key);
     if(custom){
      if(!environment){studioUsed=true;studio??=cadViewportMaterialStudio();}
      const textureFor=(image:NonNullable<typeof custom.images.baseColor>,color:boolean)=>{
       const imageKey=`${image.key}:${color&&!(image.pixels.rgba instanceof Float32Array)}`;
       const texture=nextImages.get(imageKey)??uploadedImages.get(imageKey)??cadViewportImageTexture(image.pixels,color,floatTextureLinear);
       nextImages.set(imageKey,texture);
       return texture;
      };
      const maps=style==='textured'?Object.fromEntries(cadMaterialChannels.flatMap(channel=>{
       const image=custom.images[channel];
       return image?[[channel,textureFor(image,channel==='baseColor')]] as const:[];
      })):{};
      const graph=custom.graph;
      const graphMaps=graph?.images.map((image,index)=>image&&textureFor(image,graph.program.textures[index].space==='srgb'));
      variant??=ownVariant(cadCreateViewportNamedMaterial(custom.surface,maps,environment?null:studio!,graph&&graphMaps?{program:graph.program,textures:graphMaps}:undefined),receivers);
     }else if(!variant){
      let texture:THREE.Texture|undefined;
      if(style==='textured'&&preset&&preset.preset!=='glass'){
       texture=textures.get(preset.preset)??cadCreateMaterialTexture(preset.preset);
       textures.set(preset.preset,texture);
      }
      variant=ownVariant(cadCreateArchitecturalMaterial(style,preset,texture),receivers);
     }
     nextMaterials.set(key,variant);
    }
    return variant;
  };
  const applySurface=(draw:FaceDraw,material:THREE.MeshStandardMaterial)=>{
   draw.material=material;
   draw.castShadow=Boolean(style&&!material.transparent&&!(material instanceof THREE.MeshPhysicalMaterial&&material.transmission>0));
   draw.receiveShadow=Boolean(style);
  };
  for(const part of nativeParts){
   const id=String(part.mesh.userData.componentId);
   const masks=links?.index.masks(String(part.mesh.userData.cadLightObjectId)), receivers=masks?.receivers??cadEmptyLightMask;
   const finish=part.component&&style!=='monochrome'&&Object.hasOwn(materials,id)?materials[id]:undefined;
   const material=materialFor(part.base,finish,receivers);
   const mapped=part.component&&style&&style!=='monochrome'?cadFaceAssignments(faces?.[id],part.layout):undefined;
   const active=mapped&&Object.keys(mapped).length?mapped:undefined;
   const nextDisplaced=part.component&&style&&style!=='monochrome'?displacement?.get(part.meshId):undefined;
   const shapeChanged=part.displaced!==nextDisplaced;
   if(part.faceAssignments!==active||shapeChanged){
    for(const draw of part.draws?.values()??[]){
     draw.removeFromParent();
     if(draw.geometry!==part.rendered)retireGeometry(draw.geometry);
    }
    part.draws=undefined;
    faceDraws.delete(part.mesh);
    part.faceAssignments=active;
    if(shapeChanged){
     changedRenderGeometry=true;
     if(faceSelection?.id===id&&faceOverlay){
      faceOverlay.removeFromParent();retireGeometry(faceOverlay.geometry);faceOverlay=undefined;refreshFaceOverlay=true;
     }
     if(part.rendered)retireGeometry(part.rendered);
     part.displaced=nextDisplaced;
     part.rendered=nextDisplaced&&ownGeometry(cadCreateViewportDisplacedGeometry(nextDisplaced));
     cadSetViewportDisplacedGeometry(part.mesh,part.rendered);
     part.mesh.userData.cadRenderFaceLayout=nextDisplaced?.faceLayout;
    }
    const layout=part.displaced?.faceLayout??part.layout;
    if(active&&layout||part.rendered){
     const draws=new Map<string|null,FaceDraw>();
     const slices=active&&layout?cadViewportMaterialSpans(layout,active):new Map([[null,undefined]]);
     for(const [slot,spans] of slices){
      const geometry=spans?cadViewportFaceSubset(cadViewportRenderGeometry(part.mesh),spans):part.rendered;
      if(!geometry)continue;
      if(spans)borrowedFaceGeometry.add(ownGeometry(geometry));
      const draw=new THREE.Mesh(geometry,material);
      draw.name=part.rendered?'CAD displaced surface':'CAD face material';
      draw.userData.componentId=id;
      draw.userData.cadLightObjectId=part.mesh.userData.cadLightObjectId;
      part.mesh.add(draw);
      draws.set(slot,draw);
     }
     if(draws.size){part.draws=draws;faceDraws.set(part.mesh,draws);}
    }
    if(part.draws)part.mesh.layers.disable(0);
    else part.mesh.layers.enable(0);
   }
   part.mesh.userData.cadShadowBlockerMask=masks?.blockers??cadEmptyLightMask;
   part.mesh.userData.cadLightReceiverMask=receivers;
   applySurface(part.mesh,material);
   if(part.draws){
    part.mesh.castShadow=false;
    for(const [slot,draw] of part.draws){
     draw.userData.cadShadowBlockerMask=masks?.blockers??cadEmptyLightMask;
     draw.userData.cadLightReceiverMask=receivers;
     applySurface(draw,slot===null?material:materialFor(part.base,{materialId:slot},receivers));
    }
   }
   part.edge.material=style&&styledEdge?styledEdge:part.baseEdge;
  }
  for(const [key,material] of styledMaterials)if(!nextMaterials.has(key))retire(()=>material.dispose());
  styledMaterials=nextMaterials;
  for(const [key,texture] of uploadedImages)if(!nextImages.has(key))retire(()=>texture.dispose());
  uploadedImages=nextImages;
  if(studio&&!studioUsed){const environment=studio;retire(()=>environment.dispose());studio=undefined;}
  refreshBatches();
  surfaceLifetime.abort(new CadViewportMeshBoxQueryInvalidatedError());surfaceLifetime=new AbortController();
  if(changedRenderGeometry||wasIndividual!==usesComponents())invalidateQuery();
  displayRevision++;
  if(refreshFaceOverlay){const selectedFaces=faceSelection;faceSelection=undefined;this.selectFaces(selectedFaces);}
  present();
  return true;
 },
 displayRevision:()=>displayRevision,
 setLocalIds(ids:ReadonlySet<string>|null){
  const available=new Set(acceptedIds);
  if(ids&&[...ids].some(id=>!available.has(id)))return false;
  if(ids===null&&localSet===null||ids&&localSet&&ids.size===localSet.size&&[...ids].every(id=>localSet!.has(id)))return false;
  invalidateQuery();displayRevision++;localSet=ids?new Set(ids):null;refreshMask();isolated=localSet?.size===1?[...localSet][0]:"";if(useBatches)refreshBatches();
  this.select(selected,selection,true);return true;
 },
 allIds:():readonly string[]=>acceptedIds,
 localIds:():readonly string[]|null=>localSet?[...localSet]:null,
 isolate(id?:string){this.setLocalIds(id&&acceptedIds.includes(id)?new Set([id]):null);},
 /** Ephemeral visibility of accepted display IDs only; native hidden/unrepresented leaves are not admitted. */
 setHidden(ids:readonly string[]){if(!ids.length&&!hidden.size)return false;const allowed=new Set(acceptedIds),next=new Set(ids.filter(id=>allowed.has(id)));if(next.size===hidden.size&&[...next].every(id=>hidden.has(id)))return false;invalidateQuery();displayRevision++;hidden=next;refreshMask();if(useBatches)refreshBatches();this.select(selected,selection,true);return true;},
 meshEdges(value:boolean){if(showMeshEdges===value)return;showMeshEdges=value;present();},
 wire(value:boolean){if(wire===value)return;wire=value;surfaceLifetime.abort(new CadViewportMeshBoxQueryInvalidatedError());surfaceLifetime=new AbortController();present();},bounds:()=>bounds.clone(),
 visibleBounds,
 clippingBounds(){
  const display=localSet||hidden.size?visibleBounds()??cadDefaultBounds():bounds.clone();
  if(!localSet&&!hidden.size&&previewState.has()){const preview=filteredBounds([...previewIds]);if(preview)display.union(preview);}
  if(displacedMeshes?.size)for(const part of nativeParts){
   const shaped=part.rendered?.boundingBox;
   if(shaped&&isVisible(String(part.mesh.userData.componentId))){part.mesh.updateWorldMatrix(true,false);display.union(shaped.clone().applyMatrix4(part.mesh.matrixWorld));}
  }
  return display;
 },
 selectedBounds(){return filteredBounds(selection.filter(isVisible));},
 selectedOrbitCenter(){
  const wanted=new Set(selection.filter(isVisible));
  if(!model||!wanted.size)return null;
  for(const group of groups)group.updateWorldMatrix(true,false);
  lines.updateWorldMatrix(true,true);
  lineDisplay?.syncWorld();
  const byId=new Map<string,THREE.Box3>();
  const merge=(id:string,box:THREE.Box3|null)=>{
   if(!box||box.isEmpty())return;
   const prior=byId.get(id);
   if(prior)prior.union(box);else byId.set(id,box);
  };
  // One scene pass reuses the admitted local boxes, including detached line proxies.
  for(const target of [...meshTargets,...(lineDisplay?.targets??[])]){
   const id=String(target.userData.componentId);
   if(!wanted.has(id))continue;
   if(target instanceof THREE.Mesh)target.updateWorldMatrix(true,false);
   if(!target.geometry.boundingBox)target.geometry.computeBoundingBox();
   merge(id,target.geometry.boundingBox?.clone().applyMatrix4(target.matrixWorld)??null);
  }
  // The point collection already has an indexed ID -> cached range-box lookup.
  for(const id of wanted)merge(id,pointDisplay?.bounds([id])??null);
  const mean=new THREE.Vector3(),center=new THREE.Vector3();
  let count=0;
  for(const box of byId.values()){
   box.getCenter(center);
   if(!center.toArray().every(Number.isFinite))return null;
   count++;
   mean.addScaledVector(center.clone().sub(mean),1/count);
  }
  return count&&mean.toArray().every(Number.isFinite)?mean:null;
 },
 borrowDuplicateParts:(ids:readonly string[])=>{const wanted=new Set(ids);if(!ids.length||ids.length>100||wanted.size!==ids.length)throw Error('Invalid duplicate source membership.');const parts=meshTargets.filter(surface=>wanted.has(String(surface.userData.componentId))).map(surface=>{const edges=duplicateEdges.get(surface);if(!edges)throw Error('Missing duplicate source edges.');return {surface,edges};});if(ids.some(id=>!parts.some(part=>part.surface.userData.componentId===id)))throw Error('Duplicate source is unavailable.');return parts;},
 meshTargets:()=>localSet||hidden.size?meshTargets.filter(target=>isVisible(String(target.userData.componentId))):meshTargets,
 /** The render camera uses accepted, visible solids and authored materials even in wire or monochrome view. */
 renderTargets(): readonly THREE.Mesh[] {
  if (retired || !model) return [];
  const root = usesComponents() || hasAssignments || model.parameters?.composition === 'assembly' ? components : aggregate;
  return root.children.filter((target): target is THREE.Mesh => target instanceof THREE.Mesh && isVisible(String(target.userData.componentId)));
 },
 /** Opaque geometric prepass uses the current base surface role even in wire view. */
 depthTargets():readonly (THREE.Mesh|THREE.LineSegments|THREE.Points)[]{
  if(retired||!model)return [];
  const individual=usesComponents(),root=individual?components:aggregate;
  const output:(THREE.Mesh|THREE.LineSegments|THREE.Points)[]=[];
  let parent:THREE.Object3D|null=root.parent;
  while(parent){if(!parent.visible)return [];parent=parent.parent;}
  if(root.visible||wire){
   for(const target of root.children){
    if(!(target instanceof THREE.Mesh)||!target.visible||!isVisible(String(target.userData.componentId)))continue;
    const draws=faceDraws.get(target);
    if(!draws&&batchedSurfaces&&!target.layers.isEnabled(0))continue;
    for(const draw of draws?.values()??[target]){
     const materials=Array.isArray(draw.material)?draw.material:[draw.material];
     if(!materials.some(material=>material.visible&&material.opacity!==0))continue;
     draw.updateWorldMatrix(true,false);output.push(draw);
    }
   }
  }
  if(batchedSurfaces)for(const {mesh} of renderBatches){mesh.updateWorldMatrix(true,false);output.push(mesh);}
  output.push(...(lineDisplay?.baseDepthTargets()??[]),...(pointDisplay?.baseDepthTargets()??[]));
  return output;
 },
 availableIds:():readonly string[]=>localSet||hidden.size?acceptedIds.filter(isVisible):acceptedIds,
 /** Select-through geometry query; depth occlusion does not remove intersecting objects. */
 boxIds(camera:THREE.Camera,rect:CadViewportBoxRect):readonly string[]{
  const found=new Set<string>();
  for(const target of meshTargets)if(isVisible(String(target.userData.componentId))){target.updateWorldMatrix(true,false);if(cadViewportBoxMesh(camera,target,rect))found.add(String(target.userData.componentId));}
  for(const id of lineDisplay?.boxIds(camera,rect)??[])if(isVisible(id))found.add(id);
  for(const id of pointDisplay?.boxIds(camera,rect)??[])if(isVisible(id))found.add(id);
  return acceptedIds.filter(id=>found.has(id)&&isVisible(id));
 },
 /** Cooperative mesh, line and point selection, including source-order output.
  * The whole query is atomic: no IDs escape before every accepted-lifetime check passes. */
 async boxIdsAsync(camera:THREE.Camera,rect:CadViewportBoxRect,options:CadViewportMeshBoxQueryOptions={}):Promise<readonly string[]>{
  camera.updateWorldMatrix(true,false);const cameraWorld=camera.matrixWorld.clone(),cameraProjection=camera.projectionMatrix.clone();
  const acceptedModel=model,revision=queryRevision,ids=acceptedIds,mask=effectiveMask,candidates=meshTargets,found=new Set<string>(),lifetime=queryLifetime.signal,region=cadNormalizeViewportBoxRect(rect);
  const visible=(id:string)=>mask===null||mask.has(id);
  const assertCurrent=()=>{if(options.signal?.aborted)throw options.signal.reason;options.assertCurrent?.();camera.updateWorldMatrix(true,false);if(model!==acceptedModel||queryRevision!==revision||acceptedIds!==ids||!camera.matrixWorld.equals(cameraWorld)||!camera.projectionMatrix.equals(cameraProjection))throw new CadViewportMeshBoxQueryInvalidatedError();};
  const controller=new AbortController(),signals=[options.signal,lifetime];
  const aborted=()=>{const first=signals.find(signal=>signal?.aborted);if(first)controller.abort(first.reason);};
  for(const signal of signals)signal?.addEventListener('abort',aborted,{once:true});aborted();
  const nested={...options,signal:controller.signal,yield:options.yield??cadCreateViewportTaskYield(),assertCurrent};
  const work=cadCreateViewportQueryWork(nested,()=>{},[],'scene');
  try{
   work.check();if(!region||mask?.size===0)return [];
   await work.pause({phase:'query',stage:'collect',processed:0,total:ids.length});
   let processed=0;
   // A mesh includes bounded exact/matrix work, so sample elapsed time per mesh.
   for(const target of candidates){const id=String(target.userData.componentId);if(visible(id)&&!found.has(id)&&await cadViewportBoxMeshAsync(camera,target,region,nested))found.add(id);processed++;if(work.due(32))await work.pause({phase:'query',stage:'traverse',processed,total:candidates.length});}
   const collect=async(result:readonly string[])=>{let processed=0;for(const id of result){if(visible(id))found.add(id);processed++;if(work.due())await work.pause({phase:'query',stage:'collect',processed,total:result.length});}};
   if(lineDisplay)await collect(await lineDisplay.boxIdsAsync(camera,region,nested));
   if(pointDisplay)await collect(await pointDisplay.boxIdsAsync(camera,region,nested));
   const result:string[]=[];processed=0;
   for(const id of ids){if(found.has(id)&&visible(id))result.push(id);processed++;if(work.due())await work.pause({phase:'query',stage:'output',processed,total:ids.length});}
   work.check();return result;
  }catch(cause){assertCurrent();throw cause;}
  finally{for(const signal of signals)signal?.removeEventListener('abort',aborted);}
 },
 /** One closest-hit transaction across every accepted primitive domain. Distance
  * ties keep mesh, then line, then point, independently of BVH traversal order. */
 async pickAsync(camera:THREE.Camera,ray:THREE.Ray,pointer:CadViewportLinePointer,
  options:CadViewportMeshBoxQueryOptions&{faceOnly?:boolean}={}):Promise<CadViewportMeshHit|undefined>{
  camera.updateWorldMatrix(true,false);
  const cameraWorld=camera.matrixWorld.clone(),cameraProjection=camera.projectionMatrix.clone(),queryRay=ray.clone(),position={...pointer};
  const acceptedModel=model,revision=queryRevision,ids=acceptedIds,mask=effectiveMask,candidates=meshTargets,lifetime=queryLifetime.signal;
  const visible=(id:string)=>mask===null||mask.has(id);
  const assertCurrent=()=>{if(options.signal?.aborted)throw options.signal.reason;options.assertCurrent?.();camera.updateWorldMatrix(true,false);if(model!==acceptedModel||queryRevision!==revision||acceptedIds!==ids||!camera.matrixWorld.equals(cameraWorld)||!camera.projectionMatrix.equals(cameraProjection))throw new CadViewportMeshBoxQueryInvalidatedError();};
  const controller=new AbortController(),signals=[options.signal,lifetime];
  const aborted=()=>{const first=signals.find(signal=>signal?.aborted);if(first)controller.abort(first.reason);};
  for(const signal of signals)signal?.addEventListener('abort',aborted,{once:true});aborted();
  const nested={...options,signal:controller.signal,yield:options.yield??cadCreateViewportTaskYield(),assertCurrent};
  const work=cadCreateViewportQueryWork(nested,()=>{},[],'scene');
  try{
   work.check();if(!acceptedModel||mask?.size===0||![position.x,position.y,position.width,position.height].every(Number.isFinite)||position.width<=0||position.height<=0)return;
   let best:CadViewportMeshHit|undefined,processed=0;
   // Material and assembly draws can hide the source render layer. Object picking uses the source triangle order.
   const logicalPick={...nested,includeLogicalMesh:true};
   const retain=(id:string,distance:number,face?:CadComponentFace)=>{if(visible(id)&&(!best||distance<best.distance))
     best=face?{id,distance,face}:{id,distance};};
   // Admission precedes any potentially large target/matrix setup. Each nested
   // index shares this query's scheduler and accepted-lifetime cancellation.
   await work.pause({phase:'query',stage:'collect',processed:0,total:candidates.length});
   for(const target of candidates){
    work.check();const id=String(target.userData.componentId);
    if(visible(id)){
     const surface=options.faceOnly?cadViewportRenderGeometry(target):target.geometry;
     let hit:THREE.Intersection<THREE.Mesh>|undefined;
     if(surface===target.geometry)hit=await cadPickViewportMeshAsync(target,queryRay,logicalPick);
     else{
      target.updateWorldMatrix(true,false);
      const evaluation=new THREE.Mesh(surface,target.material);
      evaluation.matrixAutoUpdate=false;evaluation.matrix.copy(target.matrixWorld);
      hit=await cadPickViewportMeshAsync(evaluation,queryRay,{...logicalPick,assertCurrent:()=>{
       assertCurrent();target.updateWorldMatrix(true,false);
       if(!target.matrixWorld.equals(evaluation.matrix))throw new CadViewportMeshBoxQueryInvalidatedError();
      }});
     }
     if(hit){
      const layout=(surface===target.geometry?target.userData.cadFaceLayout:target.userData.cadRenderFaceLayout) as CadFaceLayout|undefined;
      const ordinal=layout&&hit.faceIndex!=null?cadFaceAtTriangle(layout,hit.faceIndex):undefined;
      retain(id,hit.distance,layout&&ordinal!==undefined?{id,stamp:layout.stamp,face:ordinal}:undefined);
     }
    }
    processed++;if(work.due(32))await work.pause({phase:'query',stage:'traverse',processed,total:candidates.length});
   }
   if(!options.faceOnly&&lineDisplay){const hit=await lineDisplay.pickAsync(camera,queryRay,position,nested);if(hit)retain(String(hit.object.userData.componentId),hit.distance);}
   if(!options.faceOnly&&pointDisplay){const hit=await pointDisplay.pickAsync(camera,queryRay,position,nested);if(hit)retain(hit.id,hit.distance);}
   work.check();return best;
  }catch(cause){assertCurrent();throw cause;}
  finally{for(const signal of signals)signal?.removeEventListener('abort',aborted);}
 },
 /** Real displayed filled surfaces only. Wire/hidden roots, line/point and overlays are not surfaces. */
 async pickSurfaceAsync(camera:THREE.Camera,sourceRay:THREE.Ray,options:CadViewportMeshPickingOptions={}):Promise<{id:string;distance:number}|undefined>{
  if(options.signal?.aborted)throw options.signal.reason;
  camera.updateWorldMatrix(true,false);
  const cameraWorld=camera.matrixWorld.clone(),cameraProjection=camera.projectionMatrix.clone(),ray=sourceRay.clone();
  const acceptedModel=model,revision=queryRevision,aggregateVisible=aggregate.visible,componentsVisible=components.visible;
  const root=aggregateVisible?aggregate:componentsVisible?components:null,candidates=root?.children,candidateCount=candidates?.length??0;
  const range=options.distanceRange?[options.distanceRange[0],options.distanceRange[1]] as const:undefined;
  const controller=new AbortController(),signals=[options.signal,queryLifetime.signal,surfaceLifetime.signal];
  const aborted=()=>{const first=signals.find(s=>s?.aborted);if(first)controller.abort(first.reason);};
  for(const signal of signals)signal?.addEventListener('abort',aborted,{once:true});aborted();
  const assertCurrent=()=>{if(options.signal?.aborted)throw options.signal.reason;if(controller.signal.aborted)throw controller.signal.reason;options.assertCurrent?.();camera.updateWorldMatrix(true,false);if(model!==acceptedModel||queryRevision!==revision||aggregate.visible!==aggregateVisible||components.visible!==componentsVisible||root&&(root.children!==candidates||root.children.length!==candidateCount)||!camera.matrixWorld.equals(cameraWorld)||!camera.projectionMatrix.equals(cameraProjection))throw new CadViewportMeshBoxQueryInvalidatedError();};
  const nested={...options,signal:controller.signal,assertCurrent,yield:options.yield??cadCreateViewportTaskYield(),distanceRange:range,visibleOnly:true};
  const work=cadCreateViewportQueryWork(nested,()=>{},[],'scene');
  try{
   work.check();if(!acceptedModel||!root||!candidates)return;
   let best:{id:string;distance:number}|undefined,processed=0;
   await work.pause({phase:'query',stage:'collect',processed:0,total:candidateCount});
   for(const target of candidates){
    work.check();
    if(target instanceof THREE.Mesh&&target.visible)for(const draw of faceDraws.get(target)?.values()??[target]){
     const hit=await cadPickViewportMeshAsync(draw,ray,nested);
     if(hit&&(!best||hit.distance<best.distance))best={id:String(target.userData.componentId),distance:hit.distance};
    }
    processed++;if(work.due(32))await work.pause({phase:'query',stage:'traverse',processed,total:candidateCount});
   }
   work.check();return best;
  }catch(cause){assertCurrent();throw cause;}
  finally{for(const signal of signals)signal?.removeEventListener('abort',aborted);}
 },
 pickLines:(camera:THREE.Camera,ray:THREE.Ray,pointer:CadViewportLinePointer)=>lineDisplay?.pick(camera,ray,pointer),
 pickPoints:(camera:THREE.Camera,ray:THREE.Ray,pointer:CadViewportLinePointer)=>pointDisplay?.pick(camera,ray,pointer),
 targets:()=>targets.filter(target=>isVisible(String(target.userData.componentId))),selected:()=>selected,isolated:()=>isolated,
 selectedIds:()=>[...selection],
 /** Ephemeral display matrix only. It is removed on cancel/confirm and never changes accepted vertices. */
 previewTransform(id?:string,matrix?:THREE.Matrix4){const nextId=id&&acceptedIds.includes(id)?id:"";const result=previewState.common(nextId?[nextId]:[],nextId&&matrix?matrix:null,nextId);if(!result.changed)return;refreshPreview();invalidateQuery();displayRevision++;present();},
 previewTransforms(ids?:readonly string[],matrix?:THREE.Matrix4){const allowed=new Set(meshTargets.map(target=>String(target.userData.componentId)));const valid=ids&&ids.length>0&&ids.length<=100&&new Set(ids).size===ids.length&&ids.every(id=>allowed.has(id)&&isVisible(id));const result=previewState.common(valid?ids:[],valid&&matrix?matrix:null);if(result.changed){refreshPreview();invalidateQuery();displayRevision++;present();}return Boolean(valid&&matrix&&result.valid);},
 previewObjectTransforms(items?:readonly CadViewportMemberPreview[]){
  if(!items){const result=previewState.clear();if(result.changed){refreshPreview();invalidateQuery();displayRevision++;present();}return true;}
  const allowed=new Set(meshTargets.map(target=>String(target.userData.componentId)));
  if(items.length===0||items.some(item=>!allowed.has(item.id)||!isVisible(item.id)))return false;
  const result=previewState.members(items);if(result.changed){refreshPreview();invalidateQuery();displayRevision++;present();}return result.valid;
 },
 visibleIds:()=>acceptedIds.filter(isVisible),
 dispose(){if(retired)return;retired=true;invalidateQuery();clearGroups();for(const group of groups)retire(()=>scene.remove(group));targets=[];meshTargets=[];acceptedIds=[];hidden.clear();lineDisplay=null;pointDisplay=null;model=null;localSet=null;effectiveMask=null;isolated="";selected="";selection=[];previewState.clear();refreshPreview();declaredIds.clear();preparedBindingCheck=()=>{};declaredBindingCheck=()=>{};}
 };
}
