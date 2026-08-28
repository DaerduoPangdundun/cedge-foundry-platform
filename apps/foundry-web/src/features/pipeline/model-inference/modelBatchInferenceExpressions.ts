import type { MessageKey } from "../../../i18n";
import type { ModelInputParameter } from "./modelBatchInferenceModel";

export type ModelExpressionOption = {
  id: string;
  labelKey: MessageKey;
};

export const stringExpressionOptions: ModelExpressionOption[] = [
  { id: "array-element", labelKey: "pipeline.modelInference.expression.arrayElement" },
  { id: "array-maximum", labelKey: "pipeline.modelInference.expression.arrayMaximum" },
  { id: "array-minimum", labelKey: "pipeline.modelInference.expression.arrayMinimum" },
  { id: "base64-decode", labelKey: "pipeline.modelInference.expression.base64Decode" },
  { id: "base64-encode", labelKey: "pipeline.modelInference.expression.base64Encode" },
  { id: "case", labelKey: "pipeline.modelInference.expression.case" },
  { id: "cast", labelKey: "pipeline.modelInference.expression.cast" },
  { id: "translate", labelKey: "pipeline.modelInference.expression.translate" },
  { id: "cipher-decrypt", labelKey: "pipeline.modelInference.expression.cipherDecrypt" },
  { id: "cipher-encrypt", labelKey: "pipeline.modelInference.expression.cipherEncrypt" },
  { id: "cipher-hash", labelKey: "pipeline.modelInference.expression.cipherHash" }
];

export const numericExpressionOptions: ModelExpressionOption[] = [
  { id: "absolute-value", labelKey: "pipeline.modelInference.expression.absoluteValue" },
  { id: "add-numbers", labelKey: "pipeline.modelInference.expression.addNumbers" },
  { id: "arccos", labelKey: "pipeline.modelInference.expression.arccos" },
  { id: "arcsin", labelKey: "pipeline.modelInference.expression.arcsin" },
  { id: "arctan", labelKey: "pipeline.modelInference.expression.arctan" },
  { id: "arctan2", labelKey: "pipeline.modelInference.expression.arctan2" },
  { id: "area", labelKey: "pipeline.modelInference.expression.area" },
  { id: "array-element", labelKey: "pipeline.modelInference.expression.arrayElement" },
  { id: "array-maximum", labelKey: "pipeline.modelInference.expression.arrayMaximum" },
  { id: "array-minimum", labelKey: "pipeline.modelInference.expression.arrayMinimum" },
  { id: "haversine", labelKey: "pipeline.modelInference.expression.haversine" }
];

export function expressionOptionsForModelParameter(parameter: ModelInputParameter | null): ModelExpressionOption[] {
  return parameter?.type === "String" ? stringExpressionOptions : numericExpressionOptions;
}
