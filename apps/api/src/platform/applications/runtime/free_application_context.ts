import type {PlatformFreeApplicationNativeConsumer} from "../native-consumer/free_application_native_consumer.js";
import type {PlatformFreeApplicationReadConsumer} from "../read-consumer/free_application_read_consumer.js";
import type {PlatformFreeApplicationConnectorReadConsumer} from "../connector-read-consumer/free_application_connector_read_consumer.js";
import type { NativeOperationCredentialAuthority } from "../../operations/platform_operation_native_credential.js";
import type { PlatformAgentStudioService } from "../../agents/platform_agent_contract.js";
import type { PlatformAuthService } from "../../identity/platform_auth.js";
import type { PlatformProjectService } from "../../projects/platform_project_contract.js";
import type { PlatformToolService } from "../../../core/runtime/platform_runtime_services.js";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";

/** Application service dependencies, independent of the HTTP route that invokes them. */
export interface FreeApplicationContext {
  logicConsumer?:import("../logic-consumer/free_application_logic_consumer.js").PlatformFreeApplicationLogicConsumer;
  nativeConsumer?:PlatformFreeApplicationNativeConsumer;
  readConsumer?:PlatformFreeApplicationReadConsumer;
  connectorReadConsumer?:PlatformFreeApplicationConnectorReadConsumer;
  projects?: PlatformProjectService;
  agents?: PlatformAgentStudioService;
  auth?: PlatformAuthService;
  tools?: PlatformToolService;
  persistence?: PlatformPersistenceService;
  persistenceNamespace?: string;
  getOriginalCredentialAuthority?: () => NativeOperationCredentialAuthority | undefined;
}
