/** Retained Dataset observations are evidence for reconciliation, not a complete Process Log. */
export interface MachineryRetainedHistoryRequest {
  processObjectTypeId: string;
  statePropertyId: string;
}

export interface MachineryRetainedHistoryRow {
  evidenceId: string;
  processId: string;
  kind: "baseline" | "appeared" | "changed" | "disappeared";
  oldState: string | null;
  newState: string | null;
  observedAt: string;
  transactionId: string;
  previousTransactionId: string | null;
}

export interface MachineryRetainedHistoryResponse {
  ok: true;
  kind: "machinery_retained_history";
  projectId: string;
  processObjectTypeId: string;
  statePropertyId: string;
  datasetResourceId: string;
  generatedAt: string;
  coverage: {
    source: "retained_dataset_snapshots";
    completeProcessHistory: false;
    transactionCount: number;
    from: string | null;
    through: string | null;
    /** Object-policy exclusions prevent even a complete retained observation export. */
    accessFiltered: boolean;
  };
  rows: MachineryRetainedHistoryRow[];
}
