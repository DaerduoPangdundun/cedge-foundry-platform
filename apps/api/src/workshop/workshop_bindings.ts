import type {
  ActionTypeDefinition,
  ActionTypeRegistryResponse
} from "#shared/actions";
import type {
  LocalizedText,
  OntologyObjectTypeDefinition,
  OntologyRegistryResponse
} from "#shared/ontology";
import type {
  RegisteredToolDescriptor,
  ToolboxDescriptor
} from "#shared";
import type {
  WorkshopActionBinding,
  WorkshopActionBindingRole,
  WorkshopBindingsResponse,
  WorkshopBindingConfidence,
  WorkshopObjectBinding,
  WorkshopToolboxBinding
} from "#shared/workshop";
import type {
  PlatformActionService,
  PlatformOntologyService,
  PlatformToolService
} from "../core/runtime/platform_runtime_services.js";

interface WorkshopBindingServices {
  ontology?: Pick<PlatformOntologyService, "registry">;
  actions?: Pick<PlatformActionService, "registry">;
  tools?: PlatformToolService;
}

interface BuildWorkshopBindingsOptions extends WorkshopBindingServices {
  objectTypeId?: string;
  projectId?: string;
  locale?: string;
}

type ToolboxRecord = ToolboxDescriptor & {
  tools: RegisteredToolDescriptor[];
};

function nowIso(): string {
  return new Date().toISOString();
}

function actionProjectId(action: ActionTypeDefinition): string {
  const directProjectId = (action as { projectId?: unknown }).projectId;
  if (typeof directProjectId === "string" && directProjectId.trim()) return directProjectId.trim();
  const projectBinding = (action as { projectBinding?: { projectId?: unknown } }).projectBinding;
  return typeof projectBinding?.projectId === "string" ? projectBinding.projectId.trim() : "";
}

function actionVisibleInProject(action: ActionTypeDefinition, projectId?: string): boolean {
  if (!projectId) return true;
  const actionProject = actionProjectId(action);
  return !actionProject || actionProject === projectId;
}

function localized(value: LocalizedText | undefined, locale: string): string | undefined {
  if (typeof value === "string") return value;
  return value?.translations?.[locale] ?? value?.default;
}

function objectLabel(objectType: OntologyObjectTypeDefinition, locale: string): string {
  return localized(objectType.label, locale) ?? objectType.id;
}

function actionLabel(action: ActionTypeDefinition): string {
  return action.title || action.id;
}

function toolboxLabel(toolbox: ToolboxRecord): string {
  return toolbox.title || toolbox.id;
}

function confidenceRank(value: WorkshopBindingConfidence): number {
  if (value === "declared") return 3;
  if (value === "derived") return 2;
  return 1;
}

function strongestConfidence(values: WorkshopBindingConfidence[]): WorkshopBindingConfidence {
  return values.sort((left, right) => confidenceRank(right) - confidenceRank(left))[0] ?? "fallback";
}

function actionBindingForObject(
  action: ActionTypeDefinition,
  objectType: OntologyObjectTypeDefinition
): WorkshopActionBinding | null {
  const objectTypeId = objectType.id;
  const diagnostics: string[] = [];
  let role: WorkshopActionBindingRole | undefined;
  let sourceContract = "action_type.ontology";

  if (action.ontology?.primaryObjectType === objectTypeId) {
    role = "primary";
    sourceContract = "action_type.ontology.primaryObjectType";
  } else if (action.ontology?.affectedObjectTypes?.includes(objectTypeId)) {
    role = "affected";
    sourceContract = "action_type.ontology.affectedObjectTypes";
  } else if (action.ontology?.effectObjectTypes?.includes(objectTypeId)) {
    role = "effect";
    sourceContract = "action_type.ontology.effectObjectTypes";
  } else if (action.objectTypes?.includes(objectTypeId)) {
    role = "declared";
    sourceContract = "action_type.objectTypes";
  }

  if (!role) return null;
  if (!action.ontology?.primaryObjectType) {
    diagnostics.push("Action is missing a primary ontology binding.");
  }

  return {
    actionTypeId: action.id,
    label: actionLabel(action),
    role,
    requiredToolboxes: action.requiredToolboxes ?? [],
    sourceContract,
    confidence: role === "declared" ? "derived" : "declared",
    diagnostics
  };
}

function toolboxMatchesReference(toolbox: ToolboxRecord, reference: string): boolean {
  return reference === toolbox.id
    || reference.startsWith(`${toolbox.id}.`)
    || toolbox.toolNames.includes(reference)
    || toolbox.tools.some((tool) => tool.name === reference || `${toolbox.id}.${tool.name}` === reference);
}

function toolboxesForOntologyTools(
  objectType: OntologyObjectTypeDefinition,
  toolboxes: ToolboxRecord[]
): WorkshopToolboxBinding[] {
  const bindings = new Map<string, WorkshopToolboxBinding>();
  for (const reference of objectType.tools ?? []) {
    const toolbox = toolboxes.find((candidate) => toolboxMatchesReference(candidate, reference));
    if (!toolbox) continue;
    bindings.set(toolbox.id, {
      toolboxId: toolbox.id,
      label: toolboxLabel(toolbox),
      toolNames: toolbox.toolNames,
      source: "ontology.tools",
      sourceContract: "ontology.object_type.tools",
      confidence: "declared",
      diagnostics: []
    });
  }
  return [...bindings.values()];
}

