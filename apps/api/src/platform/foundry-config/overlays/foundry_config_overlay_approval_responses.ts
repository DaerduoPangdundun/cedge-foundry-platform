import type {
  FoundryConfigOntologyOverlayApprovalRecord,
  FoundryConfigOntologyOverlayApprovalResponse,
  FoundryConfigOntologyOverlayImportRequest,
  FoundryConfigValidationContext
} from "../contracts/foundry_config_types.js";
import { previewFoundryConfigOntologyOverlayImport } from "./foundry_config_overlay_imports.js";
import { requiredFoundryConfigActor } from "../drafts/foundry_config_draft_model.js";
import {
  createFoundryConfigOntologyOverlayApprovalRecord,
  validateFoundryConfigOntologyOverlayApprovalPolicyRequest
} from "./foundry_config_overlay_approvals.js";

export type FoundryConfigOntologyOverlayApprovalPreparation =
  | {
      ok: false;
      response: FoundryConfigOntologyOverlayApprovalResponse;
    }
  | {
      ok: true;
      approval: FoundryConfigOntologyOverlayApprovalRecord;
      approvedEvent: Record<string, unknown>;
      response: FoundryConfigOntologyOverlayApprovalResponse;
    };

export async function prepareFoundryConfigOntologyOverlayApproval(
  request: FoundryConfigOntologyOverlayImportRequest | unknown = {},
  context: FoundryConfigValidationContext = {}
): Promise<FoundryConfigOntologyOverlayApprovalPreparation> {
  const body = isRecord(request) ? request : {};
  const approvedAt = nowIso();
  const approvedBy = requiredFoundryConfigActor(
    stringValue(body.approvedBy),
    "ontology overlay approval"
  );
  const preview = await previewFoundryConfigOntologyOverlayImport({
    ...body,
    requireSignature: true
  }, context);
  const policy = validateFoundryConfigOntologyOverlayApprovalPolicyRequest(body);
  if (!preview.ok || policy.errors.length) {
    return {
      ok: false,
      response: {
        ok: false,
        kind: "foundry_config_ontology_overlay_approval",
        approvedAt,
        approvedBy,
        preview,
        errors: uniqueStrings([...preview.errors, ...policy.errors]),
        warnings: uniqueStrings([...preview.warnings, ...policy.warnings])
      }
    };
  }

  const approval = createFoundryConfigOntologyOverlayApprovalRecord(preview, body, approvedAt, approvedBy);
  return {
    ok: true,
    approval,
    approvedEvent: {
      event: "ontology_overlays.approved",
      approvalId: approval.approvalId,
      actor: approvedBy,
      artifact: approval.artifact,
      diff: approval.preview.diff
    },
    response: {
      ok: true,
      kind: "foundry_config_ontology_overlay_approval",
      approvedAt,
      approvedBy,
      approval,
      preview,
      errors: [],
      warnings: preview.warnings
    }
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function nowIso(): string {
  return new Date().toISOString();
}

function uniqueStrings(values: string[]): string[] {
  return Array.from(new Set(values.filter((value) => value.trim()).map((value) => value.trim())));
}
