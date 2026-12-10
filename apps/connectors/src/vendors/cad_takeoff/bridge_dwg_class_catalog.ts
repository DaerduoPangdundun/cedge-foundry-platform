import {createSourceObjectHeaderObserver, type SourceObjectObservationPort} from "./bridge_dwg_source_object_observer.js";
import {assertCadSourceClassCounts} from "./bridge_dwg_source_class_inventory.js";
export {indexedClassCatalogAdmission} from "./bridge_dwg_source_class_inventory.js";
import { libreDwgOutputPath } from "./bridge_dwg_paths.js";
import { readCadCatalogThroughSpool, type CadCatalogParserPort, type CadCatalogSourceContext } from "./bridge_dwg_catalog_spool.js";
import { StringDecoder } from "node:string_decoder";
import {
  absoluteHandle,
  absoluteHandleFromJsonPrefix,
  absoluteHandleOrNull,
  errorMessage,
  explicitZeroTargetInsert,
  dynamicOpaqueRecord,
  integer,
  isOpaqueSourceObjectTypeName,
  isSurfacePreviewEntityType,
  parseLibreDwgSourceJson,
  opaqueSourceObjectType,
  validateClasses,
  validateModelerEntity,
  validateOpaqueSourceObject,
  validateSurfacePreviewEntity
} from "./bridge_dwg_class_catalog_validation.js";
import { dynamicBlockEntity } from "./bridge_dwg_dynamic_entities.js";
import { dynamicDimensionEntity, dynamicLeaderEntity } from "./bridge_dwg_dynamic_annotation_entities.js";
import { dynamicAngularDimensionEntity } from "./bridge_dwg_dynamic_angular_dimension.js";
import { dynamicRadialDimensionEntity } from "./bridge_dwg_dynamic_radial_dimension.js";
import { dynamicCurveEntity, isDynamicCurveSourceType } from "./bridge_dwg_dynamic_curve_entities.js";
import { dynamicPlanarEntity } from "./bridge_dwg_dynamic_planar_entities.js";
import { dynamicStandardEntity } from "./bridge_dwg_dynamic_standard_entities.js";
import {
  assembleDynamicLegacyPolylineEntity,
  isDynamicCompoundSourceType,
  isDynamicSourceBoundType,
  isDynamicLegacyPolylineParentType
} from "./bridge_dwg_dynamic_compound_entities.js";
import { isPreR13DwgVersion, LibreDwgSymbolStyleCollector } from "./bridge_dwg_symbol_styles.js";
import { LibreDwgEntityPreviewCollector } from "./bridge_dwg_entity_preview.js";
import { retainedMpolygonSource, MAX_MPOLYGON_TOTAL_RETAINED_BYTES } from "./bridge_dwg_mpolygon.js";
import type { LibreDwgMpolygonSourceRecord } from "./bridge_dwg_mpolygon.js";
export const LIBREDWG_CLASS_CATALOG_SCHEMA = "cad-libredwg-class-catalog-v26";
export const LIBREDWG_INDEXED_CLASS_CATALOG_SCHEMA = "cad-libredwg-class-catalog-v27";
export const EMPTY_DWG_SOURCE_CATALOG_SCHEMA = "cad-libredwg-class-catalog-v3";
import type { LibreDwgClassRecord, LibreDwgClassCatalog, LibreDwgModelerEntityRecord, LibreDwgCatalogRecords, LibreDwgOpaqueSourceObjectRecord, LibreDwgOpaqueSourceObjectType, LibreDwgZeroTargetInsertRecord, LibreDwgZeroTargetInsertEvidence, LibreDwgDynamicBlockDefinition, LibreDwgDynamicBlockEntity, LibreDwgDynamicOpaqueSourceObjectEntity, LibreDwgDynamicLineEntity, LibreDwgDynamicPolylineEntity, LibreDwgDynamicArcEntity, LibreDwgDynamicCircleEntity, LibreDwgDynamicPointEntity, LibreDwgDynamicSolidEntity, LibreDwgDynamicTraceEntity, LibreDwgDynamic3dFaceEntity, LibreDwgDynamicWipeoutEntity, LibreDwgDynamicMlineEntity, LibreDwgDynamicMleaderEntity, LibreDwgDynamicEllipseEntity, LibreDwgDynamicSplineEntity, LibreDwgDynamicTextEntity, LibreDwgDynamicDimensionEntity, LibreDwgDynamicRadialDimensionEntity, LibreDwgDynamicAngularDimensionEntity, LibreDwgDynamicLeaderEntity, LibreDwgDynamicHatchPath, LibreDwgDynamicHatchEntity, LibreDwgDynamicInsertEntity, LibreDwgSurfacePreviewEntityType, LibreDwgSurfacePreviewEntityRecord, RawLibreDwgClass, RawLibreDwgObject } from "./bridge_dwg_catalog_types.js";
export type { LibreDwgClassRecord, LibreDwgClassCatalog, LibreDwgModelerEntityRecord, LibreDwgCatalogRecords, LibreDwgOpaqueSourceObjectRecord, LibreDwgOpaqueSourceObjectType, LibreDwgZeroTargetInsertRecord, LibreDwgZeroTargetInsertEvidence, LibreDwgDynamicBlockDefinition, LibreDwgDynamicBlockEntity, LibreDwgDynamicLineEntity, LibreDwgDynamicPolylineEntity, LibreDwgDynamicLegacyPolylineEntity, LibreDwgDynamicLegacyPolylineVertex, LibreDwgDynamicLegacyPolylineFace, LibreDwgDynamicMeshEntity, LibreDwgDynamicWipeoutEntity, LibreDwgDynamicArcEntity, LibreDwgDynamicCircleEntity, LibreDwgDynamicPointEntity, LibreDwgDynamicSolidEntity, LibreDwgDynamicTraceEntity, LibreDwgDynamicOpaqueSourceObjectEntity, LibreDwgDynamic3dFaceEntity, LibreDwgDynamicMlineElement, LibreDwgDynamicMlineVertex, LibreDwgDynamicMlineEntity, LibreDwgDynamicMleaderLine, LibreDwgDynamicMleaderBranch, LibreDwgDynamicMleaderEntity, LibreDwgDynamicEllipseEntity, LibreDwgDynamicSplineEntity, LibreDwgDynamicTextEntity, LibreDwgDynamicDimensionEntity, LibreDwgDynamicRadialDimensionEntity, LibreDwgDynamicAngularDimensionEntity, LibreDwgDynamicLeaderEntity, LibreDwgDynamicHatchEdge, LibreDwgDynamicHatchPath, LibreDwgDynamicHatchEntity, LibreDwgDynamicInsertEntity, LibreDwgSurfacePreviewEntityType, LibreDwgSurfacePreviewEntityRecord, RawLibreDwgClass, RawLibreDwgObject } from "./bridge_dwg_catalog_types.js";
const DEFAULT_PREFIX_LIMIT = 4 * 1024 * 1024;
const DEFAULT_STREAM_LIMIT = 512 * 1024 * 1024;
const DEFAULT_OBJECT_LIMIT = 50 * 1024 * 1024;
const DEFAULT_OBJECT_IDENTITY_LIMIT = 64 * 1024;
const MAXIMUM_PLAUSIBLE_COORDINATE = 1_000_000_000_000;
// Large real DWGs can contain ordinary source entities and opaque source
// evidence for every block member before the bounded OBJECTS pass finishes.
// Keep the staging map finite, while covering the observed 276,234-record
// HVAC specification drawing without falling back to canonical-only output.
const MAXIMUM_STAGED_SOURCE_OBJECTS = 1_000_000;
const MAXIMUM_SURFACE_PREVIEW_TOTAL_BYTES = 256 * 1024 * 1024;
export function extractLibreDwgClassesFromJsonPrefix(
  prefix: string,
  allowEmptyClasses = false
): LibreDwgClassRecord[] | null {
  const key = /"CLASSES"\s*:/u.exec(prefix);
  if (!key) {
    // LibreDWG writes CLASSES only for R13 and later. An admitted pre-R13
    // stream has built-in objects and no custom-class section to read.
    const header = /"FILEHEADER"\s*:\s*(\{[^{}]*\})/u.exec(prefix);
    if (allowEmptyClasses && header && isPreR13DwgVersion(JSON.parse(header[1]).version) &&
        /"OBJECTS"\s*:\s*\[/u.test(prefix)) return [];
    return null;
  }
  const start = prefix.indexOf("[", key.index + key[0].length);
  if (start < 0) return null;
  let depth = 0;
  let quoted = false;
  let escaped = false;
  for (let index = start; index < prefix.length; index += 1) {
    const character = prefix[index];
    if (quoted) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === "\"") quoted = false;
      continue;
    }
    if (character === "\"") {
      quoted = true;
      continue;
    }
    if (character === "[") depth += 1;
    else if (character === "]") {
      depth -= 1;
      if (depth === 0) {
        const classes = validateClasses(JSON.parse(prefix.slice(start, index + 1)), allowEmptyClasses);
        const fileHeader = /"FILEHEADER"\s*:\s*(\{[^{}]*\})/u.exec(prefix.slice(0, key.index));
        const version: unknown = fileHeader ? JSON.parse(fileHeader[1]).version : undefined;
        if (version === "AC1012" || version === "AC1014" || version === "AC1015") {
          for (const record of classes) {
            if (record.instanceCount !== 0) throw new Error("Legacy DWG class count is inconsistent");
            record.instanceCountSourceVersion = version;
          }
        }
        return classes;
      }
    }
  }
  return null;
}
export async function readLibreDwgCatalogRecords(
  command: string,
  source: string,
  timeoutMs: number,
  sourceContext: CadCatalogSourceContext,
  maximumPrefixBytes = DEFAULT_PREFIX_LIMIT,
  maximumStreamBytes = DEFAULT_STREAM_LIMIT,
  maximumObjectBytes = DEFAULT_OBJECT_LIMIT,
  recoveryBlockNames?: ReadonlySet<string>,
  canonicalBlockNamesByHeaderHandle?: ReadonlyMap<string, string>,
  allowEmptyClasses = false
): Promise<LibreDwgCatalogRecords> {
  return readLibreDwgCatalogRecordsFromProcess(
    command,
    ["-v0", "-O", "minJSON", source],
    timeoutMs,
    sourceContext,
    maximumPrefixBytes,
    maximumStreamBytes,
    maximumObjectBytes,
    allowEmptyClasses,
    recoveryBlockNames,
    canonicalBlockNamesByHeaderHandle
  );
}
export async function readLibreDwgCatalogRecordsAndWriteDxf(
  command: string,
  source: string,
  dxfOutput: string,
  timeoutMs: number,
  sourceContext: CadCatalogSourceContext,
  maximumPrefixBytes = DEFAULT_PREFIX_LIMIT,
  maximumStreamBytes = DEFAULT_STREAM_LIMIT,
  maximumObjectBytes = DEFAULT_OBJECT_LIMIT,
  recoveryBlockNames?: ReadonlySet<string>,
  canonicalBlockNamesByHeaderHandle?: ReadonlyMap<string, string>
): Promise<LibreDwgCatalogRecords> {
  return readLibreDwgCatalogRecordsFromProcess(
    command,
    [source, libreDwgOutputPath(dxfOutput)],
    timeoutMs,
    sourceContext,
    maximumPrefixBytes,
    maximumStreamBytes,
    maximumObjectBytes,
    true,
    recoveryBlockNames,
    canonicalBlockNamesByHeaderHandle
  );
}

