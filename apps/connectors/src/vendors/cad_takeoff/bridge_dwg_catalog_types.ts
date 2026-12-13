// Shared source/catalog contracts for the LibreDWG bridge.
import type { LibreDwgSourceSymbolStyle } from "./bridge_dwg_symbol_styles.js";
import type { CadSourceClassInventory } from "./bridge_dwg_source_class_inventory.js";
import type {CadOriginalSurfaceCatalog,CadInlineModelerCatalog} from "./bridge_dwg_surface_catalog.js";
import type {CadAcDsReadCatalogEvidence} from "./bridge_dwg_acds_read_evidence.js";
import type { LibreDwgMpolygonSourceRecord } from "./bridge_dwg_mpolygon.js";
import type {CadExtrudedSourceCatalog} from "./bridge_dwg_extruded_catalog.js";
import type {CadAc1018InlineSurfaceEvidence} from "./bridge_dwg_ac1018_inline_surface.js";
export type { LibreDwgMpolygonSourceRecord } from "./bridge_dwg_mpolygon.js";
export interface LibreDwgClassRecord {
  classId: number;
  name: string;
  cppName: string;
  applicationName: string;
  proxyFlags: number;
  instanceCount: number;
  /** Pre-R2004 CLASSES has no saved instance count; retain the decoder's zero. */
  instanceCountSourceVersion?: "AC1012" | "AC1014" | "AC1015";
  /** Full OBJECTS scan must prove zero references before publishing an unnamed class. */
  unnamedClassObjectCount?: 0;
  itemClassId: number;
}
export interface LibreDwgClassCatalog {
  sourceInlineSurfacePayloads?:Readonly<CadAc1018InlineSurfaceEvidence>;
  sourceExtrudedMetadata?:Readonly<CadExtrudedSourceCatalog>;
  sourceInlineModelerPayloads?:Readonly<CadInlineModelerCatalog>;
  sourceAcDsReadEvidence?:Readonly<CadAcDsReadCatalogEvidence>;
  sourceSurfacePayloads?: Readonly<CadOriginalSurfaceCatalog>;
  sourceInventoryAdmission?: "partial_indexed_objects";
  sourceClassInventory?: Readonly<CadSourceClassInventory>;
  schemaVersion: "cad-libredwg-class-catalog-v33" | "cad-libredwg-class-catalog-v32" | "cad-libredwg-class-catalog-v31" | "cad-libredwg-class-catalog-v30" | "cad-libredwg-class-catalog-v29" | "cad-libredwg-class-catalog-v28" | "cad-libredwg-class-catalog-v27" | "cad-libredwg-class-catalog-v26" | "cad-libredwg-class-catalog-v25" | "cad-libredwg-class-catalog-v24" | "cad-libredwg-class-catalog-v23" | "cad-libredwg-class-catalog-v22" | "cad-libredwg-class-catalog-v21" | "cad-libredwg-class-catalog-v20" | "cad-libredwg-class-catalog-v19" | "cad-libredwg-class-catalog-v18" | "cad-libredwg-class-catalog-v17" | "cad-libredwg-class-catalog-v16" | "cad-libredwg-class-catalog-v15" | "cad-libredwg-class-catalog-v14" | "cad-libredwg-class-catalog-v13" | "cad-libredwg-class-catalog-v12" | "cad-libredwg-class-catalog-v11" | "cad-libredwg-class-catalog-v10" | "cad-libredwg-class-catalog-v9" | "cad-libredwg-class-catalog-v3";
  catalogMode?: "canonical_no_special_entities";
  sourceSha256: string;
  canonicalDxfSha256: string;
  classes: LibreDwgClassRecord[];
  modelerEntities: LibreDwgModelerEntityRecord[];
  surfacePreviewEntities: LibreDwgSurfacePreviewEntityRecord[];
  opaqueSourceObjects?: LibreDwgOpaqueSourceObjectRecord[];
  /** Class-mapped retained bits for model, paper and block MPOLYGON entities. */
  sourceMpolygons?: LibreDwgMpolygonSourceRecord[];
  /** Verified display caches; the associated opaque business payload stays opaque. */
  sourceEntityPreviewGraphics?: LibreDwgSourceEntityPreviewGraphic[];
  zeroTargetInsertEvidence?: unknown;
  dynamicBlockDefinitions?: LibreDwgDynamicBlockDefinition[];
  /** Ordinary source ANG2LN entities, kept separate from dynamic BLOCK members. */
  sourceAngularDimensions?: LibreDwgDynamicAngularDimensionEntity[];
  /** Ordinary source LINEAR/ALIGNED dimensions, kept separate from dynamic BLOCK members. */
  sourceLinearDimensions?: LibreDwgDynamicDimensionEntity[];
  /** Ordinary source radial dimensions, kept separate from dynamic BLOCK members. */
  sourceRadialDimensions?: LibreDwgDynamicRadialDimensionEntity[];
  /** Ordinary source LEADER entities, kept separate from dynamic BLOCK members. */
  sourceLeaders?: LibreDwgDynamicLeaderEntity[];
  /** Ordinary source POINT entities, kept separate from dynamic BLOCK members. */
  sourcePoints?: LibreDwgDynamicPointEntity[];
  /** Ordinary source MLINE/MULTILEADER entities, kept separate from dynamic BLOCK members. */
  sourceMlines?: LibreDwgDynamicMlineEntity[];
  sourceMleaders?: LibreDwgDynamicMleaderEntity[];
  /** Ordinary source 3DFACE/SOLID/TRACE/WIPEOUT entities, kept separate from dynamic BLOCK members. */
  source3dFaces?: LibreDwgDynamic3dFaceEntity[];
  sourceSolids?: LibreDwgDynamicSolidEntity[];
  sourceTraces?: LibreDwgDynamicTraceEntity[];
  sourceWipeouts?: LibreDwgDynamicWipeoutEntity[];
  /** Ordinary source ELLIPSE/SPLINE entities, kept separate from dynamic BLOCK members. */
  sourceEllipses?: LibreDwgDynamicEllipseEntity[];
  sourceSplines?: LibreDwgDynamicSplineEntity[];
  /** Ordinary source HATCH entities, kept separate from dynamic BLOCK members. */
  sourceHatches?: LibreDwgDynamicHatchEntity[];
  sourceSymbolStyles?: LibreDwgSourceSymbolStyle[];
}
export interface LibreDwgModelerEntityRecord {
  entityType: "3DSOLID" | "BODY" | "REGION";
  handle: string;
  ownerHandle: string;
  layerHandle: string;
  sourceObjectIndex: number;
  hasDsData: boolean | null;
  acisEmpty: boolean | null;
  wireframeDataPresent: boolean | null;
  pointPresent: boolean | null;
  pointCoordinatesValid: boolean;
  point: [number, number, number] | null;
  isolines: number | null;
  isolinePresent: boolean | null;
  geometryPayloadAvailable: boolean;
  sourceDecodeStatus: "geometry_payload_valid" | "decoder_anomaly" | "metadata_only";
  acisDataBytes: number;
  acisDataFormat: "sab" | "sat" | null;
  acisDataSha256: string | null;
  acisDataHex: string | null;
  wireCount: number;
  wirePointCount: number;
  silhouetteCount: number;
}
export type LibreDwgOpaqueSourceObjectType =
  | "ACAD_PROXY_OBJECT"
  | "UNKNOWN_OBJ"
  | "UNKNOWN_ENT";
