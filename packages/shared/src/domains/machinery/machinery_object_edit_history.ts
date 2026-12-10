import type {MachineryRetainedHistoryRequest} from "./machinery_retained_history.js";
import type {MachineryObjectStateProjection} from "./machinery_object_state_projection.js";

export type MachineryObjectEditHistoryRequest = MachineryRetainedHistoryRequest;
export interface MachineryObjectEditHistoryRow {
  evidenceId:string;
  processId:string;
  kind:"created" | "changed" | "deleted";
  oldState:string | null;
  newState:string | null;
  committedAt:string;
  transactionId:string;
  previousTransactionId:string | null;
  sequence:number;
  actor:string;
  actionTypeId:string;
  actionTypeVersion:string;
}
export interface MachineryObjectEditHistoryResponse {
  ok:true;
  kind:"machinery_object_edit_history";
  projectId:string;
  processObjectTypeId:string;
  statePropertyId:string;
  datasetResourceId:string;
  generatedAt:string;
  coverage:{
    source:"governed_object_edits";
    completeProcessHistory:false;
    transactionCount:number;
    from:string | null;
    through:string | null;
    accessFiltered:boolean;
    /** File writes outside this journal or entries without complete policy evidence. */
    gapCount:number;
    initialHistoryUnknown:true;
  };
  rows:MachineryObjectEditHistoryRow[];
  /** Recomputed under current source and per-change access, including paths and durations. */
  stateProjection:MachineryObjectStateProjection;
}
