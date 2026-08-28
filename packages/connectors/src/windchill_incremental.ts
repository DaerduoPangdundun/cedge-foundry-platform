import { Buffer } from "node:buffer";

const CURSOR_PREFIX = "windchill-wrs-v1:";
const INITIAL_TIMESTAMP = "0001-01-01T00:00:00.000Z";
const ODATA_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

export interface WindchillIncrementalCapability {
  supported: boolean;
  objectRef: string;
  entityType?: string;
  modifiedField: string;
  keyField?: string;
  blockers: string[];
}

export interface WindchillIncrementalCursor {
  version: 1;
  objectRef: string;
  modifiedField: string;
  keyField: string;
  modifiedAt: string;
  key: string;
}

interface MetadataProperty {
  name: string;
  type: string;
  nullable: boolean;
}

interface MetadataEntityType {
  qualifiedName: string;
  aliases: string[];
  baseType?: string;
  properties: Map<string, MetadataProperty>;
  keyFields: string[];
}

export function windchillIncrementalCapabilityFromMetadata(
  domain: string,
  entitySetName: string,
  metadata: string,
  options: { modifiedField: string; keyField?: string }
): WindchillIncrementalCapability {
  const objectRef = `entityset:${domain}/${entitySetName}`;
  const modifiedField = options.modifiedField.trim();
  const requestedKeyField = options.keyField?.trim();
  const blockers: string[] = [];
  if (!ODATA_IDENTIFIER.test(modifiedField)) {
    blockers.push(`Configured Windchill incremental modified field ${modifiedField || "<blank>"} is not a safe OData property identifier.`);
  }
  if (requestedKeyField && !ODATA_IDENTIFIER.test(requestedKeyField)) {
    blockers.push(`Configured Windchill incremental key field ${requestedKeyField} is not a safe OData property identifier.`);
  }
  const document = parseMetadataDocument(metadata);
  const entityTypeName = document.entitySets.get(entitySetName.toLowerCase());
  if (!entityTypeName) {
    blockers.push(`${objectRef} is not declared by the live WRS metadata document.`);
    return { supported: false, objectRef, modifiedField, blockers };
  }
  const entityType = document.entityTypes.get(entityTypeName.toLowerCase());
  if (!entityType) {
    blockers.push(`WRS metadata declares ${objectRef} with unresolved entity type ${entityTypeName}.`);
    return { supported: false, objectRef, entityType: entityTypeName, modifiedField, blockers };
  }
  const inherited = inheritedEntityShape(document.entityTypes, entityType);
  if (inherited.cycle) blockers.push(`WRS metadata contains an inheritance cycle for ${entityType.qualifiedName}.`);
  const modified = inherited.properties.get(modifiedField.toLowerCase());
  if (!modified) {
    blockers.push(`${objectRef} does not expose the configured ${modifiedField} cursor property in WRS metadata.`);
  } else {
    if (modified.type.toLowerCase() !== "edm.datetimeoffset") {
      blockers.push(`${objectRef}.${modified.name} must be Edm.DateTimeOffset; metadata reports ${modified.type || "an unknown type"}.`);
    }
    if (modified.nullable) blockers.push(`${objectRef}.${modified.name} is nullable, so it cannot be used as a lossless incremental watermark.`);
  }
  if (inherited.keyFields.length !== 1) {
    blockers.push(`${objectRef} must expose exactly one metadata entity key for stable incremental tie-breaking; found ${inherited.keyFields.length}.`);
  }
  const keyField = requestedKeyField || inherited.keyFields[0];
  if (requestedKeyField && inherited.keyFields.length === 1 && requestedKeyField.toLowerCase() !== inherited.keyFields[0]?.toLowerCase()) {
    blockers.push(`Configured key field ${requestedKeyField} is not the single metadata entity key ${inherited.keyFields[0]} for ${objectRef}.`);
  }
  const key = keyField ? inherited.properties.get(keyField.toLowerCase()) : undefined;
  if (keyField && !key) {
    blockers.push(`${objectRef} does not expose configured incremental key property ${keyField}.`);
  } else if (key) {
    if (key.type.toLowerCase() !== "edm.string") {
      blockers.push(`${objectRef}.${key.name} must be Edm.String for the supported stable cursor contract; metadata reports ${key.type || "an unknown type"}.`);
    }
    if (key.nullable) blockers.push(`${objectRef}.${key.name} is nullable, so it cannot be used as a stable incremental tie-breaker.`);
  }
  if (modified && key && modified.name.toLowerCase() === key.name.toLowerCase()) {
    blockers.push(`${objectRef} must use distinct modified and key fields for a stable composite cursor.`);
  }
  return {
    supported: blockers.length === 0,
    objectRef,
    entityType: entityType.qualifiedName,
    modifiedField: modified?.name ?? modifiedField,
    ...(key ? { keyField: key.name } : keyField ? { keyField } : {}),
    blockers
  };
}