/**
 * A bounded identity/evidence record for a DWG object that LibreDWG cannot
 * safely promote to native geometry. No payload or guessed coordinates are
 * retained; this is an audit boundary, not a drawable entity.
 */
export interface LibreDwgOpaqueSourceObjectRecord {
  /** Original DWG entmode: 2=model, 1=paper, 0=explicit owner; absent means unresolved. */
  sourceEntityMode?: number | null;
  objectType: LibreDwgOpaqueSourceObjectType;
  sourceTypeCode: number | null;
  handle: string;
  ownerHandle: string;
  layerHandle: string;
  xdicObjectHandle: string;
  sourceObjectIndex: number;
  sourceSizeBytes: number | null;
  sourceBitSize: number | null;
  hasDsData: boolean | null;
  fromDxf: boolean | null;
  isXdicMissing: boolean | null;
  reactorCount: number;
  objectIdCount: number;
  dataPresent: boolean;
  dataBitCount: number | null;
  unknownBitCount: number | null;
  proxyId: number | null;
  objectVersion: number | null;
  dwgVersion: number | null;
  maintenanceVersion: number | null;
  sourceDecodeStatus: "opaque_metadata_only";
  geometryAvailable: false;
}
export interface LibreDwgCatalogRecords {
  sourceClassInventory?: Readonly<CadSourceClassInventory>;
  classes: LibreDwgClassRecord[];
  modelerEntities: LibreDwgModelerEntityRecord[];
  surfacePreviewEntities: LibreDwgSurfacePreviewEntityRecord[];
  opaqueSourceObjects: LibreDwgOpaqueSourceObjectRecord[];
  sourceMpolygons?: LibreDwgMpolygonSourceRecord[];
  sourceEntityPreviewGraphics?: LibreDwgSourceEntityPreviewGraphic[];
  zeroTargetInsertEvidence?: LibreDwgZeroTargetInsertEvidence;
  dynamicBlockDefinitions?: LibreDwgDynamicBlockDefinition[];
  /** Ordinary source ANG2LN entities, kept separate from dynamic BLOCK members. */
  sourceAngularDimensions: LibreDwgDynamicAngularDimensionEntity[];
  /** Ordinary source LINEAR/ALIGNED dimensions, kept separate from dynamic BLOCK members. */
  sourceLinearDimensions: LibreDwgDynamicDimensionEntity[];
  /** Ordinary source radial dimensions, kept separate from dynamic BLOCK members. */
  sourceRadialDimensions: LibreDwgDynamicRadialDimensionEntity[];
  /** Ordinary source LEADER entities, kept separate from dynamic BLOCK members. */
  sourceLeaders: LibreDwgDynamicLeaderEntity[];
  /** Ordinary source POINT entities, kept separate from dynamic BLOCK members. */
  sourcePoints: LibreDwgDynamicPointEntity[];
  sourceMlines: LibreDwgDynamicMlineEntity[];
  sourceMleaders: LibreDwgDynamicMleaderEntity[];
  source3dFaces: LibreDwgDynamic3dFaceEntity[];
  sourceSolids: LibreDwgDynamicSolidEntity[];
  sourceTraces: LibreDwgDynamicTraceEntity[];
  sourceWipeouts: LibreDwgDynamicWipeoutEntity[];
  sourceEllipses: LibreDwgDynamicEllipseEntity[];
  sourceSplines: LibreDwgDynamicSplineEntity[];
  sourceHatches: LibreDwgDynamicHatchEntity[];
  sourceSymbolStyles: LibreDwgSourceSymbolStyle[];
}
export interface LibreDwgSourceEntityPreviewGraphic extends
  Omit<LibreDwgSurfacePreviewEntityRecord, "entityType"> {
  entityType: string;
  colorIndex: number;
  invisible: boolean;
}
export interface LibreDwgZeroTargetInsertRecord {
  handle: string;
  referenceCode: 5;
  referenceSize: 0;
  referenceValue: 0;
  absoluteReference: 0;
}

