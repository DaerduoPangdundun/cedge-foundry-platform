import type {PlatformToolSourceAuthorityServices} from "../../../core/runtime/platform_runtime_tool_provider.js";
import {ToolResultSourceAccessError} from "./tool_result_source_authority.js";

// Historical persisted evidence identifiers remain reserved when their provider is absent.
export const OPTIONAL_PROTECTED_TOOL_NAMES = ["agent.ocr_drawing_page"] as const;

export function optionalToolResultSourceAuthority(services: PlatformToolSourceAuthorityServices, toolName: string) {
  const authority = services.tools?.resultSourceAuthority?.(toolName);
  if (!authority && OPTIONAL_PROTECTED_TOOL_NAMES.some(name => name === toolName)) {
    throw new ToolResultSourceAccessError("Tool result source authorization is unavailable.", 503);
  }
  return authority;
}
