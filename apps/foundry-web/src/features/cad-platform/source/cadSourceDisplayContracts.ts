/** Integrity binding from the existing authorized scene task and native unit inspection.
 * This local display record is not an access credential or a quantity/solid certification.
 */
export interface CadSourceDisplayBinding {
 readonly kind:'cad-source-display-binding.v1';
 readonly projectId:string;
 readonly resourceId:string;
 readonly resourceType:'upload-files';
 readonly fileId:string;
 readonly fileName:string;
 readonly sourceSha256:string;
 readonly catalogSha256:string;
 readonly unitPolicySha256:string;
 readonly engineRevision:string;
 readonly jobId:string;
 readonly payloadSha256:string;
 readonly metadataSnapshotId:string;
 readonly unitsCode:number;
 readonly unitSource:string;
 readonly scaleToMetres:number;
}
export type CadSourceDisplayAvailability=
 |{readonly kind:'ready';readonly binding:CadSourceDisplayBinding}
 |{readonly kind:'unavailable';readonly reason:'legacy_scene'|'inspection_unavailable'|'unknown_units'|'unit_conflict'};

/** Counts placed primitive leaves (including INSERT/compound expansion), not original drawing entities.
 * No missing leaf here does not prove all-source completeness or quantity eligibility.
 */
export interface CadSourceDisplaySummary {
 readonly styleMode:'neutral';
 readonly representedLeaves:number;
 readonly unsupportedLeaves:number;
 readonly hiddenLeaves:number;
 readonly unsupportedTags:Readonly<Record<string,number>>;
 readonly meshes:number;
 readonly lineParts:number;
 readonly pointParts?:number;
 /** Positive count of near-zero segments omitted after Float32 endpoint collapse; requires partial display. */
 readonly precisionOmittedSegments?:number;
 /** Display sampling only; native completeness and quantity eligibility are separate. */
 readonly sampledCurveLeaves?:number;
 /** Analytic curve-to-chord criterion before floating-point/GPU quantization. */
 readonly curveChordToleranceMetres?:number;
 readonly sampledSurfaceLeaves?:number;
 /** Analytic filled-circle boundary criterion; not solid or GPU accuracy. */
 readonly surfaceBoundaryChordToleranceMetres?:number;
 readonly partial:boolean;
}
