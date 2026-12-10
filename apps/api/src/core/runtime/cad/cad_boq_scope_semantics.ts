// Shared by native candidate responses and their model projection. These are
// interpretation limits, independent of pagination, quantity calculation or IO.
export const CAD_BOQ_SCOPE_SEMANTICS = Object.freeze({
  emptyFamily: "Empty families do not establish absent components or zero installed quantity. Empty spec_segments does not rule out specifications or measurement; query_evidence annotation_specs/texts or text_grids.",
  referenceScope: "Non-additive scopes do not prove physical duplication. Different scopes or matching block names alone leave physical relationships unresolved.",
  graphicRole: "Layer/block names are source labels, not proof of graphic purpose. Cite source legend, annotation or placement evidence before assigning a physical role; otherwise mark the role unknown.",
  pricing: "Before reporting amounts or subtotals, obtain successful agent.calculate_price results and cite calculationId. Keep unverified scopes in separate calculations. Copy source quantity exactly; preserve currency and fictional_demo."
});