function readLibreDwgCatalogRecordsFromProcess(
  command: string,
  args: string[],
  timeoutMs: number,
  sourceContext: CadCatalogSourceContext,
  maximumPrefixBytes: number,
  maximumStreamBytes: number,
  maximumObjectBytes: number,
  allowEmptyClasses: boolean,
  recoveryBlockNames?: ReadonlySet<string>,
  canonicalBlockNamesByHeaderHandle?: ReadonlyMap<string, string>
): Promise<LibreDwgCatalogRecords> {
  return readCadCatalogThroughSpool({
    ...sourceContext, command, args, timeoutMs, maximumStreamBytes,
    createParser: (observer) => createLibreDwgCatalogParser(maximumPrefixBytes,
      maximumObjectBytes, allowEmptyClasses, recoveryBlockNames,
      canonicalBlockNamesByHeaderHandle, observer)
  });
}

/** Incremental glue around the unchanged source-object parser and validators. */
export function createLibreDwgCatalogParser(
  maximumPrefixBytes = DEFAULT_PREFIX_LIMIT,
  maximumObjectBytes = DEFAULT_OBJECT_LIMIT,
  allowEmptyClasses = false,
  recoveryBlockNames?: ReadonlySet<string>,
  canonicalBlockNamesByHeaderHandle?: ReadonlyMap<string, string>,
  sourceObjectObserver?: SourceObjectObservationPort
): CadCatalogParserPort<LibreDwgCatalogRecords> {
  let prefix = "";
  let classes: LibreDwgClassRecord[] | null = null;
  const decoder = new StringDecoder("utf8");
  const objects = new LibreDwgObjectArrayParser(maximumObjectBytes,
    recoveryBlockNames, canonicalBlockNamesByHeaderHandle, sourceObjectObserver);
  return {
    push(buffer) {
      const decoded = decoder.write(buffer);
      let objectChunk = decoded;
      if (!classes && Buffer.byteLength(prefix + decoded, "utf8") > maximumPrefixBytes) {
        throw new Error(`LibreDWG class catalog prefix exceeded ${maximumPrefixBytes} bytes.`);
      }
      try {
        if (!classes) {
          prefix += decoded;
          classes = extractLibreDwgClassesFromJsonPrefix(prefix, allowEmptyClasses);
          if (classes) {
            objects.setSourceVersion(prefix);
            objects.setClasses(classes);
            // Keep a split OBJECTS key in the accumulated class prefix.
            objectChunk = prefix;
            prefix = "";
          }
        }
        objects.push(objectChunk);
      } catch (error) {
        throw new Error(`LibreDWG source catalog is invalid: ${errorMessage(error)}`);
      }
    },
    finish() {
      let records: ReturnType<LibreDwgObjectArrayParser["finish"]>;
      try {
        const tail = decoder.end();
        if (tail) objects.push(tail);
        records = objects.finish();
      } catch (error) {
        throw new Error(`LibreDWG source catalog is invalid: ${errorMessage(error)}`);
      }
      if (!classes) throw new Error("LibreDWG source catalog extraction exited with code 0.");
      return { classes, ...records };
    }
  };
}

