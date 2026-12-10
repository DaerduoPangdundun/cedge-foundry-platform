import type {PlatformObjectQueryRequest,PlatformObjectSetLineage,PlatformObjectTotalMode} from "#shared/objects";

/** Server-only selection proof. Never a request DTO or a serializable public result. */
export interface PlatformObjectTileSnapshotWitness {
 readonly objectSetId:string;
 readonly generatedAt:string;
 readonly objectTypeId:string;
 readonly query:Readonly<PlatformObjectQueryRequest>;
 readonly lineage:Readonly<PlatformObjectSetLineage>|undefined;
 readonly lineageVersion:string|undefined;
 readonly total:number;
 readonly totalMode:PlatformObjectTotalMode;
 readonly recordSha256:string;
 readonly membershipSha256:string;
 readonly membershipTotal:number;
 /** Reopens the actual native record, bindings and original authority. */
 revalidate():Promise<void>;
}
