import type { OntologyCreateKind } from "./types";

export type OntologyAuxiliaryResourceEditorKind = Extract<OntologyCreateKind, "linkType" | "sharedProperty" | "group" | "interface" | "valueType" | "ontologyCode">;

export type OntologyLinkEditorJoinMethod = "foreign_key" | "dataset" | "object_type" | "registry_native";

export type OntologyAuxiliaryResourceDraft = {
  kind: OntologyAuxiliaryResourceEditorKind;
  id: string;
  title: string;
  payload: Record<string, unknown>;
};
