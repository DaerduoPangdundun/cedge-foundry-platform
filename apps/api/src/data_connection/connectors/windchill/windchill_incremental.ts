import { Buffer } from "node:buffer";

const WINDCHILL_INCREMENTAL_CURSOR_PREFIX = "windchill-wrs-v1:";
const WINDCHILL_INCREMENTAL_INITIAL_TIMESTAMP = "0001-01-01T00:00:00.000Z";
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
  const entityType = resolveEntityType(document.entityTypes, entityTypeName);
  if (!entityType) {
    blockers.push(`WRS metadata declares ${objectRef} with unresolved entity type ${entityTypeName}.`);
    return { supported: false, objectRef, entityType: entityTypeName, modifiedField, blockers };
  }
  const inherited = inheritedEntityShape(document.entityTypes, entityType);
  if (inherited.cycle) blockers.push(`WRS metadata contains an inheritance cycle for ${entityType.qualifiedName}.`);

  const modified = propertyByName(inherited.properties, modifiedField);
  if (!modified) {
    blockers.push(`${objectRef} does not expose the configured ${modifiedField} cursor property in WRS metadata.`);
  } else {
    if (modified.type.toLowerCase() !== "edm.datetimeoffset") {
      blockers.push(`${objectRef}.${modified.name} must be Edm.DateTimeOffset; metadata reports ${modified.type || "an unknown type"}.`);
    }
    if (modified.nullable) {
      blockers.push(`${objectRef}.${modified.name} is nullable, so it cannot be used as a lossless incremental watermark.`);
    }
  }

  const declaredKeys = inherited.keyFields;
  if (declaredKeys.length !== 1) {
    blockers.push(`${objectRef} must expose exactly one metadata entity key for stable incremental tie-breaking; found ${declaredKeys.length}.`);
  }
  const keyField = requestedKeyField || declaredKeys[0];
  if (requestedKeyField && declaredKeys.length === 1 && requestedKeyField.toLowerCase() !== declaredKeys[0]?.toLowerCase()) {
    blockers.push(`Configured key field ${requestedKeyField} is not the single metadata entity key ${declaredKeys[0]} for ${objectRef}.`);
  }
  const key = keyField ? propertyByName(inherited.properties, keyField) : undefined;
  if (keyField && !key) {
    blockers.push(`${objectRef} does not expose configured incremental key property ${keyField}.`);
  } else if (key) {
    if (key.type.toLowerCase() !== "edm.string") {
      blockers.push(`${objectRef}.${key.name} must be Edm.String for the supported stable cursor contract; metadata reports ${key.type || "an unknown type"}.`);
    }
    if (key.nullable) {
      blockers.push(`${objectRef}.${key.name} is nullable, so it cannot be used as a stable incremental tie-breaker.`);
    }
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

export function initialWindchillIncrementalCursor(
  capability: WindchillIncrementalCapability
): WindchillIncrementalCursor {
  return requiredCursorShape(capability, WINDCHILL_INCREMENTAL_INITIAL_TIMESTAMP, "");
}

export function decodeWindchillIncrementalCursor(
  value: string | undefined,
  capability: WindchillIncrementalCapability
): WindchillIncrementalCursor {
  const raw = value?.trim();
  if (!raw) return initialWindchillIncrementalCursor(capability);
  if (!raw.startsWith(WINDCHILL_INCREMENTAL_CURSOR_PREFIX)) {
    const parsed = Date.parse(raw);
    if (!Number.isFinite(parsed)) throw new Error("Windchill incremental checkpoint is neither a v1 composite cursor nor a valid legacy timestamp.");
    return requiredCursorShape(capability, new Date(parsed).toISOString(), "");
  }
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(raw.slice(WINDCHILL_INCREMENTAL_CURSOR_PREFIX.length), "base64url").toString("utf8"));
  } catch {
    throw new Error("Windchill incremental checkpoint contains an invalid v1 cursor payload.");
  }
  if (!isRecord(decoded)
    || decoded.version !== 1
    || typeof decoded.objectRef !== "string"
    || typeof decoded.modifiedField !== "string"
    || typeof decoded.keyField !== "string"
    || typeof decoded.modifiedAt !== "string"
    || typeof decoded.key !== "string"
  ) {
    throw new Error("Windchill incremental checkpoint does not match the v1 composite cursor schema.");
  }
  const expected = requiredCursorShape(capability, decoded.modifiedAt, decoded.key);
  if (decoded.objectRef !== expected.objectRef
    || decoded.modifiedField !== expected.modifiedField
    || decoded.keyField !== expected.keyField
  ) {
    throw new Error(`Windchill incremental checkpoint is scoped to ${decoded.objectRef}/${decoded.modifiedField}/${decoded.keyField}, not ${expected.objectRef}/${expected.modifiedField}/${expected.keyField}.`);
  }
  return expected;
}

