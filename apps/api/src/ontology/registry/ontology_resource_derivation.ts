import type {
  OntologyInterfaceLinkTypeConstraint,
  OntologyInterfacePropertyRequirement,
  LocalizedText,
  OntologyCodeRepositoryDefinition,
  OntologyGroupDefinition,
  OntologyInterfaceDefinition,
  OntologyLinkDefinition,
  OntologyObjectTypeDefinition,
  OntologyPropertyDefinition,
  OntologyRegistryResponse,
  OntologyResourceStatus,
  OntologySharedPropertyDefinition,
  OntologyValueTypeConstraintDefinition,
  OntologyValueTypeDefinition
} from "#shared/ontology";
import { canonicalOntologySharedPropertyId } from "#shared/ontology";

type OntologyResourceInventory = Pick<
  OntologyRegistryResponse,
  "sharedProperties" | "groups" | "interfaces" | "valueTypes" | "ontologyCodeRepositories"
>;

type PropertyOccurrence = {
  objectType: OntologyObjectTypeDefinition;
  property: OntologyPropertyDefinition;
  propertyRef: string;
};

const SHARED_PROPERTY_IDS = new Set([
  "assetId",
  "bindingId",
  "displayName",
  "endpointId",
  "id",
  "indexId",
  "kind",
  "name",
  "primaryKey",
  "provider",
  "status"
]);

export function withDerivedOntologyResources(
  registry: OntologyRegistryResponse
): OntologyRegistryResponse {
  const inventory = deriveOntologyResources(registry);
  return {
    ...registry,
    ...inventory,
    summary: {
      ...registry.summary,
      sharedProperties: inventory.sharedProperties?.length ?? 0,
      groups: inventory.groups?.length ?? 0,
      interfaces: inventory.interfaces?.length ?? 0,
      valueTypes: inventory.valueTypes?.length ?? 0,
      ontologyCodeRepositories: inventory.ontologyCodeRepositories?.length ?? 0
    }
  };
}

export function deriveOntologyResources(
  registry: OntologyRegistryResponse
): Required<OntologyResourceInventory> {
  const sharedProperties = mergeById([
    ...deriveSharedProperties(registry.objectTypes),
    ...(registry.sharedProperties ?? []).map((property) => ({
      ...property,
      id: canonicalOntologySharedPropertyId(property.id) || property.id
    }))
  ], mergeSharedProperty);
  const groups = mergeById([
    ...deriveGroups(registry.objectTypes),
    ...(registry.groups ?? []).map((group) => ({
      ...group,
      id: slug(group.id)
    }))
  ], mergeGroup);
  const interfaces = mergeById([
    ...deriveInterfaces(registry.objectTypes, registry.links),
    ...(registry.interfaces ?? [])
  ], mergeInterface);
  const valueTypes = mergeById([
    ...deriveValueTypes(registry.objectTypes),
    ...(registry.valueTypes ?? [])
  ], mergeValueType);
  const ontologyCodeRepositories = mergeById([
    ...deriveOntologyCodeRepositories(registry),
    ...(registry.ontologyCodeRepositories ?? [])
  ], mergeOntologyCodeRepository);
  return {
    sharedProperties,
    groups,
    interfaces,
    valueTypes,
    ontologyCodeRepositories
  };
}