function toolboxesForActions(
  actionBindings: WorkshopActionBinding[],
  toolboxes: ToolboxRecord[]
): WorkshopToolboxBinding[] {
  const bindings = new Map<string, WorkshopToolboxBinding>();
  for (const action of actionBindings) {
    for (const toolboxId of action.requiredToolboxes) {
      const toolbox = toolboxes.find((candidate) => candidate.id === toolboxId);
      if (!toolbox) {
        bindings.set(toolboxId, {
          toolboxId,
          label: toolboxId,
          toolNames: [],
          source: "action.requiredToolboxes",
          sourceContract: "action_type.requiredToolboxes",
          confidence: "fallback",
          diagnostics: [`Required toolbox '${toolboxId}' is not registered.`]
        });
        continue;
      }
      bindings.set(toolbox.id, {
        toolboxId: toolbox.id,
        label: toolboxLabel(toolbox),
        toolNames: toolbox.toolNames,
        source: "action.requiredToolboxes",
        sourceContract: "action_type.requiredToolboxes",
        confidence: "declared",
        diagnostics: []
      });
    }
  }
  return [...bindings.values()];
}

function mergeToolboxBindings(bindings: WorkshopToolboxBinding[]): WorkshopToolboxBinding[] {
  const merged = new Map<string, WorkshopToolboxBinding>();
  for (const binding of bindings) {
    const existing = merged.get(binding.toolboxId);
    if (!existing) {
      merged.set(binding.toolboxId, binding);
      continue;
    }
    const confidence = strongestConfidence([existing.confidence, binding.confidence]);
    merged.set(binding.toolboxId, {
      ...existing,
      source: existing.source === binding.source ? existing.source : "derived",
      sourceContract: [existing.sourceContract, binding.sourceContract].filter((value, index, values) => values.indexOf(value) === index).join(","),
      confidence,
      diagnostics: [...existing.diagnostics, ...binding.diagnostics],
      toolNames: [...new Set([...existing.toolNames, ...binding.toolNames])]
    });
  }
  return [...merged.values()];
}

function objectBinding(
  objectType: OntologyObjectTypeDefinition,
  actions: ActionTypeDefinition[],
  toolboxes: ToolboxRecord[],
  locale: string
): WorkshopObjectBinding {
  const actionBindings = actions
    .map((action) => actionBindingForObject(action, objectType))
    .filter((binding): binding is WorkshopActionBinding => Boolean(binding));
  const toolboxBindings = mergeToolboxBindings([
    ...toolboxesForOntologyTools(objectType, toolboxes),
    ...toolboxesForActions(actionBindings, toolboxes)
  ]);
  const sourceContracts = [
    ...actionBindings.map((binding) => binding.sourceContract),
    ...toolboxBindings.map((binding) => binding.sourceContract)
  ].filter((value, index, values) => values.indexOf(value) === index);
  const diagnostics = [
    ...(!actionBindings.length ? ["No action bindings declared for this object type."] : []),
    ...(!toolboxBindings.length ? ["No toolbox bindings declared for this object type."] : [])
  ];

  return {
    objectTypeId: objectType.id,
    label: objectLabel(objectType, locale),
    actions: actionBindings,
    toolboxes: toolboxBindings,
    diagnostics,
    provenance: {
      sourceContracts,
      confidence: strongestConfidence([
        ...actionBindings.map((binding) => binding.confidence),
        ...toolboxBindings.map((binding) => binding.confidence)
      ])
    }
  };
}

function safeRegistry<T>(load: (() => T) | undefined): T | null {
  try {
    return load ? load() : null;
  } catch {
    return null;
  }
}

export function buildWorkshopBindings({
  ontology,
  actions,
  tools,
  objectTypeId,
  projectId,
  locale = "en-US"
}: BuildWorkshopBindingsOptions): WorkshopBindingsResponse {
  const ontologyRegistry = safeRegistry<OntologyRegistryResponse>(ontology ? () => ontology.registry() : undefined);
  const actionRegistry = safeRegistry<ActionTypeRegistryResponse>(actions ? () => actions.registry() : undefined);
  const toolboxRecords: ToolboxRecord[] = tools
    ? tools.listToolboxes().map((toolbox) => ({
        ...toolbox,
        tools: tools.listByToolbox(toolbox.id)?.tools ?? []
      }))
    : [];
  const objectTypes = (ontologyRegistry?.objectTypes ?? [])
    .filter((objectType) => !objectTypeId || objectType.id === objectTypeId);
  const actionTypes = (actionRegistry?.actionTypes ?? [])
    .filter((action) => actionVisibleInProject(action, projectId));
  const objects = objectTypes.map((objectType) => objectBinding(objectType, actionTypes, toolboxRecords, locale));
  const allBindings = objects.flatMap((object) => [...object.actions, ...object.toolboxes]);

  return {
    ok: true,
    kind: "workshop_bindings",
    generatedAt: nowIso(),
    objectTypeId,
    objects,
    summary: {
      objectTypes: objects.length,
      actions: objects.reduce((total, object) => total + object.actions.length, 0),
      toolboxes: objects.reduce((total, object) => total + object.toolboxes.length, 0),
      declared: allBindings.filter((binding) => binding.confidence === "declared").length,
      derived: allBindings.filter((binding) => binding.confidence === "derived").length,
      fallback: allBindings.filter((binding) => binding.confidence === "fallback").length
    },
    provenance: {
      providers: [
        ontologyRegistry ? "ontology" : "ontology:unavailable",
        actionRegistry ? "actions" : "actions:unavailable",
        toolboxRecords.length ? "tools" : "tools:unavailable"
      ],
      diagnostics: [
        ...(!ontologyRegistry ? ["Ontology registry unavailable; no object bindings were generated."] : []),
        ...(!actionRegistry ? ["Action registry unavailable; action bindings are empty."] : []),
        ...(!toolboxRecords.length ? ["Toolbox registry unavailable; toolbox bindings are empty."] : [])
      ]
    }
  };
}
