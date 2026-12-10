import type { ProjectResourceBinding } from "./types";

export type OntologyAuxiliaryUsageRow = {
  id: string;
  icon: string;
  kind: string;
  label: string;
  detail: string;
  references: string[];
  href?: string;
  target?: {
    type: "objectType" | "link" | "ontologyInterface" | "ontologySharedProperty" | "ontologyValueType" | "ontologyCodeRepository";
    id: string;
    binding?: ProjectResourceBinding;
  };
};

export type OntologyAuxiliaryUsageModel = {
  rows: OntologyAuxiliaryUsageRow[];
  stats: Array<{ id: string; label: string; value: string }>;
  summary: string;
};
