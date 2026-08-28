export function normalizeSingaporeMaritimeAuxiliarySourceContracts(value) {
  if (!Array.isArray(value)) throw new Error("canonical.auxiliarySourceContracts must be an array.");
  return value.map((entry, index) => {
    const label = `canonical.auxiliarySourceContracts[${index}]`;
    const contractId = requiredText(entry?.contractId, `${label}.contractId`);
    const expectedCount = Number(entry?.expectedCount);
    if (!Number.isSafeInteger(expectedCount) || expectedCount < 1) {
      throw new Error(`${label}.expectedCount must be a positive integer.`);
    }
    const configurationOwnerCounts = entry?.configurationOwnerCounts;
    if (!configurationOwnerCounts || typeof configurationOwnerCounts !== "object"
      || Array.isArray(configurationOwnerCounts)) {
      throw new Error(`${label}.configurationOwnerCounts must be an object.`);
    }
    const ownerCounts = Object.fromEntries(Object.entries(configurationOwnerCounts).map(([owner, count]) => {
      if (!owner.trim() || !Number.isSafeInteger(Number(count)) || Number(count) < 0) {
        throw new Error(`${label}.configurationOwnerCounts must contain non-negative integer counts.`);
      }
      return [owner, Number(count)];
    }));
    if (Object.values(ownerCounts).reduce((total, count) => total + count, 0) !== expectedCount) {
      throw new Error(`${label}.configurationOwnerCounts must sum to expectedCount.`);
    }
    const securityRequired = entry.securityRequired !== false;
    const allowedApiRoots = entry.allowedApiRoots === undefined
      ? []
      : requiredTextArray(entry.allowedApiRoots, `${label}.allowedApiRoots`);
    return {
      contractId,
      kind: requiredText(entry.kind, `${label}.kind`),
      runtime: requiredText(entry.runtime, `${label}.runtime`),
      expectedCount,
      allowedEndpointOrigins: requiredTextArray(entry.allowedEndpointOrigins, `${label}.allowedEndpointOrigins`),
      allowedApiRoots,
      allowedStatuses: requiredTextArray(entry.allowedStatuses, `${label}.allowedStatuses`),
      operationalUse: requiredText(entry.operationalUse, `${label}.operationalUse`),
      securityRequired,
      ...(securityRequired ? {
        securityPolicyId: requiredText(entry.securityPolicyId, `${label}.securityPolicyId`),
        requiredSecurityMarkings: requiredTextArray(entry.requiredSecurityMarkings, `${label}.requiredSecurityMarkings`)
      } : {
        securityPolicyId: null,
        requiredSecurityMarkings: []
      }),
      configurationOwnerCounts: ownerCounts
    };
  });
}

export function evaluateSingaporeMaritimeAuxiliarySources(projectSources, contracts, projectId) {
  const claimedSourceIds = new Set();
  const results = contracts.map((contract) => {
    const candidates = projectSources.filter((source) => {
      if (source.kind !== contract.kind || source.runtime !== contract.runtime) return false;
      let origin;
      try { origin = new URL(source.endpoint).origin; } catch { return false; }
      const projectBindings = (source.projectBindings ?? [])
        .filter((binding) => binding.projectId === projectId);
      return contract.allowedEndpointOrigins.includes(origin)
        && contract.allowedStatuses.includes(source.status)
        && (contract.allowedApiRoots.length === 0 || projectBindings.some((binding) =>
          contract.allowedApiRoots.includes(binding.configuration?.apiRoot)
        ))
        && (!contract.securityRequired || (
          source.security?.policyId === contract.securityPolicyId
          && contract.requiredSecurityMarkings.every((marking) => source.security?.markings?.includes(marking))
        ));
    });
    const ownerCounts = {};
    for (const source of candidates) {
      const bindings = (source.projectBindings ?? []).filter((binding) => binding.projectId === projectId);
      const owners = [...new Set(bindings.map((binding) => binding.configurationOwner).filter(Boolean))];
      if (owners.length !== 1) continue;
      ownerCounts[owners[0]] = (ownerCounts[owners[0]] ?? 0) + 1;
      claimedSourceIds.add(source.id);
    }
    return {
      contractId: contract.contractId,
      operationalUse: contract.operationalUse,
      expectedCount: contract.expectedCount,
      matchedSourceIds: candidates.map((source) => source.id),
      configurationOwnerCounts: ownerCounts,
      expectedConfigurationOwnerCounts: contract.configurationOwnerCounts,
      ok: candidates.length === contract.expectedCount
        && sameJson(ownerCounts, contract.configurationOwnerCounts)
    };
  });
  return {
    sourceIds: claimedSourceIds,
    results,
    ok: results.every((result) => result.ok)
  };
}

function requiredText(value, label) {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${label} must be a non-empty string.`);
  return value.trim();
}

function requiredTextArray(value, label) {
  if (!Array.isArray(value) || !value.length) throw new Error(`${label} must be a non-empty array.`);
  const values = value.map((item, index) => requiredText(item, `${label}[${index}]`));
  if (new Set(values).size !== values.length) throw new Error(`${label} must not contain duplicates.`);
  return values;
}

function sameJson(left, right) {
  return JSON.stringify(sortJson(left)) === JSON.stringify(sortJson(right));
}

function sortJson(value) {
  if (Array.isArray(value)) return value.map(sortJson);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sortJson(value[key])]));
  }
  return value;
}
