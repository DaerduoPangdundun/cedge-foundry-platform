import type {PlatformOperationDefinition} from "#shared/platform-operations";
import {PROJECT_COMMAND_OPERATIONS} from "../../platform/projects/operations/project_command_operations.js";
/** Only trusted registry definitions are passed here. No body/header lifecycle override exists. */
export function isNativeProjectCommand(definition:Readonly<PlatformOperationDefinition>|undefined):boolean {
  return Boolean(definition && definition.owner.kind==="platform" && definition.owner.id==="projects" && definition.owner.version==="1.0.0"
    && definition.version==="1.0.0" && definition.nativeCommand?.provider==="platform.projects.command.v1"
    && Object.entries(PROJECT_COMMAND_OPERATIONS).some(([action,name])=>definition.apiName===name && definition.nativeCommand?.action===action));
}