export interface LibreDwgZeroTargetInsertEvidence {
  /** v1 is process-level evidence from a successful original-DWG minJSON read. */
  version: 1;
  readError: 0;
  records: LibreDwgZeroTargetInsertRecord[];
}

/**
 * Geometry retained from an original-DWG anonymous dynamic block when the
 * LibreDWG DXF writer emits its BLOCK_RECORD under the true name but drops the
 * corresponding BLOCK body. This is source-bound recovery evidence, not a
 * guessed replacement block.
 */
export interface LibreDwgDynamicBlockDefinition {
  /** The source BLOCK_HEADER name. `*U` is retained for anonymous blocks. */
  sourceBlockName: string;
  effectiveName: string;
  sourceBlockHeaderHandle: string;
  sourceObjectIndex: number;
  entities: LibreDwgDynamicBlockEntity[];
}

export type LibreDwgDynamicBlockEntity =
  | LibreDwgDynamicLineEntity
  | LibreDwgDynamicPolylineEntity
  | LibreDwgDynamicLegacyPolylineEntity
  | LibreDwgDynamicMeshEntity
  | LibreDwgDynamicWipeoutEntity
  | LibreDwgDynamicArcEntity
  | LibreDwgDynamicCircleEntity
  | LibreDwgDynamicPointEntity
  | LibreDwgDynamicSolidEntity
  | LibreDwgDynamicTraceEntity
  | LibreDwgDynamicEllipseEntity
  | LibreDwgDynamicSplineEntity
  | LibreDwgDynamicTextEntity
  | LibreDwgDynamicDimensionEntity
  | LibreDwgDynamicRadialDimensionEntity
  | LibreDwgDynamicAngularDimensionEntity
  | LibreDwgDynamicLeaderEntity
  | LibreDwgDynamic3dFaceEntity
  | LibreDwgDynamicMlineEntity
  | LibreDwgDynamicMleaderEntity
  | LibreDwgDynamicHatchEntity
  | LibreDwgDynamicInsertEntity
  | LibreDwgDynamicOpaqueSourceObjectEntity;