function deriveSharedProperties(
  objectTypes: OntologyObjectTypeDefinition[]
): OntologySharedPropertyDefinition[] {
  const bySharedId = new Map<string, PropertyOccurrence[]>();
  for (const objectType of objectTypes) {
    for (const property of objectType.properties) {
      const sharedPropertyId = canonicalOntologySharedPropertyId(
        property.sharedPropertyId?.trim() || property.id.trim()
      );
      if (!sharedPropertyId) continue;
      const occurrences = bySharedId.get(sharedPropertyId) ?? [];
      occurrences.push({
        objectType,
        property,
        propertyRef: `${objectType.id}.${property.id}`
      });
      bySharedId.set(sharedPropertyId, occurrences);
    }
  }

  return [...bySharedId.entries()]
    .filter(([id, occurrences]) =>
      occurrences.length > 1
      || SHARED_PROPERTY_IDS.has(sharedPropertyLocalId(id))
    )
    .map(([id, occurrences]): OntologySharedPropertyDefinition => {
      const first = occurrences[0]!;
      const objectTypeIds = uniqueStrings(occurrences.map((item) => item.objectType.id));
      const propertyIds = uniqueStrings(occurrences.map((item) => item.propertyRef));
      const propertyTypes = uniqueStrings(occurrences.map((item) => item.property.type));
      const localId = sharedPropertyLocalId(id);
      return {
        id,
        apiName: apiNameFromId(localId),
        label: first.property.label,
        description: first.property.description ?? derivedSharedPropertyDescription(localId, objectTypeIds.length),
        type: propertyTypes.length === 1 ? propertyTypes[0]! : "string",
        objectTypeIds,
        propertyIds,
        ...(first.property.valueTypeId ? { valueTypeId: first.property.valueTypeId } : {}),
        requiredCount: occurrences.filter((item) => item.property.required).length,
        metadataFields: ["name", "description", "type", "renderHints"],
        visibility: resourceVisibility(occurrences.map((item) => item.objectType)),
        developmentStatus: "active",
        status: objectTypeIds.length > 1 ? "ready" : "partial"
      };
    })
    .sort(compareByLabel);
}

function sharedPropertyLocalId(id: string): string {
  return id.startsWith("shared-property:")
    ? id.slice("shared-property:".length)
    : id;
}

function deriveGroups(
  objectTypes: OntologyObjectTypeDefinition[]
): OntologyGroupDefinition[] {
  const groups = new Map<string, OntologyGroupDefinition>();
  for (const objectType of objectTypes) {
    const groupIds = normalizedObjectGroups(objectType);
    for (const groupId of groupIds) {
      const id = slug(groupId);
      const existing = groups.get(id);
      if (existing) {
        existing.objectTypeIds = uniqueStrings([...existing.objectTypeIds, objectType.id]);
        continue;
      }
      groups.set(id, {
        id,
        apiName: apiNameFromId(groupId),
        label: titleFromId(groupId),
        description: localizedDerivedText(
          `Ontology group containing object types for ${titleFromId(groupId).default}.`,
          `包含 ${titleFromId(groupId).default} 相关对象类型的本体分组。`,
          `${titleFromId(groupId).default} に関連するオブジェクトタイプを含むオントロジーグループです。`,
          `Ontologiegruppe mit Objekttypen für ${titleFromId(groupId).default}.`
        ),
        objectTypeIds: [objectType.id],
        searchable: true,
        filterable: true,
        visibility: resourceVisibility([objectType]),
        developmentStatus: "active",
        status: "ready"
      });
    }
  }
  return [...groups.values()].sort(compareByLabel);
}

