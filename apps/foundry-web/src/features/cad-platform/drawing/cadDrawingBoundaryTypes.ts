import type {CadDrawingArcGeometry} from './cadDrawingArc';
import type {CadDrawingPoint,CadDrawingSourceRef} from './cadDrawingDocument';

/** Analytic read-only boundary analysis. Source entities are never welded or replaced. */
export type CadDrawingBoundarySegment={entityId:string;edgeIndex:number;start:CadDrawingPoint;end:CadDrawingPoint;arc?:CadDrawingArcGeometry};
export type CadDrawingBoundaryContour={id:string;entityIds:string[];segments:CadDrawingBoundarySegment[];signedArea:number;area:number;perimeter:number;bounds:{min:CadDrawingPoint;max:CadDrawingPoint};sourceRefs:CadDrawingSourceRef[]};
export type CadDrawingBoundaryOptions={scope:'all'|'selection';selectedIds?:readonly string[];includeHidden?:boolean};
export type CadDrawingBoundaryAssembly={contours:CadDrawingBoundaryContour[];maxEndpointResidual:number;excludedHiddenCount:number;originMetres:[number,number,number];sourceCopy?:{fileName:string;sourceSha256:string;unitPolicySha256:string;geometryQuality?:import('./cadDrawingDocument').CadDrawingSourceGeometryQuality}};
export type CadDrawingBoundaryReport=Omit<CadDrawingBoundaryAssembly,'contours'>&{scope:'all'|'selection';includeHidden:boolean;contours:(CadDrawingBoundaryContour&{parentId:string|null;depth:number;role:'outer'|'hole'|'island';sign:1|-1})[];netArea:number;positiveArea:number;holeArea:number;boundaryLength:number;rootCount:number;holeCount:number;islandCount:number};
export type CadDrawingBoundaryAsyncOptions={signal?:AbortSignal;yieldTask?:()=>Promise<void>};
