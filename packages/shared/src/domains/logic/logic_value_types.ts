import type { LocalizedText } from "../../ontology.js";

export type LogicValueType =
  | "string"
  | "number"
  | "double"
  | "float"
  | "integer"
  | "long"
  | "short"
  | "array"
  | "list"
  | "set"
  | "map"
  | "range"
  | "boolean"
  | "date"
  | "timestamp"
  | "object"
  | "object_set"
  | "action_proposal"
  | "media"
  | "void";

export interface LogicStructFieldDefinition {
  id: string;
  name: string;
  type: LogicValueType;
  required?: boolean;
  description?: LocalizedText;
  elementType?: LogicValueType;
  mapValueType?: LogicValueType;
  rangeValueType?: LogicValueType;
}

export interface LogicParameterDefinition {
  id: string;
  label: LocalizedText;
  type: LogicValueType;
  required: boolean;
  description?: LocalizedText;
  objectTypeId?: string;
  structFields?: LogicStructFieldDefinition[];
  elementType?: LogicValueType;
  mapValueType?: LogicValueType;
  rangeValueType?: LogicValueType;
}
