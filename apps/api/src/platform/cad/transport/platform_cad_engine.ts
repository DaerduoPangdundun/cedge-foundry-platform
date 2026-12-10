import {cadConnectorSettings} from "./platform_cad_connection.js";
import {requestCadSource,requestCadSourceBatch,requestCadSourceScene} from "./platform_cad_transport.js";
import type {CadEnginePort} from "../cad_contract.js";
import {cadTimingSpan} from "../cad_timing.js";
import {readCadEngineIdentity} from "./platform_cad_engine_identity.js";
import {createCadCompleteQuantityTransport} from './platform_cad_quantity_export.js';
import {createCadCompleteAreaTransport} from './platform_cad_area_export.js';
import {createCadSourceViewsTransport} from './platform_cad_source_views.js';
export {readCadEngineIdentity,CadEngineIdentityError} from "./platform_cad_engine_identity.js";
export function cadTransportConfigured():boolean {
  try {const {endpoint}=cadConnectorSettings();const url=new URL(endpoint);return ["http:","https:"].includes(url.protocol)&&!url.username&&!url.password;}catch{return false;}
}
/** The same source registration, admission and parser serve legacy previews and the native owner. */
export function createConfiguredCadEngine(options:{sourceViewsEnabled?:boolean}={}):CadEnginePort {
  const sourceViewsEnabled=options.sourceViewsEnabled??configuredSourceViewsEnabled();
  if(typeof sourceViewsEnabled!=='boolean')throw Error('Invalid source view protocol configuration.');
  const scene:CadEnginePort['scene']=(input,signal)=>cadTimingSpan("transport.source.scene",()=>requestCadSourceScene(input,signal,input.projectUnitPolicy,"project_file",{allowPartialDisplay:input.allowPartialDisplay,authorize:input.authorize,onDispatch:input.onDispatch,onValidatedScene:input.onValidatedScene}));
  return {queryResponseOwnership:"independent",queryAuthorization:"owner_callback_fenced",scene,sceneDispatchObservation:{kind:'before_http_send',scene},identity:signal=>readCadEngineIdentity(signal),completeQuantity:createCadCompleteQuantityTransport(),completeArea:createCadCompleteAreaTransport(),...(sourceViewsEnabled?{sourceViews:createCadSourceViewsTransport()}:{}),
    query:(input,signal)=>cadTimingSpan("transport.source.query",()=>requestCadSource(input,input.query,signal,input.projectUnitPolicy,"project_file",{authorize:input.authorize})),
    queryBatch:(input,signal)=>cadTimingSpan("transport.source.queryBatch",()=>requestCadSourceBatch(input,input.queries,signal,input.projectUnitPolicy,input.authorize))};
}
/** Old deployed connectors do not implement this protocol. Enable after provider qualification. */
function configuredSourceViewsEnabled():boolean {
  const value=process.env.PLATFORM_CAD_SOURCE_VIEWS_ENABLED?.trim();
  if(value===undefined||value===''||value==='false')return false;
  if(value==='true')return true;
  throw Error('PLATFORM_CAD_SOURCE_VIEWS_ENABLED must be true or false.');
}
