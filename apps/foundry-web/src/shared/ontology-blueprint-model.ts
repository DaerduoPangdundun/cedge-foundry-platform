export type OntologyBlueprintDraft = {
  id: string;
  title: string;
  payload: Record<string, unknown> & {
    links: Array<Record<string, unknown> & { id: string }>;
    importOperations: Record<string, string[]> & { updatedLinkTypeIds: string[] };
  };
};
