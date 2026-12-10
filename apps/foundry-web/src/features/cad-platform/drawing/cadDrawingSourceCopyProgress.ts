export type CadDrawingSourceCopyProgress={
 readonly phase:'decode'|'direct-evidence'|'block-evidence'|'conversion';
 readonly completed:number;
 readonly total:number;
};
