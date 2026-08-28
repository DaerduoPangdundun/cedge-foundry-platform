import { checkPostgresSchemaToolCore } from './persistence_schema_tool_core_checks.mjs';
import { checkPostgresSchemaToolOperations } from './persistence_schema_tool_operations_checks.mjs';
import { checkPostgresSchemaToolPackage } from './persistence_schema_tool_package_checks.mjs';
import { checkPostgresSchemaToolPerformance } from './persistence_schema_tool_performance_checks.mjs';
import { checkPostgresSchemaToolPitrSchedule } from './persistence_schema_tool_pitr_schedule_checks.mjs';
import { checkPostgresSchemaToolScheduler } from './persistence_schema_tool_scheduler_checks.mjs';

export async function checkPostgresSchemaTool(root, errors) {
  await checkPostgresSchemaToolCore(root, errors);
  await checkPostgresSchemaToolOperations(root, errors);
  await checkPostgresSchemaToolPerformance(root, errors);
  await checkPostgresSchemaToolScheduler(root, errors);
  await checkPostgresSchemaToolPitrSchedule(root, errors);
  await checkPostgresSchemaToolPackage(root, errors);
}
