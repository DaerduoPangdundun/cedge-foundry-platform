import {readCadRootMetadataReferences,type CadRootMetadataReferences} from './cadMcpRootMetadata';
import {createPlatformMcpClient} from '../../../shared/platform-mcp';
import type {CadProjectDrawing} from '../modeling/cadModelingContracts';
import type {CadSourceDisplayBinding} from '../source/cadSourceDisplayContracts';
import {readCadQuantityPins,type CadQuantityCall,type CadQuantityPins} from './cadMcpQuantities';
import {assertCadSourceEvidenceSource,cadSourceEvidenceRequests,hydrateCadSourceEvidence,readCadSelectedSourceEvidence,type CadSourceEvidencePage} from './cadMcpSourceEvidence';

export type CadMcpEntityGeometryRequest={
    readonly entityType?:'HATCH'|'REGION'|'ELLIPSE'|'LWPOLYLINE'|'SPLINE';
    readonly rootInsertHandle:string;
    readonly definitionHandle:string;
    readonly definitionBlockName:string;
    readonly definitionLayer:string;
};
export type CadMcpEntityGeometryRecord=CadMcpEntityGeometryRequest&{
    readonly rootEntityId:string;
    readonly definitionEntityId:string;
    readonly geometryJson:string;
};
export type CadDefinitionInventoryHint=readonly Readonly<{blockName:string;sceneRows:number}>[];
export type LoadCadMcpEntityGeometryEvidenceInput={
    projectId:string;
    file:CadProjectDrawing;
    binding:CadSourceDisplayBinding;
    entityType?:'HATCH'|'REGION'|'ELLIPSE'|'LWPOLYLINE'|'SPLINE';
    requests:readonly CadMcpEntityGeometryRequest[];
    maximumEvidenceBytes?:number;
    rootMetadata?:CadRootMetadataReferences;
    definitionInventory?:CadDefinitionInventoryHint;
    signal?:AbortSignal;
    onProgress?:(completed:number,total:number)=>void;
};
export type CadMcpEntityGeometryEvidence={
    readonly evidenceBytes:number;
    readonly records:ReadonlyMap<string,CadMcpEntityGeometryRecord>;
};

const metadataFields=['entityId','handle','containerType','containerName','entityType','layer'];
const handlePattern=/^[A-F0-9]{1,16}$/u;
const entityPattern=/^cad-entity:[a-f0-9]{32}$/u;
const maximumBytes=32*1024*1024;
class DefinitionSelectionAmbiguity extends Error {}
const keyOf=(request:CadMcpEntityGeometryRequest)=>JSON.stringify([request.rootInsertHandle,request.definitionHandle,request.definitionBlockName]);
function fail(message:string):never{throw Error(`Invalid source entity geometry evidence: ${message}`);}
function object(value:unknown):Record<string,unknown>{
    if(!value||typeof value!=='object'||Array.isArray(value))return fail('expected an object');
    return value as Record<string,unknown>;
}
function name(value:unknown):value is string{
    return typeof value==='string'&&value.length>0&&value.length<=256&&!/[\x00-\x1f\x7f]/u.test(value);
}
function immutableMap<K,V>(entries:Map<K,V>):ReadonlyMap<K,V>{
    const map=new Map(entries);
    let result:ReadonlyMap<K,V>;
    result=Object.freeze({get size(){return map.size;},get:(key:K)=>map.get(key),has:(key:K)=>map.has(key),entries:()=>map.entries(),keys:()=>map.keys(),values:()=>map.values(),[Symbol.iterator]:()=>map[Symbol.iterator](),forEach:(callback:(value:V,key:K,map:ReadonlyMap<K,V>)=>void,thisArg?:unknown)=>map.forEach((value,key)=>callback.call(thisArg,value,key,result))});
    return result;
}

/** Bind original definition geometry to the current native entity identity.
 * The authenticated scene walker owns occurrence placement and array expansion.
 * Geometry is always hydrated through bounded entity-evidence windows or bundles. */