/**
 * An unknown/proxy source object referenced by a missing block body. It is
 * retained for source-bound accounting only and is never emitted as geometry.
 */
export interface LibreDwgDynamicOpaqueSourceObjectEntity
  extends Omit<LibreDwgOpaqueSourceObjectRecord, "objectType" | "geometryAvailable"> {
  entityType: LibreDwgOpaqueSourceObjectType;
  geometryAvailable: false;
}

export interface LibreDwgDynamicLineEntity {
  entityType: "LINE";
  handle: string;
  sourceObjectIndex: number;
  layerHandle: string;
  start: [number, number, number];
  end: [number, number, number];
}

/**
 * A source-bound LWPOLYLINE recovered from a BLOCK_HEADER whose canonical DXF
 * body is absent. The points remain in the source block's OCS; the native
 * runtime owns OCS-to-WCS composition and scene serialization.
 */
export interface LibreDwgDynamicPolylineEntity {
  entityType: "LWPOLYLINE";
  handle: string;
  sourceObjectIndex: number;
  layerHandle: string;
  points: [number, number][];
  bulges: number[];
  startWidths: number[];
  endWidths: number[];
  constantWidth?: number;
  closed: boolean;
  elevation: number;
  extrusion: [number, number, number];
}

export type LibreDwgDynamicLegacyPolylineMode =
  | "2d_polyline"
  | "3d_polyline"
  | "polygon_mesh"
  | "polyface_mesh";

export interface LibreDwgDynamicLegacyPolylineVertex {
  handle: string;
  sourceObjectIndex: number;
  point: [number, number, number];
  flags: number;
  bulge: number;
  startWidth: number;
  endWidth: number;
}

export interface LibreDwgDynamicLegacyPolylineFace {
  handle: string;
  sourceObjectIndex: number;
  flags: number;
  vertexIndices: number[];
  edgeVisibility: boolean[];
}

/**
 * A legacy POLYLINE whose geometry is distributed over referenced VERTEX and
 * SEQEND objects in the original DWG. Child handles remain explicit source
 * evidence; only the parent is emitted as a scene entity.
 */
export interface LibreDwgDynamicLegacyPolylineEntity {
  entityType: "POLYLINE_2D" | "POLYLINE_3D" | "POLYLINE_MESH" | "POLYLINE_PFACE";
  handle: string;
  sourceObjectIndex: number;
  layerHandle: string;
  ownerHandle: string;
  mode: LibreDwgDynamicLegacyPolylineMode;
  flags: number;
  curveType: number;
  startWidth: number;
  endWidth: number;
  thickness: number;
  elevation: number;
  extrusion: [number, number, number];
  vertexHandles: string[];
  seqendHandle: string;
  vertices: LibreDwgDynamicLegacyPolylineVertex[];
  faces: LibreDwgDynamicLegacyPolylineFace[];
  mCount: number | null;
  nCount: number | null;
  mClosed: boolean;
  nClosed: boolean;
  declaredVertexCount: number | null;
  declaredFaceCount: number | null;
}

/**
 * A source-bound AcDbSubDMesh control cage. Faces are normalized from
 * LibreDWG's count-prefixed flat index array while edges and creases remain
 * bound to the source mesh.
 */
export interface LibreDwgDynamicMeshEntity {
  entityType: "MESH";
  handle: string;
  sourceObjectIndex: number;
  layerHandle: string;
  ownerHandle: string;
  vertices: [number, number, number][];
  faces: number[][];
  edges: [number, number][];
  edgeCreases: number[];
  subdivisionLevels: number;
  watertight: boolean;
}

