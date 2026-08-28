export function sourceWizardSuggestedName(sourceTypeId: string, sourceTypeName: string): string {
  if (sourceTypeId === "postgresql") return "Data Connection Training - Postgres";
  if (sourceTypeId === "amazon-s3") return "Data Connection Training - S3";
  return `${sourceTypeName} - ${new Date().toISOString()}`;
}

