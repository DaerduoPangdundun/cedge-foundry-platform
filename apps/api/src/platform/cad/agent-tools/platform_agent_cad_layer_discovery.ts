/** Preserve exact query terms from sealed evidence; no professional classification. */
export function cadLayerDiscoveryForModel(value: Record<string, unknown>) {
  const names: string[] = [];
  const seen = new Set<string>();
  const add = (name: unknown) => {
    if (typeof name === "string" && name.length > 0 && !seen.has(name)) {
      seen.add(name); names.push(name);
    }
  };
  if (Array.isArray(value.semanticProfile)) {
    for (const profile of value.semanticProfile) {
      if (profile && Array.isArray(profile.layerProfiles)) {
        for (const row of profile.layerProfiles) add(row?.layer);
      }
    }
  }
  if (Array.isArray(value.layers)) for (const row of value.layers) add(row?.name);
  const selected: string[] = [];
  for (const name of names) {
    if (JSON.stringify([...selected, name]).length > 1_200) break;
    selected.push(name);
  }
  return {
    source: "sealed_inspection_layer_names",
    namesJson: JSON.stringify(selected),
    sourceUniqueNames: names.length,
    includedNames: selected.length,
    omittedNames: names.length - selected.length,
    drawingWideCompletenessEstablished: false,
    instruction: "Exact source layer names for further query_evidence filters. This bounded discovery index is not equipment classification or quantity. An omitted name does not establish absence."
  };
}
