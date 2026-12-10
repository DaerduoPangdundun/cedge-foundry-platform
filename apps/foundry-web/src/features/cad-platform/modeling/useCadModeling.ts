import {CAD_ASSEMBLY_COMPONENT_LIMIT,CAD_FUSED_COMPONENT_LIMIT,cadModelComponentLimit} from '#shared/cad-model-preview';
import {cadPlanModelArray,type CadModelArrayInput} from './cadModelArray';
import {cadAssignObjectMaterials,cadCopyModelMaterials,cadReadObjectMaterial,cadRetainModelMaterials,type CadModelMaterials,type CadObjectMaterial} from './cadModelMaterials';
import {cadComponentFaceLayout,cadCopyFaceMaterials,cadEditFaceMaterials,cadRemoveFaceMaterial,cadRetainFaceMaterials,
  type CadFaceMaterialEdit,type CadFaceSelection,type CadModelFaceMaterials} from './cadModelFaceMaterials';
import {cadRemoveNamedMaterial,cadSaveNamedMaterial,type CadMaterialImage,type CadNamedMaterial} from '../materials/cadMaterialLibrary';
import {cadReadSceneLighting,type CadSceneLighting} from '../lighting/cadSceneLighting';
import {cadPlanObjectDimension} from './cadObjectDimensions';
import {cadPlanInspectorTransformEdit} from './cadInspectorTransformEdit';
import {cadValid3dCursorPosition,type Cad3dCursorPosition} from './cad3dCursor';
import type {CadPrimitiveCreationOptions} from './cadPrimitiveCreation';
import {cadNormalizeModelObjectName,cadSuffixModelObjectName,cadUniqueModelObjectName} from './cadModelObjectName';
import type {CadModelObjectNameIntent,CadModelObjectNameCommit} from './cadModelObjectNameCommit';
import type {CadInspectorComponentCommit, CadInspectorTransformAxisCommit, CadInspectorDimensionAxisCommit} from './cadInspectorComponentCommit';
type CadDraftSplitOptions={publishGuard?:()=>boolean;onFailure?:(cause:unknown)=>void;onCreated?:(ids:readonly string[])=>void};
import {cadKnifeLabel} from '../drafting/cadDraftKnifeCopy';
import {cadDraftAppendAnnotations} from '../drafting/cadDraftAppendAnnotations';
import {cadValidateObjectAnnotations} from '../drafting/cadDraftObjectAnnotations';
import {cadDraftArrayPlan} from '../drafting/cadDraftArrayPlan';
import {cadDraftEditableProfile,cadDraftEditableProfileLabel} from '../drafting/cadDraftEditableProfile';
import {cadValidateDraftAnnotations} from "../drafting/cadDraftAnnotations";
import {cadValidateAlignedDimensions} from "../drafting/cadDraftDxfDimensions";
import {cadValidateDrawingDocument,type CadDrawingDocument} from '../drawing/cadDrawingDocument';
import type {CadModelDraftAnnotations} from "./cadModelingParameters";
import {cadSketchJoinWallChain,cadSketchSplitWall} from "./cadSketchGeometry";
import {cadPrepareDuplicatePlan,cadTranslateDuplicatePlan,type CadDuplicatePlan} from './cadDuplicatePlan';
import {cadSourceComponentLink} from "./cadSourceComponentLink";
import {cadModelingFailureText} from './cadModelingFailureText';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type SetStateAction } from "react";
import { buildCadParameterModel, buildCadSourceModel, loadCadModelCapabilities } from "./cadModelingApi";
import { newCadComponent, newCadPrimitive } from "./cadModelFactories";
import type { CadPrimitiveKind, CadObjectTransform, CadModelCapabilities, CadModelComponent, CadModelParameters, CadModelResult, CadSourceModelInput } from "./cadModelingContracts";
import { updateCadModelComponent, type CadModelDocument as ModelDocument } from "./cadModelingParameters";
import { cadEditorCopy,cadEditorObjectName } from "../i18n/cadEditorCopy";
import { cadDraftComponents, type CadDraftShape, type CadDraftOptions } from "./cadDraftShape";

import type {CadObjectGroupTransformCommit} from './cadObjectGroupTransformContracts';
import {cadCopyTransform,cadValidTransform} from './cadObjectTransform';

type ModelAcceptedSink={current:{model:CadModelResult;scopeId:string;entryId:string;selectionApplied:boolean;activeId:string}|null};
type CadModelAcceptanceOptions = {
  selectionPolicy?: 'preserve-later-intent';
  acceptedSink?: ModelAcceptedSink;
  requestSink?: (controller: AbortController, ticket: number) => void;
  selectionAfterIds?: readonly string[];
  materials?: CadModelMaterials;
  faceMaterials?: CadModelFaceMaterials;
};
type DuplicateIntentState = {
  owner:string; document:ModelDocument; documentKey:string; generation:number;
  baselineSelectedIds:readonly string[];
  plan:CadDuplicatePlan; status:'prepared'|'pending'|'consumed'|'released';
  request?:{controller:AbortController;generation:number};
};
import {cadFreezeDuplicateIntent,cadApplyDuplicateIntent,type CadDuplicateIntent,type CadDuplicateIntentCommitReceipt,type CadDuplicateTransform} from './cadDuplicateIntent';
type History = { present: ModelDocument | null; past: ModelDocument[]; future: ModelDocument[] };
const initialHistory = (): History => ({ present: null, past: [], future: [] });
const signature = (value: ModelDocument | null) => value ? JSON.stringify({parameters:value.parameters,source:value.source}) : "null";
// Material libraries are immutable and guarded by the owning document identity.
const geometryEditKey = (document: ModelDocument | null) => document ? JSON.stringify({...document, materialLibrary: undefined, lighting: undefined}) : 'null';
function copiedMaterials(document:ModelDocument,sourceIds:readonly string[],copies:readonly {id:string}[]) {
  return {materials:cadCopyModelMaterials(document.materials,sourceIds,copies),
    faceMaterials:cadCopyFaceMaterials(document.faceMaterials,sourceIds,copies)};
}
export type CadModelHistoryContext={scopeId:string;entryId:string|null;retainedEntryIds:readonly string[];navigationVersion:number;ready:boolean};

export type CadDrawingSourceCopyCommit={drawing:CadDrawingDocument;scopeId:string;entryId:string|null;navigationVersion:number;label?:string;publishGuard?:()=>boolean};
export type CadDrawingDocumentCommit={drawing:CadDrawingDocument;scopeId:string;entryId:string|null;navigationVersion:number;label?:string;publishGuard?:()=>boolean};