function deriveInterfaces(
  objectTypes: OntologyObjectTypeDefinition[],
  links: OntologyLinkDefinition[]
): OntologyInterfaceDefinition[] {
  const interfaces = new Map<string, OntologyInterfaceDefinition>();
  for (const objectType of objectTypes) {
    const interfaceIds = normalizedObjectInterfaces(objectType);
    for (const interfaceId of interfaceIds) {
      const id = slug(interfaceId);
      const existing = interfaces.get(id);
      if (existing) {
        existing.implementedBy = uniqueStrings([...existing.implementedBy, objectType.id]);
        continue;
      }
      const propertyRequirements = deriveInterfacePropertyRequirements([objectType]);
      interfaces.set(id, {
        id,
        apiName: apiNameFromId(interfaceId),
        label: titleFromId(interfaceId),
        description: localizedDerivedText(
          `Interface implemented by ontology object types that share the ${titleFromId(interfaceId).default} shape.`,
          `由共享 ${titleFromId(interfaceId).default} 结构的本体对象类型实现的接口。`,
          `${titleFromId(interfaceId).default} 構造を共有するオントロジーオブジェクトタイプによって実装されるインターフェースです。`,
          `Schnittstelle für Ontologie-Objekttypen mit der gemeinsamen Struktur ${titleFromId(interfaceId).default}.`
        ),
        propertyIds: propertyRequirements.map((requirement) => requirement.propertyId),
        propertyRequirements,
        linkTypeConstraints: deriveInterfaceLinkConstraints(id, [objectType.id], links),
        extendsInterfaceIds: [],
        visibility: resourceVisibility([objectType]),
        developmentStatus: "active",
        actionTypeIds: [],
        implementedBy: [objectType.id],
        status: "ready"
      });
    }
  }

  for (const item of interfaces.values()) {
    const implementers = objectTypes.filter((objectType) => item.implementedBy.includes(objectType.id));
    const propertyRequirements = deriveInterfacePropertyRequirements(implementers);
    item.propertyIds = propertyRequirements.map((requirement) => requirement.propertyId);
    item.propertyRequirements = propertyRequirements;
    item.linkTypeConstraints = deriveInterfaceLinkConstraints(item.id, item.implementedBy, links);
    item.visibility = resourceVisibility(implementers);
  }

  return [...interfaces.values()].sort(compareByLabel);
}

function deriveValueTypes(
  objectTypes: OntologyObjectTypeDefinition[]
): OntologyValueTypeDefinition[] {
  const valueTypes = new Map<string, OntologyValueTypeDefinition>();
  for (const objectType of objectTypes) {
    for (const property of objectType.properties) {
      const explicitValueTypeId = property.valueTypeId?.trim();
      if (!explicitValueTypeId && !property.enumValues?.length) continue;
      const baseType = property.type || "string";
      const id = explicitValueTypeId || `value-type:${slug(property.id)}`;
      const existing = valueTypes.get(id);
      const propertyRef = `${objectType.id}.${property.id}`;
      const constraintDefinitions = valueTypeConstraintDefinitions(id, property);
      const constraints = constraintDefinitions.map(formatValueTypeConstraint);
      if (existing) {
        if (
          existing.baseType !== baseType
          || valueTypeConstraintDefinitionsConflict(existing.constraintDefinitions ?? [], constraintDefinitions)
        ) {
          existing.status = "blocked";
        }
        existing.usedByProperties = uniqueStrings([...existing.usedByProperties, propertyRef]);
        existing.constraints = uniqueStrings([...existing.constraints, ...constraints]);
        existing.constraintDefinitions = mergeById([...(existing.constraintDefinitions ?? []), ...constraintDefinitions]);
        continue;
      }
      valueTypes.set(id, {
        id,
        apiName: apiNameFromId(id),
        label: explicitValueTypeId ? titleFromId(explicitValueTypeId) : titleFromId(property.id),
        description: localizedDerivedText(
          `Value type for ${baseType} ontology property values.`,
          `用于 ${baseType} 本体属性值的值类型。`,
          `${baseType} 型のオントロジープロパティ値に使用する値タイプです。`,
          `Wertetyp für Ontologie-Eigenschaftswerte vom Typ ${baseType}.`
        ),
        version: "v1",
        baseType,
        constraints,
        constraintDefinitions,
        ...(previewValueForProperty(property) !== undefined ? { previewValue: previewValueForProperty(property) } : {}),
        usedByProperties: [propertyRef],
        visibility: resourceVisibility([objectType]),
        developmentStatus: "active",
        status: "ready"
      });
    }
  }
  return [...valueTypes.values()].sort(compareByLabel);
}

