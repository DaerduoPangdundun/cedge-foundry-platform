import {createPlatformMcpClient} from '../../../shared/platform-mcp';
import type {CadProjectDrawing} from '../modeling/cadModelingContracts';
import {buildingQuantityMcpPage} from '../workflow/domain/buildingQuantities';
import {record} from '../workflow/domain/value';
import {readCadQuantityPage,readCadQuantityPins,type CadQuantityTable,type CadQuantitySourceMetadata} from './cadMcpQuantities';

type Scope={layout:string;layer:string};
const summaryFields=['summaryId','drawingId','drawingSourceSha256','containerType','containerName','layer','quantityScope',
  'metricKind','sourceUnitCode','normalizedUnit','sourceValue','normalizedValue','itemCount','evidenceJson'];
const PAGE_ROWS=50,MAX_SUMMARY_GROUPS=200;
const invalid=():never=>{throw Error('The CAD layer, layout or measurement evidence changed.');};
const decimal=(value:unknown)=>typeof value==='string'&&/^\+?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/iu.test(value)&&Number.isFinite(Number(value));

export function createCadMcpPipelineSourceReview(projectId:string,drawing:CadProjectDrawing,directory:CadQuantitySourceMetadata,signal:AbortSignal){
  const file={...drawing},pins={...directory.pins};
  const layers=new Set(directory.layers),layouts=new Set(directory.layouts);
  const source={projectId,fileId:file.fileId,resourceId:file.resourceId};
  const client=createPlatformMcpClient(projectId,{resourceId:file.resourceId,resourceType:'upload-files'});

  async function read(table:CadQuantityTable,scope:Scope,filters:Record<string,string>,offset:number,snapshot?:string){
    signal.throwIfAborted();
    if(!layers.has(scope.layer)||!layouts.has(scope.layout)||offset>0&&!snapshot)return invalid();
    const result=await client.call('platform.cad.query.v1',{...pins,fileId:file.fileId,sourceSha256:file.sha256,
      table,filters,offset,limit:PAGE_ROWS,...(snapshot?{expectedSnapshotId:snapshot}:{})},{signal});
    signal.throwIfAborted();
    const verified=readCadQuantityPage(result,projectId,file,table,offset,snapshot),value=record(record(result).value);
    for(const candidate of [result,verified.source]){
      const current=readCadQuantityPins(candidate);
      if(Object.entries(pins).some(([key,pin])=>current[key as keyof typeof pins]!==pin))return invalid();
    }
    if(value.candidateOnly!==true||value.quantityEligible!==false)return invalid();
    return {verified,value};
  }

  return {
    async annotations(scope:Scope,offset=0,snapshot?:string){
      const {value}=await read('building_quantity_objects',scope,{quantitySource:'annotation_specs',layer:scope.layer,containerName:scope.layout},offset,snapshot);
      const page=buildingQuantityMcpPage(value,file.sha256,offset,snapshot,source,'annotation_specs');
      if(page.items.some(item=>!item.sourceSpecificationReview||item.layer!==scope.layer||item.scope.containerName!==scope.layout)
        ||new Set(page.items.map(item=>item.sourceRowId)).size!==page.items.length)return invalid();
      return page;
    },
    async length(scope:Scope){
      const filters={layer:scope.layer,containerType:'layout',containerName:scope.layout,quantityScope:'placed_entity',metricKind:'length'} as const;
      const seen=new Set<string>();
      let offset:number|null=0,snapshot:string|undefined,total:number|undefined;
      let visibleRows=0,sourceLength=0,meters=0,metric=true,visibilityVerified=true,sourceUnitCode:string|undefined;
      while(offset!==null){
        const {verified}=await read('takeoff_summary',scope,filters,offset,snapshot);
        const page=verified.page;
        if(page.totalRows>MAX_SUMMARY_GROUPS)return {status:'too_many_groups'} as const;
        if(total!==undefined&&page.totalRows!==total||page.offset===0&&page.nextOffset===null&&verified.coverage.complete!==true
          ||summaryFields.some(name=>!verified.fields.some(field=>field.name===name)))return invalid();
        snapshot=page.snapshotId;total=page.totalRows;offset=page.nextOffset;
        for(const row of verified.records){
          if(Object.entries(filters).some(([key,value])=>row[key]!==value)||row.drawingId!==`cad-drawing:${file.sha256.slice(0,32)}`
            ||row.drawingSourceSha256!==file.sha256||!/^cad-summary:[a-f0-9]{32}$/u.test(row.summaryId??'')||seen.has(row.summaryId!))return invalid();
          seen.add(row.summaryId!);
          const evidence=record(JSON.parse(row.evidenceJson!)),visible=record(evidence.sourceVisible),count=evidence.visibleContributingLedgerRowCount;
          if(evidence.schemaVersion!=='cad-source-visibility-quantity.v1'||evidence.valueBasis!=='source_visible'
            ||evidence.summaryId!==row.summaryId||evidence.sourceDrawingSha256!==file.sha256||evidence.physicalPresenceEstablished!==false)return invalid();
          if(evidence.status==='not_evaluated'){visibilityVerified=false;continue;}
          if(!['source_visible','source_hidden','mixed'].includes(String(evidence.status))||typeof count!=='number'
            ||!Number.isSafeInteger(count)||count<0||!Number.isSafeInteger(Number(row.itemCount))||count>Number(row.itemCount)
            ||visible.sourceValue!==row.sourceValue||!decimal(row.sourceValue)
            ||(visible.normalizedValue===null?row.normalizedValue!=='':row.normalizedUnit!=='m'||visible.normalizedValue!==row.normalizedValue||!decimal(row.normalizedValue)))return invalid();
          if(sourceUnitCode!==undefined&&sourceUnitCode!==row.sourceUnitCode)return invalid();
          sourceUnitCode=row.sourceUnitCode;
          visibleRows+=count;sourceLength+=Number(row.sourceValue);
          if(visible.normalizedValue===null)metric=false;else meters+=Number(row.normalizedValue);
        }
      }
      if(seen.size!==total||!Number.isSafeInteger(visibleRows)||![sourceLength,meters].every(Number.isFinite))return invalid();
      if(!visibilityVerified)return {status:'visibility_unavailable'} as const;
      if(!visibleRows)return {status:'empty'} as const;
      return {status:'measured',visibleRows,value:metric?meters:sourceLength,unit:metric?'m':'source'} as const;
    },
    dispose:()=>client.dispose(),
  };
}
