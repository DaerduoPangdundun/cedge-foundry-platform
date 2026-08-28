import { checkPostgresSchemaToolQueryPlans } from "./persistence_schema_tool_query_plan_checks.mjs";
import { checkPostgresSchemaToolScale } from "./persistence_schema_tool_scale_checks.mjs";

export async function checkPostgresSchemaToolPerformance(root, errors) {
  await checkPostgresSchemaToolScale(root, errors);
  await checkPostgresSchemaToolQueryPlans(root, errors);
}
