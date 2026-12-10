import type {PlatformMcpToolDefinition} from '../../../shared/platform-mcp';

export const CAD_MCP_LEGACY_RESULT_WINDOW_BYTES=192*1024;
const maxWindowBytes=320*1024;
const maxReaders=3;
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);

export function cadMcpResultWindowBytes(tools:readonly PlatformMcpToolDefinition[]):number{
  if(!Array.isArray(tools))throw Error('Invalid MCP CAD result capabilities.');
  const matches=tools.filter(tool=>record(tool)&&tool.name==='platform.cad.jobs.result.v1');
  const schema=matches.length===1?matches[0]?.inputSchema:undefined;
  const length=record(schema)&&record(schema.properties)?schema.properties.length:undefined;
  if(!record(schema)||schema.type!=='object'||!record(length)||length.type!=='integer'||!Number.isSafeInteger(length.maximum)||Number(length.maximum)<=0||
    length.minimum!==undefined&&(!Number.isSafeInteger(length.minimum)||Number(length.minimum)<0||Number(length.minimum)>Number(length.maximum)))
    throw Error('Invalid MCP CAD result window capability.');
  const bytes=Math.min(Number(length.maximum),maxWindowBytes);
  if(length.minimum!==undefined&&Number(length.minimum)>bytes)throw Error('Unsupported MCP CAD result window capability.');
  return bytes;
}

/** Each reader owns a disjoint range. The consumer verifies every individual window. */
export async function fillCadMcpResultWindows(bytes:Uint8Array<ArrayBuffer>,windowBytes:number,options:{
  signal?:AbortSignal;
  largePreview?:boolean;
  read:(offset:number,signal:AbortSignal)=>Promise<Uint8Array>;
  onProgress?:(receivedBytes:number)=>void;
}){
  const controller=new AbortController();
  const signal=options.signal?AbortSignal.any([options.signal,controller.signal]):controller.signal;
  let nextRangeStart=0,receivedBytes=0;
  async function readRanges(){
    while(nextRangeStart<bytes.length){
      let offset=nextRangeStart;
      const end=Math.min(offset+windowBytes,bytes.length);
      nextRangeStart=end;
      while(offset<end){
        signal.throwIfAborted();
        const chunk=await options.read(offset,signal);
        signal.throwIfAborted();
        if(!chunk.length||chunk.length>windowBytes||offset+chunk.length>bytes.length)throw Error('The CAD artifact byte window is incomplete.');
        const copied=Math.min(chunk.length,end-offset);
        bytes.set(chunk.subarray(0,copied),offset);
        offset+=copied;
        receivedBytes+=copied;
        options.onProgress?.(receivedBytes);
      }
    }
  }
  const windows=Math.ceil(bytes.length/windowBytes);
  // Keep the extra parallel work limited to large preview transfers with the
  // current 320 KiB contract. Leave room for other browser requests.
  const count=Math.min(options.largePreview && windowBytes===maxWindowBytes && windows>=8 ? 5 : maxReaders,windows);
  try{await Promise.all(Array.from({length:count},readRanges));}
  catch(error){controller.abort(error);throw error;}
}