export async function loadCadMcpEntityGeometryEvidence(input:LoadCadMcpEntityGeometryEvidenceInput):Promise<CadMcpEntityGeometryEvidence>{
    input.signal?.throwIfAborted();
    const captured=structuredClone({projectId:input.projectId,file:input.file,binding:input.binding,requests:input.requests,maximumEvidenceBytes:input.maximumEvidenceBytes,entityType:input.entityType,rootMetadata:input.rootMetadata,definitionInventory:input.definitionInventory});
    const identity=JSON.stringify(captured),signal=input.signal;
    const current=()=>{
        signal?.throwIfAborted();
        if(JSON.stringify({projectId:input.projectId,file:input.file,binding:input.binding,requests:input.requests,maximumEvidenceBytes:input.maximumEvidenceBytes,entityType:input.entityType,rootMetadata:input.rootMetadata,definitionInventory:input.definitionInventory})!==identity)fail('source request changed while loading');
    };
    const {projectId,file,binding}=captured;
    const entityType=captured.entityType??'HATCH';
    if(!['HATCH','REGION','ELLIPSE','LWPOLYLINE','SPLINE'].includes(entityType))fail('unsupported native planar entity type');
    const requestType=(request:CadMcpEntityGeometryRequest)=>request.entityType??entityType;
    const pins:CadQuantityPins={expectedCatalogSha256:binding.catalogSha256,expectedUnitPolicySha256:binding.unitPolicySha256,expectedEngineRevision:binding.engineRevision};
    if(binding.kind!=='cad-source-display-binding.v1'||binding.projectId!==projectId||binding.resourceId!==file.resourceId||binding.resourceType!=='upload-files'||binding.fileId!==file.fileId||binding.fileName!==file.name||binding.sourceSha256!==file.sha256||[binding.sourceSha256,...Object.values(pins)].some(value=>!/^[a-f0-9]{64}$/u.test(value)))fail('invalid source binding');
    const budget=captured.maximumEvidenceBytes??maximumBytes;
    if(!Number.isSafeInteger(budget)||budget<0||budget>maximumBytes)fail('invalid operation byte budget');
    if(!Array.isArray(captured.requests)||captured.requests.length>10000)fail('request budget exceeded');
    const requests=new Map<string,CadMcpEntityGeometryRequest>();
    for(const request of captured.requests){
        if(!request||Object.keys(request).some(field=>!['entityType','rootInsertHandle','definitionHandle','definitionBlockName','definitionLayer'].includes(field))||![request.rootInsertHandle,request.definitionHandle].every(value=>typeof value==='string'&&handlePattern.test(value))||request.rootInsertHandle===request.definitionHandle||!name(request.definitionBlockName)||!name(request.definitionLayer)||!['HATCH','REGION','ELLIPSE','LWPOLYLINE','SPLINE'].includes(requestType(request)))fail('invalid definition request');
        const key=keyOf(request),previous=requests.get(key);
        if(previous&&(previous.definitionLayer!==request.definitionLayer||requestType(previous)!==requestType(request)))fail('conflicting definition layer');
        requests.set(key,request);
    }
    const records=new Map<string,CadMcpEntityGeometryRecord>();
    if(!requests.size)return Object.freeze({evidenceBytes:0,records:immutableMap(records)});
    const client=createPlatformMcpClient(projectId,{resourceId:file.resourceId,resourceType:'upload-files'});
    const call:CadQuantityCall=async(operation,arguments_,requestSignal)=>{
        current();
        const response=await client.call(operation,arguments_,{signal:requestSignal});
        current();
        const observed=readCadQuantityPins(response);
        if(Object.entries(pins).some(([key,value])=>observed[key as keyof CadQuantityPins]!==value))fail('authority pins changed');
        return response;
    };
    let sourceIdentity:string|undefined,totalRows=0,totalBytes=0,completed=0;
    const sourceEntityIds=new Map<string,string>();
    function report(){current();input.onProgress?.(completed,requests.size);current();}
    async function authorize(){
        const response=object(await call('platform.cad.files.list.v1',{...pins,limit:100},signal)),value=object(response.value);
        if(!Array.isArray(value.files)||!Number.isSafeInteger(value.total)||Number(value.total)<value.files.length||typeof value.truncated!=='boolean'||value.truncated!==(Number(value.total)>value.files.length))fail('invalid source file catalog');
        const matches=value.files.map(object).filter(entry=>entry.fileId===file.fileId);
        if(matches.length>1)fail('ambiguous source file catalog');
        if(matches.length===1){
            if(matches[0]!.sha256!==file.sha256||matches[0]!.fileName!==file.name)fail('source file changed');
            return;
        }
        if(!value.truncated)fail('source file is unavailable');
        const inspected=object(await call('platform.cad.file.inspect.v1',{...pins,fileId:file.fileId,sourceSha256:file.sha256},signal));
        assertCadSourceEvidenceSource(object(inspected.value).source,projectId,file,pins);
    }
    async function metadata(handles:readonly string[],containerType:'layout'|'block',containerName?:string):Promise<CadSourceEvidencePage>{
        const response=object(await call('platform.cad.query.v1',{...pins,fileId:file.fileId,sourceSha256:file.sha256,table:'entities',offset:0,limit:50,fields:metadataFields,filters:{handle:handles.length===1?handles[0]!:handles,containerType,...(containerName!==undefined?{containerName}:{})}},signal));
        const body=object(response.value),source=object(body.source),page=object(body.page);
        assertCadSourceEvidenceSource(source,projectId,file,pins);
        const sourceJson=JSON.stringify(source);
        if(sourceIdentity!==undefined&&sourceIdentity!==sourceJson)fail('source context changed');
        sourceIdentity=sourceJson;
        if(body.table!=='entities'||body.candidateOnly!==true||body.quantityEligible!==false||!Array.isArray(body.fields)||!Array.isArray(body.records)||body.records.length>50||page.offset!==0||page.returnedRows!==body.records.length||!Number.isSafeInteger(page.totalRows)||Number(page.totalRows)<body.records.length||body.records.length!==Math.min(Number(page.totalRows),50)||page.nextOffset!==(Number(page.totalRows)>body.records.length?body.records.length:null)||page.sourceSha256!==file.sha256||typeof page.snapshotId!=='string'||!page.snapshotId||page.snapshotId.length>512)fail('definition metadata selection is incomplete or ambiguous');
        const fields=body.fields.map(value=>object(value)),coverage=object(body.coverage);
        if(fields.length!==metadataFields.length||new Set(fields.map(field=>field.name)).size!==fields.length||fields.some(field=>typeof field.name!=='string'||!metadataFields.includes(field.name)))fail('definition metadata fields changed');
        const broad=containerType==='block'&&containerName===undefined,selected=new Set(handles),seen=new Map<string,Set<string>>(),nativeIdentities=new Map<string,string>();
        let ambiguousHandles=false;
        const rows=body.records.map(value=>{
            const row=object(value);
            if(Object.keys(row).length!==metadataFields.length||metadataFields.some(field=>typeof row[field]!=='string')||Object.hasOwn(row,'geometryJson')||typeof row.handle!=='string'||!selected.has(row.handle)||!entityPattern.test(String(row.entityId))||row.containerType!==containerType||containerName!==undefined&&row.containerName!==containerName)fail('definition identity or container changed');
            const rowContainer=String(row.containerName),previousContainers=seen.get(row.handle);
            if(previousContainers){
                if(!broad||previousContainers.has(rowContainer))fail('definition identity or container changed');
                ambiguousHandles=true;
            }
            const containers=previousContainers??new Set<string>();containers.add(rowContainer);seen.set(row.handle,containers);
            const entityId=String(row.entityId),entityIdentity=JSON.stringify([row.handle,row.containerType,row.containerName,row.entityType,row.layer]);
            if(nativeIdentities.has(entityId)||sourceEntityIds.has(entityId)&&sourceEntityIds.get(entityId)!==entityIdentity)fail('duplicate native entity identity');
            nativeIdentities.set(entityId,entityIdentity);
            return row as Record<string,string>;
        });
        const selectedPage:CadSourceEvidencePage={table:'entities',fields:fields as {name:string}[],records:rows,page:{snapshotId:page.snapshotId},source,coverage};
        if(broad&&(Number(page.totalRows)>handles.length||ambiguousHandles)){
            if(cadSourceEvidenceRequests(selectedPage,projectId,file,pins).size!==rows.length)fail('bounded geometry references are unavailable');
            throw new DefinitionSelectionAmbiguity('Block-qualified definition selection is required');
        }
        if(rows.length!==handles.length||page.totalRows!==handles.length||page.nextOffset!==null)fail('definition metadata selection is incomplete or ambiguous');
        for(const [entityId,entityIdentity] of nativeIdentities)sourceEntityIds.set(entityId,entityIdentity);
        if((totalRows+=rows.length)>100000)fail('metadata row budget exceeded');
        return selectedPage;
    }
    try{
        report();
        await authorize();
        const rootIds=new Map<string,string>(),rootHandles=[...new Set([...requests.values()].map(request=>request.rootInsertHandle))];
        if (captured.rootMetadata) {
            const known=readCadRootMetadataReferences(captured.rootMetadata,projectId,file,binding);
            if (known.source) sourceIdentity=JSON.stringify(known.source);
            for (const row of known.records.values())
                sourceEntityIds.set(row.entityId!,JSON.stringify([row.handle,row.containerType,row.containerName,row.entityType,row.layer]));
            for (const handle of rootHandles) {
                const row=known.records.get(handle);
                if (!row) continue;
                rootIds.set(handle,row.entityId!);
            }
        }
        const missingRoots=rootHandles.filter(handle=>!rootIds.has(handle));
        for(let start=0;start<missingRoots.length;start+=20){
            const page=await metadata(missingRoots.slice(start,start+20),'layout','Model');
            for(const row of page.records){
                if(row.entityType!=='INSERT')fail('root is not one native Model INSERT');
                rootIds.set(row.handle!,row.entityId!);
            }
        }
        const definitions=new Map<string,CadMcpEntityGeometryRequest>();
        const definitionBlocks=new Map<string,string>();
        let repeatedHandleAcrossBlocks=false;
        for(const request of requests.values()){
            const definitionKey=JSON.stringify([request.definitionBlockName,request.definitionHandle]);
            const old=definitions.get(definitionKey);
            if(old&&(old.definitionLayer!==request.definitionLayer||requestType(old)!==requestType(request)))fail('conflicting definition metadata');
            const previousBlock=definitionBlocks.get(request.definitionHandle);
            if(previousBlock!==undefined&&previousBlock!==request.definitionBlockName)repeatedHandleAcrossBlocks=true;
            definitionBlocks.set(request.definitionHandle,request.definitionBlockName);
            definitions.set(definitionKey,request);
        }
        const groups=new Map<string|undefined,CadMcpEntityGeometryRequest[]>();
        for(const request of definitions.values()){
            const blockName=repeatedHandleAcrossBlocks?request.definitionBlockName:undefined;
            const group=groups.get(blockName)??[];
            group.push(request);groups.set(blockName,group);
        }
        const batches:{blockName?:string;requests:CadMcpEntityGeometryRequest[]}[]=[];
        for(const [blockName,group] of groups){
            for(let start=0;start<group.length;start+=20){
                batches.push({blockName,requests:group.slice(start,start+20)});
            }
        }
        const originalGeometry=new Map<string,{entityId:string;geometryJson:string}>();
        const hint=captured.definitionInventory;
        const requestedContainers=new Set([...definitions.values()].map(request=>request.definitionBlockName));
        const validHint=Array.isArray(hint)&&hint.length>0&&hint.length<=20
            &&hint.every(item=>item&&typeof item.blockName==='string'&&Number.isSafeInteger(item.sceneRows)&&item.sceneRows>0);
        const sceneRows=validHint?hint.reduce((sum,item)=>sum+item.sceneRows,0):0;
        const inventoryEligible=validHint
            &&new Set(hint.map(item=>item.blockName)).size===hint.length
            &&hint.length===requestedContainers.size&&hint.every(item=>requestedContainers.has(item.blockName)&&Number.isSafeInteger(item.sceneRows)&&item.sceneRows>0)
            &&batches.length>=3&&sceneRows<=200&&definitions.size>=sceneRows/2
            &&[...definitions.values()].every(request=>requestType(request)==='LWPOLYLINE');
        const asciiLower=(value:string)=>value.replace(/[A-Z]/gu,character=>character.toLowerCase());
        async function readDefinitionInventory():Promise<boolean>{
            const names=hint!.map(item=>item.blockName),allowedContainers=new Set(names.map(asciiLower));
            const response=object(await call('platform.cad.query.v1',{...pins,fileId:file.fileId,sourceSha256:file.sha256,
                table:'entities',fields:metadataFields,filters:{containerType:'block',containerName:names},offset:0,limit:200},signal));
            const body=object(response.value),source=object(body.source),page=object(body.page),coverage=object(body.coverage);
            assertCadSourceEvidenceSource(source,projectId,file,pins);
            const sourceJson=JSON.stringify(source);
            if(sourceIdentity!==undefined&&sourceIdentity!==sourceJson)fail('source context changed');
            sourceIdentity=sourceJson;
            if(body.table!=='entities'||body.candidateOnly!==true||body.quantityEligible!==false||!Array.isArray(body.fields)
                ||body.fields.length!==metadataFields.length||new Set(body.fields.map(field=>object(field).name)).size!==metadataFields.length
                ||body.fields.some(field=>{const name=object(field).name;return typeof name!=='string'||!metadataFields.includes(name);})||!Array.isArray(body.records)
                ||body.records.length>200||page.offset!==0||page.returnedRows!==body.records.length
                ||!Number.isSafeInteger(page.totalRows)||Number(page.totalRows)<body.records.length||Number(page.totalRows)>0&&body.records.length===0
                ||page.nextOffset!==(Number(page.totalRows)>body.records.length?body.records.length:null)
                ||page.sourceSha256!==file.sha256||typeof page.snapshotId!=='string'||!page.snapshotId||page.snapshotId.length>512
                ||coverage.complete!==(page.nextOffset===null))fail('container metadata page contract changed');
            const ids=new Set<string>(),byMember=new Map<string,Record<string,string>[]>();
            const rows=body.records.map(value=>{
                const row=object(value);
                if(Object.keys(row).length!==metadataFields.length||metadataFields.some(field=>typeof row[field]!=='string')
                    ||!entityPattern.test(String(row.entityId))||row.containerType!=='block'
                    ||!allowedContainers.has(asciiLower(String(row.containerName)))||ids.has(String(row.entityId)))fail('container metadata identity changed');
                const identity=JSON.stringify([row.handle,row.containerType,row.containerName,row.entityType,row.layer]);
                if(sourceEntityIds.has(String(row.entityId))&&sourceEntityIds.get(String(row.entityId))!==identity)fail('duplicate native entity identity');
                ids.add(String(row.entityId));
                const key=JSON.stringify([asciiLower(String(row.containerName)),row.handle]);
                const group=byMember.get(key)??[];group.push(row as Record<string,string>);byMember.set(key,group);
                return row as Record<string,string>;
            });
            const complete=page.nextOffset===null&&Number(page.totalRows)<=200;
            const selected:Record<string,string>[]=[];
            for(const request of definitions.values()){
                const members=byMember.get(JSON.stringify([asciiLower(request.definitionBlockName),request.definitionHandle]))??[];
                if(members.length>1)fail('definition metadata selection is incomplete or ambiguous');
                const row=members[0];
                if(row&&(row.containerName!==request.definitionBlockName||row.entityType!==requestType(request)||row.layer!==request.definitionLayer))fail('definition is not the requested original '+requestType(request));
                if(!row){if(complete)fail('definition metadata selection is incomplete or ambiguous');continue;}
                selected.push(row);
            }
            const nativePage:CadSourceEvidencePage={table:'entities',fields:body.fields as {name:string}[],records:rows,
                page:{snapshotId:page.snapshotId},source,coverage};
            if(cadSourceEvidenceRequests(nativePage,projectId,file,pins).size!==rows.length)fail('bounded geometry references are unavailable');
            // A partial inventory cannot prove that unseen rows do not share a handle.
            // Do not follow its pages. The ordinary exact-handle path remains bounded.
            if(!complete)return false;
            for(const row of rows)sourceEntityIds.set(row.entityId!,JSON.stringify([row.handle,row.containerType,row.containerName,row.entityType,row.layer]));
            if((totalRows+=rows.length)>100000)fail('metadata row budget exceeded');
            const selectedById=new Map(selected.map(row=>[row.entityId!,row]));
            const selectedIds=[...selectedById.keys()];
            // Forty IDs preserve the existing twenty-ID bundle count without a
            // third short bundle at each fifty-ID helper boundary.
            for(let start=0;start<selectedIds.length;start+=40){
                const chunk=selectedIds.slice(start,start+40);
                const hydrated=await readCadSelectedSourceEvidence(call,pins,projectId,file,source,'entities',chunk,signal);
                current();
                const delivery=hydrated.evidenceDelivery;
                if(delivery.schema!=='cad-entity-evidence-export.v1'||delivery.complete!==true||delivery.scope!=='selected_source_records'
                    ||!Number.isSafeInteger(delivery.totalBytes)||delivery.totalBytes<0||(totalBytes+=delivery.totalBytes)>budget
                    ||hydrated.records.length!==chunk.length)fail('incomplete geometry or operation byte budget exceeded');
                const seen=new Set<string>();
                for(const row of hydrated.records){
                    const metadata=selectedById.get(row.entityId!);
                    if(!metadata||!chunk.includes(row.entityId!)||seen.has(row.entityId!)||typeof row.geometryJson!=='string')fail('original geometry identity changed');
                    seen.add(row.entityId!);
                    originalGeometry.set(JSON.stringify([metadata.containerName,metadata.handle]),{entityId:row.entityId!,geometryJson:row.geometryJson});
                }
            }
            return true;
        }
        const inventoryReady=inventoryEligible&&await readDefinitionInventory();
        for(const batch of inventoryReady?[]:batches){
            const handles=batch.requests.map(request=>request.definitionHandle);
            let page:CadSourceEvidencePage;
            try{page=await metadata(handles,'block',batch.blockName);}
            catch(error){
                if(!(error instanceof DefinitionSelectionAmbiguity)||batch.blockName!==undefined)throw error;
                const qualified=new Map<string,CadMcpEntityGeometryRequest[]>();
                for(const request of batch.requests){
                    const group=qualified.get(request.definitionBlockName)??[];
                    group.push(request);
                    qualified.set(request.definitionBlockName,group);
                }
                for(const [blockName,group] of qualified)
                    for(let start=0;start<group.length;start+=20)
                        batches.push({blockName,requests:group.slice(start,start+20)});
                continue;
            }
            for(const row of page.records){
                const requested=definitions.get(JSON.stringify([row.containerName,row.handle]));
                if(!requested)fail('definition block or handle changed');
                if(row.entityType!==requestType(requested)||row.layer!==requested.definitionLayer)fail('definition is not the requested original '+requestType(requested));
            }
            if(cadSourceEvidenceRequests(page,projectId,file,pins).size!==page.records.length)fail('bounded geometry references are unavailable');
            const hydrated=await hydrateCadSourceEvidence(call,pins,projectId,file,page,signal);
            current();
            const delivery=hydrated.evidenceDelivery;
            if(delivery.schema!=='cad-entity-evidence-export.v1'||delivery.complete!==true||delivery.scope!=='current_page'||!Number.isSafeInteger(delivery.totalBytes)||Number(delivery.totalBytes)<0||(totalBytes+=Number(delivery.totalBytes))>budget)fail('incomplete geometry or operation byte budget exceeded');
            for(const row of hydrated.page.records){
                if(typeof row.geometryJson!=='string')fail('original geometry is unavailable');
                originalGeometry.set(JSON.stringify([row.containerName,row.handle]),{entityId:row.entityId!,geometryJson:row.geometryJson});
            }
        }
        for(const [key,request] of requests){
            const geometry=originalGeometry.get(JSON.stringify([request.definitionBlockName,request.definitionHandle]));
            const rootEntityId=rootIds.get(request.rootInsertHandle);
            if(!geometry||!rootEntityId)fail('requested identity was omitted');
            records.set(key,Object.freeze({...request,rootEntityId,definitionEntityId:geometry.entityId,geometryJson:geometry.geometryJson}));
            completed++;report();
        }
        await authorize();
        current();
        return Object.freeze({evidenceBytes:totalBytes,records:immutableMap(records)});
    }finally{await client.dispose();}
}
