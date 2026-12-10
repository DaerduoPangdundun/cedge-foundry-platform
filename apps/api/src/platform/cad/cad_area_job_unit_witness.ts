import {isDeepStrictEqual} from 'node:util';
import type {CadEnginePort} from './cad_contract.js';
import {cadDenied} from './cad_source.js';

type Query=Parameters<CadEnginePort['query']>[0]['query'];
type Reply=Awaited<ReturnType<CadEnginePort['query']>>;

/** Reuse unit evidence inside one job and verify it again in the final native batch. */
export function createCadAreaJobUnitWitness(){
  let retained:{query:Query;reply:Reply}|undefined;
  let totalRows:number|undefined;
  const projection=(reply:Reply)=>({ok:reply.ok,sourceSha256:reply.sourceSha256,fields:reply.fields,
    rows:reply.rows,page:reply.page,cadNativeMetadata:reply.cadNativeMetadata});
  return {
    accept(query:Query,reply:Reply){
      if(query.table!=='drawings')return cadDenied('CAD area job expected its source unit witness.',409);
      if(!retained)retained=structuredClone({query,reply});
      else if(!isDeepStrictEqual(query,retained.query)||!isDeepStrictEqual(projection(reply),projection(retained.reply)))
        return cadDenied('CAD area source units changed before sealing the snapshot.',409);
    },
    read(query:Query){return retained&&isDeepStrictEqual(query,retained.query)?structuredClone(retained.reply):undefined;},
    needsBatch(offset:number,limit:number){return totalRows===undefined||offset+limit>=totalRows;},
    acceptPage(page:{totalRows:number;nextOffset:number|null},freshUnitPair:boolean){
      if(totalRows!==undefined&&totalRows!==page.totalRows)return cadDenied('CAD area inventory changed while reading the unit witness.',409);
      if(page.nextOffset===null&&!freshUnitPair)return cadDenied('The CAD area tail lacks a fresh unit witness.',409);
      totalRows??=page.totalRows;
    },
  };
}