export function encodeWindchillIncrementalCursor(cursor: WindchillIncrementalCursor): string {
  return `${WINDCHILL_INCREMENTAL_CURSOR_PREFIX}${Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url")}`;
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
  return requiredCursorShape(capability, new Date(Date.parse(modifiedValue)).toISOString(), keyValue);
}

export function compareWindchillIncrementalCursors(
  left: WindchillIncrementalCursor,
  right: WindchillIncrementalCursor
): number {
  const timestampOrder = left.modifiedAt.localeCompare(right.modifiedAt);
  if (timestampOrder !== 0) return timestampOrder;
  return ordinalCompare(left.key, right.key);
}

export function windchillIncrementalRecordsPath(
  domain: string,
  entitySetName: string,
  capability: WindchillIncrementalCapability,
  after: WindchillIncrementalCursor,
  limit: number
): string {
  const keyField = requiredKeyField(capability);
  const modifiedLiteral = after.modifiedAt;
  const keyLiteral = `'${after.key.replaceAll("'", "''")}'`;
  const filter = `(${capability.modifiedField} gt ${modifiedLiteral}) or (${capability.modifiedField} eq ${modifiedLiteral} and ${keyField} gt ${keyLiteral})`;
  const orderBy = `${capability.modifiedField} asc,${keyField} asc`;
  return `${domain}/${entitySetName}?$filter=${encodeURIComponent(filter)}&$orderby=${encodeURIComponent(orderBy)}&$top=${Math.max(1, Math.floor(limit))}`;
}