/**
 * A source-bound WIPEOUT. Pixel boundary coordinates and image basis vectors
 * are retained so native recovery can apply the same WCS projection as the
 * canonical DXF path.
 */
export interface LibreDwgDynamicWipeoutEntity {
  entityType: "WIPEOUT";
  handle: string;
  sourceObjectIndex: number;
  layerHandle: string;
  ownerHandle: string;
  insertion: [number, number, number];
  uVector: [number, number, number];
  vVector: [number, number, number];
  imageSize: [number, number];
  clipping: boolean;
  clipBoundaryType: number;
  clipMode: number;
  boundaryPath: [number, number][];
  brightness: number;
  contrast: number;
  fade: number;
  displayProps: number;
  imageDefinitionHandle: string;
  imageDefinitionReactorHandle: string;
}

export interface LibreDwgDynamicArcEntity {
  entityType: "ARC";
  handle: string;
  sourceObjectIndex: number;
  layerHandle: string;
  center: [number, number, number];
  radius: number;
  startAngleDegrees: number;
  endAngleDegrees: number;
  extrusion: [number, number, number];
}

export interface LibreDwgDynamicCircleEntity {
  entityType: "CIRCLE";
  handle: string;
  sourceObjectIndex: number;
  layerHandle: string;
  center: [number, number, number];
  radius: number;
  extrusion: [number, number, number];
}

/** A source-bound POINT with WCS location and native display parameters. */
export interface LibreDwgDynamicPointEntity {
  entityType: "POINT";
  handle: string;
  sourceObjectIndex: number;
  layerHandle: string;
  ownerHandle: string;
  location: [number, number, number];
  thickness: number;
  xAngleRadians: number;
  invisible: boolean;
  extrusion: [number, number, number];
}

/**
 * A source-bound planar SOLID face recovered from a BLOCK_HEADER whose
 * canonical DXF body is absent. LibreDWG can expose 2D OCS corners, so the
 * catalog binds the source elevation explicitly and lets native recovery own
 * OCS-to-WCS projection. A repeated fourth corner is valid for a triangular
 * SOLID face.
 */
export interface LibreDwgDynamicSolidEntity {
  entityType: "SOLID";
  handle: string;
  sourceObjectIndex: number;
  layerHandle: string;
  ownerHandle: string;
  corners: [
    [number, number, number],
    [number, number, number],
    [number, number, number],
    [number, number, number]
  ];
  elevation: number;
  thickness: number;
  invisible: boolean;
  extrusion: [number, number, number];
}

/**
 * A source-bound planar TRACE face recovered from a BLOCK_HEADER whose
 * canonical DXF body is absent. TRACE uses the same 2D OCS corner/elevation
 * convention as SOLID; the native runtime owns OCS-to-WCS projection.
 */
export interface LibreDwgDynamicTraceEntity {
  entityType: "TRACE";
  handle: string;
  sourceObjectIndex: number;
  layerHandle: string;
  ownerHandle: string;
  corners: [
    [number, number, number],
    [number, number, number],
    [number, number, number],
    [number, number, number]
  ];
  elevation: number;
  thickness: number;
  invisible: boolean;
  extrusion: [number, number, number];
}

/**
 * A source-bound 3DFACE. The four source corners remain in the original DWG
 * coordinate frame; native recovery owns the same face-boundary projection as
 * the canonical DXF surface path.
 */
export interface LibreDwgDynamic3dFaceEntity {
  entityType: "3DFACE";
  handle: string;
  sourceObjectIndex: number;
  layerHandle: string;
  ownerHandle: string;
  corners: [
    [number, number, number],
    [number, number, number],
    [number, number, number],
    [number, number, number]
  ];
  invisible: boolean;
}

export interface LibreDwgDynamicMlineElement {
  segmentParameters: number[];
  areaFillParameters: number[];
}

export interface LibreDwgDynamicMlineVertex {
  point: [number, number, number];
  vertexDirection: [number, number, number];
  miterDirection: [number, number, number];
  elements: LibreDwgDynamicMlineElement[];
}