export function initialWindchillIncrementalCursor(capability: WindchillIncrementalCapability): WindchillIncrementalCursor {
  return requiredCursor(capability, INITIAL_TIMESTAMP, "");
}

export function decodeWindchillIncrementalCursor(
  value: string | undefined,
  capability: WindchillIncrementalCapability
): WindchillIncrementalCursor {
  const raw = value?.trim();
  if (!raw) return initialWindchillIncrementalCursor(capability);
  if (!raw.startsWith(CURSOR_PREFIX)) {
    const parsed = Date.parse(raw);
    if (!Number.isFinite(parsed)) throw new Error("Windchill incremental checkpoint is neither a v1 composite cursor nor a valid legacy timestamp.");
    return requiredCursor(capability, new Date(parsed).toISOString(), "");
  }
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(raw.slice(CURSOR_PREFIX.length), "base64url").toString("utf8"));
  } catch {
    throw new Error("Windchill incremental checkpoint contains an invalid v1 cursor payload.");
  }
  if (!isRecord(decoded)
    || decoded.version !== 1
    || typeof decoded.objectRef !== "string"
    || typeof decoded.modifiedField !== "string"
    || typeof decoded.keyField !== "string"
    || typeof decoded.modifiedAt !== "string"
    || typeof decoded.key !== "string") {
    throw new Error("Windchill incremental checkpoint does not match the v1 composite cursor schema.");
  }
  const expected = requiredCursor(capability, decoded.modifiedAt, decoded.key);
  if (decoded.objectRef !== expected.objectRef
    || decoded.modifiedField !== expected.modifiedField
    || decoded.keyField !== expected.keyField) {
    throw new Error(`Windchill incremental checkpoint is scoped to ${decoded.objectRef}/${decoded.modifiedField}/${decoded.keyField}, not ${expected.objectRef}/${expected.modifiedField}/${expected.keyField}.`);
  }
  return expected;
}

export function encodeWindchillIncrementalCursor(cursor: WindchillIncrementalCursor): string {
  return `${CURSOR_PREFIX}${Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url")}`;
}

export function windchillIncrementalCursorForRecord(
  capability: WindchillIncrementalCapability,
  record: Record<string, unknown>
): WindchillIncrementalCursor {
  const modifiedValue = recordValue(record, capability.modifiedField);
  const keyValue = recordValue(record, requiredKeyField(capability));
  if (typeof modifiedValue !== "string" || !modifiedValue.trim() || !Number.isFinite(Date.parse(modifiedValue))) {
    throw new Error(`${capability.objectRef} returned a row without a valid ${capability.modifiedField} DateTimeOffset value.`);
  }
  if (typeof keyValue !== "string" || !keyValue) {
    throw new Error(`${capability.objectRef} returned a row without a non-empty ${requiredKeyField(capability)} string key.`);
  }
  return requiredCursor(capability, new Date(Date.parse(modifiedValue)).toISOString(), keyValue);
}

export function compareWindchillIncrementalCursors(left: WindchillIncrementalCursor, right: WindchillIncrementalCursor): number {
  const timestampOrder = left.modifiedAt.localeCompare(right.modifiedAt);
  if (timestampOrder !== 0) return timestampOrder;
  if (left.key === right.key) return 0;
  return left.key < right.key ? -1 : 1;
}

export function windchillIncrementalRecordsPath(
  domain: string,
  entitySetName: string,
  capability: WindchillIncrementalCapability,
  after: WindchillIncrementalCursor,
  limit: number
): string {
  const keyField = requiredKeyField(capability);
  const keyLiteral = `'${after.key.replaceAll("'", "''")}'`;
  const filter = `(${capability.modifiedField} gt ${after.modifiedAt}) or (${capability.modifiedField} eq ${after.modifiedAt} and ${keyField} gt ${keyLiteral})`;
  return `${domain}/${entitySetName}?$filter=${encodeURIComponent(filter)}&$orderby=${encodeURIComponent(`${capability.modifiedField} asc,${keyField} asc`)}&$top=${Math.max(1, Math.floor(limit))}`;
}

