export type ActionParameterType =
  | "string"
  | "number"
  | "boolean"
  | "enum"
  | "file"
  | "attachment"
  | "media_reference"
  | "object_ref"
  | "interface_ref"
  | "object_type"
  | "struct"
  | "array";

export type ActionParameterInputMode = "user_input" | "multiple_choice" | "read_only";
export type ActionParameterVisibility = "visible" | "hidden";

export type ActionStructFieldType =
  | "boolean"
  | "date"
  | "double"
  | "geopoint"
  | "integer"
  | "long"
  | "string"
  | "timestamp";

export interface ActionStructParameterFieldDefinition {
  id: string;
  label: string;
  type: ActionStructFieldType;
  required: boolean;
  description?: string;
  min?: number;
  max?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
}

export interface ActionParameterConstraintsDefinition {
  min?: number;
  max?: number;
  minLength?: number;
  maxLength?: number;
  minItems?: number;
  maxItems?: number;
  pattern?: string;
  allowedValues?: string[];
}
