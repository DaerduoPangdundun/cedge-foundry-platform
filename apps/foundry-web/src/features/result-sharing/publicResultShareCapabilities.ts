import {lazy,type ComponentType} from "react";
import type {CadReviewRasterReader} from "../agent-studio/editor/CadReviewRaster";
export type PublicResultShareImageAccess={payloadUrl:string;read:CadReviewRasterReader;onError:(error:Error)=>void};
export type PublicResultShareRendererProps={payload:Record<string,unknown>;imageAccess?:PublicResultShareImageAccess};
/** Optional presentation capability registry, independent of application IDs and task flows. */
const renderers:Record<string,ComponentType<PublicResultShareRendererProps>>={
  "drawing-review":lazy(()=>import("./capabilities/DrawingReviewShareViewer").then(module=>({default:module.DrawingReviewShareViewer})))
};
export function publicResultShareRenderer(kind:string):ComponentType<PublicResultShareRendererProps>|null{return Object.hasOwn(renderers,kind)?renderers[kind]!:null;}
