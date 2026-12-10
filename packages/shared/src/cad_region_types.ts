export type CadRegionPoint = readonly [number, number];
export type CadRegionLoop = {
  readonly id: string;
  readonly points: readonly CadRegionPoint[];
  readonly bulges: readonly number[];
};
export type CadRegionFrame = {
  readonly origin: CadRegionPoint;
  readonly anchor: CadRegionPoint;
  readonly xAxis: CadRegionPoint;
  readonly yAxis: CadRegionPoint;
};
export type CadRegionGeometry = {
  readonly frame: CadRegionFrame;
  readonly loops: readonly CadRegionLoop[];
  readonly hatchStyle: 0|1|2;
};
export type CadRegionBounds = {min: CadRegionPoint; max: CadRegionPoint};
export type CadRegionExactSupport =
  | {kind:'line';coefficients:readonly [bigint,bigint,bigint]}
  | {kind:'circle';coefficients:readonly [bigint,bigint,bigint,bigint]};
export type CadRegionEdge = {
  sourceIndex: number;
  start: CadRegionPoint;
  end: CadRegionPoint;
  bulge: number;
  support: CadRegionExactSupport;
  arc?: {center:CadRegionPoint;radius:number;startAngle:number;sweepAngle:number};
};
export type CadRegionLength = {value:number|null;method:string;errorEstimate?:number;reason?:string;evaluations?:number};
export type CadRegionBoundaryFragment = {loopId:string;edgeIndex:number;from:number;to:number};
export type CadRegionContour = {
  loopId:string;
  parentLoopId:string|null;
  depth:number;
  signedArea:number|null;
  area:number|null;
  areaErrorEstimate?:number;
  zeroWinding?:boolean;
};
export type CadRegionTopology = {
  readonly contours:readonly CadRegionContour[];
  readonly contactPairCount:number;
  readonly method:'exact-local-line-circular-contact-v1';
};
export type CadRegionAnalysis = {
  readonly topology:CadRegionTopology;
  readonly activeLoopIds:readonly string[];
  readonly boundaryFragments:readonly CadRegionBoundaryFragment[];
  readonly filledArea:number;
  readonly filledAreaErrorEstimate?:number;
  readonly filledAreaMethod:'analytic-local-fill-affine-determinant-v1';
  readonly allLoopLength:CadRegionLength;
  readonly filledBoundaryLength:CadRegionLength;
  readonly bounds:CadRegionBounds;
};
export type CadRegionPointState = 'inside'|'outside'|'boundary';
export type CadRegionWorkOptions = {maximumWork?:number};
