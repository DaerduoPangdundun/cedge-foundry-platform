import {createCadDeferredView} from '../loading/createCadDeferredView';
import type {CadModelViewportProps} from './cadViewportContracts';
export type {CadModelView,CadViewportCommand,CadViewportProjection,CadViewportTool} from './cadViewportCamera';
export type {CadViewportModel} from './cadViewportMeshes';
/** The same shared view contract; renderer code loads only when a 3D view mounts. */
export const CadModelViewport=createCadDeferredView<CadModelViewportProps>(()=>import('./CadModelViewportCanvas').then(module=>({default:module.CadModelViewport})));