export function extractLibreDwgCatalogFromJsonChunks(
  chunks: Iterable<string>,
  maximumObjectBytes = DEFAULT_OBJECT_LIMIT,
  recoveryBlockNames?: ReadonlySet<string>,
  canonicalBlockNamesByHeaderHandle?: ReadonlyMap<string, string>
): LibreDwgCatalogRecords {
  let prefix = "";
  let classes: LibreDwgClassRecord[] | null = null;
  const objects = new LibreDwgObjectArrayParser(
    maximumObjectBytes, recoveryBlockNames, canonicalBlockNamesByHeaderHandle
  );
  for (const chunk of chunks) {
    if (!classes) {
      prefix += chunk;
      classes = extractLibreDwgClassesFromJsonPrefix(prefix);
      if (classes) { objects.setSourceVersion(prefix); objects.setClasses(classes); }
    }
    objects.push(chunk);
  }
  if (!classes) throw new Error("LibreDWG JSON did not contain a complete CLASSES array");
  return { classes, ...objects.finish() };
}

class LibreDwgObjectArrayParser {
  private sourceClasses: readonly LibreDwgClassRecord[] = [];
  private readonly sourceHeaderObserver?: ReturnType<typeof createSourceObjectHeaderObserver>;
  private sourceVersion: unknown;
  setSourceVersion(prefix: string): void {
    const header = /"FILEHEADER"\s*:\s*(\{[^{}]*\})/u.exec(prefix);
    if (header) this.sourceVersion = JSON.parse(header[1]).version;
  }
  private seeking = true;
  private done = false;
  private seekBuffer = "";
  private objectParts: string[] = [];
  private objectBytes = 0;
  private targetObject: boolean | "candidate" | null = null;
  private depth = 0;
  private quoted = false;
  private escaped = false;
  private readonly records: LibreDwgModelerEntityRecord[] = [];
  private readonly surfacePreviewRecords: LibreDwgSurfacePreviewEntityRecord[] = [];
  private readonly opaqueSourceRecords: LibreDwgOpaqueSourceObjectRecord[] = [];
  private readonly sourceMpolygonRecords: LibreDwgMpolygonSourceRecord[] = [];
  private readonly sourceMpolygonHandles = new Set<string>();
  private sourceMpolygonTotalBytes = 0;
  private readonly sourceEntityPreviews = new LibreDwgEntityPreviewCollector();
  private readonly zeroTargetInsertRecords: LibreDwgZeroTargetInsertRecord[] = [];
  private readonly dynamicBlockDefinitions =
    new Map<string, MutableLibreDwgDynamicBlockDefinition>();
  private readonly dynamicEntityOwners = new Map<string, string>();
  private readonly unboundDynamicSourceObjects = new Map<string, RawLibreDwgObject>();
  private readonly sourceAngularDimensionRecords: LibreDwgDynamicAngularDimensionEntity[] = [];
  private readonly sourceLinearDimensionRecords: LibreDwgDynamicDimensionEntity[] = [];
  private readonly sourceRadialDimensionRecords: LibreDwgDynamicRadialDimensionEntity[] = [];
  private readonly sourceLeaderRecords: LibreDwgDynamicLeaderEntity[] = [];
  private readonly sourcePointRecords: LibreDwgDynamicPointEntity[] = [];
  private readonly sourceMlineRecords: LibreDwgDynamicMlineEntity[] = [];
  private readonly sourceMleaderRecords: LibreDwgDynamicMleaderEntity[] = [];
  private readonly source3dFaceRecords: LibreDwgDynamic3dFaceEntity[] = [];
  private readonly sourceSolidRecords: LibreDwgDynamicSolidEntity[] = [];
  private readonly sourceTraceRecords: LibreDwgDynamicTraceEntity[] = [];
  private readonly sourceWipeoutRecords: LibreDwgDynamicWipeoutEntity[] = [];
  private readonly sourceEllipseRecords: LibreDwgDynamicEllipseEntity[] = [];
  private readonly sourceSplineRecords: LibreDwgDynamicSplineEntity[] = [];
  private readonly sourceHatchRecords: LibreDwgDynamicHatchEntity[] = [];
  private readonly symbolStyles = new LibreDwgSymbolStyleCollector();
  private readonly pendingDynamicInserts: Array<{
    owner: string;
    handle: string;
    raw: RawLibreDwgObject;
  }> = [];
  private readonly blockHeaderNames = new Map<string, string>();
  private readonly keys = new Set<string>();
  private readonly surfaceKeys = new Set<string>();
  private readonly opaqueKeys = new Set<string>();
  private readonly classNames = new Map<number, string>();
  private hasUnnamedClass = false;

  constructor(
    private readonly maximumObjectBytes: number,
    private readonly recoveryBlockNames?: ReadonlySet<string>,
    private readonly canonicalBlockNamesByHeaderHandle?: ReadonlyMap<string, string>,
    sourceObjectObserver?: SourceObjectObservationPort
  ) { this.sourceHeaderObserver = sourceObjectObserver ? createSourceObjectHeaderObserver(sourceObjectObserver) : undefined; }

  setClasses(classes: LibreDwgClassRecord[]): void {
    this.sourceClasses = classes;
    this.sourceEntityPreviews.setClasses(classes);
    this.classNames.clear();
    this.hasUnnamedClass = classes.some(item => item.name === "");
    for (const item of classes) {
      this.classNames.set(item.classId, item.name.toUpperCase());
    }
  }