export function useCadModeling(projectId: string | null, locale = "en-US") {
  const editor = cadEditorCopy(locale);
  const [history, setHistory] = useState<History>(initialHistory);
  const [result, setResult] = useState<CadModelResult | null>(null);
  const [acceptedSignature, setAcceptedSignature] = useState("");
  const [selection, setSelectionState] = useState({id: "", ids: [] as readonly string[], owner: projectId, version: 0, epoch: 0});
  const selectedId = selection.owner===projectId?selection.id:"", selectedIds=selection.owner===projectId?selection.ids:[], selectionEpoch = selection.epoch;
  const selectionLive = useRef(selection);
  const selectionVersion = useRef(0);
  function publishObjectSelection(ids:readonly string[],activeId:string){
    const version = ++selectionVersion.current;
    const previous = selectionLive.current;
    const valid=new Set(current.current?.parameters.components.map(component=>component.id)??[]);
    const id=valid.has(activeId)?activeId:"";
    const next = {id, ids:[...new Set(ids)].filter(member=>valid.has(member)), owner:project.current,
      version, epoch: previous.epoch + (id === previous.id&&previous.owner===project.current ? 0 : 1)};
    selectionLive.current = next;
    setSelectionState(next);
  }
  const setSelectedId = useCallback((value: SetStateAction<string>) => {
    const id=typeof value==='function'?value(selectionLive.current.id):value;
    publishObjectSelection(id?[id]:[],id);
  }, []);
  const setObjectSelection=useCallback((ids:readonly string[],activeId:string)=>{
    if(project.current!==projectId)return;
    publishObjectSelection(ids,activeId);
  },[projectId]);
  const setSelectedIds=useCallback((value:SetStateAction<readonly string[]>)=>{
    if(project.current!==projectId)return;
    const previous=selectionLive.current;
    const ids=typeof value==='function'?value(previous.owner===project.current?previous.ids:[]):value;
    publishObjectSelection(ids,previous.owner===project.current?previous.id:"");
  },[projectId]);
  const historySelection=useRef(new Map<string,{ids:readonly string[];activeId:string}>());
  const [objectNames, setObjectNames] = useState<Record<string, string>>({});
  const [capabilities, setCapabilities] = useState<CadModelCapabilities | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const request = useRef<AbortController | null>(null), generation = useRef(0);
  const current = useRef(history.present); current.current = history.present;
  const project = useRef<string | null>(null);
  useLayoutEffect(() => {
    project.current = projectId;
    return () => { project.current = null; };
  }, [projectId]);
  const objectGroupCommitted=useRef<{context:CadModelHistoryContext;document:ModelDocument|null;owner:string|null;names:Record<string,string>;generation:number;selectedId:string}|null>(null);
  const objectGroupPending=useRef<{scopeId:string;owner:string;token:object}|null>(null);
  const sourceCopyCommitted=useRef<{owner:string|null;document:ModelDocument|null;context:CadModelHistoryContext;busy:boolean;rawPending:boolean}|null>(null);
  const duplicateIntents=useRef(new WeakMap<object,DuplicateIntentState>());
  const activeDuplicateIntent=useRef<CadDuplicateIntent|null>(null);
  const pendingDuplicateIntent=useRef<CadDuplicateIntent|null>(null);
  const primitiveCreationPending=useRef<{request?:{controller:AbortController;generation:number}}|null>(null);
  const identities=useRef(new WeakMap<ModelDocument,string>());
  const [scopeId,setScopeId]=useState(()=>crypto.randomUUID()),scope=useRef(scopeId);
  const scopeProject=useRef(projectId);
  const [navigationVersion,setNavigationVersionState]=useState(0);
  const liveNavigationVersion=useRef(0);
  function setNavigationVersion(value:SetStateAction<number>){
    const next=typeof value==='function'?value(liveNavigationVersion.current):value;
    liveNavigationVersion.current=next;
    setNavigationVersionState(next);
  }
  const nameMembers = useRef(new Map<string, object>());
  const nameIntents = useRef(new WeakMap<object, {
    owner: string; scopeId: string; navigationVersion: number; id: string;
    incarnation: object; present: boolean; value: string | undefined;
  }>());
  // Observe accepted member removal synchronously, before a later same-ID add.
  // Geometry/name edits retain the member token; navigation has its own seal.
  function trackNameMembers(document: ModelDocument) {
    const ids = new Set(document.parameters.components.map(component => component.id));
    for (const id of nameMembers.current.keys()) if (!ids.has(id)) nameMembers.current.delete(id);
    for (const id of ids) if (!nameMembers.current.has(id)) nameMembers.current.set(id, {});
  }
  const inspectorCommitted=useRef<{
    owner:string|null;scopeId:string;navigationVersion:number;generation:number;
    selectionVersion:number;selectionEpoch:number;selectedId:string;busy:boolean;rawPending:boolean;acceptedResult:CadModelResult|null;
  }|null>(null);
  const [rawNavigationPending,setRawNavigationPending]=useState(false);
  function entryId(document:ModelDocument){let id=identities.current.get(document);if(!id){id=crypto.randomUUID();identities.current.set(document,id);}return id;}
  function carryIdentity(previous:ModelDocument,next:ModelDocument){identities.current.set(next,entryId(previous));return next;}
  function resetScope(){nameMembers.current.clear();historySelection.current.clear();scope.current=crypto.randomUUID();scopeProject.current=project.current;setScopeId(scope.current);setNavigationVersion(0);setRawNavigationPending(false);}

  useEffect(()=>{
    const retained=new Set([...history.past,...(history.present?[history.present]:[]),...history.future].map(entryId));
    for(const id of historySelection.current.keys())if(!retained.has(id))historySelection.current.delete(id);
    const document=history.present;
    // Do not attach a transient selection to a raw target awaiting native acceptance.
    if(document&&!rawNavigationPending&&(!selectedId||document.parameters.components.some(component=>component.id===selectedId)))
      historySelection.current.set(entryId(document),{ids:[...selectedIds],activeId:selectedId});
  },[history,selectedId,selectedIds,rawNavigationPending]);

  useEffect(() => {
    resetScope();current.current=null;
    setCapabilities(null);
    if (!projectId) return;
    const controller = new AbortController();
    void loadCadModelCapabilities(projectId,controller.signal).then(value=>{if(!controller.signal.aborted)setCapabilities(value);}).catch(cause => {
      if (!controller.signal.aborted) setCapabilities({ ok: false, ready: false, error: { message: cause instanceof Error ? cause.message : String(cause) } });
    });
    return () => controller.abort();
  }, [projectId]);
  useEffect(() => {
    generation.current += 1; request.current?.abort(); setHistory(initialHistory()); setResult(null);
    setAcceptedSignature(""); setSelectedId(""); setObjectNames({}); setBusy(false); setError("");
    return () => { generation.current += 1; request.current?.abort(); };
  }, [projectId]);
  useEffect(() => { setObjectNames(history.present?.names ?? {}); }, [history.present]);

  const newDocument = useCallback((parameters: CadModelParameters, names?:Readonly<Record<string,string>>) => {
    let suppliedNames:Record<string,string>|undefined;
    if(names!==undefined){
      if(!names||typeof names!=='object'||Array.isArray(names))throw new TypeError('Invalid model object names.');
      suppliedNames=Object.fromEntries(Object.entries(names).map(([id,name])=>{
        if(typeof name!=='string')throw new TypeError('Invalid model object name.');
        const normalized=cadNormalizeModelObjectName(name);
        if(!normalized)throw new TypeError('Invalid model object name.');
        return [id,normalized];
      }));
    }
    resetScope();
    generation.current += 1; request.current?.abort();
    const document = { parameters, label: editor.newScene,...(suppliedNames===undefined?{}:{names:suppliedNames}) }; current.current = document;
    setHistory({ present: document, past: [], future: [] }); setResult(null); setObjectNames(suppliedNames??{});
    setAcceptedSignature(""); setSelectedId(parameters.components[0]?.id ?? ""); setError(""); setBusy(false);
  }, [editor.newScene]);
  const change = useCallback((update: (document: ModelDocument) => ModelDocument, label?: string) => {
    const previous = current.current;
    if (!previous) return;
    const updated = update(previous);
    const next = { ...updated, names: updated.names ?? previous.names,
      materials: cadRetainModelMaterials(updated.materials, updated.parameters.components),
      faceMaterials:cadRetainFaceMaterials(updated.faceMaterials,updated.parameters.components), label: label ?? editor.details };
    if (signature(next) === signature(previous)
      && JSON.stringify(next.draftAnnotations) === JSON.stringify(previous.draftAnnotations)
      && JSON.stringify(next.names) === JSON.stringify(previous.names)
      && next.materialLibrary === previous.materialLibrary
      && next.lighting === previous.lighting
      && (next.faceMaterials === previous.faceMaterials || JSON.stringify(next.faceMaterials)===JSON.stringify(previous.faceMaterials))
      && (next.materials === previous.materials || JSON.stringify(next.materials) === JSON.stringify(previous.materials))) return;
    trackNameMembers(next);
    current.current = next;
    setHistory(old => ({ present: next, past: [...old.past, previous].slice(-100), future: [] }));
    setError("");
  }, [editor.details]);
  /** Capture only the committed document presented by this controller closure. */
  function captureModelObjectName(id: string): CadModelObjectNameIntent | null {
    const stamp = inspectorCommitted.current, document = current.current, owner = project.current;
    if (typeof id !== 'string' || !id || !stamp || !document || !owner
      || owner !== projectId || stamp.owner !== owner || scopeProject.current !== owner
      || stamp.scopeId !== scopeId || scope.current !== scopeId
      || stamp.navigationVersion !== navigationVersion || liveNavigationVersion.current !== navigationVersion
      || stamp.generation !== generation.current || stamp.busy || stamp.rawPending) return null;
    const component = document.parameters.components.find(item => item.id === id);
    if (!component) return null;
    let incarnation = nameMembers.current.get(id);
    if (!incarnation) { incarnation = {}; nameMembers.current.set(id, incarnation); }
    const present = Boolean(document.names && Object.hasOwn(document.names, id));
    const value = present ? document.names![id]! : undefined;
    const originalName = Object.freeze(present ? {present: true as const, value: value!} : {present: false as const});
    const intent = Object.freeze({id, scopeId, navigationVersion, originalName,
      initialText: value ?? cadEditorObjectName(component, locale)}) as CadModelObjectNameIntent;
    nameIntents.current.set(intent, {owner, scopeId, navigationVersion, id, incarnation, present, value});
    return intent;
  }
  /** Temporary native work does not retire a draft; publication still requires idle seals. */
  function isModelObjectNameIntentCurrent(intent: CadModelObjectNameIntent): boolean {
    if (!intent || typeof intent !== 'object') return false;
    const owned = nameIntents.current.get(intent);
    const document = current.current, owner = project.current;
    if (!owned || !document || !owner || owned.owner !== owner
      || scopeProject.current !== owner || scope.current !== owned.scopeId
      || liveNavigationVersion.current !== owned.navigationVersion
      || nameMembers.current.get(owned.id) !== owned.incarnation
      || !document.parameters.components.some(component => component.id === owned.id)) return false;
    const present = Boolean(document.names && Object.hasOwn(document.names, owned.id));
    return present === owned.present && (!present || document.names![owned.id] === owned.value);
  }
  /** Explicit row target, independent of active selection. No native build/Generate. */
  function commitModelObjectName(input: CadModelObjectNameCommit): boolean {
    try {
      if (!input || typeof input.name !== 'string' || typeof input.publishGuard !== 'function') return false;
      const intent = input.intent, name = cadNormalizeModelObjectName(input.name), guard = input.publishGuard;
      if (!name) return false;
      const matches = () => {
        const stamp = inspectorCommitted.current;
        return isModelObjectNameIntentCurrent(intent) && !!stamp
          && stamp.generation === generation.current && !stamp.busy && !stamp.rawPending;
      };
      if (!matches() || guard() !== true || !matches()) return false;
      const owned = nameIntents.current.get(intent)!;
      const previous = current.current!, component = previous.parameters.components.find(item => item.id === owned.id)!;
      if (owned.present ? name === owned.value : name === cadEditorObjectName(component, locale)) return true;
      const previousNames = previous.names ?? {};
      const names = {...previousNames, [owned.id]: name}, next = {...previous, names, label: editor.rename};
      current.current = next;
      const retained = carryIdentity(previous, {...previous, names: previousNames});
      setHistory(old => ({present: next, past: [...old.past, retained].slice(-100), future: []}));
      setObjectNames(names);
      return true;
    } catch { return false; }
  }
  function commitInspectorTransformAxis(input: CadInspectorTransformAxisCommit): boolean {
    try {
      if (typeof input.entryId !== 'string' || !input.entryId
        || !Number.isSafeInteger(input.selectionRevision) || input.selectionRevision < 0
        || !Array.isArray(input.selectedIds) || !Array.isArray(input.targetIds)
        || !Array.isArray(input.originalComponents)) return false;
      const owned = {...input, selectedIds: [...input.selectedIds], targetIds: [...input.targetIds],
        originalComponents: structuredClone(input.originalComponents)};
      const previous = current.current;
      if (!previous || previous.source) return false;
      const componentsKey = JSON.stringify(previous.parameters.components);
      const matches = () => {
        const stamp = inspectorCommitted.current, owner = project.current;
        return !!stamp && !!owner && stamp.owner === owner && scopeProject.current === owner
          && current.current === previous && JSON.stringify(previous.parameters.components) === componentsKey
          && scope.current === owned.scopeId && stamp.scopeId === owned.scopeId
          && entryId(previous) === owned.entryId
          && liveNavigationVersion.current === owned.navigationVersion && stamp.navigationVersion === owned.navigationVersion
          && selectionLive.current.id === owned.id && stamp.selectedId === owned.id
          && selectionLive.current.epoch === owned.selectionEpoch && stamp.selectionEpoch === owned.selectionEpoch
          && selectionLive.current.version === owned.selectionRevision && selectionVersion.current === owned.selectionRevision
          && stamp.selectionVersion === owned.selectionRevision
          && owned.selectedIds.length === selectionLive.current.ids.length
          && owned.selectedIds.every((id, index) => id === selectionLive.current.ids[index])
          && stamp.generation === generation.current && !stamp.busy && !stamp.rawPending;
      };
      if (!matches()) return false;
      const plan = cadPlanInspectorTransformEdit(previous.parameters.components, owned, previous.parameters.composition);
      if (!plan || owned.publishGuard() !== true || !matches()) return false;
      if (!plan.changed) return true;
      change(document => ({...document, parameters: {...document.parameters, components: plan.components}}), editor.transform);
      return true;
    } catch { return false; }
  }
  function commitInspectorDimensionAxis(input: CadInspectorDimensionAxisCommit): boolean {
    try {
      if (typeof input.entryId !== 'string' || !input.entryId || !input.acceptedResult
        || !input.originalComponent || input.originalComponent.id !== input.id) return false;
      const owned = {...input, originalComponent: structuredClone(input.originalComponent)};
      const previous = current.current;
      if (!previous || previous.source) return false;
      const originalKey = JSON.stringify(owned.originalComponent);
      const componentsKey = JSON.stringify(previous.parameters.components);
      const matches = () => {
        const stamp = inspectorCommitted.current, owner = project.current;
        if (!stamp || !owner || stamp.owner !== owner || scopeProject.current !== owner
          || current.current !== previous || previous.source
          || JSON.stringify(previous.parameters.components) !== componentsKey
          || scope.current !== owned.scopeId || stamp.scopeId !== owned.scopeId
          || entryId(previous) !== owned.entryId
          || liveNavigationVersion.current !== owned.navigationVersion || stamp.navigationVersion !== owned.navigationVersion
          || selectionLive.current.id !== owned.id || stamp.selectedId !== owned.id
          || selectionLive.current.epoch !== owned.selectionEpoch || stamp.selectionEpoch !== owned.selectionEpoch
          || stamp.selectionVersion !== selectionVersion.current
          || stamp.generation !== generation.current || stamp.busy || stamp.rawPending
          || stamp.acceptedResult !== owned.acceptedResult) return undefined;
        const component = previous.parameters.components.find(item => item.id === owned.id);
        return component && JSON.stringify(component) === originalKey ? component : undefined;
      };
      const original = matches();
      if (!original) return false;
      const next = cadPlanObjectDimension(owned.acceptedResult, original, owned.axis, owned.value);
      if (!next || owned.publishGuard() !== true) return false;
      const latest = matches();
      if (!latest) return false;
      const checked = cadPlanObjectDimension(owned.acceptedResult, latest, owned.axis, owned.value);
      if (!checked || JSON.stringify(checked) !== JSON.stringify(next)) return false;
      if (JSON.stringify(next) === originalKey) return true;
      change(document => updateCadModelComponent(document, next));
      return true;
    } catch { return false; }
  }
  /** One synchronous Inspector owner. No native build or implicit Generate. */
  function commitInspectorComponent(input:CadInspectorComponentCommit):boolean{
    if(!input||typeof input.scopeId!=='string'||!input.scopeId||typeof input.id!=='string'||!input.id
      ||!Number.isSafeInteger(input.navigationVersion)||input.navigationVersion<0
      ||!Number.isSafeInteger(input.selectionEpoch)||input.selectionEpoch<0
      ||typeof input.publishGuard!=='function')return false;
    if(input.kind==='transform-axis')return commitInspectorTransformAxis(input);
    if(input.kind==='dimensions-axis')return commitInspectorDimensionAxis(input);
    const scopeId=input.scopeId,navigation=input.navigationVersion,id=input.id,kind=input.kind,publishGuard=input.publishGuard;
    const submittedEpoch=input.selectionEpoch;
    try{
      let expectedEntry:string|undefined;
      let expectedNamePresent:boolean|undefined,name:string|undefined;
      let expected:string,points:[number,number][]|undefined,nextComponent:CadModelComponent|undefined;
      if(input.kind==='profile-points'){
        const valid=(values:readonly (readonly[number,number])[])=>{
          if(!Array.isArray(values)||values.length<3||values.length>256)return false;
          for(let index=0;index<values.length;index++){
            if(!Object.hasOwn(values,index))return false;
            const point=values[index];
            if(!Array.isArray(point)||point.length!==2||!Object.hasOwn(point,0)||!Object.hasOwn(point,1)
              ||!Number.isFinite(point[0])||!Number.isFinite(point[1]))return false;
          }
          return true;
        };
        if(!valid(input.originalPoints)||!valid(input.points))return false;
        expected=JSON.stringify(input.originalPoints);
        points=input.points.map(point=>[point[0],point[1]]);
      }else if(input.kind==='name'){
        const baseline=input.originalName;
        if(!baseline||typeof baseline.present!=='boolean'||typeof input.name!=='string'
          ||baseline.present&&typeof baseline.value!=='string')return false;
        expectedNamePresent=baseline.present;
        expected=baseline.present?baseline.value:'';
        name=cadNormalizeModelObjectName(input.name);
        if(!name)return false;
      }else if(input.kind==='component'){
        if(typeof input.entryId!=='string'||!input.entryId||!input.originalComponent||!input.component
          ||input.originalComponent.id!==input.id||input.component.id!==input.id
          ||input.originalComponent.kind!==input.component.kind)return false;
        expectedEntry=input.entryId;
        expected=JSON.stringify(input.originalComponent);
        nextComponent=structuredClone(input.component);
      }else return false;
      const matches=()=>{
        const stamp=inspectorCommitted.current,owner=project.current,document=current.current;
        if(!stamp||!owner||stamp.owner!==owner||scopeProject.current!==owner||!document
          ||scope.current!==scopeId||stamp.scopeId!==scopeId
          ||liveNavigationVersion.current!==navigation||stamp.navigationVersion!==navigation
          ||submittedEpoch!==selectionLive.current.epoch||stamp.selectionEpoch!==submittedEpoch
          ||selectionLive.current.id!==id
          ||stamp.generation!==generation.current||stamp.selectionVersion!==selectionVersion.current
          ||stamp.selectedId!==id||stamp.busy||stamp.rawPending)return undefined;
        const component=document.parameters.components.find(item=>item.id===id);
        if(!component)return undefined;
        if(kind==='name'){
          const names=document.names;
          const present=Boolean(names&&Object.hasOwn(names,id));
          return present===expectedNamePresent&&(!present||names?.[id]===expected)?component:undefined;
        }
        if(kind==='profile-points')return component.kind==='profile_extrusion'
          &&JSON.stringify(component.points)===expected?component:undefined;
        return entryId(document)===expectedEntry&&JSON.stringify(component)===expected?component:undefined;
      };
      if(!matches()||publishGuard()!==true)return false;
      const latest=matches();if(!latest)return false;
      if(kind==='name'){
        if(!name)return false;
        const previous=current.current!;
        // The stored slot is authoritative. An absent slot displays the locale
        // fallback, but leaving that label unchanged must not create metadata.
        if(expectedNamePresent?name===expected:name===cadEditorObjectName(latest,locale))return true;
        const previousNames=previous.names??{};
        const names={...previousNames,[id]:name},next={...previous,names,label:editor.rename};
        current.current=next;
        const retained=carryIdentity(previous,{...previous,names:previousNames});
        setHistory(old=>({present:next,past:[...old.past,retained].slice(-100),future:[]}));
        setObjectNames(names);
        return true;
      }
      let next:CadModelComponent;
      if(kind==='profile-points'){
        if(latest.kind!=='profile_extrusion'||!points)return false;
        // Only this policy rebases: ordinary same-owner height/TRS/name edits
        // remain intact even before their new Inspector layout commits.
        next={...latest,points};
      }else{
        if(!nextComponent)return false;
        next=nextComponent;
      }
      if(JSON.stringify(next)===JSON.stringify(latest))return true;
      change(document=>updateCadModelComponent(document,next));
      return true;
    }catch{return false;}
  }
  function updateComponent(component: CadModelComponent) {
    change(document => updateCadModelComponent(document, component));
  }
  function addComponent(kind: CadModelComponent["kind"]) {
    const document = current.current;
    if (document?.source || busy || (document?.parameters.components.length??0)>=cadModelComponentLimit(document?.parameters.composition)) return;
    const component = newCadComponent(kind, document?.parameters.components ?? []);
    const names={...(document?.names??objectNames)};
    const usedNames=new Set([...Object.values(names),...(document?.parameters.components??[]).map(item=>
      Object.hasOwn(names,item.id)?names[item.id]!:cadEditorObjectName(item,locale))]);
    const preferred=cadEditorObjectName(component,locale);
    names[component.id]=cadUniqueModelObjectName(preferred,usedNames,editor.object);
    if (!document) newDocument({ units: "m", components: [component] },names);
    else change(document => ({ ...document, names, parameters: { ...document.parameters, components: [...document.parameters.components, component] } }), editor.add);
    setSelectedId(component.id);
  }
  async function removeComponent(id: string, context?:Pick<CadModelHistoryContext,'scopeId'|'entryId'|'navigationVersion'>) {
    return removeComponents([id],context);
  }
  async function removeComponents(ids: readonly string[], context?:Pick<CadModelHistoryContext,'scopeId'|'entryId'|'navigationVersion'>) {
    const document = current.current;
    if (!document || document.source || busy || !project.current || scopeProject.current !== project.current) return false;
    // Intent validation also covers accepted changes before their React layout.
    const baseline=objectGroupCommitted.current;
    if(context&&(!baseline||baseline.document!==document||baseline.owner!==project.current||baseline.generation!==generation.current
      ||scope.current!==context.scopeId||baseline.context.scopeId!==context.scopeId
      ||baseline.context.entryId!==context.entryId||baseline.context.navigationVersion!==context.navigationVersion))return false;
    const removing = new Set(ids);
    const components = document.parameters.components.filter(item => !removing.has(item.id));
    if (components.length === document.parameters.components.length) return false;
    const remaining = new Set(components.map(item => item.id));
    const names = Object.fromEntries(Object.entries(document.names ?? objectNames).filter(([id]) => remaining.has(id)));
    // Retire links in the accepted deletion document, not just in the renderer.
    // IDs may be reused; undo retains the complete previous document instead.
    const annotations=document.draftAnnotations;
    const draftAfter=annotations?.objectAnnotations?{...annotations,objectAnnotations:annotations.objectAnnotations.filter(link=>!removing.has(link.componentId))}:annotations;
    if (!components.length) {
      // An empty document has no native solid to validate. Cancel older receipts
      // and commit the explicit empty state without manufacturing a model result.
      generation.current += 1; request.current?.abort();
      change(old => ({ parameters: { ...old.parameters, components }, names, draftAnnotations:draftAfter }), editor.delete);
      setObjectNames(names); setSelectedId(""); setResult(null); setAcceptedSignature("");
      setRawNavigationPending(false); setBusy(false);
      return true;
    }
    return acceptDraftParameters(document, { ...document.parameters, components }, editor.delete, undefined, names,undefined,undefined,draftAfter);
  }
  function createDrawingSourceCopy(input:CadDrawingSourceCopyCommit):boolean{
    const committed=sourceCopyCommitted.current,previous=current.current,owner=project.current;
    if(!input||!committed||!owner||committed.owner!==owner||committed.document!==previous||committed.busy||committed.rawPending||(objectGroupPending.current?.owner===owner&&objectGroupPending.current.scopeId===input.scopeId)||scopeProject.current!==owner
      ||scope.current!==input.scopeId||committed.context.scopeId!==input.scopeId||committed.context.entryId!==input.entryId||committed.context.navigationVersion!==input.navigationVersion)return false;
    try{
      if(input.publishGuard&&input.publishGuard()!==true)return false;
      const drawing=cadValidateDrawingDocument(input.drawing);
      if(!drawing.sourceCopy||drawing.sourceCopy.source.projectId!==owner||!drawing.entities.length)return false;
      if(input.publishGuard&&input.publishGuard()!==true)return false;
      if(sourceCopyCommitted.current!==committed||current.current!==previous||project.current!==owner||scope.current!==input.scopeId)return false;
      generation.current++;request.current?.abort();resetScope();
      const next:ModelDocument={parameters:{units:'m',components:[]},names:{},draftAnnotations:{annotations:[],dimensions:[],drawing},label:input.label??(locale.startsWith('zh')?'创建二维源图副本':'Create editable source copy')};
      current.current=next;setHistory(old=>({present:next,past:previous?[...old.past,previous].slice(-100):old.past,future:[]}));
      setResult(null);setAcceptedSignature('');setObjectNames({});setSelectedId('');setBusy(false);setError('');return true;
    }catch{return false;}
  }
  function newScene() {
    if (busy) return;
    if(current.current)resetScope();
    if (current.current) change(() => ({ parameters: { units: "m", components: [] }, names: {} }), editor.newScene);
    else newDocument({ units: "m", components: [] });
    setResult(null); setAcceptedSignature(""); setSelectedId(""); setObjectNames({});
  }
  // Legacy parameter-only navigation remains synchronous. UI callers use atomic
  // jumpToHistory; a nonempty raw target is not ready until generate accepts it.
  function rawNavigate(direction:-1|1){
    if(busy||!history.present||current.current!==history.present)return;
    const target=direction===-1?history.past.at(-1):history.future[0];if(!target)return;
    current.current=target;setHistory(direction===-1?{present:target,past:history.past.slice(0,-1),future:[history.present,...history.future]}:{present:target,past:[...history.past,history.present],future:history.future.slice(1)});
    setRawNavigationPending(target.parameters.components.length>0);setNavigationVersion(version=>version+1);
    if(!target.parameters.components.length){
      setResult(null);setAcceptedSignature("");
      const saved=historySelection.current.get(entryId(target));setObjectSelection(saved?.ids??[],saved?.activeId??"");
    }
  }
  function undo(){rawNavigate(-1);}
  function redo(){rawNavigate(1);}
  function renameComponent(id: string, name: string) {
    const normalized = cadNormalizeModelObjectName(name);
    const previous = current.current;
    if (!normalized || busy || !previous?.parameters.components.some(item => item.id === id) || objectNames[id] === normalized) return;
    const previousNames = previous.names ?? objectNames;
    const names = { ...previousNames, [id]: normalized }, next = { ...previous, names, label: editor.rename };
    current.current = next;
    const retained=carryIdentity(previous,{ ...previous, names: previousNames });
    setHistory(old => ({ present: next, past: [...old.past, retained].slice(-100), future: [] }));
    setObjectNames(names);
  }
  async function addPrimitive(kind: CadPrimitiveKind, options?:CadPrimitiveCreationOptions):Promise<boolean> {
    const baseline=objectGroupCommitted.current, stamp=inspectorCommitted.current;
    const previous=current.current, owner=project.current;
    if (!baseline || !stamp || !owner || owner!==projectId || baseline.owner!==owner
      || scopeProject.current!==owner || previous!==history.present || baseline.document!==previous
      || previous?.source || stamp.busy || stamp.rawPending || busy
      || scope.current!==scopeId || baseline.context.scopeId!==scopeId || stamp.scopeId!==scopeId
      || liveNavigationVersion.current!==navigationVersion || baseline.context.navigationVersion!==navigationVersion
      || stamp.navigationVersion!==navigationVersion || stamp.generation!==generation.current
      || baseline.generation!==generation.current || (previous?.parameters.components.length??0)>=cadModelComponentLimit(previous?.parameters.composition)
      || !['cube','sphere','cylinder','cone','torus'].includes(kind)) return false;
    const pending=primitiveCreationPending.current;
    if (pending && (!pending.request || pending.request.generation===generation.current
      && request.current===pending.request.controller && !pending.request.controller.signal.aborted)) return false;
    const owned:{request?:{controller:AbortController;generation:number}}={};
    primitiveCreationPending.current=owned;
    try {
      const initialGeneration=generation.current, documentKey=geometryEditKey(previous);
      const context={scopeId,entryId:previous?entryId(previous):null,navigationVersion};
      const guard=options?.publishGuard, inputPosition=options?.position, onAccepted=options?.onAccepted;
      if (guard!==undefined && typeof guard!=='function') return false;
      if (onAccepted!==undefined && typeof onAccepted!=='function') return false;
      let position:Cad3dCursorPosition|undefined;
      if (inputPosition!==undefined) {
        if (!cadValid3dCursorPosition(inputPosition)) return false;
        position=[inputPosition[0],inputPosition[1],inputPosition[2]];
        if (!cadValid3dCursorPosition(position)) return false;
      }
      const currentMatches=()=>{
        const latest=objectGroupCommitted.current;
        return primitiveCreationPending.current===owned && project.current===owner
          && scopeProject.current===owner && scope.current===context.scopeId
          && liveNavigationVersion.current===context.navigationVersion
          && current.current===previous && geometryEditKey(previous)===documentKey
          && !!latest && latest.owner===owner && latest.document===previous
          && latest.context.scopeId===context.scopeId && latest.context.entryId===context.entryId
          && latest.context.navigationVersion===context.navigationVersion
          && generation.current===(owned.request?.generation??initialGeneration)
          && (!owned.request || request.current===owned.request.controller && !owned.request.controller.signal.aborted);
      };
      const matches=()=>{
        if (!currentMatches()) return false;
        try { if (guard!==undefined && guard()!==true) return false; } catch { return false; }
        // A trusted UI guard can still synchronously edit or start another request.
        return currentMatches();
      };
      if (!currentMatches()) return false;
      const component=newCadPrimitive(kind,previous?.parameters.components??[],position);
      const parameters:CadModelParameters=structuredClone({...previous?.parameters,units:'m',components:[...(previous?.parameters.components??[]),component]});
      const names=structuredClone(previous?.names??baseline.names);
      const usedNames=new Set([...Object.values(names),...(previous?.parameters.components??[]).map(item=>
        Object.hasOwn(names,item.id)?names[item.id]!:cadEditorObjectName(item,locale))]);
      const preferred=cadEditorObjectName(component,locale);
      names[component.id]=cadUniqueModelObjectName(preferred,usedNames,editor.object);
      const annotations=previous?.draftAnnotations?structuredClone(previous.draftAnnotations):undefined;
      const sink:ModelAcceptedSink={current:null};
      const accepted=await acceptDraftParameters(previous,parameters,`${editor.add} · ${editor[kind]}`,
        component.id,names,matches,undefined,annotations,{selectionPolicy:'preserve-later-intent',acceptedSink:sink,
          requestSink:(controller,ticket)=>{owned.request={controller,generation:ticket};}});
      if(accepted&&sink.current){
        const receipt=Object.freeze({...sink.current,createdId:component.id});
        try{onAccepted?.(receipt);}catch{/* The model is already committed. */}
      }
      return accepted;
    } catch { return false; }
    finally { if (primitiveCreationPending.current===owned) primitiveCreationPending.current=null; }
  }
  async function appendDraftShape(shape: CadDraftShape, options?: CadDraftOptions & { onCreated?: (ids: readonly string[]) => void }) {
    return appendDraftShapes([shape],options);
  }
  async function appendDraftShapes(shapes:readonly CadDraftShape[],options?:CadDraftOptions&{onCreated?:(ids:readonly string[])=>void;historyLabel?:string;namePrefix?:string;annotationOffset?:number;publishGuard?:()=>boolean;onFailure?:(cause:unknown)=>void}){
    const owner = project.current, previous = current.current;
    if (busy || !owner || previous?.source) return false;
    let components: CadModelComponent[];
    try {
      if(!shapes.length||shapes.length>100)throw Error('Invalid drawing batch.');
      components=[];
      for(const shape of shapes)components.push(...cadDraftComponents(shape,[...(previous?.parameters.components??[]),...components],options));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      return false;
    }
    // Accept the entire gesture atomically. Failed native builds must not leave
    // partial components/history that a retained drawing gesture could duplicate.
    const parameters: CadModelParameters = { units: "m", components: [...(previous?.parameters.components ?? []), ...components] };
    const names=options?.namePrefix?{...(previous?.names??objectNames)}:undefined;
    if(names){
      const prefix=options!.namePrefix!.trim();if(!prefix||prefix.length>140){setError('Invalid drawing name prefix.');return false;}
      const used=new Set([...Object.values(names),...(previous?.parameters.components??[]).map(item=>item.id)]);
      for(const component of components){let index=0,name=prefix;while(used.has(name))name=prefix+'.'+String(++index).padStart(3,'0');used.add(name);names[component.id]=name;}
    }
    let draftAfter:CadModelDraftAnnotations|undefined;
    if(options?.annotationOffset!==undefined){
      try{draftAfter=cadDraftAppendAnnotations(previous?.draftAnnotations,parameters.components,components,names??previous?.names??objectNames,options.annotationOffset,locale);}
      catch(cause){setError(cause instanceof Error?cause.message:String(cause));try{options.onFailure?.(cause);}catch{}return false;}
    }
    const accepted = await acceptDraftParameters(previous, parameters, options?.historyLabel??editor.add, components.at(-1)!.id,names,options?.publishGuard,options?.onFailure,draftAfter);
    if (accepted && options?.onCreated && project.current === owner) {
      const ids = components.map(component => component.id);
      const acceptedIds = new Set(current.current?.parameters.components.map(component => component.id));
      if (ids.every(id => acceptedIds.has(id))) {
        // A selection update must not turn an accepted creation into a retry.
        try { options.onCreated(ids); } catch { /* The model is already committed. */ }
      }
    }
    return accepted;
  }
  function recordDraftAnnotations(value:CadModelDraftAnnotations,before:CadModelDraftAnnotations,label:string){
    if(busy||!project.current||current.current?.source)return false;
    // A first planar edit starts an empty authored scene without a native build.
    const previous=current.current??{parameters:{units:'m' as const,components:[]},names:{}};
    const validate=(state:CadModelDraftAnnotations):CadModelDraftAnnotations=>({
      annotations:cadValidateDraftAnnotations(state.annotations),dimensions:cadValidateAlignedDimensions(state.dimensions),
      ...(state.drawing!==undefined?{drawing:cadValidateDrawingDocument(state.drawing)}:{}),
      ...(state.objectAnnotations!==undefined?{objectAnnotations:cadValidateObjectAnnotations(state.objectAnnotations)}:{}),
    });
    let nextState:CadModelDraftAnnotations,baseline:CadModelDraftAnnotations;
    try{nextState=validate(value);baseline=previous.draftAnnotations??validate(before);}catch{return false;}
    if(JSON.stringify(nextState)===JSON.stringify(baseline))return true;
    const retained=previous.draftAnnotations?previous:carryIdentity(previous,{...previous,draftAnnotations:baseline});
    const next={...retained,draftAnnotations:nextState,label};
    current.current=next;
    setHistory(old=>({present:next,past:[...old.past,retained].slice(-100),future:[]}));
    setError("");return true;
  }

  /** Strict authored-drawing CAS. The actual committed document/generation is
   * authoritative, including before React commits a new document or scope.
   * No byte-equal-owner rebase is allowed for whole drawing replacements. */
  function commitDrawingDocument(input:CadDrawingDocumentCommit):boolean{
    const committed=objectGroupCommitted.current,annotations=sourceCopyCommitted.current,previous=current.current,owner=project.current;
    if(!input||!committed||!annotations||!owner||typeof input.scopeId!=="string"||!input.scopeId
      ||input.entryId!==null&&(typeof input.entryId!=="string"||!input.entryId)
      ||!Number.isSafeInteger(input.navigationVersion)||input.navigationVersion<0
      ||input.label!==undefined&&typeof input.label!=="string"
      ||input.publishGuard!==undefined&&typeof input.publishGuard!=="function")return false;
    const baseline={scopeId:input.scopeId,entryId:input.entryId,navigationVersion:input.navigationVersion},publishGuard=input.publishGuard,label=input.label,drawingInput=input.drawing;
    const matches=()=>{
      const fresh=()=>objectGroupCommitted.current===committed&&sourceCopyCommitted.current===annotations
        &&committed.document===previous&&current.current===previous&&committed.owner===owner&&project.current===owner
        &&committed.generation===generation.current&&scopeProject.current===owner&&scope.current===baseline.scopeId
        &&liveNavigationVersion.current===baseline.navigationVersion
        &&committed.context.scopeId===baseline.scopeId&&committed.context.entryId===baseline.entryId&&committed.context.navigationVersion===baseline.navigationVersion
        &&(previous?entryId(previous)===baseline.entryId&&committed.context.ready:baseline.entryId===null)
        &&!previous?.source&&annotations.owner===owner&&annotations.document===previous&&!annotations.busy&&!annotations.rawPending
        &&annotations.context.scopeId===baseline.scopeId&&annotations.context.entryId===baseline.entryId&&annotations.context.navigationVersion===baseline.navigationVersion
        &&!objectGroupPending.current&&!pendingDuplicateIntent.current;
      if(!fresh())return false;
      try{if(publishGuard!==undefined&&publishGuard()!==true)return false;}catch{return false;}
      return fresh();
    };
    if(!matches())return false;
    let drawing:CadDrawingDocument;try{drawing=cadValidateDrawingDocument(drawingInput);}catch{return false;}
    if(!matches())return false;
    const before=previous?.draftAnnotations??{annotations:[],dimensions:[]};
    return recordDraftAnnotations({...before,drawing},before,label??(locale.startsWith('zh')?'\u7f16\u8f91\u4e8c\u7ef4\u56fe\u7eb8':'Edit 2D drawing'));
  }

  async function splitDraftWall(id:string,offset:number,label:string){
    const previous=current.current;
    if(busy||!previous||previous.source||previous.parameters.components.length>=100)return false;
    const {components}=previous.parameters;
    const wall=components.find(component=>component.id===id);
    if(wall?.kind!=="wall")return false;
    const nextId=newCadComponent("wall",components).id;
    const split=cadSketchSplitWall(wall,offset,nextId);
    if(!split)return false;
    const parameters={...previous.parameters,components:components.flatMap(component=>component.id===id?split:[component])};
    const annotations=previous.draftAnnotations,links=annotations?.objectAnnotations;
    const draftAfter=annotations&&links?{...annotations,objectAnnotations:links.flatMap(link=>link.componentId===id?split.map(wall=>({...link,componentId:wall.id})):[link])}:annotations;
    if((draftAfter?.objectAnnotations?.length??0)>100)return false;
    return acceptDraftParameters(previous,parameters,label,id,undefined,undefined,undefined,draftAfter);
  }

  async function joinDraftWalls(primaryId:string,secondaryIds:string|readonly string[],label:string){
    const previous=current.current;
    if(busy||!previous||previous.source)return false;
    const ids=[primaryId,...(typeof secondaryIds==='string'?[secondaryIds]:secondaryIds)];
    if(new Set(ids).size!==ids.length)return false;
    const {components}=previous.parameters;
    const walls=components.filter((component):component is Extract<CadModelComponent,{kind:"wall"}>=>
      ids.includes(component.id)&&component.kind==="wall");
    if(walls.length!==ids.length)return false;
    const wall=cadSketchJoinWallChain(walls,primaryId);
    if(!wall)return false;
    const names={...(previous.names??objectNames)};
    for(const id of ids)if(id!==primaryId)delete names[id];
    const parameters={...previous.parameters,components:components.filter(component=>!ids.includes(component.id)||component.id===primaryId)
      .map(component=>component.id===primaryId?wall:component)};
    const annotations=previous.draftAnnotations,links=annotations?.objectAnnotations;
    const link=links?.find(link=>link.componentId===primaryId)??links?.find(link=>ids.includes(link.componentId));
    const draftAfter=annotations&&links?{...annotations,objectAnnotations:[...links.filter(link=>!ids.includes(link.componentId)),...(link?[{...link,componentId:primaryId}]:[])]}:annotations;
    return acceptDraftParameters(previous,parameters,label,primaryId,names,undefined,undefined,draftAfter);
  }

  async function convertDraftSlabToProfile(id:string){
    const previous=current.current;
    if(busy||!project.current||!previous||previous.source)return false;
    const source=previous.parameters.components.find(component=>component.id===id);
    const candidate=source?cadDraftEditableProfile(source):null;if(!candidate)return false;
    const parameters={...previous.parameters,components:previous.parameters.components.map(component=>component.id===id?candidate:component)};
    return acceptDraftParameters(previous,parameters,cadDraftEditableProfileLabel(locale),id);
  }
  async function commitDraftComponents(updates: readonly CadModelComponent[], label?: string) {
    const previous = current.current;
    if (busy || !project.current || !previous || previous.source || !updates.length) return false;
    const byId = new Map(previous.parameters.components.map(component => [component.id, component]));
    const replacements = new Map<string, CadModelComponent>();
    for (const component of updates) {
      const old = byId.get(component.id);
      if (!old || replacements.has(component.id) || old.kind !== component.kind
        || old.kind === "primitive" && component.kind === "primitive" && old.primitive !== component.primitive) {
        setError("The drawing selection changed. Select the objects again."); return false;
      }
      replacements.set(component.id, component);
    }
    const parameters = { ...previous.parameters, components: previous.parameters.components.map(component => replacements.get(component.id) ?? component) };
    if (signature({ ...previous, parameters }) === signature(previous)) return true;
    const historyLabel=typeof label==="string"?Array.from(label.replace(/[\u0000-\u001f\u007f]/gu," ").trim()).slice(0,120).join("").trim():"";
    return acceptDraftParameters(previous, parameters, historyLabel||editor.transform);
  }
  async function bisectDraftComponent(id:string,line:import('../drafting/cadDraftBisect').CadDraftCutLine,options?:CadDraftSplitOptions){return splitDraftComponent(id,{line},options);}
  async function knifeDraftComponent(id:string,path:import('../drafting/cadDraftKnife').CadDraftKnifePath,options?:CadDraftSplitOptions){return splitDraftComponent(id,{path},options);}
  async function splitDraftComponent(id:string,cut:{line?:import('../drafting/cadDraftBisect').CadDraftCutLine;path?:import('../drafting/cadDraftKnife').CadDraftKnifePath},options?:CadDraftSplitOptions){
    const previous=current.current,owner=project.current,beforeScope=scope.current,ticket=generation.current;
    if(busy||!owner||!previous||previous.source)return false;
    const source=previous.parameters.components.find(component=>component.id===id);if(!source)return false;
    try{
      const request=structuredClone(cut);
      const compute=request.path?await import('../drafting/cadDraftKnife').then(module=>()=>module.cadDraftKnife(source,request.path!)):await import('../drafting/cadDraftBisect').then(module=>()=>module.cadDraftBisect(source,request.line!));
      if(current.current!==previous||project.current!==owner||scope.current!==beforeScope||generation.current!==ticket)return false;
      if(options?.publishGuard&&options.publishGuard()!==true)return false;
      const split=compute();
      if(previous.parameters.components.length+split.regions.length-1>100)return false;
      const names={...(previous.names??objectNames)},takenNames=new Set(Object.values(names)),created:CadModelComponent[]=[],ids:string[]=[];
      const prefix=names[id]??id;
      for(const [index,region] of split.regions.entries()){
        const nextId=index===0?id:newCadComponent('profile_extrusion',[...previous.parameters.components,...created]).id;
        created.push({...region.component,id:nextId});ids.push(nextId);
        if(index){let suffix=index,name=cadSuffixModelObjectName(prefix,suffix);while(takenNames.has(name))name=cadSuffixModelObjectName(prefix,++suffix);names[nextId]=name;takenNames.add(name);}
      }
      const annotations=previous.draftAnnotations,linked=annotations?.objectAnnotations;
      const draftAfter=annotations&&linked?{...annotations,objectAnnotations:linked.flatMap(link=>link.componentId===id?ids.map(componentId=>({...link,componentId})):[link])}:annotations;
      const accepted=await acceptDraftParameters(previous,{...previous.parameters,components:previous.parameters.components.flatMap(component=>component.id===id?created:[component])},request.path?cadKnifeLabel(locale):locale.startsWith('zh')?'分割楼板区域':'Bisect floor region',ids.at(-1),names,options?.publishGuard,options?.onFailure,draftAfter);
      if(accepted){try{options?.onCreated?.(ids);}catch{}}return accepted?ids:false;
    }catch(cause){try{options?.onFailure?.(cause);}catch{}return false;}
  }
  async function unionDraftRegions(ids:readonly string[],activeId:string,options?:{publishGuard?:()=>boolean;onFailure?:(cause:unknown)=>void;onCreated?:(ids:readonly string[])=>void}){
    const previous=current.current,owner=project.current,beforeScope=scope.current,ticket=generation.current;
    if(busy||!owner||!previous||previous.source||ids.length<2||new Set(ids).size!==ids.length||!ids.includes(activeId))return false;
    const active=previous.parameters.components.find(c=>c.id===activeId),others=previous.parameters.components.filter(c=>ids.includes(c.id)&&c.id!==activeId);if(!active||others.length+1!==ids.length)return false;
    try{
      const {cadDraftRegionUnion}=await import('../drafting/cadDraftRegionUnion');
      if(current.current!==previous||project.current!==owner||scope.current!==beforeScope||generation.current!==ticket||options?.publishGuard&&options.publishGuard()!==true)return false;
      const union=cadDraftRegionUnion([active,...others]);
      if(union.regions.some(region=>!region.component||region.holes.length)||previous.parameters.components.length-ids.length+union.regions.length>100)return false;
      const names={...(previous.names??objectNames)},prefix=names[activeId]??activeId;for(const id of ids)if(id!==activeId)delete names[id];
      const takenNames=new Set(Object.values(names)),created:CadModelComponent[]=[],createdIds:string[]=[];
      for(const [index,region] of union.regions.entries()){
        const id=index===0?activeId:newCadComponent('profile_extrusion',[...previous.parameters.components,...created]).id;created.push({...region.component!,id});createdIds.push(id);
        if(index){let suffix=index,name=cadSuffixModelObjectName(prefix,suffix);while(takenNames.has(name))name=cadSuffixModelObjectName(prefix,++suffix);names[id]=name;takenNames.add(name);}
      }
      const annotations=previous.draftAnnotations,links=annotations?.objectAnnotations,link=links?.find(link=>link.componentId===activeId)??links?.find(link=>ids.includes(link.componentId));
      const draftAfter=annotations&&links?{...annotations,objectAnnotations:[...links.filter(link=>!ids.includes(link.componentId)),...(link?createdIds.map(componentId=>({...link,componentId})):[])]}:annotations;
      const parameters={...previous.parameters,components:previous.parameters.components.flatMap(c=>c.id===activeId?created:ids.includes(c.id)?[]:[c])};
      const accepted=await acceptDraftParameters(previous,parameters,locale.startsWith('zh')?'合并楼板区域':'Union floor regions',activeId,names,options?.publishGuard,options?.onFailure,draftAfter);
      if(accepted){try{options?.onCreated?.(createdIds);}catch{}}return accepted?createdIds:false;
    }catch(cause){try{options?.onFailure?.(cause);}catch{}return false;}
  }
  async function acceptDraftParameters(previous: ModelDocument | null, parameters: CadModelParameters, label: string, selectedAfter?: string, namesAfter?: Record<string, string>, publishGuard?:()=>boolean, onFailure?:(cause:unknown)=>void,draftAnnotationsAfter?:CadModelDraftAnnotations, options:CadModelAcceptanceOptions={}) {
    const {selectionPolicy,acceptedSink,requestSink,selectionAfterIds,
      materials:materialsAfter=previous?.materials,faceMaterials:facesAfter=previous?.faceMaterials}=options;
    const mayPublish=()=>{try{return publishGuard===undefined||publishGuard()===true;}catch{return false;}};
    const owner = project.current;
    if (!owner||!mayPublish()) return false;
    request.current?.abort(); const controller = new AbortController(); request.current = controller;
    const ticket = ++generation.current, before = signature(previous),beforeEntry=previous?entryId(previous):null,beforeScope=scope.current,selectionTicket=selectionVersion.current;
    requestSink?.(controller,ticket);
    setBusy(true); setError("");
    try {
      const model = await buildCadParameterModel(owner, parameters, controller.signal);
      if (ticket !== generation.current || project.current !== owner || scope.current!==beforeScope || controller.signal.aborted || signature(current.current) !== before || (current.current?entryId(current.current):null)!==beforeEntry||!mayPublish()) return false;
      const materials=cadRetainModelMaterials(materialsAfter,model.parameters.components);
      const faceMaterials=cadRetainFaceMaterials(facesAfter,model.parameters.components,model.componentMeshes);
      const next: ModelDocument = { draftAnnotations:draftAnnotationsAfter??previous?.draftAnnotations, parameters: model.parameters, names: namesAfter ?? previous?.names ?? objectNames, label, ...(materials?{materials}:{}), ...(faceMaterials?{faceMaterials}:{}), materialLibrary: previous?.materialLibrary, lighting: previous?.lighting };
      const empty: ModelDocument = { parameters: { units: "m", components: [] }, names: {}, label: editor.newScene };
      trackNameMembers(next);
      current.current = next;
      setHistory(old => ({ present: next, past: [...old.past, old.present ?? empty].slice(-100), future: [] }));
      setResult(model); setAcceptedSignature(signature(next));
      if (namesAfter) setObjectNames(namesAfter);
      setRawNavigationPending(false);
      // Read the intent version before our wrapped setter increments it. Explicit
      // creation/duplication targets retain their existing selection contract.
      const preserveLaterIntent=selectionPolicy==='preserve-later-intent'&&selectionVersion.current!==selectionTicket;
      if(preserveLaterIntent||selectedAfter===undefined){
        const currentSelection=selectionLive.current;
        setObjectSelection(currentSelection.ids,currentSelection.id);
      }else if(selectionAfterIds!==undefined)setObjectSelection(selectionAfterIds,selectedAfter);
      else setSelectedId(selectedAfter);
      if(acceptedSink)acceptedSink.current={model,scopeId:beforeScope,entryId:entryId(next),selectionApplied:!preserveLaterIntent,activeId:selectedAfter??selectionLive.current.id};
      return true;
    } catch (cause) {
      if (ticket === generation.current && !controller.signal.aborted) {try{onFailure?.(cause);}catch{}setError(cadModelingFailureText(cause,locale));}
      return false;
    } finally { if (ticket === generation.current) setBusy(false); }
  }
  async function createEditableSourceCopy(){
    const previous=current.current;
    if(busy||!project.current||scopeProject.current!==project.current||!previous?.source||
      previous.parameters.units!=="m"||!previous.parameters.components.length||
      !result?.geometry.valid||acceptedSignature!==signature(previous))return false;
    // Rebuild the accepted metre geometry as a parameter document. Retain the
    // source-bound document in history; source identity never follows edited geometry.
    return acceptDraftParameters(previous,structuredClone(previous.parameters),
      locale.startsWith('zh')?'创建可编辑副本':'Create editable copy');
  }
  /** Prepare only: no native request, source mutation or history entry. */
  function prepareDuplicateIntent(ids:readonly string[],activeSourceId?:string):CadDuplicateIntent|null{
    const baseline=objectGroupCommitted.current,previous=current.current,owner=project.current;
    if(!baseline||!baseline.context.ready||baseline.generation!==generation.current||!owner||baseline.owner!==owner||!previous
      ||previous.source||baseline.document!==previous||!Array.isArray(ids)||pendingDuplicateIntent.current
      ||scope.current!==baseline.context.scopeId||!baseline.context.entryId)return null;
    const plan=cadPrepareDuplicatePlan({...previous.parameters,names:previous.names??baseline.names},ids,{namingLocale:locale});
    if(!plan||plan.copies.some(copy=>!cadValidTransform(cadCopyTransform(copy.transform))))return null;
    const active=activeSourceId??baseline.selectedId;
    if(active&&!previous.parameters.components.some(component=>component.id===active))return null;
    const activeIndex=plan.sourceIds.indexOf(active),proxyIndex=Math.max(activeIndex,0);
    const activeCopyId=plan.copies[proxyIndex]!.id,activeAfter=activeIndex<0?active:activeCopyId;
    const old=activeDuplicateIntent.current;
    if(old){const state=duplicateIntents.current.get(old);if(state)state.status='released';}
    const intent=cadFreezeDuplicateIntent({scopeId:baseline.context.scopeId,entryId:baseline.context.entryId,
      navigationVersion:baseline.context.navigationVersion,activeSourceId:active,activeCopyId,activeId:activeAfter,sourceIds:[...plan.sourceIds],copies:structuredClone(plan.copies),names:{...plan.names},
      items:plan.copies.map((copy,index)=>({sourceId:plan.sourceIds[index]!,copyId:copy.id,originalTransform:cadCopyTransform(copy.transform)}))});
    duplicateIntents.current.set(intent,{owner,document:previous,documentKey:geometryEditKey(previous),baselineSelectedIds:[...selectionLive.current.ids],
      generation:generation.current,plan:structuredClone(plan),status:'prepared'});
    activeDuplicateIntent.current=intent;
    return intent;
  }
  function releaseDuplicateIntent(intent:CadDuplicateIntent):void{
    if(!intent||typeof intent!=='object')return;
    const state=duplicateIntents.current.get(intent);
    if(!state||state.status==='consumed')return;
    state.status='released';
    if(activeDuplicateIntent.current===intent)activeDuplicateIntent.current=null;
    if(pendingDuplicateIntent.current===intent)pendingDuplicateIntent.current=null;
    const owned=state.request;
    // Client cancellation only: this is not evidence that native compute stopped.
    // Never invalidate or abort a newer request owned by another operation.
    if(owned&&request.current===owned.controller&&generation.current===owned.generation){
      generation.current+=1;
      request.current=null;
      setBusy(false);
      owned.controller.abort();
    }
  }
  async function commitDuplicateIntent(intent:CadDuplicateIntent,delta:CadDuplicateTransform,options?:{publishGuard?:()=>boolean}):Promise<CadDuplicateIntentCommitReceipt|false>{
    if(!intent||typeof intent!=='object')return false;
    const state=duplicateIntents.current.get(intent),baseline=objectGroupCommitted.current;
    if(!state||state.status!=='prepared'||activeDuplicateIntent.current!==intent||pendingDuplicateIntent.current
      ||!baseline?.context.ready||generation.current!==state.generation)return false;
    const previous=state.document,owner=state.owner,publishGuard=options?.publishGuard;
    const currentMatches=()=>{
      const latest=objectGroupCommitted.current;
      if(state.status!=='pending'||activeDuplicateIntent.current!==intent||pendingDuplicateIntent.current!==intent
        ||!latest||latest.owner!==owner||project.current!==owner||current.current!==previous
        ||latest.document!==previous||scope.current!==intent.scopeId||latest.context.scopeId!==intent.scopeId
        ||latest.context.entryId!==intent.entryId||latest.context.navigationVersion!==intent.navigationVersion
        ||generation.current!==(state.request?.generation??state.generation)
        ||state.request&&(request.current!==state.request.controller||state.request.controller.signal.aborted)
        ||geometryEditKey(previous)!==state.documentKey)return false;
      return true;
    };
    const matches=()=>{
      if(!currentMatches())return false;
      try{if(publishGuard!==undefined&&publishGuard()!==true)return false;}catch{return false;}
      // A user guard can synchronously edit, release, navigate or start a request.
      // Recheck every owner/document/request fact after that callback returns.
      return currentMatches();
    };
    // Reserve/consume before any await or user callback. A token is never replayed.
    state.status='pending';pendingDuplicateIntent.current=intent;
    try{
      if(!matches())return false;
      const plan=cadPrepareDuplicatePlan({...previous.parameters,names:previous.names??baseline.names},intent.sourceIds,{namingLocale:state.plan.namingLocale!});
      if(!plan||JSON.stringify(plan)!==JSON.stringify(state.plan))return false;
      const copies=cadApplyDuplicateIntent(plan,delta);if(!copies)return false;
      const annotations=copiedDraftAnnotations(previous,plan.sourceIds,copies);if(annotations===null)return false;
      const parameters=structuredClone({...previous.parameters,components:[...previous.parameters.components,...copies]});
      const sources=new Set(intent.sourceIds);
      const selectedAfter=[...state.baselineSelectedIds.filter(id=>!sources.has(id)),...copies.map(copy=>copy.id)];
      const sink:ModelAcceptedSink={current:null};
      const accepted=await acceptDraftParameters(previous,parameters,editor.duplicate,intent.activeId??intent.activeCopyId,plan.names,matches,undefined,annotations,{
        selectionPolicy:'preserve-later-intent',acceptedSink:sink,requestSink:(controller,ticket)=>{state.request={controller,generation:ticket};},
        selectionAfterIds:selectedAfter,...copiedMaterials(previous,plan.sourceIds,copies),
      });
      if(!accepted||!sink.current)return false;
      return Object.freeze({createdIds:Object.freeze(copies.map(copy=>copy.id)),selectedIds:Object.freeze(selectedAfter),activeId:sink.current.activeId,
        selectionApplied:sink.current.selectionApplied,scopeId:sink.current.scopeId,entryId:sink.current.entryId,
        navigationVersion:intent.navigationVersion,model:sink.current.model});
    }catch{return false;}finally{
      state.status='consumed';
      if(pendingDuplicateIntent.current===intent)pendingDuplicateIntent.current=null;
      if(activeDuplicateIntent.current===intent)activeDuplicateIntent.current=null;
    }
  }
  async function duplicateComponent(id: string) {
    return Boolean(await duplicateComponents([id]));
  }
  function editablePresentationDocument(ids: readonly string[]) {
    const previous = current.current, stamp = objectGroupCommitted.current, owner = project.current;
    if (!previous || !stamp?.context.ready || !owner || owner !== projectId || stamp.owner !== owner || stamp.document !== previous
      || stamp.generation !== generation.current || stamp.context.scopeId !== scope.current || busy) return null;
    if (!ids.length) return previous;
    const available = new Set(previous.parameters.components.map(({id}) => id));
    return ids.every(id => available.has(id)) ? previous : null;
  }
  function commitSceneLighting(value: CadSceneLighting, expected: CadModelHistoryContext, label: string): boolean {
    const previous = editablePresentationDocument([]);
    const live = objectGroupCommitted.current?.context;
    if (!previous || !live || live.scopeId !== expected.scopeId || live.entryId !== expected.entryId
      || live.navigationVersion !== expected.navigationVersion) return false;
    const lighting = cadReadSceneLighting(value, previous.lighting);
    if (!lighting) return false;
    change(document => ({...document, lighting}), label);
    return true;
  }
  function applyObjectMaterial(ids: readonly string[], value: CadObjectMaterial | null): boolean {
    const previous = ids.length ? editablePresentationDocument(ids) : null;
    if (!previous) return false;
    const material = value === null ? null : cadReadObjectMaterial(value, previous.materialLibrary);
    if (value !== null && !material) return false;
    const materials = cadAssignObjectMaterials(previous.materials, ids, material);
    if (materials !== previous.materials) change(document => ({...document, materials}), locale.startsWith('zh') ? '应用材质' : 'Apply material');
    return true;
  }
  function editFaceMaterial(edit:CadFaceMaterialEdit):boolean {
    const previous=editablePresentationDocument([edit.id]);
    const layout=cadComponentFaceLayout(result?.componentMeshes,edit.id);
    if(!previous||!layout)return false;
    const faceMaterials=cadEditFaceMaterials(previous.faceMaterials,layout,edit,previous.materialLibrary);
    if(faceMaterials===null)return false;
    const label=edit.kind==='assign'?(locale.startsWith('zh')?'分配面材质':'Assign face material')
      :edit.kind==='add'?(locale.startsWith('zh')?'添加材质槽':'Add material slot'):(locale.startsWith('zh')?'删除材质槽':'Remove material slot');
    change(document=>({...document,faceMaterials}),label);
    return true;
  }
  function saveNamedMaterial(material: CadNamedMaterial, images: Readonly<Record<string, CadMaterialImage>>, ids: readonly string[] = [],
    faceSelection?:CadFaceSelection): boolean {
    const previous = editablePresentationDocument(faceSelection?[faceSelection.id]:ids);
    if (!previous) return false;
    const materialLibrary = cadSaveNamedMaterial(previous.materialLibrary, material, images);
    if(faceSelection){
      const layout=cadComponentFaceLayout(result?.componentMeshes,faceSelection.id);
      if(!layout)return false;
      const faceMaterials=cadEditFaceMaterials(previous.faceMaterials,layout,
        {...faceSelection,kind:'assign',materialId:material.id},materialLibrary);
      if(faceMaterials===null)return false;
      change(document=>({...document,materialLibrary,faceMaterials}),locale.startsWith('zh')?'分配面材质':'Assign face material');
      return true;
    }
    const materials = cadAssignObjectMaterials(previous.materials, ids, {materialId: material.id});
    change(document => ({...document, materialLibrary, materials}), locale.startsWith('zh')
      ? (ids.length ? '应用自定义材质' : '保存自定义材质')
      : (ids.length ? 'Apply custom material' : 'Save custom material'));
    return true;
  }
  function removeNamedMaterial(id: string): boolean {
    const previous = editablePresentationDocument([]);
    if (!previous?.materialLibrary || !Object.hasOwn(previous.materialLibrary.materials, id)) return false;
    const materialLibrary = cadRemoveNamedMaterial(previous.materialLibrary, id);
    const members = Object.entries(previous.materials ?? {}).filter(([, assigned]) => 'materialId' in assigned && assigned.materialId === id);
    const materials = cadAssignObjectMaterials(previous.materials, members.map(([member]) => member), null);
    const faceMaterials=cadRemoveFaceMaterial(previous.faceMaterials,id);
    change(document => ({...document, materialLibrary, materials,faceMaterials}), locale.startsWith('zh') ? '删除自定义材质' : 'Delete custom material');
    return true;
  }
  async function arrayModelObjects(ids: readonly string[], input: CadModelArrayInput, publishGuard: () => boolean) {
    const previous = current.current, stamp = objectGroupCommitted.current, owner = project.current;
    if (!previous || previous.source || !stamp?.context.ready || !owner || stamp.owner !== owner || stamp.document !== previous
      || stamp.generation !== generation.current || stamp.context.scopeId !== scope.current || busy) return false;
    if (input.assembly && !capabilities?.assemblyModels && previous.parameters.composition !== 'assembly') return false;
    const capacity = capabilities?.assemblyComponentLimit === CAD_ASSEMBLY_COMPONENT_LIMIT ? CAD_ASSEMBLY_COMPONENT_LIMIT : CAD_FUSED_COMPONENT_LIMIT;
    const plan = cadPlanModelArray(previous.parameters, previous.names ?? objectNames, ids, input, capacity, locale);
    if (!plan) return false;
    const draftAfter = copiedDraftAnnotations(previous, plan.sourceIds, plan.copies);
    if (draftAfter === null) return false;
    return acceptDraftParameters(previous, plan.parameters, locale.startsWith('zh') ? '三维阵列' : '3D array',
      plan.copies.at(-1)!.id, plan.names, publishGuard, undefined, draftAfter,
      {selectionPolicy:'preserve-later-intent',...copiedMaterials(previous,plan.sourceIds,plan.copies)});
  }
  async function arrayDraftComponents(ids:readonly string[],count:number,step:readonly[number,number],options:{publishGuard:()=>boolean;onFailure?:(cause:unknown)=>void}){
    const previous=current.current;
    if(!previous||previous.source||busy||!project.current||typeof options.publishGuard!=='function')return false;
    try{if(options.publishGuard()!==true)return false;}catch{return false;}
    const plan=cadDraftArrayPlan({components:previous.parameters.components,names:previous.names??objectNames},ids,count,step);if(!plan)return false;
    const draftAfter=copiedDraftAnnotations(previous,plan.sourceIds,plan.copies);if(draftAfter===null)return false;
    const accepted=await acceptDraftParameters(previous,{...previous.parameters,components:[...previous.parameters.components,...plan.copies]},locale.startsWith('zh')?'线性阵列':'Linear array',plan.copies.at(-1)!.id,plan.names,options.publishGuard,options.onFailure,draftAfter,copiedMaterials(previous,plan.sourceIds,plan.copies));
    return accepted?plan.copies.map(component=>component.id):false;
  }
  function copiedDraftAnnotations(document:ModelDocument,sourceIds:readonly string[],copies:readonly CadModelComponent[]):CadModelDraftAnnotations|undefined|null{
    const annotations=document.draftAnnotations,links=annotations?.objectAnnotations;
    if(!annotations||!links)return annotations;
    const copiedIds=new Set(copies.map(copy=>copy.id)),bySource=new Map(links.map(link=>[link.componentId,link]));
    // A newly allocated object owns its link; imported orphan links cannot bind
    // accidentally merely because an ID was reused by the duplication plan.
    const objectAnnotations=[...links.filter(link=>!copiedIds.has(link.componentId)),...copies.flatMap((copy,index)=>{
      const link=bySource.get(sourceIds[index]!);return link?[{...link,componentId:copy.id}]:[];
    })];
    return objectAnnotations.length>100?null:{...annotations,objectAnnotations};
  }
  async function duplicateComponents(ids: readonly string[], options?:{prepared:{plan:CadDuplicatePlan;delta:readonly[number,number]};publishGuard:()=>boolean;onFailure?:(cause:unknown)=>void;operationLabel?:string}) {
    if(options)return duplicatePreparedComponents(ids,options);
    const document = current.current;
    if (!document || document.source || busy) return false;
    const originals = document.parameters.components.filter(item => ids.includes(item.id));
    if (!originals.length || document.parameters.components.length + originals.length > cadModelComponentLimit(document.parameters.composition)) return false;
    const names = document.names ?? objectNames;
    const usedNames = new Set([...Object.values(names), ...document.parameters.components.map(item => Object.hasOwn(names, item.id) ? names[item.id]! : cadEditorObjectName(item,locale))]);
    const taken = new Set(document.parameters.components.map(item => item.id)), newNames: Record<string,string> = {}, duplicates: CadModelComponent[] = [];
    for (const original of originals) {
      const stem = original.id.slice(0, 55); let index = 1, nextId = `${stem}_${String(index).padStart(3, "0")}`;
      while (taken.has(nextId)) nextId = `${stem}_${String(++index).padStart(3, "0")}`;
      taken.add(nextId);
      const duplicate: CadModelComponent = JSON.parse(JSON.stringify(original)); duplicate.id = nextId; duplicates.push(duplicate);
      const fallback=cadEditorObjectName(original,locale);
      const name=cadUniqueModelObjectName(Object.hasOwn(names,original.id)?names[original.id]!:fallback,usedNames,fallback);
      usedNames.add(name);newNames[nextId] = name;
    }
    const draftAfter=copiedDraftAnnotations(document,originals.map(item=>item.id),duplicates);
    if(draftAfter===null)return false;
    const accepted = await acceptDraftParameters(document,
      { ...document.parameters, components: [...document.parameters.components, ...duplicates] },
      editor.duplicate, duplicates.at(-1)!.id, { ...names, ...newNames },undefined,undefined,draftAfter,
      copiedMaterials(document,originals.map(item=>item.id),duplicates));
    return accepted ? duplicates.map(item => item.id) : false;
  }
  async function duplicatePreparedComponents(ids:readonly string[],options:{prepared:{plan:CadDuplicatePlan;delta:readonly[number,number]};publishGuard:()=>boolean;onFailure?:(cause:unknown)=>void;operationLabel?:string}){
    const previous=current.current;
    if(!previous||previous.source||busy||!project.current||typeof options.publishGuard!=='function')return false;
    try{if(options.publishGuard()!==true)return false;}catch{return false;}
    const plan=cadPrepareDuplicatePlan({components:previous.parameters.components,names:previous.names??objectNames},ids,options.prepared.plan.namingLocale===undefined?undefined:{namingLocale:options.prepared.plan.namingLocale});
    if(!plan||JSON.stringify(plan)!==JSON.stringify(options.prepared.plan))return false;
    const copies=cadTranslateDuplicatePlan(plan,options.prepared.delta);if(!copies)return false;
    const draftAfter=copiedDraftAnnotations(previous,plan.sourceIds,copies);if(draftAfter===null)return false;
    const accepted=await acceptDraftParameters(previous,{...previous.parameters,components:[...previous.parameters.components,...copies]},options.operationLabel??editor.duplicate,copies.at(-1)!.id,plan.names,options.publishGuard,options.onFailure,draftAfter,copiedMaterials(previous,plan.sourceIds,copies));
    return accepted?copies.map(item=>item.id):false;
  }
  async function commitTransform(id: string, transform: CadObjectTransform) {
    const document = current.current;
    if (!document || document.source || busy || !document.parameters.components.some(item => item.id === id)) return false;
    const parameters = { ...document.parameters, components: document.parameters.components.map(item => item.id === id ? { ...item, transform } : item) };
    if (signature({ ...document, parameters }) === signature(document)) return generate();
    return acceptDraftParameters(document, parameters, editor.transform);
  }
  /** One authored-document CAS, never a sequence of per-object history writes. */
  async function commitObjectTransforms(input:CadObjectGroupTransformCommit):Promise<boolean>{
    const committed=objectGroupCommitted.current,previous=current.current,owner=project.current;
    if(!input||!committed||!committed.context.ready||!owner||!previous||previous.source||committed.document!==previous||committed.owner!==owner
      ||!Array.isArray(input.items)||!input.items.length||input.items.length>100
      ||typeof input.scopeId!=="string"||typeof input.entryId!=="string"||!Number.isSafeInteger(input.navigationVersion)
      ||objectGroupPending.current?.scopeId===input.scopeId&&objectGroupPending.current.owner===owner)return false;
    const baseline={scopeId:input.scopeId,entryId:input.entryId,navigationVersion:input.navigationVersion},publishGuard=input.publishGuard;
    const originals=new Map<string,string>(),nextTransforms=new Map<string,CadObjectTransform>();
    const matches=()=>{
      const latest=objectGroupCommitted.current;
      if(!latest||latest.document!==previous||latest.owner!==owner||project.current!==owner||current.current!==previous||scope.current!==baseline.scopeId
        ||latest.context.scopeId!==baseline.scopeId||latest.context.entryId!==baseline.entryId||latest.context.navigationVersion!==baseline.navigationVersion||entryId(previous)!==baseline.entryId)return false;
      try{return (publishGuard===undefined||publishGuard()===true)&&previous.parameters.components.every(component=>!originals.has(component.id)||JSON.stringify(cadCopyTransform(component.transform))===originals.get(component.id));}catch{return false;}
    };
    try{
      for(const item of input.items){
        if(!item||typeof item.id!=="string"||!item.id||originals.has(item.id)||!item.nextTransform||item.originalTransform===null)return false;
        const component=previous.parameters.components.find(component=>component.id===item.id);if(!component)return false;
        const original=cadCopyTransform(item.originalTransform),next=cadCopyTransform(item.nextTransform),actual=cadCopyTransform(component.transform);
        if(!cadValidTransform(original)||!cadValidTransform(next)||JSON.stringify(original)!==JSON.stringify(actual))return false;
        originals.set(item.id,JSON.stringify(original));if(JSON.stringify(next)!==JSON.stringify(actual))nextTransforms.set(item.id,next);
      }
      if(!matches())return false;if(!nextTransforms.size)return true;
      // Own every submitted tuple before the first service/capability await.
      const parameters=structuredClone({...previous.parameters,components:previous.parameters.components.map(component=>nextTransforms.has(component.id)?{...component,transform:nextTransforms.get(component.id)!}:component)});
      const token={};objectGroupPending.current={scopeId:baseline.scopeId,owner,token};
      try{return await acceptDraftParameters(previous,parameters,editor.transform,undefined,previous.names??committed.names,matches,undefined,previous.draftAnnotations);}
      finally{if(objectGroupPending.current?.token===token)objectGroupPending.current=null;}
    }catch{return false;}
  }
  function restoreDocument(document: ModelDocument, names: Record<string, string> = {}) {
    const restored = { ...document, names };
    newDocument(document.parameters); current.current = restored;
    setHistory({ present: restored, past: [], future: [] }); setObjectNames(names);
  }
  function getDocumentSnapshot(includePresentationAssets = true): ModelDocument | null {
    const document = current.current;
    return document ? JSON.parse(JSON.stringify({ ...document, names: document.names ?? objectNames,
      materialLibrary: includePresentationAssets ? document.materialLibrary : undefined,
      lighting: includePresentationAssets ? document.lighting : undefined })) as ModelDocument : null;
  }
  async function importDocument(document: ModelDocument, names: Record<string, string> = {}) {
    const owner = project.current;
    if (!owner || busy) return false;
    if (!document.source && document.parameters.components.length === 0) {
      const previous = current.current;
      if (previous && !previous.source && previous.parameters.components.length === 0 && scopeProject.current === owner) {
        // Opening another authored 2D file is one reversible document edit.
        // Keep the current drawing and its history instead of destroying it.
        const imported = structuredClone({ ...document, names });
        generation.current += 1; request.current?.abort();
        change(() => imported, editor.open);
        setResult(null); setAcceptedSignature(""); setObjectNames(imported.names);
        setSelectedId(""); setRawNavigationPending(false); setError("");
        return true;
      }
      restoreDocument(document, names); return true;
    }
    request.current?.abort(); const controller = new AbortController(); request.current = controller;
    const ticket = ++generation.current, before = signature(current.current),beforeScope=scope.current,beforeEntry=current.current?entryId(current.current):null;
    setBusy(true); setError("");
    try {
      // Scene files can change camera, materials or lights while retaining the already validated authored geometry.
      const accepted = !document.source && scopeProject.current === owner && result?.geometry.valid
        && acceptedSignature === signature(document) ? result : undefined;
      const model = accepted ?? (document.source ? await buildCadSourceModel(owner, document.source, controller.signal)
        : await buildCadParameterModel(owner, document.parameters, controller.signal));
      if (ticket !== generation.current || project.current !== owner || scope.current!==beforeScope || controller.signal.aborted || signature(current.current) !== before || (current.current?entryId(current.current):null)!==beforeEntry) return false;
      const materials = cadRetainModelMaterials(document.materials,model.parameters.components);
      const faceMaterials=cadRetainFaceMaterials(document.faceMaterials,model.parameters.components,model.componentMeshes);
      const next: ModelDocument = { draftAnnotations:document.draftAnnotations, parameters: model.parameters, names, label: editor.open, ...(materials ? {materials} : {}), ...(faceMaterials?{faceMaterials}:{}), ...(document.source ? { source: document.source } : {}), materialLibrary: document.materialLibrary, lighting:document.lighting };
      resetScope();current.current = next; setHistory({ present: next, past: [], future: [] });
      setResult(model); setAcceptedSignature(signature(next)); setObjectNames(names); setSelectedId(model.parameters.components[0]?.id ?? "");
      return true;
    } catch (cause) {
      if (ticket === generation.current && !controller.signal.aborted) setError(cadModelingFailureText(cause,locale));
      return false;
    } finally { if (ticket === generation.current) setBusy(false); }
  }
  async function jumpToHistory(index: number) {
    const owner=project.current;
    if (busy || !owner || !history.present || !current.current || entryId(current.current)!==entryId(history.present) || !Number.isInteger(index)) return false;
    const entries = [...history.past, history.present, ...history.future], document = entries[index];
    if (!document) return false;
    if(index===history.past.length)return true;
    const previous=current.current,beforeEntry=previous?entryId(previous):null,beforeScope=scope.current;
    const targetSelection=historySelection.current.get(entryId(document)),selectionTicket=selectionVersion.current;
    request.current?.abort();const controller=new AbortController();request.current=controller;const ticket=++generation.current;
    setBusy(true);setError("");
    try{
      const model=!document.parameters.components.length?null:result&&acceptedSignature===signature(document)?result:document.source
        ?await buildCadSourceModel(owner,document.source,controller.signal)
        :await buildCadParameterModel(owner,document.parameters,controller.signal);
      if(ticket!==generation.current||project.current!==owner||scope.current!==beforeScope||controller.signal.aborted||(current.current?entryId(current.current):null)!==beforeEntry)return false;
      const accepted=model?carryIdentity(document,{...document,parameters:model.parameters,
        faceMaterials:cadRetainFaceMaterials(document.faceMaterials,model.parameters.components,model.componentMeshes)}):document;
      current.current=accepted;setHistory({present:accepted,past:entries.slice(0,index),future:entries.slice(index+1)});
      setResult(model);setAcceptedSignature(model?signature(accepted):"");setObjectNames(document.names??{});
      setRawNavigationPending(false);
      // A deliberate selection change while rebuilding takes precedence over history.
      if(selectionVersion.current===selectionTicket){
        const target=targetSelection??{ids:selectionLive.current.ids,activeId:selectionLive.current.id};
        setObjectSelection(target.ids,target.activeId);
      }
      setNavigationVersion(version=>version+1);return true;
    }catch(cause){if(ticket===generation.current&&!controller.signal.aborted)setError(cause instanceof Error?cause.message:String(cause));return false;}
    finally{if(ticket===generation.current)setBusy(false);}
  }
  const historyEntries = [...history.past, ...(history.present ? [history.present] : []), ...history.future].map((document, index) => ({
    id: entryId(document), label: document.label ?? editor.details, active: index === history.past.length, disabled: busy
  }));

  async function generate(source?: CadSourceModelInput) {
    const owner = project.current, document = current.current;
    if (!owner || (!document && !source) || !source && !document?.parameters.components.length) return false;
    const navigationSelection=rawNavigationPending&&document?historySelection.current.get(entryId(document)):undefined;
    const selectionTicket=selectionVersion.current;
    request.current?.abort(); const controller = new AbortController(); request.current = controller;
    const ticket = ++generation.current,beforeScope=scope.current,beforeEntry=document?entryId(document):null; setBusy(true); setError("");
    const submitted = source ? undefined : signature(document);
    try {
      const selectedSource = source ?? document?.source;
      const model = selectedSource ? await buildCadSourceModel(owner, selectedSource, controller.signal)
        : await buildCadParameterModel(owner, document!.parameters, controller.signal);
      if (ticket !== generation.current || project.current !== owner || scope.current!==beforeScope || controller.signal.aborted || (current.current?entryId(current.current):null)!==beforeEntry) return false;
      if (submitted && submitted !== signature(current.current)) return false;
      const previousSource=document?.source;
      const sameSource=source&&previousSource&&source.kind===previousSource.kind&&source.confirmedScaleToMeters===previousSource.confirmedScaleToMeters&&source.file.resourceId===previousSource.file.resourceId&&source.file.fileId===previousSource.file.fileId&&source.file.sha256===previousSource.file.sha256&&source.selections.length===previousSource.selections.length&&source.selections.every((item,index)=>{
        const old=previousSource.selections[index]!;return item.entityId===old.entityId&&item.handle===old.handle&&item.fingerprint===old.fingerprint;
      });
      const names=source?Object.fromEntries(model.parameters.components.flatMap(component=>{
        const link=cadSourceComponentLink(source,model,component.id),previousName=sameSource?document?.names?.[component.id]:undefined;
        return link?[[component.id,typeof previousName==="string"?previousName:`${cadEditorObjectName(component,locale)} ${link.handle}`]]:[];
      })):document?.names;
      // An accepted replacement is a different drawing scope even if component
      // IDs happen to match. Keep annotations only for the same calibrated basis.
      const materials=source&&!sameSource?undefined:cadRetainModelMaterials(document?.materials,model.parameters.components);
      const faceMaterials=source&&!sameSource?undefined:cadRetainFaceMaterials(document?.faceMaterials,model.parameters.components,model.componentMeshes);
      const next: ModelDocument = { draftAnnotations:source&&!sameSource?undefined:document?.draftAnnotations, parameters: model.parameters, names, label: document?.label ?? editor.generate, ...(materials ? {materials} : {}), ...(faceMaterials?{faceMaterials}:{}), ...(selectedSource ? { source: selectedSource } : {}), materialLibrary: source && !sameSource ? undefined : document?.materialLibrary, lighting:source&&!sameSource?undefined:document?.lighting };
      if(source&&!sameSource)resetScope();else if(document&&(!source||JSON.stringify(source)===JSON.stringify(document.source)))carryIdentity(document,next);
      trackNameMembers(next);
      current.current = next;
      setHistory(old => ({ ...old, present: next, ...(source ? { past: [], future: [] } : {}) }));
      setResult(model); setObjectNames(names??{}); setAcceptedSignature(signature(next));
      setRawNavigationPending(false);
      if(source&&!sameSource)setSelectedId(id => model.parameters.components.some(item => item.id === id) ? id : model.parameters.components[0]?.id ?? "");
      else{
        const target=selectionVersion.current===selectionTicket&&navigationSelection?navigationSelection
          :{ids:selectionLive.current.ids,activeId:selectionLive.current.id};
        setObjectSelection(target.ids,target.activeId);
      }
      return true;
    } catch (cause) {
      if (ticket === generation.current && !controller.signal.aborted) setError(cadModelingFailureText(cause,locale,source?.kind??document?.source?.kind));
      return false;
    } finally { if (ticket === generation.current) setBusy(false); }
  }

  const historyContext:CadModelHistoryContext={scopeId,entryId:history.present?entryId(history.present):null,retainedEntryIds:historyEntries.map(entry=>entry.id),navigationVersion,
    ready:scopeProject.current===projectId&&!busy&&!rawNavigationPending&&!!history.present&&(!history.present.parameters.components.length||!!result&&acceptedSignature===signature(history.present))};
  // New batch commands read only the last committed owner/navigation baseline,
  // including when called through a retained controller closure.
  useLayoutEffect(()=>{
    const snapshot={context:{...historyContext},document:history.present,owner:projectId,names:objectNames,generation:generation.current,selectedId};objectGroupCommitted.current=snapshot;
    return()=>{if(objectGroupCommitted.current===snapshot)objectGroupCommitted.current=null;};
  });
  useLayoutEffect(()=>{const snapshot={owner:projectId,document:history.present,context:{...historyContext},busy,rawPending:rawNavigationPending};sourceCopyCommitted.current=snapshot;return()=>{if(sourceCopyCommitted.current===snapshot)sourceCopyCommitted.current=null;};});
  useLayoutEffect(()=>{
    const stamp={owner:projectId,scopeId,navigationVersion,generation:generation.current,
      selectionVersion:selection.version,selectionEpoch,selectedId,busy,rawPending:rawNavigationPending,acceptedResult:result};
    inspectorCommitted.current=stamp;
    return()=>{if(inspectorCommitted.current===stamp)inspectorCommitted.current=null;};
  });
  return {captureModelObjectName,isModelObjectNameIntentCurrent,commitModelObjectName,selectionRevision:selection.version,selectionEpoch,commitInspectorComponent,historyContext, draftAnnotations:history.present?.draftAnnotations, parameters: history.present?.parameters ?? null, source: history.present?.source, materials: history.present?.materials, faceMaterials:history.present?.faceMaterials, materialLibrary: history.present?.materialLibrary, lighting:history.present?.lighting, commitSceneLighting, applyObjectMaterial, editFaceMaterial, saveNamedMaterial, removeNamedMaterial, arrayModelObjects, result, capabilities, busy, error,
    dirty: Boolean(history.present?.parameters.components.length) && (!result || acceptedSignature !== signature(history.present)), selectedId, selectedIds, setSelectedId, setSelectedIds, setObjectSelection,
    selectedComponent: history.present?.parameters.components.find(item => item.id === selectedId),
    canUndo: history.past.length > 0, canRedo: history.future.length > 0,
    prepareDuplicateIntent, commitDuplicateIntent, releaseDuplicateIntent,
    objectNames, renameComponent, duplicateComponent, duplicateComponents, arrayDraftComponents, removeComponents, addPrimitive, appendDraftShape, appendDraftShapes, commitDraftComponents, splitDraftWall, joinDraftWalls, recordDraftAnnotations, commitDrawingDocument, createEditableSourceCopy, commitTransform, commitObjectTransforms, createDrawingSourceCopy, restoreDocument, getDocumentSnapshot, importDocument, historyEntries, activeHistoryIndex:history.past.length, jumpToHistory,
    unionDraftRegions,bisectDraftComponent,knifeDraftComponent,convertDraftSlabToProfile,newScene, newDocument, updateComponent, addComponent, removeComponent, undo, redo, generate };
}
export type CadModelingController = Omit<ReturnType<typeof useCadModeling>,'selectedIds'|'setSelectedIds'|'setObjectSelection'|'captureModelObjectName'|'isModelObjectNameIntentCurrent'|'commitModelObjectName'|'selectionEpoch'|'selectionRevision'|'commitInspectorComponent'|'prepareDuplicateIntent'|'commitDuplicateIntent'|'releaseDuplicateIntent'|'arrayDraftComponents'|'unionDraftRegions'|'bisectDraftComponent'|'knifeDraftComponent'|'historyContext'|'appendDraftShapes'|'splitDraftWall'|'joinDraftWalls'|'recordDraftAnnotations'|'commitDrawingDocument'|'draftAnnotations'|'createEditableSourceCopy'|'commitObjectTransforms'|'createDrawingSourceCopy'|'materials'|'faceMaterials'|'editFaceMaterial'|'materialLibrary'|'lighting'|'commitSceneLighting'|'applyObjectMaterial'|'saveNamedMaterial'|'removeNamedMaterial'|'arrayModelObjects'>&{selectedIds?:readonly string[];setSelectedIds?:ReturnType<typeof useCadModeling>['setSelectedIds'];setObjectSelection?:ReturnType<typeof useCadModeling>['setObjectSelection'];captureModelObjectName?:ReturnType<typeof useCadModeling>['captureModelObjectName'];isModelObjectNameIntentCurrent?:ReturnType<typeof useCadModeling>['isModelObjectNameIntentCurrent'];commitModelObjectName?:ReturnType<typeof useCadModeling>['commitModelObjectName'];readonly selectionEpoch:number;readonly selectionRevision?:number;commitInspectorComponent?:ReturnType<typeof useCadModeling>['commitInspectorComponent'];prepareDuplicateIntent?:ReturnType<typeof useCadModeling>['prepareDuplicateIntent'];commitDuplicateIntent?:ReturnType<typeof useCadModeling>['commitDuplicateIntent'];releaseDuplicateIntent?:ReturnType<typeof useCadModeling>['releaseDuplicateIntent'];createDrawingSourceCopy?:ReturnType<typeof useCadModeling>['createDrawingSourceCopy'];commitObjectTransforms?:ReturnType<typeof useCadModeling>['commitObjectTransforms'];arrayDraftComponents?:ReturnType<typeof useCadModeling>['arrayDraftComponents'];unionDraftRegions?:ReturnType<typeof useCadModeling>['unionDraftRegions'];bisectDraftComponent?:ReturnType<typeof useCadModeling>['bisectDraftComponent'];knifeDraftComponent?:ReturnType<typeof useCadModeling>['knifeDraftComponent'];appendDraftShapes?:ReturnType<typeof useCadModeling>['appendDraftShapes'];historyContext?:CadModelHistoryContext;splitDraftWall?:ReturnType<typeof useCadModeling>['splitDraftWall'];joinDraftWalls?:ReturnType<typeof useCadModeling>['joinDraftWalls'];recordDraftAnnotations?:ReturnType<typeof useCadModeling>['recordDraftAnnotations'];commitDrawingDocument?:ReturnType<typeof useCadModeling>['commitDrawingDocument'];createEditableSourceCopy?:ReturnType<typeof useCadModeling>['createEditableSourceCopy'];draftAnnotations?:CadModelDraftAnnotations} & Partial<Pick<ReturnType<typeof useCadModeling>,'materials'|'faceMaterials'|'editFaceMaterial'|'materialLibrary'|'lighting'|'commitSceneLighting'|'applyObjectMaterial'|'saveNamedMaterial'|'removeNamedMaterial'|'arrayModelObjects'>>;
