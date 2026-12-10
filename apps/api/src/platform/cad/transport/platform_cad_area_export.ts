import {validateCadAreaExportReceipt,type CadAreaExportEnginePort} from '../cad_area_export_contract.js';
import {createCadCompleteProjectionTransport} from './platform_cad_quantity_export.js';
export function createCadCompleteAreaTransport():CadAreaExportEnginePort {
 const transport=createCadCompleteProjectionTransport<unknown>('area');
 return {preflight:transport.preflight,consume:(input,consumer,signal)=>transport.consume(input,
  output=>consumer({...output,metadata:validateCadAreaExportReceipt(output.metadata,input.identity)}),signal)};
}