/**
 * A source-bound MLINE. The centerline is safe geometry; style element
 * parameters remain explicit evidence and are not promoted to rendered
 * element paths until their MLINESTYLE can be validated.
 */
export interface LibreDwgDynamicMlineEntity {
  entityType: "MLINE";
  handle: string;
  sourceObjectIndex: number;
  layerHandle: string;
  ownerHandle: string;
  basePoint: [number, number, number] | null;
  extrusion: [number, number, number];
  flags: number;
  justification: number;
  scale: number;
  styleHandle: string;
  invisible: boolean;
  vertices: LibreDwgDynamicMlineVertex[];
}

export interface LibreDwgDynamicMleaderLine {
  points: [number, number, number][];
  lineIndex: number;
  type: number;
  arrowSize: number;
  arrowHandle: string;
}

export interface LibreDwgDynamicMleaderBranch {
  hasLastLeaderLinePoint: boolean;
  hasDogleg: boolean;
  lastLeaderLinePoint: [number, number, number] | null;
  doglegVector: [number, number, number] | null;
  branchIndex: number;
  doglegLength: number;
  attachDirection: number;
  lines: LibreDwgDynamicMleaderLine[];
}

/**
 * A source-bound MULTILEADER. Branches and line vertices are retained as
 * source structure. Native only projects a leader path when the source
 * parameters satisfy the same fail-closed rules as canonical DXF recovery;
 * text, arrows and rendering status stay separate evidence.
 */
export interface LibreDwgDynamicMleaderEntity {
  entityType: "MULTILEADER";
  handle: string;
  sourceObjectIndex: number;
  layerHandle: string;
  ownerHandle: string;
  classVersion: number;
  numberLeaders: number;
  scaleFactor: number;
  contentBase: [number, number, number];
  textHeight: number;
  contextArrowSize: number;
  contentText: string | null;
  textLocation: [number, number, number] | null;
  textDirection: [number, number, number] | null;
  textRotation: number;
  textWidth: number;
  textAlignment: number;
  textStyleHandle: string;
  base: [number, number, number];
  baseDirection: [number, number, number];
  baseVertical: [number, number, number];
  normalReversed: boolean;
  styleHandle: string;
  flags: number;
  hasLanding: boolean;
  hasDogleg: boolean;
  landingDistance: number;
  arrowHandle: string;
  arrowSize: number;
  styleContent: number;
  invisible: boolean;
  branches: LibreDwgDynamicMleaderBranch[];
}

/**
 * A source-bound ELLIPSE recovered from a BLOCK_HEADER whose canonical DXF
 * body is absent. LibreDWG's center, semi-major axis, and extrusion remain
 * in the source WCS frame; the native runtime owns sampled scene geometry.
 */
export interface LibreDwgDynamicEllipseEntity {
  entityType: "ELLIPSE";
  handle: string;
  sourceObjectIndex: number;
  layerHandle: string;
  ownerHandle: string;
  center: [number, number, number];
  majorAxis: [number, number, number];
  ratio: number;
  startParameter: number;
  endParameter: number;
  invisible: boolean;
  extrusion: [number, number, number];
}

/**
 * A source-bound control-point SPLINE recovered from a BLOCK_HEADER whose
 * canonical DXF body is absent. The catalog preserves the source flags and
 * arrays; native sampling is explicitly marked as a scene representation.
 */
export interface LibreDwgDynamicSplineEntity {
  entityType: "SPLINE";
  handle: string;
  sourceObjectIndex: number;
  layerHandle: string;
  ownerHandle: string;
  scenario: number;
  degree: number;
  rational: boolean;
  closed: boolean;
  periodic: boolean;
  knotTolerance: number;
  controlTolerance: number;
  /** Source fit_tol only; missing source evidence remains null. */
  fitTolerance: number | null;
  weighted: boolean;
  knots: number[];
  controlPoints: [number, number, number][];
  weights: number[];
  fitPoints: [number, number, number][];
  startTangent: [number, number, number] | null;
  endTangent: [number, number, number] | null;
  invisible: boolean;
  extrusion: [number, number, number];
}

/**
 * A source-bound text or attribute entity recovered from a BLOCK_HEADER whose
 * canonical DXF body is absent. Coordinates remain tied to the source entity
 * and the native runtime owns OCS/WCS projection and scene serialization.
 */
