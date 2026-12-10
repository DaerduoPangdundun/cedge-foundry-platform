import type { DeveloperApplicationService, CreateDeveloperApplicationServiceOptions } from "./contracts/developer_application_contract.js";
import { createDeveloperApplicationRuntime } from "./runtime/developer_application_runtime.js";
import { createDeveloperApplicationSelectionValidator } from "./validation/developer_application_selection_validation.js";
import { createDeveloperApplicationTokenOperations } from "./authorization/developer_application_tokens.js";
import { createDeveloperApplicationLifecycleOperations } from "./lifecycle/developer_application_lifecycle.js";
import { createDeveloperApplicationAuthorizationClientOperations } from "./authorization/developer_application_clients.js";
import { createDeveloperApplicationSdkOperations } from "./sdk/developer_application_sdk.js";
import { createDeveloperApplicationHostingOperations } from "./hosting/developer_application_hosting.js";
import { createDeveloperApplicationBindingOperations } from "./bindings/developer_application_bindings.js";

export type { DeveloperApplicationAccessContext, DeveloperApplicationService, CreateDeveloperApplicationServiceOptions } from "./contracts/developer_application_contract.js";
export type { DeveloperApplicationExecutionAuthorityReference } from "./developer_application_execution_authority.js";
export { DeveloperApplicationError } from "./developer_application_error.js";

/** Assemble the domain operations with one tenant-aware persistence and locking boundary. */
export function createDeveloperApplicationService(options: CreateDeveloperApplicationServiceOptions): DeveloperApplicationService {
  const runtime = createDeveloperApplicationRuntime(options);
  const validateSelection = createDeveloperApplicationSelectionValidator(runtime, options);
  const tokens = createDeveloperApplicationTokenOperations(runtime, options);
  const service: DeveloperApplicationService = {
    ...createDeveloperApplicationLifecycleOperations(runtime, options),
    ...createDeveloperApplicationAuthorizationClientOperations(runtime, tokens.issueBoundToken),
    ...createDeveloperApplicationSdkOperations(runtime, validateSelection),
    ...tokens.methods,
    ...createDeveloperApplicationHostingOperations(runtime, options, () => service),
    ...createDeveloperApplicationBindingOperations(runtime),
  };
  return service;
}
