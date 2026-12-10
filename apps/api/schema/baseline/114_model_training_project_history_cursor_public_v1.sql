-- Model Studio reads project history across all statuses in descending cursor order.
create index platform_executions_model_training_project_cursor_idx
  on public.platform_executions (organization_id, space_id, namespace, project_id, updated_at desc, execution_id desc)
  where project_id is not null and kind_id = 'platform.model-studio.training-job';