function deriveOntologyCodeRepositories(
  registry: OntologyRegistryResponse
): OntologyCodeRepositoryDefinition[] {
  const files = registry.configuration.files.map((file) => file.path);
  const status: OntologyResourceStatus = registry.configuration.validation.ok
    ? registry.configuration.configured ? "ready" : "partial"
    : "blocked";
  return [{
    id: "ontology-as-code:active-registry",
    apiName: "activeOntologyRegistry",
    label: localizedDerivedText(
      "Active ontology registry",
      "当前本体注册表",
      "現在のオントロジーレジストリ",
      "Aktive Ontologie-Registry"
    ),
    description: localizedDerivedText(
      "Versioned ontology definitions loaded from runtime presets and reviewed Foundry Config overlays.",
      "从运行时预设和已审核的 Foundry Config 覆盖层加载的版本化本体定义。",
      "ランタイムプリセットとレビュー済みの Foundry Config オーバーレイから読み込まれた、バージョン管理されたオントロジー定義です。",
      "Versionierte Ontologie-Definitionen aus Laufzeitvorgaben und geprüften Foundry-Config-Overlays."
    ),
    repositoryId: registry.configuration.root,
    branch: "main",
    source: "foundry_config",
    filePaths: files.length ? files : [registry.configuration.root],
    ontologyImports: {
      objectTypeIds: registry.objectTypes.map((objectType) => objectType.id),
      linkTypeIds: registry.links.map((link) => link.id),
      interfaceIds: uniqueStrings([
        ...(registry.interfaces ?? []).map((item) => item.id),
        ...registry.objectTypes.flatMap(normalizedObjectInterfaces).map(slug)
      ])
    },
    status
  }];
}

function localizedDerivedText(
  defaultText: string,
  zhCN: string,
  jaJP: string,
  deDE: string
): Exclude<LocalizedText, string> {
  return {
    default: defaultText,
    translations: {
      "zh-CN": zhCN,
      "ja-JP": jaJP,
      "de-DE": deDE
    }
  };
}

function deriveInterfacePropertyRequirements(
  objectTypes: OntologyObjectTypeDefinition[]
): OntologyInterfacePropertyRequirement[] {
  const byId = new Map<string, {
    property: OntologyPropertyDefinition;
    occurrenceCount: number;
    requiredCount: number;
    types: Set<OntologyPropertyDefinition["type"]>;
    sharedPropertyIds: Set<string>;
    sharedPropertyCount: number;
    valueTypeIds: Set<string>;
    valueTypeCount: number;
  }>();
  for (const objectType of objectTypes) {
    for (const property of objectType.properties) {
      const sharedPropertyId = property.sharedPropertyId
        ? canonicalOntologySharedPropertyId(property.sharedPropertyId)
        : "";
      const existing = byId.get(property.id);
      if (existing) {
        existing.occurrenceCount += 1;
        if (property.required) existing.requiredCount += 1;
        existing.types.add(property.type);
        if (sharedPropertyId) {
          existing.sharedPropertyIds.add(sharedPropertyId);
          existing.sharedPropertyCount += 1;
        }
        if (property.valueTypeId) {
          existing.valueTypeIds.add(property.valueTypeId);
          existing.valueTypeCount += 1;
        }
        continue;
      }
      byId.set(property.id, {
        property,
        occurrenceCount: 1,
        requiredCount: property.required ? 1 : 0,
        types: new Set([property.type]),
        sharedPropertyIds: new Set(sharedPropertyId ? [sharedPropertyId] : []),
        sharedPropertyCount: sharedPropertyId ? 1 : 0,
        valueTypeIds: new Set(property.valueTypeId ? [property.valueTypeId] : []),
        valueTypeCount: property.valueTypeId ? 1 : 0
      });
    }
  }
  return [...byId.entries()]
    .filter(([, item]) =>
      item.occurrenceCount === objectTypes.length
      && item.types.size === 1
      && item.sharedPropertyIds.size <= 1
      && item.valueTypeIds.size <= 1
    )
    .map(([propertyId, item]): OntologyInterfacePropertyRequirement => ({
      propertyId,
      label: item.property.label,
      required: item.occurrenceCount === objectTypes.length && item.requiredCount === objectTypes.length,
      ...(item.sharedPropertyIds.size === 1 && item.sharedPropertyCount === objectTypes.length
        ? { sharedPropertyId: [...item.sharedPropertyIds][0]! }
        : {}),
      ...(item.valueTypeIds.size === 1 && item.valueTypeCount === objectTypes.length
        ? { valueTypeId: [...item.valueTypeIds][0]! }
        : {})
    }))
    .sort((left, right) => left.propertyId.localeCompare(right.propertyId));
}

