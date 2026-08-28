import { sourceWithoutComments } from './platform_feature_check_helpers.mjs';
import { checkDataConnectionConnectorBoundaries } from './platform_feature_data_connection_connector_checks.mjs';
import { checkDataConnectionCoreBoundaries } from './platform_feature_data_connection_core_checks.mjs';
import { checkDataConnectionFrontendBoundaries } from './platform_feature_data_connection_frontend_checks.mjs';
import { checkDataConnectionRuntimeBoundaries } from './platform_feature_data_connection_runtime_checks.mjs';

export function checkDataConnectionSchemaPreviewBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  checkDataConnectionCoreBoundaries(file, source, errors);
  checkDataConnectionConnectorBoundaries(file, source, errors);
  checkDataConnectionRuntimeBoundaries(file, source, errors);
  checkDataConnectionFrontendBoundaries(file, source, errors);
}
