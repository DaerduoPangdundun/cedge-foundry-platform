import {z} from "zod";

export const CAD_COMPONENT_REVIEW_PAGE_SIZE=20;
export const CAD_COMPONENT_FACT_PAGE_SIZE=24;
export const CAD_COMPONENT_EVIDENCE_TEXT_LIMIT=6000;
const factOffset=z.number().int().nonnegative();
const sha=z.string().regex(/^[0-9a-f]{64}$/u),handle=z.string().regex(/^[a-fA-F0-9]{1,24}$/u);
const family=z.enum(["refrigerant_pipe","condensate_pipe","hydronic_pipe","indoor_unit","air_outlet","outdoor_unit","roof_branch","refrigerant_riser","condensate_riser","roof_common","supply_duct"]);
const floor=z.string().regex(/^(?:\d{1,3}(?:\/\d{1,3})?F|RF)$/iu),offset=z.number().int().min(0).max(3000);
const select={family,floor:floor.optional()};
const copperScope=z.strictObject({diameterMm:z.number().finite().positive().optional()});
const drainMeters=z.strictObject({drawn:z.number().nonnegative(),gap:z.number().nonnegative(),total:z.number().nonnegative()});
export const cadComponentReviewRequestSchema=z.discriminatedUnion("action",[
  z.strictObject({action:z.literal("condensate"),expectedSnapshotSha256:sha.optional()}),
  z.strictObject({action:z.literal("question"),question:z.string().trim().min(1).max(800),expectedSnapshotSha256:sha,
    previous:z.strictObject({family,handle,sourceSha256:sha,snapshotSha256:sha}).optional(),family:family.optional(),floor:floor.optional()}),
  z.strictObject({action:z.literal("issues"),refrigerantDiameters:copperScope.optional(),offset:offset.optional(),expectedSnapshotSha256:sha.optional()}),
  z.strictObject({action:z.literal("list"),...select,offset:offset.optional(),expectedSnapshotSha256:sha.optional()}),
  z.strictObject({action:z.literal("read"),...select,handle,roofTopic:z.enum(["piping","mounting"]).optional(),toFloor:z.string().regex(/^(?:[1-9]\d{0,2}F|RF)$/iu).optional(),expectedSnapshotSha256:sha,offset:factOffset.optional()}),
]);
const reference=z.strictObject({family,handle,frameHandle:handle.nullable(),floor:floor.nullable()});
const fact=z.strictObject({field:z.enum(["duct_section","duct_surface","duct_material","duct_insulation_outer_area","duct_insulation_volume","drawing_length","pipe_route_role","pipe_outside_diameter","system","gas_diameter","liquid_diameter","capacity","terminal_contact",
  "gas_insulation_thickness","liquid_insulation_thickness","casing_inside_length","fitting_port_length","fitting_overlap_length","fitting_outlet_connection","coincident_pipe_interval","repeated_plan_connection","outlet_face_size","outlet_location",
  "riser_position","riser_intervals","riser_net_height","roof_diameter_pair","roof_common_outside","roof_riser_plan_gap","roof_rim_to_endpoint","roof_boundary_to_endpoint","roof_shared_route_scenario","roof_casing_projection","roof_casing_gap","roof_installation_length","roof_support_positions","mounting_hardware","plan_coordination_region","proposed_relocation","relocation_outline_conflict","return_air_coordination","return_opening_option","service_hatch_option","supply_interface","supply_circuit_length","supply_circuit_area","supply_equipment","condensate_destination","condensate_equipment_contact","condensate_junction",
  "condensate_upstream_capacity","condensate_gap_projection","condensate_path_to_riser","remaining_unsized_length","condensate_route_length","condensate_geometry_role","terminal_branch_length","terminal_partial_length","terminal_free_extension","terminal_insulation_length","measured_interbranch_length","floor_inlet_length"]),
  basis:z.enum(["drawing","inferred_connection","conditional_sizing","conditional_material","unresolved"]),value:z.string().min(1).max(128).nullable(),
  unit:z.enum(["m","m²","m³","mm","kW","处"]).nullable(),text:z.string().min(1).max(500),evidenceHandles:z.array(handle).min(1).max(64),
  referenceSheetFrames:z.array(handle).min(1).max(32).optional(),
  sourceCenterline:z.strictObject({layer:z.string().min(1).max(160),geometrySnapshotId:z.string().min(1).max(512),
    ledgerSnapshotId:z.string().min(1).max(512)}).optional(),
  totalEvidenceHandles:z.number().int().min(1).max(3000),
  interval:z.strictObject({fromMeters:z.number().nonnegative(),toMeters:z.number().nonnegative(),coveredMeters:z.number().positive()}).optional()});