function deriveInterfaceLinkConstraints(
  interfaceId: string,
  implementedBy: string[],
  links: OntologyLinkDefinition[]
): OntologyInterfaceLinkTypeConstraint[] {
  const implementerIds = new Set(implementedBy);
  const constraints = new Map<string, {
    constraint: OntologyInterfaceLinkTypeConstraint;
    sourceObjectTypeIds: Set<string>;
  }>();
  for (const link of links) {
    if (!implementerIds.has(link.from)) continue;
    const id = `${interfaceId}:${slug(link.to)}:${link.cardinality}`;
    const existing = constraints.get(id);
    if (existing) {
      existing.constraint.fulfilledByLinkTypeIds = uniqueStrings([
        ...existing.constraint.fulfilledByLinkTypeIds,
        link.id
      ]);
      existing.sourceObjectTypeIds.add(link.from);
      continue;
    }
    constraints.set(id, {
      constraint: {
        id,
        label: link.label,
        targetKind: "objectType",
        targetId: link.to,
        cardinality: link.cardinality,
        required: false,
        fulfilledByLinkTypeIds: [link.id]
      },
      sourceObjectTypeIds: new Set([link.from])
    });
  }
  return [...constraints.values()]
    .filter((item) => item.sourceObjectTypeIds.size === implementerIds.size)
    .map((item) => item.constraint)
    .sort((left, right) => left.id.localeCompare(right.id));
}

function valueTypeConstraintDefinitions(
  valueTypeId: string,
  property: OntologyPropertyDefinition
): OntologyValueTypeConstraintDefinition[] {
  const constraints: OntologyValueTypeConstraintDefinition[] = [];
  if (property.enumValues?.length) {
    constraints.push({
      id: `${valueTypeId}:enum`,
      kind: "enum",
      label: { default: "Allowed values" },
      values: property.enumValues,
      caseSensitive: false
    });
  }
  return constraints;
}

function formatValueTypeConstraint(constraint: OntologyValueTypeConstraintDefinition): string {
  if (constraint.kind === "enum") return `enum:${constraint.values?.join("|") ?? ""}`;
  if (constraint.kind === "range") return `range:${constraint.min ?? ""}..${constraint.max ?? ""}`;
  if (constraint.kind === "regex") return `regex:${constraint.pattern ?? ""}`;
  return constraint.kind;
}

function valueTypeConstraintDefinitionsConflict(
  existing: OntologyValueTypeConstraintDefinition[],
  incoming: OntologyValueTypeConstraintDefinition[]
): boolean {
  return incoming.some((constraint) => {
    const previous = existing.find((candidate) => candidate.id === constraint.id);
    return previous
      ? valueTypeConstraintSignature(previous) !== valueTypeConstraintSignature(constraint)
      : false;
  });
}

function valueTypeConstraintSignature(constraint: OntologyValueTypeConstraintDefinition): string {
  if (constraint.kind === "enum") {
    return JSON.stringify({
      kind: constraint.kind,
      values: [...(constraint.values ?? [])].sort(),
      caseSensitive: constraint.caseSensitive ?? false
    });
  }
  if (constraint.kind === "range") {
    return JSON.stringify({ kind: constraint.kind, min: constraint.min, max: constraint.max });
  }
  if (constraint.kind === "regex") {
    return JSON.stringify({
      kind: constraint.kind,
      pattern: constraint.pattern ?? "",
      fullMatch: constraint.fullMatch ?? false
    });
  }
  return JSON.stringify({
    kind: constraint.kind,
    nestedValueTypeId: constraint.nestedValueTypeId ?? "",
    fieldValueTypeIds: Object.entries(constraint.fieldValueTypeIds ?? {}).sort(([left], [right]) =>
      left.localeCompare(right)
    )
  });
}