  push(chunk: string): void {
    if (this.done || chunk.length === 0) return;
    if (this.seeking) {
      this.seekBuffer += chunk;
      this.setSourceVersion(this.seekBuffer);
      const key = /"OBJECTS"\s*:/u.exec(this.seekBuffer);
      if (!key) {
        const header = /"FILEHEADER"\s*:\s*\{/u.exec(this.seekBuffer);
        if (header && !this.seekBuffer.includes("}", header.index)) {
          this.seekBuffer = this.seekBuffer.slice(header.index);
          if (Buffer.byteLength(this.seekBuffer) > this.maximumObjectBytes) {
            throw new Error("LibreDWG FILEHEADER exceeded source object byte limit");
          }
        } else if (this.seekBuffer.length > 128) this.seekBuffer = this.seekBuffer.slice(-128);
        return;
      }
      const start = this.seekBuffer.indexOf("[", key.index + key[0].length);
      if (start < 0) {
        this.seekBuffer = this.seekBuffer.slice(key.index);
        return;
      }
      const remainder = this.seekBuffer.slice(start + 1);
      this.seekBuffer = "";
      this.seeking = false;
      this.scan(remainder);
      return;
    }
    this.scan(chunk);
  }

  finish(): Pick<LibreDwgCatalogRecords, "sourceClassInventory" | "modelerEntities" | "surfacePreviewEntities" | "opaqueSourceObjects" | "sourceMpolygons" | "sourceEntityPreviewGraphics" | "zeroTargetInsertEvidence" | "dynamicBlockDefinitions" | "sourceAngularDimensions" | "sourceLinearDimensions" | "sourceRadialDimensions" | "sourceLeaders" | "sourcePoints" | "sourceMlines" | "sourceMleaders" | "source3dFaces" | "sourceSolids" | "sourceTraces" | "sourceWipeouts" | "sourceEllipses" | "sourceSplines" | "sourceHatches" | "sourceSymbolStyles"> {
    if (this.seeking || !this.done || this.depth !== 0) {
      throw new Error(
        `LibreDWG JSON did not contain a complete OBJECTS array (seeking=${this.seeking}, done=${this.done}, depth=${this.depth})`
      );
    }
    const completedSourceIndex = this.sourceHeaderObserver?.finish();
    const observedByClass = new Map<number, number>();
    for (const record of this.sourceMpolygonRecords) {
      observedByClass.set(record.sourceClassId, (observedByClass.get(record.sourceClassId) ?? 0) + 1);
    }
    let totalPreviewBytes = this.sourceEntityPreviews.totalBytes;
    for (const record of this.surfacePreviewRecords) {
      observedByClass.set(record.classId, (observedByClass.get(record.classId) ?? 0) + 1);
      totalPreviewBytes += record.previewBytes;
      if (totalPreviewBytes > MAXIMUM_SURFACE_PREVIEW_TOTAL_BYTES) {
        throw new Error("LibreDWG surface preview payload budget exceeds 256 MiB");
      }
    }
    const sourceClassInventory = assertCadSourceClassCounts(this.sourceClasses, observedByClass, completedSourceIndex);
    for (const pending of this.pendingDynamicInserts) {
      const definition = this.dynamicBlockDefinitions.get(pending.owner);
      if (!definition) {
        throw new Error(`LibreDWG dynamic block owner is unavailable ${pending.owner}`);
      }
      const entity = dynamicBlockEntity(pending.raw, this.blockHeaderNames);
      if (!entity) {
        throw new Error(
          `LibreDWG dynamic block ${pending.owner} contains unsupported source entity ${pending.handle}`
        );
      }
      if (definition.entities.has(pending.handle)) {
        throw new Error(`duplicate LibreDWG dynamic block source entity ${pending.handle}`);
      }
      definition.entities.set(pending.handle, entity);
    }
    const dynamicBlockDefinitions = [...this.dynamicBlockDefinitions.values()]
      .map((definition) => {
        const consumedLegacyHandles = new Set<string>();
        for (const [handle, raw] of definition.legacyObjects) {
          const entityType = rawEntityType(raw);
          // Legacy POLYLINE children are source evidence, not standalone
          // dynamic entities. They are consumed by their parent assembly
          // below; the final inventory check still rejects an unreferenced
          // child instead of silently dropping it.
          if (isDynamicCompoundSourceType(entityType) &&
              !isDynamicLegacyPolylineParentType(entityType)) continue;
          const entity = isDynamicLegacyPolylineParentType(entityType)
            ? assembleDynamicLegacyPolylineEntity(raw, definition.legacyObjects)
            : (isDynamicSourceBoundType(entityType) || isOpaqueSourceObjectTypeName(entityType))
              ? dynamicBlockEntity(raw, this.blockHeaderNames)
              : null;
          if (!isDynamicSourceBoundType(entityType) &&
              !isOpaqueSourceObjectTypeName(entityType)) continue;
          if (!entity) {
            throw new Error(
              `LibreDWG dynamic block ${definition.effectiveName} contains unsupported source entity ${handle}`
            );
          }
          if (definition.entities.has(handle)) {
            throw new Error(`duplicate LibreDWG dynamic block source entity ${handle}`);
          }
          definition.entities.set(handle, entity);
          if (isOpaqueSourceObjectTypeName(entity.entityType)) {
            this.appendOpaqueSourceObject(dynamicOpaqueRecord(
              entity as LibreDwgDynamicOpaqueSourceObjectEntity
            ));
          }
          consumedLegacyHandles.add(handle);
          if ("vertexHandles" in entity) {
            for (const childHandle of entity.vertexHandles) {
              consumedLegacyHandles.add(childHandle);
            }
            consumedLegacyHandles.add(entity.seqendHandle);
          }
        }
        const missing = [...definition.entityRefs].filter(
          (handle) => !definition.entities.has(handle) && !consumedLegacyHandles.has(handle)
        );
        if (missing.length > 0) {
          throw new Error(
            `LibreDWG dynamic block source entity inventory mismatch for ${definition.effectiveName}: missing ${missing.join(",")}`
          );
        }
        return {
          sourceBlockName: definition.sourceBlockName,
          effectiveName: definition.effectiveName,
          sourceBlockHeaderHandle: definition.sourceBlockHeaderHandle,
          sourceObjectIndex: definition.sourceObjectIndex,
          entities: [...definition.entities.values()].sort(
            (left, right) => left.sourceObjectIndex - right.sourceObjectIndex
          )
        };
      })
      .sort((left, right) => left.sourceObjectIndex - right.sourceObjectIndex);
    const sourceDimensionHandles = new Set<string>();
    const appendSourceDimension = (
      entity: LibreDwgDynamicDimensionEntity |
        LibreDwgDynamicRadialDimensionEntity |
        LibreDwgDynamicAngularDimensionEntity
    ) => {
      if (!sourceDimensionHandles.add(entity.handle)) {
        throw new Error(`duplicate LibreDWG source dimension ${entity.handle}`);
      }
      if (entity.entityType === "DIMENSION_ANG2LN") {
        this.sourceAngularDimensionRecords.push(entity);
      } else if (entity.entityType === "DIMENSION_RADIUS") {
        this.sourceRadialDimensionRecords.push(entity);
      } else {
        this.sourceLinearDimensionRecords.push(entity);
      }
    };
    for (const raw of this.unboundDynamicSourceObjects.values()) {
      const entityType = rawEntityType(raw);
      if (entityType === "DIMENSION_ANG2LN") {
        appendSourceDimension(dynamicAngularDimensionEntity(raw));
        continue;
      }
      if (entityType === "DIMENSION_RADIUS") {
        appendSourceDimension(dynamicRadialDimensionEntity(raw));
        continue;
      }
      if (entityType === "DIMENSION_LINEAR" || entityType === "DIMENSION_ALIGNED") {
        appendSourceDimension(dynamicDimensionEntity(raw, entityType));
        continue;
      }
      if (entityType === "LEADER") {
        this.sourceLeaderRecords.push(dynamicLeaderEntity(raw));
        continue;
      }
      if (entityType === "POINT") {
        const entity = dynamicPlanarEntity(raw, entityType);
        if (!entity || entity.entityType !== "POINT") {
          throw new Error(`LibreDWG ordinary source POINT ${raw.handle ?? ""} is invalid`);
        }
        this.sourcePointRecords.push(entity);
        continue;
      }
      if (entityType === "MLINE" || entityType === "MULTILEADER") {
        const entity = dynamicStandardEntity(raw, entityType);
        if (!entity || entity.entityType !== entityType) {
          throw new Error(`LibreDWG ordinary source ${entityType} ${raw.handle ?? ""} is invalid`);
        }
        if (entity.entityType === "MLINE") this.sourceMlineRecords.push(entity);
        else this.sourceMleaderRecords.push(entity);
        continue;
      }
      if (entityType === "3DFACE") {
        const entity = dynamicStandardEntity(raw, entityType);
        if (!entity || entity.entityType !== "3DFACE") {
          throw new Error(`LibreDWG ordinary source 3DFACE ${raw.handle ?? ""} is invalid`);
        }
        this.source3dFaceRecords.push(entity);
        continue;
      }
      if (entityType === "SOLID" || entityType === "TRACE") {
        const entity = dynamicPlanarEntity(raw, entityType);
        if (!entity || entity.entityType !== entityType) {
          throw new Error(`LibreDWG ordinary source ${entityType} ${raw.handle ?? ""} is invalid`);
        }
        if (entity.entityType === "SOLID") this.sourceSolidRecords.push(entity);
        else this.sourceTraceRecords.push(entity);
        continue;
      }
      if (entityType === "WIPEOUT") {
        const entity = dynamicBlockEntity(raw, this.blockHeaderNames);
        if (!entity || entity.entityType !== "WIPEOUT") {
          throw new Error(`LibreDWG ordinary source WIPEOUT ${raw.handle ?? ""} is invalid`);
        }
        this.sourceWipeoutRecords.push(entity);
        continue;
      }
      if (isDynamicCurveSourceType(entityType)) {
        const entity = dynamicCurveEntity(raw, entityType);
        if (!entity || entity.entityType !== entityType) {
          throw new Error(`LibreDWG ordinary source ${entityType} ${raw.handle ?? ""} is invalid`);
        }
        if (entity.entityType === "ELLIPSE") this.sourceEllipseRecords.push(entity);
        else this.sourceSplineRecords.push(entity);
        continue;
      }
      if (entityType === "HATCH") {
        const entity = dynamicBlockEntity(raw, this.blockHeaderNames);
        if (!entity || entity.entityType !== "HATCH") {
          throw new Error(`LibreDWG ordinary source HATCH ${raw.handle ?? ""} is invalid`);
        }
        this.sourceHatchRecords.push(entity);
        continue;
      }
      const objectType = opaqueSourceObjectType(raw);
      if (objectType) this.appendOpaqueSourceObject(
        validateOpaqueSourceObject(raw, objectType)
      );
    }
    return {
      modelerEntities: this.records,
      ...(sourceClassInventory ? {sourceClassInventory} : {}),
      surfacePreviewEntities: this.surfacePreviewRecords,
      opaqueSourceObjects: this.opaqueSourceRecords,
      ...(this.sourceMpolygonRecords.length > 0 ? {
        sourceMpolygons: this.sourceMpolygonRecords.sort((left, right) => left.sourceObjectIndex - right.sourceObjectIndex)
      } : {}),
      ...this.sourceEntityPreviews.snapshot(),
      ...(this.zeroTargetInsertRecords.length > 0 ? {
        zeroTargetInsertEvidence: {
          version: 1,
          readError: 0,
          records: this.zeroTargetInsertRecords
        }
      } : {}),
      ...(dynamicBlockDefinitions.length > 0 ? { dynamicBlockDefinitions } : {}),
      sourceAngularDimensions: this.sourceAngularDimensionRecords.sort(
        (left, right) => left.sourceObjectIndex - right.sourceObjectIndex
      ),
      sourceLinearDimensions: this.sourceLinearDimensionRecords.sort(
        (left, right) => left.sourceObjectIndex - right.sourceObjectIndex
      ),
      sourceRadialDimensions: this.sourceRadialDimensionRecords.sort(
        (left, right) => left.sourceObjectIndex - right.sourceObjectIndex
      ),
      sourceLeaders: this.sourceLeaderRecords.sort(
        (left, right) => left.sourceObjectIndex - right.sourceObjectIndex
      ),
      sourcePoints: this.sourcePointRecords.sort(
        (left, right) => left.sourceObjectIndex - right.sourceObjectIndex
      ),
      sourceMlines: this.sourceMlineRecords.sort(
        (left, right) => left.sourceObjectIndex - right.sourceObjectIndex
      ),
      sourceMleaders: this.sourceMleaderRecords.sort(
        (left, right) => left.sourceObjectIndex - right.sourceObjectIndex
      ),
      source3dFaces: this.source3dFaceRecords.sort(
        (left, right) => left.sourceObjectIndex - right.sourceObjectIndex
      ),
      sourceSolids: this.sourceSolidRecords.sort(
        (left, right) => left.sourceObjectIndex - right.sourceObjectIndex
      ),
      sourceTraces: this.sourceTraceRecords.sort(
        (left, right) => left.sourceObjectIndex - right.sourceObjectIndex
      ),
      sourceWipeouts: this.sourceWipeoutRecords.sort(
        (left, right) => left.sourceObjectIndex - right.sourceObjectIndex
      ),
      sourceEllipses: this.sourceEllipseRecords.sort(
        (left, right) => left.sourceObjectIndex - right.sourceObjectIndex
      ),
      sourceSplines: this.sourceSplineRecords.sort(
        (left, right) => left.sourceObjectIndex - right.sourceObjectIndex
      ),
      sourceSymbolStyles: this.symbolStyles.finish(),
      sourceHatches: this.sourceHatchRecords.sort(
        (left, right) => left.sourceObjectIndex - right.sourceObjectIndex
      )
    };
  }

  private scan(chunk: string): void {
    let objectStart = this.depth > 0 ? 0 : -1;
    for (let index = 0; index < chunk.length; index += 1) {
      const character = chunk[index];
      if (this.depth === 0) {
        if (character === "]") {
          this.done = true;
          return;
        }
        if (character === "{" && objectStart < 0) {
          objectStart = index;
          this.depth = 1;
        } else if (!/[\s,]/u.test(character)) {
          throw new Error(`unexpected token ${JSON.stringify(character)} in OBJECTS array`);
        }
        continue;
      }
      if (this.quoted) {
        if (this.escaped) this.escaped = false;
        else if (character === "\\") this.escaped = true;
        else if (character === "\"") this.quoted = false;
      } else if (character === "\"") {
        this.quoted = true;
      } else if (character === "{") {
        this.depth += 1;
      } else if (character === "}") {
        this.depth -= 1;
        if (this.depth === 0) {
          this.appendObjectPart(chunk.slice(objectStart, index + 1));
          if (this.targetObject === true) this.acceptObject(this.objectParts.join(""));
          this.objectParts = [];
          this.objectBytes = 0;
          this.targetObject = null;
          objectStart = -1;
        }
      }
    }
    if (this.depth > 0 && objectStart >= 0) {
      this.appendObjectPart(chunk.slice(objectStart));
    }
  }

  private appendObjectPart(part: string): void {
    this.sourceHeaderObserver?.append(part, this.depth === 0);
    const proofRetention = this.sourceHeaderObserver?.retentionDecision();
    if (proofRetention === true) this.targetObject = true;
    if (this.targetObject === false && proofRetention !== "pending") return;
    this.objectBytes += Buffer.byteLength(part, "utf8");
    if (this.targetObject === true && this.objectBytes > this.maximumObjectBytes) {
      throw new Error(`LibreDWG OBJECTS item exceeded ${this.maximumObjectBytes} bytes`);
    }
    this.objectParts.push(part);
    // A private proof request waits only for the observer's existing bounded
    // metadata prefix. It cannot bypass the normal per-object size limit.
    if (proofRetention === "pending") return;
    // An unnamed class is allowed only with a complete, bounded OBJECTS scan.
    // Retain every object here so unsupported discriminators cannot evade the
    // numeric class-reference check in acceptObject.
    if (this.hasUnnamedClass) {
      if (this.objectBytes > this.maximumObjectBytes) {
        throw new Error(`LibreDWG OBJECTS item exceeded ${this.maximumObjectBytes} bytes`);
      }
      this.targetObject = true;
      return;
    }
    if (this.targetObject === "candidate") {
      const handle = absoluteHandleFromJsonPrefix(this.objectParts.join(""));
      if (handle) {
        if (this.dynamicEntityOwners.has(handle)) this.targetObject = true;
        else {
          this.targetObject = false;
          this.objectParts = [];
          this.objectBytes = 0;
          return;
        }
      }
    }
    if (this.targetObject !== null) return;
    const prefix = this.objectParts.join("");
    // PROXY_OBJECT carries the useful retained type in `dxfname` after its
    // generic `object` discriminator. Prefer entity/dxfname so the generic
    // discriminator cannot discard a valid ACAD_PROXY_OBJECT record before
    // the full bounded object is available.
    const typedIdentity = /"(?:dxfname|entity)"\s*:\s*"([^"]+)"/iu.exec(prefix);
    const genericIdentity = /"object"\s*:\s*"([^"]+)"/iu.exec(prefix);
    const identity = typedIdentity ?? genericIdentity;
    if (identity) {
      // LibreDWG emits PROXY_OBJECT as a generic discriminator and places the
      // retained ACAD_PROXY_OBJECT type in dxfname later in the same object.
      // If a stream chunk ends between those fields, do not classify the
      // generic wrapper as an unsupported candidate and discard it when its
      // handle arrives; wait for the typed identity (or the complete object).
      if (!typedIdentity && identity[1].toUpperCase() === "PROXY_OBJECT") {
        if (this.objectBytes > DEFAULT_OBJECT_IDENTITY_LIMIT) {
          throw new Error(
            `LibreDWG OBJECTS item identity exceeded ${DEFAULT_OBJECT_IDENTITY_LIMIT} bytes`
          );
        }
        return;
      }
      if (/^(?:STYLE|DIMSTYLE|BLOCK_HEADER|LINE|LWPOLYLINE|ARC|CIRCLE|POINT|SOLID|TRACE|ELLIPSE|SPLINE|HATCH|INSERT|TEXT|MTEXT|ATTRIB|ATTDEF|DIMENSION_LINEAR|DIMENSION_ALIGNED|DIMENSION_RADIUS|DIMENSION_ANG2LN|LEADER|3DFACE|MLINE|MULTILEADER|MESH|WIPEOUT|POLYLINE_2D|POLYLINE_3D|POLYLINE_MESH|POLYLINE_PFACE|VERTEX_2D|VERTEX_3D|VERTEX_MESH|VERTEX_PFACE|VERTEX_PFACE_FACE|SEQEND|3DSOLID|BODY|REGION|UNKNOWN_ENT|UNKNOWN_OBJ|ACAD_PROXY_OBJECT|ACAD_TABLE|EXTRUDEDSURFACE|LOFTEDSURFACE|NURBSURFACE|REVOLVEDSURFACE|SWEPTSURFACE)$/iu.test(identity[1])) {
        // UNKNOWN_ENT is LibreDWG's wrapper for source classes that it can
        // inventory but cannot safely materialize. Keep the bounded object
        // until acceptObject can bind its numeric type to the class catalog.
        this.targetObject = true;
      } else {
        // Retain only enough of an otherwise unsupported object to discover
        // whether its handle belongs to a dynamic block source definition.
        this.targetObject = "candidate";
        const handle = absoluteHandleFromJsonPrefix(prefix);
        if (handle) {
          if (this.dynamicEntityOwners.has(handle)) {
            // The identity and handle can arrive in the same chunk. Promote
            // immediately; waiting for another chunk would silently drop a
            // valid source-bound curve from a one-chunk minJSON object.
            this.targetObject = true;
          } else {
            this.targetObject = false;
            this.objectParts = [];
            this.objectBytes = 0;
          }
        }
      }
      return;
    }
    // A numeric type can itself cross a chunk boundary. Wait for its JSON
    // delimiter, and let later entity/object fields classify other types.
    const type = /"type"\s*:\s*(\d+)(?=\s*[,}])/u.exec(prefix);
    if (type) {
      const className = this.classNames.get(Number(type[1])) ?? "";
      if (isSurfacePreviewEntityType(className) || className === "MPOLYGON") {
        this.targetObject = true;
        return;
      }
    }
    if (this.objectBytes > DEFAULT_OBJECT_IDENTITY_LIMIT) {
      throw new Error(
        `LibreDWG OBJECTS item identity exceeded ${DEFAULT_OBJECT_IDENTITY_LIMIT} bytes`
      );
    }
  }

  private acceptObject(encoded: string): void {
    const typeMatch = /"(?:dxfname|entity)"\s*:\s*"(3DSOLID|BODY|REGION)"/iu.exec(encoded);
    const raw = parseLibreDwgSourceJson(encoded) as RawLibreDwgObject;
    this.sourceHeaderObserver?.confirmRetained(raw);
    if (isPreR13DwgVersion(this.sourceVersion) && typeof raw.type === "number" && raw.type >= 500) {
      throw new Error("LibreDWG pre-R13 object cannot reference a custom class");
    }
    if (typeof raw.type === "number" && this.classNames.get(raw.type) === "") {
      throw new Error(`LibreDWG unnamed class ${raw.type} has a source object`);
    }
    if (this.symbolStyles.accept(raw, this.sourceVersion)) return;
    // COMMON_ENTITY_DIMENSION stores actual measurement only since R2000.
    // Preserve the existing unevaluated sentinel instead of inventing a value.
    // Explicit null/non-finite values and missing modern fields remain errors.
    if ((this.sourceVersion === "AC1012" || this.sourceVersion === "AC1014") &&
        raw.act_measurement === undefined && typeof raw.entity === "string" &&
        ["DIMENSION_LINEAR", "DIMENSION_ALIGNED", "DIMENSION_RADIUS", "DIMENSION_ANG2LN"].includes(raw.entity.toUpperCase())) {
      raw.act_measurement = -1;
    }
    const sourceObjectType = opaqueSourceObjectType(raw);
    const mpolygon = retainedMpolygonSource(raw, this.sourceVersion, this.classNames);
    if (mpolygon) {
      if (this.sourceMpolygonHandles.has(mpolygon.handle)) throw new Error(`duplicate LibreDWG MPOLYGON source ${mpolygon.handle}`);
      this.sourceMpolygonTotalBytes += Math.ceil(mpolygon.retainedBitCount / 8);
      if (this.sourceMpolygonTotalBytes > MAX_MPOLYGON_TOTAL_RETAINED_BYTES || this.sourceMpolygonRecords.length >= 100_000) {
        throw new Error("LibreDWG MPOLYGON retained payload budget exceeds its limit");
      }
      this.sourceMpolygonHandles.add(mpolygon.handle);
      this.sourceMpolygonRecords.push(mpolygon);
    }
    this.sourceEntityPreviews.accept(raw);
    if (raw.object === "BLOCK_HEADER") {
      const sourceName = sourceBlockEffectiveName(
        raw, this.canonicalBlockNamesByHeaderHandle
      );
      if (sourceName) {
        this.blockHeaderNames.set(
          absoluteHandle(raw.handle, "block header handle"), sourceName
        );
      }
      const definition = dynamicBlockDefinition(
        raw, this.recoveryBlockNames, this.canonicalBlockNamesByHeaderHandle
      );
      if (!definition) return;
      if (this.dynamicBlockDefinitions.has(definition.effectiveName)) {
        throw new Error(`duplicate LibreDWG dynamic block definition ${definition.effectiveName}`);
      }
      this.dynamicBlockDefinitions.set(definition.effectiveName, {
        ...definition,
        entityRefs: new Set(definition.entityRefs),
        entities: new Map(),
        legacyObjects: new Map()
      });
      for (const handle of definition.entityRefs) {
        if (this.dynamicEntityOwners.has(handle)) {
          throw new Error(`duplicate LibreDWG dynamic block entity reference ${handle}`);
        }
        this.dynamicEntityOwners.set(handle, definition.effectiveName);
        const unbound = this.unboundDynamicSourceObjects.get(handle);
        if (unbound) {
          const storedDefinition = this.dynamicBlockDefinitions.get(definition.effectiveName);
          if (!storedDefinition) {
            throw new Error(`LibreDWG dynamic block owner is unavailable ${definition.effectiveName}`);
          }
          storedDefinition.legacyObjects.set(handle, unbound);
          this.unboundDynamicSourceObjects.delete(handle);
        }
      }
      return;
    }
    const rawHandle = absoluteHandleOrNull(raw.handle);
    const dynamicOwner = rawHandle ? this.dynamicEntityOwners.get(rawHandle) : undefined;
    if (dynamicOwner && rawHandle) {
      const definition = this.dynamicBlockDefinitions.get(dynamicOwner);
      if (!definition) throw new Error(`LibreDWG dynamic block owner is unavailable ${dynamicOwner}`);
      const entity = dynamicBlockEntity(raw, this.blockHeaderNames);
      if (!entity) {
        const entityType = rawEntityType(raw);
        if (isDynamicCompoundSourceType(entityType)) {
          if (definition.legacyObjects.has(rawHandle)) {
            throw new Error(`duplicate LibreDWG dynamic block source entity ${rawHandle}`);
          }
          definition.legacyObjects.set(rawHandle, raw);
          return;
        }
        if (entityType === "INSERT") {
          this.pendingDynamicInserts.push({
            owner: dynamicOwner,
            handle: rawHandle,
            raw
          });
          return;
        }
        throw new Error(
          `LibreDWG dynamic block ${dynamicOwner} contains unsupported source entity ${rawHandle}`
        );
      }
      if (definition.entities.has(rawHandle)) {
        throw new Error(`duplicate LibreDWG dynamic block source entity ${rawHandle}`);
      }
      definition.entities.set(rawHandle, entity);
      if (isOpaqueSourceObjectTypeName(entity.entityType)) {
        this.appendOpaqueSourceObject(dynamicOpaqueRecord(
          entity as LibreDwgDynamicOpaqueSourceObjectEntity
        ));
      }
      return;
    }
    const ordinaryType = rawEntityType(raw);
    const classId = typeof raw.type === "number" ? integer(raw.type, "type") : null;
    const className = classId === null ? "" : this.classNames.get(classId) ?? "";
    if ((isDynamicSourceBoundType(ordinaryType) ||
         (sourceObjectType !== null && !isSurfacePreviewEntityType(className))) && rawHandle) {
      if (this.unboundDynamicSourceObjects.has(rawHandle)) {
        throw new Error(`duplicate LibreDWG source-bound object ${rawHandle}`);
      }
      if (this.unboundDynamicSourceObjects.size >= MAXIMUM_STAGED_SOURCE_OBJECTS) {
        throw new Error(
          `LibreDWG source-bound object staging budget exceeded ${MAXIMUM_STAGED_SOURCE_OBJECTS}`
        );
      }
      this.unboundDynamicSourceObjects.set(rawHandle, raw);
      return;
    }
    if (typeMatch) {
      const entityType = typeMatch[1].toUpperCase();
      const record = validateModelerEntity(
        raw, entityType as LibreDwgModelerEntityRecord["entityType"]
      );
      const key = `${record.entityType}:${record.handle}`;
      if (this.keys.has(key)) throw new Error(`duplicate modeler entity ${key}`);
      this.keys.add(key);
      this.records.push(record);
      return;
    }
    const insertMatch = /"(?:dxfname|entity|object)"\s*:\s*"INSERT"/iu.exec(encoded);
    if (insertMatch) {
      const evidence = explicitZeroTargetInsert(raw);
      if (evidence) {
        if (this.zeroTargetInsertRecords.some((item) => item.handle === evidence.handle)) {
          throw new Error(`duplicate zero-target INSERT evidence ${evidence.handle}`);
        }
        this.zeroTargetInsertRecords.push(evidence);
      }
      return;
    }
    const ordinaryEntity = typeof raw.entity === "string"
      ? raw.entity.toUpperCase()
      : typeof raw.dxfname === "string" ? raw.dxfname.toUpperCase() : "";
    if (ordinaryEntity === "LINE") return;
    if (sourceObjectType !== null && !isSurfacePreviewEntityType(className)) {
      this.appendOpaqueSourceObject(validateOpaqueSourceObject(raw, sourceObjectType));
      return;
    }
    if (classId === null) return;
    if (!isSurfacePreviewEntityType(className)) return;
    const record = validateSurfacePreviewEntity(raw, classId, className);
    const key = `${record.entityType}:${record.handle}`;
    if (this.surfaceKeys.has(key)) throw new Error(`duplicate surface preview entity ${key}`);
    this.surfaceKeys.add(key);
    this.surfacePreviewRecords.push(record);
    return;
  }

  private appendOpaqueSourceObject(record: LibreDwgOpaqueSourceObjectRecord): void {
    const key = `${record.objectType}:${record.handle}`;
    if (this.opaqueKeys.has(key)) {
      throw new Error(`duplicate opaque source object ${key}`);
    }
    if (this.opaqueSourceRecords.length >= 1_000_000) {
      throw new Error("LibreDWG opaque source object inventory budget exceeded");
    }
    this.opaqueKeys.add(key);
    this.opaqueSourceRecords.push(record);
  }
}