const pins={kind:z.literal("cad.takeoff.component-review.v1"),sourceSha256:sha,snapshotSha256:sha,layout:z.literal("Model"),quantityEligible:z.literal(false)};
export const cadComponentReviewResponseSchema=z.discriminatedUnion("action",[
  z.strictObject({...pins,action:z.literal("condensate"),coverage:z.enum(["complete_plan","partial_plan","source_evidence_unavailable"]),
    plan:drainMeters.nullable(),expanded:drainMeters.nullable(),floorCount:z.number().int().nonnegative(),sizingManual:z.string().url().optional(),
    nearConnectionScenario:z.strictObject({planMeters:z.number().nonnegative(),expandedMeters:z.number().nonnegative().nullable(),
      changes:z.number().int().positive(),groups:z.array(z.strictObject({role:z.enum(["single","shared","open"]),size:z.number().positive().nullable(),
        plan:z.number().nonnegative(),expanded:z.number().nonnegative().nullable()})).max(64)}).optional(),
    groups:z.array(z.strictObject({role:z.enum(["single","shared","open"]),basis:z.enum(["known","bounded","open","capacity","geometry"]),
      size:z.number().positive().nullable(),planMeters:z.number().nonnegative(),expandedMeters:z.number().nonnegative().nullable()})).max(64),
    evidenceText:z.string().max(1500)}),
  z.strictObject({...pins,action:z.literal("issues"),refrigerantDiameters:copperScope.optional(),offset,totalRows:offset,nextOffset:offset.nullable(),evidenceText:z.string().max(1500),
    priorities:z.array(z.strictObject({issue:z.string().max(100),family,count:z.number().int().positive(),meters:z.string().max(32).optional(),
      examples:z.array(z.strictObject({handle,floor:floor.nullable()})).max(3),needed:z.string().max(200)})).max(16),
    rows:z.array(z.strictObject({id:z.string().max(120),name:z.string().max(512),specification:z.string().max(512),unit:z.string().max(24),
      partialMeters:z.number().positive().nullable(),projectedPartialMeters:z.number().positive().optional(),referenceMeters:z.number().positive().optional(),referenceSheetFrames:z.array(handle).min(1).max(32).optional(),locatedCount:z.number().int().positive().optional(),needed:z.string().max(512),sourceHandles:z.array(handle).max(16)})).max(CAD_COMPONENT_REVIEW_PAGE_SIZE)}),
  z.strictObject({...pins,action:z.literal("list"),family,coverage:z.enum(["available","source_evidence_unavailable"]),
    offset,totalRows:offset,nextOffset:offset.nullable(),rows:z.array(reference).max(CAD_COMPONENT_REVIEW_PAGE_SIZE)}),
  z.strictObject({...pins,action:z.literal("read"),component:reference,facts:z.array(fact).min(1).max(CAD_COMPONENT_FACT_PAGE_SIZE),
    offset:factOffset.optional(),totalFacts:factOffset.optional(),nextOffset:factOffset.nullable().optional(),evidenceText:z.string().max(CAD_COMPONENT_EVIDENCE_TEXT_LIMIT)}),
]);
export type CadComponentReviewRequest=z.infer<typeof cadComponentReviewRequestSchema>;
export type CadComponentReviewResponse=z.infer<typeof cadComponentReviewResponseSchema>;
export type CadComponentReference=z.infer<typeof reference>;
export type CadComponentFact=z.infer<typeof fact>;
