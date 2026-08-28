export type OntologyAuxiliaryUsageRow = {
  id: string;
  icon: string;
  kind: string;
  label: string;
  detail: string;
  references: string[];
  target?: {
    type: "objectType";
    id: string;
  };
};

export type OntologyAuxiliaryUsageModel = {
  rows: OntologyAuxiliaryUsageRow[];
  stats: Array<{ id: string; label: string; value: string }>;
  summary: string;
};
