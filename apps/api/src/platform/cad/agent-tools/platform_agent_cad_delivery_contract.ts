export interface CadDeliveryCheck {
  applied: boolean; ok: boolean; errors: string[]; answer?: string;
  state?: "complete" | "incomplete" | "failed_not_empty";
  expectedRowCount?: number; deliveredRowCount?: number;
  sourceCandidateLineCount?: number | null; matchedCandidateLineCount?: number | null;
  sourceAvailability?: "source_not_qualified";
  scope?: "bounded_source_terminal_fields" | "source_terminal_property_table" | "referenced_source_bom_tables";
}
