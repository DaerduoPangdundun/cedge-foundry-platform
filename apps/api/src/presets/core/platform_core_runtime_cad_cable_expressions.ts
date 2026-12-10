/** Projects native expression evidence; never infers cable packaging or installed quantities. */
export function cadCableExpressionSummary(rows: Array<Record<string, string>>) {
  const groups = new Map<string, {expressionText: string; components: unknown[]; expressionConductorCount: number;
    occurrences: Set<string>; sources: Set<string>; handles: Set<string>; rawTexts: Set<string>}>();
  const unresolved = new Set<string>();
  for (const row of rows) {
    if (row.specKind !== "cable_core_section") continue;
    let evidence: Record<string, unknown>;
    try { evidence = JSON.parse(row.evidenceJson || "{}"); } catch { continue; }
    if (!evidence || typeof evidence !== "object") continue;
    const expression = evidence.cableExpression as Record<string, unknown> | undefined;
    const source = row.sourceEntityId || String(evidence.textEntityId || "");
    if (!source) continue;
    if (!expression || expression.status !== "parsed_literal_arithmetic") { unresolved.add(source); continue; }
    if (typeof expression.expressionText !== "string" || !Array.isArray(expression.components)
      || typeof expression.expressionConductorCount !== "number" || !Number.isFinite(expression.expressionConductorCount)
      || expression.expressionConductorCount <= 0 || expression.installedQuantity !== null
      || typeof expression.matchStart !== "number" || typeof expression.matchEnd !== "number") {
      unresolved.add(source); continue;
    }
    let componentCount = 0;
    const validComponents = expression.components.length > 0 && expression.components.every(component => {
      if (!component || typeof component !== "object") return false;
      const item = component as Record<string, unknown>;
      if (typeof item.conductorAreaMm2 !== "number" || !Number.isFinite(item.conductorAreaMm2) || item.conductorAreaMm2 <= 0
        || typeof item.expressionConductorCount !== "number" || !Number.isSafeInteger(item.expressionConductorCount) || item.expressionConductorCount <= 0) return false;
      componentCount += item.expressionConductorCount;
      return Number.isSafeInteger(componentCount);
    });
    if (!validComponents || componentCount !== expression.expressionConductorCount) { unresolved.add(source); continue; }
    const key = JSON.stringify([expression.expressionText, expression.components, expression.expressionConductorCount]);
    let group = groups.get(key);
    if (!group) {
      group = {expressionText: expression.expressionText, components: expression.components,
        expressionConductorCount: expression.expressionConductorCount, occurrences: new Set(), sources: new Set(), handles: new Set(), rawTexts: new Set()};
      groups.set(key, group);
    }
    group.occurrences.add(JSON.stringify([source, expression.matchStart, expression.matchEnd]));
    group.sources.add(source); group.handles.add(row.sourceHandle || String(evidence.textHandle || ""));
    group.rawTexts.add(row.rawText || String(evidence.rawText || ""));
  }
  return {
    authority: "native_literal_arithmetic_only", installedQuantity: null, routeLengthM: null,
    physicalCableCount: null, coresPerPhysicalCable: null,
    sourceAnnotationCount: new Set([...unresolved, ...[...groups.values()].flatMap(group => [...group.sources])]).size,
    expressionOccurrenceCount: [...groups.values()].reduce((total, group) => total + group.occurrences.size, 0),
    unresolvedSourceCount: unresolved.size,
    groups: [...groups.values()].map(group => ({expressionText: group.expressionText,
      components: group.components, expressionConductorCount: group.expressionConductorCount,
      expressionOccurrencesInReturnedRows: group.occurrences.size, annotationSourceCount: group.sources.size,
      sourceHandles: [...group.handles].filter(Boolean).sort(), rawTexts: [...group.rawTexts].filter(Boolean).sort()})),
    instruction: "Use native expression arithmetic directly. Duplicate component rows from one annotation do not multiply its expression. Expression conductor count does NOT establish cores per physical cable or a multi-core cable assembly; cable packaging remains unknown. Counts describe expressions in returned rows, not installed cables, circuits or route length. Diameter symbols alone do not distinguish inside, outside or nominal diameter; verify the legend."
  };
}