export interface LibreDwgDynamicTextEntity {
  entityType: "TEXT" | "MTEXT" | "ATTRIB" | "ATTDEF";
  handle: string;
  sourceObjectIndex: number;
  layerHandle: string;
  ownerHandle: string;
  text: string;
  insertion: [number, number, number];
  alignmentPoint: [number, number, number] | null;
  height: number;
  rotationDegrees: number;
  styleHandle: string;
  attributeTag: string;
  attributeFlags: number;
  horizontalAlignment: number;
  verticalAlignment: number;
  widthFactor: number;
  mtextReferenceWidth: number | null;
  mtextAttachmentPoint: number | null;
  xAxisDirection: [number, number, number] | null;
  invisible: boolean;
  extrusion: [number, number, number];
}

/**
 * A source-bound linear or aligned dimension recovered from a BLOCK_HEADER
 * whose canonical DXF body is absent. Definition points retain the source
 * dimension's WCS semantics; the extrusion and raw style/block handles remain
 * evidence instead of being used to invent a graphics block.
 */
export interface LibreDwgDynamicDimensionEntity {
  entityType: "DIMENSION_LINEAR" | "DIMENSION_ALIGNED";
  handle: string;
  sourceObjectIndex: number;
  layerHandle: string;
  ownerHandle: string;
  dimensionType: number;
  dimensionFlags: number;
  dimensionFlags1: number;
  measurement: number;
  userText: string;
  definitionPoint: [number, number, number];
  extensionPoint1: [number, number, number];
  extensionPoint2: [number, number, number];
  textMidpoint: [number, number, number];
  textRotationDegrees: number;
  dimensionRotationDegrees: number;
  horizontalDirection: number;
  insertionRotationDegrees: number;
  insertionScale: [number, number, number];
  attachmentPoint: number;
  lineSpacingStyle: number;
  lineSpacingFactor: number;
  flipArrow1: number;
  flipArrow2: number;
  cloneInsertionPoint: [number, number, number];
  obliqueAngleDegrees: number;
  dimensionStyleHandle: string | null;
  graphicsBlockHandle: string | null;
  invisible: boolean;
  extrusion: [number, number, number];
}

/**
 * A source-bound radial dimension recovered from a BLOCK_HEADER whose
 * canonical DXF body is absent. The center and first arc point are retained
 * as explicit source geometry; native recovery does not infer an arc or an
 * annotation target from the radius measurement.
 */
export interface LibreDwgDynamicRadialDimensionEntity {
  entityType: "DIMENSION_RADIUS";
  handle: string;
  sourceObjectIndex: number;
  layerHandle: string;
  ownerHandle: string;
  dimensionType: number;
  dimensionFlags: number;
  dimensionFlags1: number;
  measurement: number;
  userText: string;
  radialCenterPoint: [number, number, number];
  firstArcPoint: [number, number, number];
  textMidpoint: [number, number, number];
  textRotationDegrees: number;
  insertionRotationDegrees: number;
  insertionScale: [number, number, number];
  attachmentPoint: number;
  lineSpacingStyle: number;
  lineSpacingFactor: number;
  flipArrow1: number;
  flipArrow2: number;
  cloneInsertionPoint: [number, number, number];
  obliqueAngleDegrees: number;
  leaderLength: number;
  dimensionStyleHandle: string | null;
  graphicsBlockHandle: string | null;
  invisible: boolean;
  extrusion: [number, number, number];
}

/**
 * A source-bound two-line angular dimension recovered from a BLOCK_HEADER
 * whose canonical DXF body is absent. The two extension-line segments and the
 * definition/text points remain explicit source geometry; native recovery does
 * not infer an angle arc, arrowheads, or an annotation target.
 */
