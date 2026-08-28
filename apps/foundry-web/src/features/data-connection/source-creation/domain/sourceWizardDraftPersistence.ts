import type {
  SourceProjectMode,
  SourceProjectPickerItem,
  SourceSetupCredentialModeId,
  SourceWizardStepId
} from "./sourceCreationModel";

const DRAFT_VERSION = 5;
const STORAGE_KEY_PREFIX = "foundry:data-connection:source-wizard-draft";
const SENSITIVE_FIELD_PATTERN = /password|secret|token|credential|private|certificate|key/i;

export interface SourceWizardDraftSnapshot {
  connectionFieldValues: Record<string, string>;
  credentialMode: SourceSetupCredentialModeId;
  projectId: string | null;
  projectMode: SourceProjectMode;
  savedAt: string;
  selectedProjectId: string;
  sourceName: string;
  sourceNameEdited: boolean;
  sourceTypeId: string;
  step: SourceWizardStepId;
  version: typeof DRAFT_VERSION;
}

export interface SourceWizardDraftSnapshotRequest
  extends Omit<SourceWizardDraftSnapshot, "connectionFieldValues" | "savedAt" | "version"> {
  connectionFieldValues: Record<string, string>;
  now?: Date;
}

export function sourceWizardDraftStorageKey({
  projectId,
  sourceTypeId
}: {
  projectId: string | null;
  sourceTypeId: string;
}): string {
  return `${STORAGE_KEY_PREFIX}:${projectId || "workspace"}:${sourceTypeId}`;
}

export function createSourceWizardDraftSnapshot(
  request: SourceWizardDraftSnapshotRequest
): SourceWizardDraftSnapshot {
  return {
    connectionFieldValues: safeConnectionFieldValues(request.connectionFieldValues),
    credentialMode: request.credentialMode,
    projectId: request.projectId,
    projectMode: request.projectMode,
    savedAt: (request.now ?? new Date()).toISOString(),
    selectedProjectId: request.selectedProjectId,
    sourceName: request.sourceName,
    sourceNameEdited: request.sourceNameEdited,
    sourceTypeId: request.sourceTypeId,
    step: request.step,
    version: DRAFT_VERSION
  };
}

export function sourceWizardDraftSelectedProject(
  draft: SourceWizardDraftSnapshot,
  projects: SourceProjectPickerItem[]
): SourceProjectPickerItem | null {
  return projects.find((project) => project.id === draft.selectedProjectId) ?? null;
}

function safeConnectionFieldValues(values: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(values)
      .filter(([name, value]) => !SENSITIVE_FIELD_PATTERN.test(name) && value.trim().length > 0)
  );
}

export function normalizeSourceWizardDraftSnapshot(value: unknown): SourceWizardDraftSnapshot | null {
  if (!value || typeof value !== "object") return null;
  const draft = value as Partial<SourceWizardDraftSnapshot>;
  if (draft.version !== DRAFT_VERSION) return null;
  if (typeof draft.sourceTypeId !== "string" || !draft.sourceTypeId) return null;
  if (typeof draft.selectedProjectId !== "string" || !draft.selectedProjectId) return null;
  if (typeof draft.savedAt !== "string" || Number.isNaN(Date.parse(draft.savedAt))) return null;
  return draft as SourceWizardDraftSnapshot;
}
