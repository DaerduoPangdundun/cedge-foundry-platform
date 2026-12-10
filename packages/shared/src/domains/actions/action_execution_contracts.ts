import type { OntologyObjectTypeId } from "../../ontology.js";

export type ActionWebhookOutputType =
  | "string"
  | "integer"
  | "long"
  | "double"
  | "boolean"
  | "date"
  | "timestamp"
  | "json";

/** Immutable response contract used by later Action rules. */
export interface ActionWebhookOutputDefinition {
  id: string;
  path: string[];
  type: ActionWebhookOutputType;
  required: boolean;
}

export interface ActionDataConnectionExecutorBinding {
  sourceTypeId: string;
  sourceId: string;
  objectRef: string;
  action: "create" | "update";
  /** Required for create writes so canonical connector IDs can be typed and audited. */
  createdObjectTypeId?: OntologyObjectTypeId;
  /** Internal marker for the only supported current object storage generation. */
  objectStorageVersion?: "osv2";
  /** Requires a connector that writes to an isolated branch overlay, never main. */
  branchWritebackSupported?: true;
  recordIdParameterId?: string;
  expectedRevisionParameterId?: string;
  /** Multi-record update revision parameter keyed by the object-reference parameter it protects. */
  expectedRevisionParameterIdsByObjectParameterId?: Record<string, string>;
  /** Explicitly acknowledges that connectors may complete only part of a multi-record request. */
  multiRecordWriteMode?: "partial_with_reconciliation";
}