interface MutableLibreDwgDynamicBlockDefinition {
  sourceBlockName: string;
  effectiveName: string;
  sourceBlockHeaderHandle: string;
  sourceObjectIndex: number;
  entityRefs: Set<string>;
  entities: Map<string, LibreDwgDynamicBlockEntity>;
  legacyObjects: Map<string, RawLibreDwgObject>;
}

function dynamicBlockDefinition(
  raw: RawLibreDwgObject,
  recoveryBlockNames?: ReadonlySet<string>,
  canonicalBlockNamesByHeaderHandle?: ReadonlyMap<string, string>
): Omit<MutableLibreDwgDynamicBlockDefinition, "entities" | "legacyObjects"> | null {
  const sourceBlockName = typeof raw.name === "string" ? raw.name : "";
  if (sourceBlockName.length === 0) return null;
  const effectiveName = sourceBlockEffectiveName(raw, canonicalBlockNamesByHeaderHandle);
  if (!effectiveName) return null;
  const selected = recoveryBlockNames
    ? recoveryBlockNames.has(effectiveName)
    : sourceBlockName === "*U" && /^A\$[0-9A-F]+$/u.test(effectiveName);
  if (!selected) return null;
  if (!Array.isArray(raw.entities)) {
    throw new Error(`LibreDWG source block ${effectiveName} has no source entity inventory`);
  }
  if (sourceBlockName === "*U" && raw.entities.length === 0) {
    throw new Error(`LibreDWG dynamic block ${effectiveName} has no source entity inventory`);
  }
  const entityRefs = new Set(raw.entities.map((value, index) =>
    absoluteHandle(value, `source block ${effectiveName} entity reference ${index}`)));
  if (entityRefs.size !== raw.entities.length) {
    throw new Error(`LibreDWG source block ${effectiveName} has duplicate source entity references`);
  }
  return {
    sourceBlockName,
    effectiveName,
    sourceBlockHeaderHandle: absoluteHandle(raw.handle, "source block header handle"),
    sourceObjectIndex: integer(raw.index, "source block header index"),
    entityRefs
  };
}