function previewValueForProperty(property: OntologyPropertyDefinition): string | number | boolean | undefined {
  return property.enumValues?.[0];
}

function resourceVisibility(objectTypes: OntologyObjectTypeDefinition[]): "public" | "project" {
  return objectTypes.some((objectType) => objectType.projectId || objectType.projectBinding?.projectId)
    ? "project"
    : "public";
}

function normalizedObjectGroups(objectType: OntologyObjectTypeDefinition): string[] {
  const explicit = "groups" in objectType && Array.isArray(objectType.groups)
    ? objectType.groups.map((item) => item.trim()).filter(Boolean)
    : [];
  const category = objectType.category?.trim();
  return uniqueStrings(explicit.length ? explicit : category ? [category] : ["uncategorized"]);
}

function normalizedObjectInterfaces(objectType: OntologyObjectTypeDefinition): string[] {
  const explicit = "interfaces" in objectType && Array.isArray(objectType.interfaces)
    ? objectType.interfaces.map((item) => item.trim()).filter(Boolean)
    : [];
  if (explicit.length) return uniqueStrings(explicit);
  const category = objectType.category?.trim();
  // "custom" is the default category for objects without a semantic contract.
  // It must not create one shared searchable interface for every such object;
  // callers can still opt into a contract through an explicit `interfaces` list.
  if (!category || category.toLowerCase() === "custom") return [];
  return [`${slug(category)}-resource`];
}

function mergeById<T extends { id: string }>(
  items: T[],
  merge: (existing: T, incoming: T) => T = (existing, incoming) => ({ ...existing, ...incoming })
): T[] {
  const byId = new Map<string, T>();
  for (const item of items) {
    if (!item.id.trim()) continue;
    const existing = byId.get(item.id);
    byId.set(item.id, existing ? merge(existing, item) : item);
  }
  return [...byId.values()];
}

function mergeSharedProperty(
  derived: OntologySharedPropertyDefinition,
  explicit: OntologySharedPropertyDefinition
): OntologySharedPropertyDefinition {
  const explicitGeneratedDescription = derivedSharedPropertyDescription(
    sharedPropertyLocalId(explicit.id),
    explicit.objectTypeIds.length
  );
  return {
    ...derived,
    ...explicit,
    description: localizedTextMatches(explicit.description, explicitGeneratedDescription)
      ? derived.description
      : explicit.description,
    objectTypeIds: derived.objectTypeIds,
    propertyIds: derived.propertyIds,
    requiredCount: derived.requiredCount,
    metadataFields: uniqueStrings([
      ...(derived.metadataFields ?? []),
      ...(explicit.metadataFields ?? [])
    ])
  };
}

function mergeGroup(
  derived: OntologyGroupDefinition,
  explicit: OntologyGroupDefinition
): OntologyGroupDefinition {
  return {
    ...derived,
    ...explicit,
    objectTypeIds: uniqueStrings([...derived.objectTypeIds, ...explicit.objectTypeIds])
  };
}

function mergeInterface(
  derived: OntologyInterfaceDefinition,
  explicit: OntologyInterfaceDefinition
): OntologyInterfaceDefinition {
  return {
    ...derived,
    ...explicit,
    propertyIds: uniqueStrings([...derived.propertyIds, ...explicit.propertyIds]),
    implementedBy: uniqueStrings([...derived.implementedBy, ...explicit.implementedBy]),
    actionTypeIds: uniqueStrings([...derived.actionTypeIds, ...explicit.actionTypeIds]),
    extendsInterfaceIds: uniqueStrings([
      ...(derived.extendsInterfaceIds ?? []),
      ...(explicit.extendsInterfaceIds ?? [])
    ]),
    propertyRequirements: mergeByPropertyId([
      ...(derived.propertyRequirements ?? []),
      ...(explicit.propertyRequirements ?? [])
    ]),
    linkTypeConstraints: mergeById([
      ...(derived.linkTypeConstraints ?? []),
      ...(explicit.linkTypeConstraints ?? [])
    ])
  };
}