function parseMetadataDocument(metadata: string): {
  entitySets: Map<string, string>;
  entityTypes: Map<string, MetadataEntityType>;
} {
  const entitySets = new Map<string, string>();
  const entityTypes = new Map<string, MetadataEntityType>();
  const schemaRegex = /<(?:[A-Za-z_][\w.-]*:)?Schema\b([^>]*)>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?Schema\s*>/gi;
  let schemaMatch: RegExpExecArray | null;
  while ((schemaMatch = schemaRegex.exec(metadata)) !== null) {
    const schemaAttributes = xmlAttributes(schemaMatch[1] ?? "");
    const namespace = schemaAttributes.get("namespace") ?? "";
    const alias = schemaAttributes.get("alias");
    const body = schemaMatch[2] ?? "";
    const entitySetRegex = /<(?:[A-Za-z_][\w.-]*:)?EntitySet\b([^>]*)\/?\s*>/gi;
    let entitySetMatch: RegExpExecArray | null;
    while ((entitySetMatch = entitySetRegex.exec(body)) !== null) {
      const attributes = xmlAttributes(entitySetMatch[1] ?? "");
      const name = attributes.get("name");
      const entityType = attributes.get("entitytype");
      if (name && entityType) entitySets.set(name.toLowerCase(), entityType);
    }

    const entityTypeRegex = /<(?:[A-Za-z_][\w.-]*:)?EntityType\b([^>]*)>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?EntityType\s*>/gi;
    let entityTypeMatch: RegExpExecArray | null;
    while ((entityTypeMatch = entityTypeRegex.exec(body)) !== null) {
      const attributes = xmlAttributes(entityTypeMatch[1] ?? "");
      const name = attributes.get("name");
      if (!name) continue;
      const qualifiedName = namespace ? `${namespace}.${name}` : name;
      const typeBody = entityTypeMatch[2] ?? "";
      const properties = new Map<string, MetadataProperty>();
      const propertyRegex = /<(?:[A-Za-z_][\w.-]*:)?Property\b([^>]*)\/?\s*>/gi;
      let propertyMatch: RegExpExecArray | null;
      while ((propertyMatch = propertyRegex.exec(typeBody)) !== null) {
        const propertyAttributes = xmlAttributes(propertyMatch[1] ?? "");
        const propertyName = propertyAttributes.get("name");
        if (!propertyName) continue;
        properties.set(propertyName.toLowerCase(), {
          name: propertyName,
          type: propertyAttributes.get("type") ?? "",
          nullable: propertyAttributes.get("nullable")?.toLowerCase() !== "false"
        });
      }
      const keyBody = /<(?:[A-Za-z_][\w.-]*:)?Key\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?Key\s*>/i.exec(typeBody)?.[1] ?? "";
      const keyFields: string[] = [];
      const keyRegex = /<(?:[A-Za-z_][\w.-]*:)?PropertyRef\b([^>]*)\/?\s*>/gi;
      let keyMatch: RegExpExecArray | null;
      while ((keyMatch = keyRegex.exec(keyBody)) !== null) {
        const keyName = xmlAttributes(keyMatch[1] ?? "").get("name");
        if (keyName) keyFields.push(keyName);
      }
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

function inheritedEntityShape(
  types: Map<string, MetadataEntityType>,
  leaf: MetadataEntityType
): { properties: Map<string, MetadataProperty>; keyFields: string[]; cycle: boolean } {
  const lineage: MetadataEntityType[] = [];
  const seen = new Set<string>();
  let current: MetadataEntityType | undefined = leaf;
  let cycle = false;
  while (current) {
    const name = current.qualifiedName.toLowerCase();
    if (seen.has(name)) {
      cycle = true;
      break;
    }
    seen.add(name);
    lineage.unshift(current);
    current = current.baseType ? resolveEntityType(types, current.baseType) : undefined;
  }
  const properties = new Map<string, MetadataProperty>();
  let keyFields: string[] = [];
  for (const type of lineage) {
    for (const [name, property] of type.properties) properties.set(name, property);
    if (type.keyFields.length) keyFields = [...type.keyFields];
  }
  return { properties, keyFields, cycle };
}

function resolveEntityType(types: Map<string, MetadataEntityType>, name: string): MetadataEntityType | undefined {
  return types.get(name.toLowerCase());
}

function propertyByName(properties: Map<string, MetadataProperty>, name: string): MetadataProperty | undefined {
  return properties.get(name.toLowerCase());
}

function xmlAttributes(fragment: string): Map<string, string> {
  const attributes = new Map<string, string>();
  const regex = /([A-Za-z_][\w:.-]*)\s*=\s*["']([^"']*)["']/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(fragment)) !== null) {
    const name = match[1]?.split(":").at(-1)?.toLowerCase();
    if (name) attributes.set(name, match[2] ?? "");
  }
  return attributes;
}

function requiredCursorShape(
  capability: WindchillIncrementalCapability,
  modifiedAt: string,
  key: string
): WindchillIncrementalCursor {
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
  if (!capability.supported || !capability.keyField) {
    throw new Error(`Windchill incremental capability is not proven for ${capability.objectRef}.`);
  }
  return capability.keyField;
}

function recordValue(record: Record<string, unknown>, name: string): unknown {
  if (Object.hasOwn(record, name)) return record[name];
  const matchedName = Object.keys(record).find((key) => key.toLowerCase() === name.toLowerCase());
  return matchedName ? record[matchedName] : undefined;
}

function ordinalCompare(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
