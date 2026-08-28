export function bindSimulationLaunchToLiveProfile(templateValue, capabilitiesValue) {
  const template = requiredRecord(templateValue, "Simulation launch asset");
  if (template.schemaVersion !== "platform.simulation-launch/v1") {
    throw new Error("publication requires a platform.simulation-launch/v1 asset");
  }
  const profiles = Array.isArray(capabilitiesValue?.profiles)
    ? capabilitiesValue.profiles.filter((profile) => profile?.status === "ready" && profile.profileId === template.profileId)
    : [];
  if (profiles.length !== 1) {
    throw new Error(`expected exactly one ready Simulation Profile for ${template.profileId}; found ${profiles.length}`);
  }
  const profile = profiles[0];
  if (!/^sha256:[a-f0-9]{64}$/u.test(profile.manifestDigest ?? "")) {
    throw new Error(`Simulation Profile ${template.profileId} has no valid manifestDigest`);
  }
  const actionTypeIds = Array.isArray(profile.allowedActionTypeIds)
    ? [...new Set(profile.allowedActionTypeIds.filter((value) => typeof value === "string" && value.trim()))].sort()
    : [];
  const evidenceOnly = template.proposal?.create === false;
  if (evidenceOnly) assertEvidenceOnlyShadowLaunch(template);
  else if (actionTypeIds.length === 0) {
    throw new Error(`Proposal-producing Simulation Profile ${template.profileId} has no governed ActionTypes`);
  }
  const binding = {
    schemaVersion: "platform.simulation-profile-binding/v1",
    profileId: profile.profileId,
    ...(typeof profile.profileVersion === "string" ? { profileVersion: profile.profileVersion } : {}),
    ...(typeof profile.exchange?.inputSchemaVersions?.[0] === "string"
      ? { inputSchemaVersion: profile.exchange.inputSchemaVersions[0] }
      : {}),
    ...(Array.isArray(profile.exchange?.projectionSchemaVersions)
      ? { acceptedProjectionSchemaVersions: [...profile.exchange.projectionSchemaVersions] }
      : {}),
    actionTypeIds,
    manifestDigest: profile.manifestDigest
  };
  const bound = structuredClone(template);
  const transportBody = requiredRecord(bound.bootstrap?.body, "bootstrap.body");
  const logicalBody = bound.bootstrap?.path === "/api/simulations/exchanges/jobs"
    ? requiredRecord(transportBody.exchange, "bootstrap.body.exchange")
    : transportBody;
  bindBootstrapBody(logicalBody, binding, "bootstrap.body", evidenceOnly);
  if (bound.comparison?.mode === "scenario_delta") {
    bindBootstrapBody(bound.comparison?.baseline?.body, binding, "comparison.baseline.body", false);
  }
  return bound;
}

export function assertEvidenceOnlyShadowLaunch(templateValue) {
  const template = requiredRecord(templateValue, "Simulation launch asset");
  const bootstrap = requiredRecord(template.bootstrap, "bootstrap");
  const transportBody = requiredRecord(bootstrap.body, "bootstrap.body");
  const body = bootstrap.path === "/api/simulations/exchanges/jobs"
    ? requiredRecord(transportBody.exchange, "bootstrap.body.exchange")
    : transportBody;
  const governance = requiredRecord(body.governance, "bootstrap.body.governance");
  if (!["/api/simulations/exchanges/runs", "/api/simulations/exchanges/jobs"].includes(bootstrap.path)) {
    throw new Error("evidence-only launch must use a governed exchange endpoint");
  }
  if (governance.mode !== "shadow" || governance.externalWrites !== false) {
    throw new Error("evidence-only launch must be shadow-only with externalWrites=false");
  }
  if (template.proposal?.create !== false) {
    throw new Error("evidence-only launch must explicitly declare proposal.create=false");
  }
}

function bindBootstrapBody(bodyValue, binding, label, evidenceOnly) {
  const body = requiredRecord(bodyValue, label);
  if (!evidenceOnly && (!body.ontologyBindings || typeof body.ontologyBindings !== "object" || Array.isArray(body.ontologyBindings))) {
    throw new Error(`${label}.ontologyBindings is required before governed Proposal publication`);
  }
  body.simulationBinding = structuredClone(binding);
}

function requiredRecord(value, field) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${field} must be an object`);
  return value;
}
