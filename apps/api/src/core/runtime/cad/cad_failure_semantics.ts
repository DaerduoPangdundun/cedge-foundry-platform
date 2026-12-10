/** A failed evidence read is not a successful query with zero matches. */
export const CAD_FAILURE_SEMANTICS = {
  resultState: "failed_not_empty",
  sourceCandidateLineCount: null,
  matchedCandidateLineCount: null,
  zeroCountEstablished: false,
  sourceDamageEstablished: false,
  instruction: "This CAD call failed. Empty rows mean unavailable evidence, not zero source candidates or zero matches. Report these counts as unknown, and the requested query as incomplete. Do not claim filters were applied or that the drawing is damaged. An error alone cannot distinguish source damage from decoder, adapter, cache or deployed-version defects."
} as const;

/** Available inspection tables stay usable when another table/display failed. */
export const CAD_PARTIAL_INSPECTION_SEMANTICS = {
  resultState:"partial_inspection",
  zeroCountEstablished:false,
  sourceDamageEstablished:false,
  instruction:"CAD inspection is incomplete. Use only explicitly available tables; unavailable tables and their counts are unknown. Available preview rows are source evidence, not whole-drawing totals or approved installation quantities. A display error does not establish source damage."
} as const;

export function isCadPartialInspection(value:Record<string,unknown>):boolean {
  return value.kind==="agent_cad" && value.operation==="inspect" && value.inspectionComplete===false
    && Array.isArray(value.tableAvailability)
    && value.tableAvailability.some(item=>item&&typeof item==="object"&&item.status==="available")
    && (value.scenePreviewStatus==="unavailable"
      || value.tableAvailability.some(item=>item&&typeof item==="object"&&item.status==="unavailable"));
}
