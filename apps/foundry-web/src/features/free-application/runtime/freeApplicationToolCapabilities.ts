import type {PlatformApplicationLaunchResponse} from "#shared/applications";
import {createCadToolCapability} from "../drawing/freeApplicationCadToolCapability";
import {createDrawingDocumentToolCapability} from "../documents/freeApplicationDrawingDocument";
import {createDrawingGeoreferenceToolCapability} from "../drawing/freeApplicationDrawingGeoreference";
import {createDrawingOcrToolCapability} from "../drawing/freeApplicationDrawingOcr";

export type FreeApplicationToolCapability={
  validate:(input:Record<string,unknown>)=>void;
  filterResult:(input:Record<string,unknown>,result:Record<string,unknown>)=>Record<string,unknown>;
  classifyFailure?:(input:Record<string,unknown>,result:Record<string,unknown>)=>Error|undefined;
  registerFiles?:(resourceId:string,files:Record<string,unknown>[],reset:boolean)=>void;
  dispose:()=>void;
};
export type FreeApplicationToolCapabilityFactory=(launch:PlatformApplicationLaunchResponse)=>FreeApplicationToolCapability;

/** Optional tool-specific source guards; authorization and tool availability come from the publication. */
export function createFreeApplicationToolCapabilities(launch:PlatformApplicationLaunchResponse,
  factories:ReadonlyMap<string,FreeApplicationToolCapabilityFactory>=new Map([["agent.cad",createCadToolCapability],["agent.inspect_drawing_document",createDrawingDocumentToolCapability],["agent.georeference_drawing",createDrawingGeoreferenceToolCapability],["agent.ocr_drawing_page",createDrawingOcrToolCapability]])){
  return new Map(launch.bridge.tools.flatMap(name=>{const factory=factories.get(name);return factory?[[name,factory(launch)] as const]:[];}));
}