function parseMetadataDocument(metadata: string) {
  const entitySets = new Map<string, string>();
  const entityTypes = new Map<string, MetadataEntityType>();
  const schemaRegex = /<(?:[A-Za-z_][\w.-]*:)?Schema\b([^>]*)>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?Schema\s*>/gi;
  let schemaMatch: RegExpExecArray | null;
  while ((schemaMatch = schemaRegex.exec(metadata)) !== null) {
    const schemaAttributes = xmlAttributes(schemaMatch[1] ?? "");
    const namespace = schemaAttributes.get("namespace") ?? "";
    const alias = schemaAttributes.get("alias");
    const body = schemaMatch[2] ?? "";
    for (const match of body.matchAll(/<(?:[A-Za-z_][\w.-]*:)?EntitySet\b([^>]*)\/?\s*>/gi)) {
      const attributes = xmlAttributes(match[1] ?? "");
      const name = attributes.get("name");
      const entityType = attributes.get("entitytype");
      if (name && entityType) entitySets.set(name.toLowerCase(), entityType);
    }
    for (const match of body.matchAll(/<(?:[A-Za-z_][\w.-]*:)?EntityType\b([^>]*)>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?EntityType\s*>/gi)) {
      const attributes = xmlAttributes(match[1] ?? "");
      const name = attributes.get("name");
      if (!name) continue;
      const qualifiedName = namespace ? `${namespace}.${name}` : name;
      const typeBody = match[2] ?? "";
      const properties = new Map<string, MetadataProperty>();
      for (const propertyMatch of typeBody.matchAll(/<(?:[A-Za-z_][\w.-]*:)?Property\b([^>]*)\/?\s*>/gi)) {
        const propertyAttributes = xmlAttributes(propertyMatch[1] ?? "");
        const propertyName = propertyAttributes.get("name");
        if (propertyName) properties.set(propertyName.toLowerCase(), {
          name: propertyName,
          type: propertyAttributes.get("type") ?? "",
          nullable: propertyAttributes.get("nullable")?.toLowerCase() !== "false"
        });
      }
      const keyBody = /<(?:[A-Za-z_][\w.-]*:)?Key\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?Key\s*>/i.exec(typeBody)?.[1] ?? "";
      const keyFields = Array.from(keyBody.matchAll(/<(?:[A-Za-z_][\w.-]*:)?PropertyRef\b([^>]*)\/?\s*>/gi))
        .map((keyMatch) => xmlAttributes(keyMatch[1] ?? "").get("name"))
        .filter((value): value is string => Boolean(value));
      const type: MetadataEntityType = {
        qualifiedName,
        aliases: [qualifiedName, name, ...(alias ? [`${alias}.${name}`] : [])],
        ...(attributes.get("basetype") ? { baseType: attributes.get("basetype") } : {}),
        properties,
        keyFields
      };
      for (const typeAlias of type.aliases) entityTypes.set(typeAlias.toLowerCase(), type);
    }
  }
  return { entitySets, entityTypes };
}

function inheritedEntityShape(types: Map<string, MetadataEntityType>, leaf: MetadataEntityType) {
  const lineage: MetadataEntityType[] = [];
  const seen = new Set<string>();
  let current: MetadataEntityType | undefined = leaf;
  let cycle = false;
  while (current) {
    const name = current.qualifiedName.toLowerCase();
    if (seen.has(name)) { cycle = true; break; }
    seen.add(name);
    lineage.unshift(current);
    current = current.baseType ? types.get(current.baseType.toLowerCase()) : undefined;
  }
  const properties = new Map<string, MetadataProperty>();
  let keyFields: string[] = [];
  for (const type of lineage) {
    for (const [name, property] of type.properties) properties.set(name, property);
    if (type.keyFields.length) keyFields = [...type.keyFields];
  }
  return { properties, keyFields, cycle };
}

function xmlAttributes(fragment: string): Map<string, string> {
  const attributes = new Map<string, string>();
  for (const match of fragment.matchAll(/([A-Za-z_][\w:.-]*)\s*=\s*["']([^"']*)["']/g)) {
    const name = match[1]?.split(":").at(-1)?.toLowerCase();
    if (name) attributes.set(name, match[2] ?? "");
  }
  return attributes;
}

function requiredCursor(capability: WindchillIncrementalCapability, modifiedAt: string, key: string): WindchillIncrementalCursor {
  const parsed = Date.parse(modifiedAt);
  if (!Number.isFinite(parsed)) throw new Error("Windchill incremental cursor contains an invalid modified timestamp.");
  return {
    version: 1,
    objectRef: capability.objectRef,
    modifiedField: capability.modifiedField,
    keyField: requiredKeyField(capability),
    modifiedAt: new Date(parsed).toISOString(),
    key
  };
}

function requiredKeyField(capability: WindchillIncrementalCapability): string {
  if (!capability.supported || !capability.keyField) throw new Error(`Windchill incremental capability is not proven for ${capability.objectRef}.`);
  return capability.keyField;
}

function recordValue(record: Record<string, unknown>, name: string): unknown {
  if (Object.hasOwn(record, name)) return record[name];
  const matched = Object.keys(record).find((key) => key.toLowerCase() === name.toLowerCase());
  return matched ? record[matched] : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
