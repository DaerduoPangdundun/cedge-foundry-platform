export function record(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

export function records(value) {
  return Array.isArray(value) ? value.map(record) : [];
}

export function text(value) {
  return typeof value === "string" ? value.trim() : "";
}

export function objectId(value) {
  const item = record(value);
  return text(item.objectId) || text(item.id);
}

export function selectObjectVisibilityDifference(pagesByType, preferredObjectTypeId = "") {
  const candidates = [];
  for (const [objectTypeId, pages] of Object.entries(record(pagesByType))) {
    if (preferredObjectTypeId && objectTypeId !== preferredObjectTypeId) continue;
    const a = record(record(pages).a);
    const b = record(record(pages).b);
    const aRecords = records(a.records);
    const bRecords = records(b.records);
    const aIds = new Set(aRecords.map(objectId).filter(Boolean));
    const bIds = new Set(bRecords.map(objectId).filter(Boolean));
    const onlyA = aRecords.find((item) => !bIds.has(objectId(item)));
    const onlyB = bRecords.find((item) => !aIds.has(objectId(item)));
    const difference = Math.abs(Number(a.total ?? aRecords.length) - Number(b.total ?? bRecords.length));
    candidates.push({
      objectTypeId,
      difference,
      aTotal: Number(a.total ?? aRecords.length),
      bTotal: Number(b.total ?? bRecords.length),
      ...(onlyA ? { visibleTo: "a", hiddenFrom: "b", hiddenRecord: onlyA } : {}),
      ...(onlyB ? { visibleTo: "b", hiddenFrom: "a", hiddenRecord: onlyB } : {})
    });
  }
  return candidates
    .filter((candidate) => candidate.difference > 0 && candidate.hiddenRecord)
    .sort((left, right) => right.difference - left.difference || left.objectTypeId.localeCompare(right.objectTypeId))[0];
}

export function findPropertyRedaction(pagesByType, preferredObjectTypeId = "") {
  const typeEntries = Object.entries(record(pagesByType));
  for (const [objectTypeId, pages] of typeEntries) {
    if (preferredObjectTypeId && objectTypeId !== preferredObjectTypeId) continue;
    const aRecords = records(record(record(pages).a).records);
    const bById = new Map(records(record(record(pages).b).records).map((item) => [objectId(item), item]));
    for (const aRecord of aRecords) {
      const id = objectId(aRecord);
      const bRecord = bById.get(id);
      if (!id || !bRecord) continue;
      const aProperties = record(aRecord.properties);
      const bProperties = record(bRecord.properties);
      const keys = [...new Set([...Object.keys(aProperties), ...Object.keys(bProperties)])].sort();
      const differentKeys = keys.filter((key) => JSON.stringify(aProperties[key]) !== JSON.stringify(bProperties[key]));
      if (differentKeys.length) return { objectTypeId, objectId: id, differentKeys };
    }
  }
  return undefined;
}

export function selectTraversal(links, objectTypeId, configuredLinkTypeId = "", configuredDirection = "") {
  const candidates = records(links).filter((link) => !configuredLinkTypeId || text(link.id) === configuredLinkTypeId);
  for (const link of candidates) {
    if (text(link.from) === objectTypeId && (!configuredDirection || configuredDirection === "outgoing")) {
      return { linkTypeId: text(link.id), direction: "outgoing" };
    }
    if (text(link.to) === objectTypeId && (!configuredDirection || configuredDirection === "incoming")) {
      return { linkTypeId: text(link.id), direction: "incoming" };
    }
  }
  return undefined;
}

export function assertActorScopedHistory(items, ownUserId, label) {
  const rows = records(items);
  const leaked = rows.filter((item) => {
    const actor = text(item.actor) || text(item.actorId);
    return actor && actor !== ownUserId;
  });
  if (leaked.length) throw new Error(`${label} disclosed ${leaked.length} row(s) owned by the other acceptance user`);
  const ownRows = rows.filter((item) => text(item.actor) === ownUserId || text(item.actorId) === ownUserId);
  return { total: rows.length, ownRows: ownRows.length };
}