export interface LibreDwgDynamicAngularDimensionEntity {
  entityType: "DIMENSION_ANG2LN";
  handle: string;
  sourceObjectIndex: number;
  layerHandle: string;
  ownerHandle: string;
  dimensionType: number;
  dimensionFlags: number;
  dimensionFlags1: number;
  measurement: number;
  userText: string;
  angularDefinitionPoint: [number, number, number];
  extensionLine1Start: [number, number, number];
  extensionLine1End: [number, number, number];
  extensionLine2Start: [number, number, number];
  extensionLine2End: [number, number, number];
  textMidpoint: [number, number, number];
  textRotationDegrees: number;
  horizontalDirection: number;
  insertionRotationDegrees: number;
  insertionScale: [number, number, number];
  attachmentPoint: number;
  lineSpacingStyle: number;
  lineSpacingFactor: number;
  flipArrow1: number;
  flipArrow2: number;
  cloneInsertionPoint: [number, number, number];
  obliqueAngleDegrees: number;
  dimensionStyleHandle: string | null;
  graphicsBlockHandle: string | null;
  invisible: boolean;
  extrusion: [number, number, number];
}

/**
 * A source-bound LEADER recovered from a BLOCK_HEADER whose canonical DXF body
 * is absent. No annotation target is inferred when the source reference is
 * the explicit absolute-null handle.
 */
export interface LibreDwgDynamicLeaderEntity {
  entityType: "LEADER";
  handle: string;
  sourceObjectIndex: number;
  layerHandle: string;
  ownerHandle: string;
  annotationType: number;
  pathType: number;
  points: [number, number, number][];
  origin: [number, number, number];
  xDirection: [number, number, number];
  insertionPointOffset: [number, number, number];
  endpointProjection: [number, number, number];
  boxHeight: number;
  boxWidth: number;
  hooklineDirection: number;
  arrowheadOn: number;
  arrowheadType: number;
  hooklineOn: number;
  unknownBit1: number;
  unknownBit4: number;
  unknownBit5: number;
  associatedAnnotationHandle: string | null;
  dimensionStyleHandle: string | null;
  invisible: boolean;
  extrusion: [number, number, number];
}

export type LibreDwgDynamicHatchEdge =
  | {
      edgeType: 1;
      start: [number, number];
      end: [number, number];
    }
  | {
      edgeType: 2;
      center: [number, number];
      radius: number;
      startAngleRadians: number;
      endAngleRadians: number;
      counterClockwise: boolean;
    }
  | {
      edgeType: 3;
      center: [number, number];
      majorAxis: [number, number];
      ratio: number;
      startAngleRadians: number;
      endAngleRadians: number;
      counterClockwise: boolean;
    }
  | {
      edgeType: 4;
      degree: number;
      rational: boolean;
      periodic: boolean;
      knots: number[];
      controlPoints: [number, number][];
      weights: number[];
    };

export interface LibreDwgDynamicHatchPath {
  flags: number;
  closed: boolean;
  points: [number, number][];
  bulges: number[];
  edges?: LibreDwgDynamicHatchEdge[];
  /** The path does not contain a complete decoded boundary. */
  unresolved?: true;
  unsupportedEdgeType?: number;
}

export interface LibreDwgDynamicHatchEntity {
  entityType: "HATCH";
  handle: string;
  sourceObjectIndex: number;
  layerHandle: string;
  patternName: string;
  hatchStyle?: number;
  elevation: number;
  extrusion: [number, number, number];
  paths: LibreDwgDynamicHatchPath[];
}

export interface LibreDwgDynamicInsertEntity {
  entityType: "INSERT";
  handle: string;
  sourceObjectIndex: number;
  layerHandle: string;
  blockName: string;
  anchor: [number, number, number];
  scale: [number, number, number];
  rotationDegrees: number;
  rowCount: number;
  columnCount: number;
  rowSpacing: number;
  columnSpacing: number;
  extrusion: [number, number, number];
}

export type LibreDwgSurfacePreviewEntityType =
  | "ACAD_TABLE"
  | "EXTRUDEDSURFACE"
  | "LOFTEDSURFACE"
  | "NURBSURFACE"
  | "REVOLVEDSURFACE"
  | "SWEPTSURFACE";

export interface LibreDwgSurfacePreviewEntityRecord {
  entityType: LibreDwgSurfacePreviewEntityType;
  classId: number;
  handle: string;
  ownerHandle: string;
  layerHandle: string;
  sourceObjectIndex: number;
  previewPayloadAvailable: boolean;
  sourceDecodeStatus: "preview_graphic_only" | "preview_absent" | "decoder_anomaly";
  previewBytes: number;
  previewSha256: string | null;
  previewHex: string | null;
}
export type { RawLibreDwgClass, RawLibreDwgObject } from "./bridge_dwg_raw_types.js";