function mergeValueType(
  derived: OntologyValueTypeDefinition,
  explicit: OntologyValueTypeDefinition
): OntologyValueTypeDefinition {
  return {
    ...derived,
    ...explicit,
    usedByProperties: derived.usedByProperties
  };
}

function mergeOntologyCodeRepository(
  derived: OntologyCodeRepositoryDefinition,
  explicit: OntologyCodeRepositoryDefinition
): OntologyCodeRepositoryDefinition {
  if (
    derived.id !== "ontology-as-code:active-registry"
    || derived.source !== "foundry_config"
  ) {
    return { ...derived, ...explicit };
  }
  return {
    ...derived,
    ...explicit,
    repositoryId: derived.repositoryId || explicit.repositoryId,
    branch: derived.branch || explicit.branch,
    source: derived.source,
    filePaths: derived.filePaths.filter(Boolean).length ? derived.filePaths : explicit.filePaths,
    ontologyImports: derived.ontologyImports,
    status: derived.status
  };
}

function derivedSharedPropertyDescription(
  localId: string,
  objectTypeCount: number
): Exclude<LocalizedText, string> {
  return localizedDerivedText(
    `Shared property ${localId} is used by ${objectTypeCount} object type(s).`,
    `共享属性 ${localId} 被 ${objectTypeCount} 个对象类型使用。`,
    `共有プロパティ ${localId} は ${objectTypeCount} 個のオブジェクトタイプで使用されています。`,
    `Die gemeinsame Eigenschaft ${localId} wird von ${objectTypeCount} Objekttypen verwendet.`
  );
}

function localizedTextMatches(
  actual: LocalizedText | undefined,
  expected: Exclude<LocalizedText, string>
): boolean {
  if (!actual) return false;
  const expectedValues = new Set([
    expected.default,
    ...Object.values(expected.translations ?? {})
  ]);
  if (typeof actual === "string") return expectedValues.has(actual);
  const actualValues = [
    actual.default,
    ...Object.values(actual.translations ?? {})
  ];
  return actualValues.length > 0 && actualValues.every((value) => expectedValues.has(value));
}

function mergeByPropertyId(
  requirements: OntologyInterfacePropertyRequirement[]
): OntologyInterfacePropertyRequirement[] {
  const byPropertyId = new Map<string, OntologyInterfacePropertyRequirement>();
  for (const requirement of requirements) {
    const propertyId = requirement.propertyId.trim();
    if (!propertyId) continue;
    const existing = byPropertyId.get(propertyId);
    byPropertyId.set(propertyId, existing
      ? { ...existing, ...requirement }
      : requirement);
  }
  return [...byPropertyId.values()].sort((left, right) =>
    left.propertyId.localeCompare(right.propertyId)
  );
}

function uniqueStrings(values: string[]): string[] {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}

function titleFromId(value: string): { default: string } {
  const words = value
    .replace(/[_:.]+/g, "-")
    .split("-")
    .map((word) => word.trim())
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1));
  return { default: words.join(" ") || value };
}

function slug(value: string): string {
  const normalized = value
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return normalized || "resource";
}

function apiNameFromId(value: string): string {
  const raw = value.includes(":") ? value.split(":").at(-1) ?? value : value;
  const words = raw
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  if (!words.length) return "resource";
  const apiName = words
    .map((word, index) => index === 0 ? word : word.charAt(0).toUpperCase() + word.slice(1))
    .join("");
  return /^[a-z]/.test(apiName) ? apiName : `resource${apiName.charAt(0).toUpperCase()}${apiName.slice(1)}`;
}

function compareByLabel<T extends { label: LocalizedText }>(left: T, right: T): number {
  return labelText(left.label).localeCompare(labelText(right.label));
}

function labelText(label: LocalizedText): string {
  if (typeof label === "string") return label;
  return label.default;
}
