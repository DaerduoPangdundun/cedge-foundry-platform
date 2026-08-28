import type { OntologyCreateKind } from "./types";

export type OntologyAuxiliaryResourceEditorKind = Extract<OntologyCreateKind, "linkType" | "sharedProperty" | "group" | "interface" | "valueType" | "ontologyCode">;

export type OntologyAuxiliaryResourceDraft = {
  kind: OntologyAuxiliaryResourceEditorKind;
  id: string;
  title: string;
  payload: Record<string, unknown>;
};
