/** Known intervals derived from committed Object evidence, never inferred history. */
export interface MachineryObjectStateInterval {
  logId: string;
  processId: string;
  oldState: string;
  newState: string;
  timestamp: string;
  isLatest: boolean;
  durationMillis: number | null;
  path: string;
  actionTypeRid: string;
  owningRid: string;
  sourceTransactionId: string;
  sourceSequence: number;
  sourceActor: string;
  historyComplete: boolean;
  historySegmentId: string;
}

export interface MachineryObjectStateProjection {
  rows: MachineryObjectStateInterval[];
  coverage: {
    source: "governed_object_edits";
    transactionCount: number;
    gapCount: number;
    /** Current or historical Object/property policies excluded evidence. */
    accessFiltered: boolean;
    completeProcessCount: number;
    incompleteProcessCount: number;
    deletedProcessCount: number;
    firstSequence: number | null;
    lastSequence: number | null;
    headTransactionId: string;
  };
}