function sourceBlockEffectiveName(
  raw: RawLibreDwgObject,
  canonicalBlockNamesByHeaderHandle?: ReadonlyMap<string, string>
): string | null {
  if (typeof raw.name !== "string" || raw.name.length === 0) return null;
  if (raw.name !== "*U") return validBlockName(raw.name) ? raw.name : null;
  const trueNames = Array.isArray(raw.eed)
    ? raw.eed
      .filter((item): item is { code?: unknown; value?: unknown } =>
        typeof item === "object" && item !== null)
      .filter((item) => item.code === 0 && typeof item.value === "string" && /^A\$[0-9A-F]+$/u.test(item.value))
      .map((item) => item.value as string)
    : [];
  if (trueNames.length > 1) {
    throw new Error(`LibreDWG dynamic block has ambiguous true names at ${absoluteHandle(raw.handle, "handle")}`);
  }
  if (trueNames[0]) return trueNames[0];
  const sourceHandle = absoluteHandleOrNull(raw.handle);
  return sourceHandle ? canonicalBlockNamesByHeaderHandle?.get(sourceHandle) ?? null : null;
}

function validBlockName(value: string): boolean {
  return value.length > 0 && value.length <= 255 &&
    ![...value].some((character) => character < " " || character === "\u007f");
}

function rawEntityType(raw: RawLibreDwgObject): string {
  const value = typeof raw.entity === "string" ? raw.entity
    : typeof raw.dxfname === "string" ? raw.dxfname : raw.object;
  return typeof value === "string" ? value.toUpperCase() : "";
}
