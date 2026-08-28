import { isPlatformRouteContributionSource } from "./platform_feature_check_helpers.mjs";

function sourceWithoutComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "");
}

export function checkSystemServiceSourceNeutrality(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/core/runtime/platform_runtime_services.ts") {
    for (const token of ["bom(", "largestDocuments("]) {
      if (source.includes(token)) {
        errors.push(`${file}: PlatformSystemService must stay source-neutral; move ${token} behind object services or source plugin routes`);
      }
    }
    return;
  }
  if (file === "apps/api/src/routes/system.ts") {
    for (const route of ["/api/bom", "/api/largest-documents"]) {
      if (new RegExp(`["']${route.replace("/", "\\/")}["']`).test(source)) {
        errors.push(`${file}: core.system routes must not expose source/domain-specific route ${route}`);
      }
    }
    return;
  }
  if (
    file === "apps/api/src/presets/platform_minimal_runtime.ts" ||
    file === "apps/api/src/presets/platform_core_runtime_services.ts"
  ) {
    for (const token of ["bom:", "largestDocuments:"]) {
      if (source.includes(token)) {
        errors.push(`${file}: source-neutral runtime must not implement PLM/document placeholders on core.system (${token})`);
      }
    }
  }
}

export function checkQualityPluginBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/core/runtime/platform_runtime_services.ts") {
    for (const token of ["PlatformQualityService", "quality?:", "#shared/quality"]) {
      if (source.includes(token)) {
        errors.push(`${file}: CAPA/QMS must not be part of the platform runtime service contract (${token})`);
      }
    }
    return;
  }
  if (file === "apps/api/src/core/runtime/runtime_capabilities.ts") {
    for (const token of ['"quality.capa"', 'service: "quality"']) {
      if (source.includes(token)) {
        errors.push(`${file}: quality/CAPA capability must be contributed by a domain/source plugin, not platform service capabilities`);
      }
    }
    return;
  }
  if (isPlatformRouteContributionSource(file)) {
    for (const token of ["handleQualityRoutes", 'serviceRoute("quality.capa"']) {
      if (source.includes(token)) {
        errors.push(`${file}: /api/quality routes must be plugin-contributed, not platform service routes`);
      }
    }
    return;
  }
}

export function checkGovernedWriteBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/core/runtime/platform_runtime_services.ts") {
    if (source.includes("PlatformProposalService")) {
      errors.push(`${file}: governed write contracts must stay split; do not reintroduce PlatformProposalService`);
    }
    if (source.includes("proposals?:")) {
      errors.push(`${file}: PlatformRuntimeServices must use writeProposals/writeDryRuns/writeExecutions, not proposals`);
    }
    for (const contract of ["PlatformWriteProposalService", "PlatformWriteDryRunService", "PlatformWriteExecutionService"]) {
      if (!source.includes(contract)) {
        errors.push(`${file}: missing split governed write contract ${contract}`);
      }
    }
    return;
  }
  if (file === "apps/api/src/core/runtime/runtime_capabilities.ts") {
    for (const capability of ['"write.proposals"', '"write.dry-runs"', '"write.executions"']) {
      if (!source.includes(capability)) {
        errors.push(`${file}: missing split governed write capability ${capability}`);
      }
    }
    if (source.includes('service: "proposals"')) {
      errors.push(`${file}: write capabilities must not map to the old proposals service`);
    }
    return;
  }
  if (isPlatformRouteContributionSource(file)) {
    if (!source.includes("governedWriteRoute")) {
      errors.push(`${file}: governed write routes must be composed from split write services`);
    }
    if (source.includes('serviceRoute("write.proposals"')) {
      errors.push(`${file}: governed write routes must not mount only the proposal service`);
    }
    for (const token of ['runtimeCapabilityService(runtime, "core.actions", "actions")', 'runtimeCapabilityService(runtime, "core.objects", "objects")']) {
      if (!source.includes(token)) {
        errors.push(`${file}: governed write routes must receive action/object services for saved ObjectSet target propagation (${token})`);
      }
    }
    return;
  }
  if (file === "apps/api/src/routes/governed_write.ts") {
    for (const contract of [
      "PlatformWriteProposalService",
      "PlatformWriteDryRunService",
      "PlatformWriteExecutionService",
      "PlatformActionService",
      "PlatformObjectService",
      "prepareGovernedWriteProposalRequest",
      "routeObjectSetPrincipal"
    ]) {
      if (!source.includes(contract)) {
        errors.push(`${file}: governed write route must delegate validated action target propagation through the write proposal request service (${contract})`);
      }
    }
    for (const contract of [
      "validateActionTarget",
      "savedObjectSetTargetPolicy",
      "targetValidation = await",
      "executionTarget: targetValidation.executionTarget"
    ]) {
      if (source.includes(contract)) {
        errors.push(`${file}: governed write route must not inline action target validation or enrichment (${contract})`);
      }
    }
  }
  if (file === "apps/api/src/actions/proposals/write_proposal_request_service.ts") {
    for (const contract of [
      "validateActionTarget",
      "targetValidation",
      "savedObjectSetTargetPolicy",
      "requireSavedObjectSet",
      "targetPolicy",
      "executionTarget: targetValidation.executionTarget"
    ]) {
      if (!source.includes(contract)) {
        errors.push(`${file}: governed write proposal request service must propagate validated action targets (${contract})`);
      }
    }
  }
  if (file === "apps/api/src/core/runtime/runtime_env.ts") {
    for (const token of [
      "PLATFORM_REQUIRE_SAVED_OBJECT_SET_TARGETS",
      "PLATFORM_REQUIRE_SAVED_OBJECT_SET_TARGETS",
      "savedObjectSetTargetPolicy",
      "savedObjectSetTargetsRequired",
      "realWritesEnabled",
      "configuredValue",
      "required_default",
      "PLATFORM_REQUIRE_FOUNDRY_CONFIG_APPROVAL_POLICY",
      "PLATFORM_REQUIRE_FOUNDRY_CONFIG_APPROVAL_POLICY",
      "foundryConfigApprovalPolicyDefaults",
      "PLATFORM_FOUNDRY_CONFIG_APPROVAL_TTL_SECONDS",
      "PLATFORM_FOUNDRY_CONFIG_SOURCE_RUNTIME_ID",
      "PLATFORM_FOUNDRY_CONFIG_TARGET_RUNTIME_ID",
      "PLATFORM_FOUNDRY_CONFIG_ENVIRONMENT"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: runtime env must expose production enforcement policy flags (${token})`);
      }
    }
  }
  if (file === "packages/shared/src/actions.ts") {
    for (const token of [
      "savedObjectSetId?: string",
      "executionTarget?: ActionExecutionTarget",
      "targetValidation?: ActionTargetValidationResult"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: governed write proposal/dry-run/execute contracts must carry validated execution targets (${token})`);
      }
    }
  }
}

export function checkSdkSourceNeutrality(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "packages/sdk/src/index.ts") {
    for (const token of [
      "#shared/quality",
      "#shared/plm",
      "#shared/windchill",
      "Capa",
      "CAPA",
      "Qms",
      "QMS",
      "liveWindchill",
      "windchillContext",
      "runCapa",
      "/api/quality"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: root PlatformClient SDK must stay source-neutral; move ${token} to a domain/source SDK entry`);
      }
    }
  }
}
