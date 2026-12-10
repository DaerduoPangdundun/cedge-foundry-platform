import type {IncomingMessage} from "node:http";
import type {CodeRepository} from "#shared/code";
import type {PlatformAuthService} from "../../platform/identity/platform_auth.js";
import type {CodeBuildAuthorityOptions} from "../../code/build/code_build_dependency_contract.js";
import {nativeObjectSourceRouteAccessRequest} from "./native_object_source_access.js";
import {requestHasApplicationToken} from "../../http/application_token_header.js";
import {HttpRouteError} from "../../http/route_helpers.js";

export async function codeBuildRouteSourceAuthority(request: IncomingMessage, url: URL,
  auth: PlatformAuthService | undefined, repo: CodeRepository,mode:"read"|"use"="use"): Promise<CodeBuildAuthorityOptions | undefined> {
  if (requestHasApplicationToken(request)) throw new HttpRouteError("Code computation does not accept auxiliary application credentials", 403);
  // Legacy route unit services may not expose an original-credential issuer.
  // A real configured dependency resolver rejects this absent authority.
  if (!auth?.captureModelAuthorityCredential) return undefined;
  const projectId = repo.projectBinding?.projectId ?? repo.projectId ?? repo.projectContext?.projectId;
  const resourceId = repo.projectBinding?.resourceId ?? repo.resourceId;
  if (!projectId || !resourceId) throw new HttpRouteError("Code source has no native Project binding", 403);
  const selected = new URL(url);
  selected.searchParams.set("projectId", projectId);
  selected.searchParams.set("resourceId", resourceId);
  selected.searchParams.set("resourceType", "code-repository");
  const access = await nativeObjectSourceRouteAccessRequest(request, selected, mode, {auth});
  const controller = new AbortController();
  request.once("aborted", () => controller.abort());
  return {access, signal: controller.signal,purpose:mode};
}

/** Original private reader for a server-selected native Code read. Repository
 * addresses are subsequently resolved by the real owner, not transport JSON. */
export async function codeBuildRouteReadAuthority(request:IncomingMessage,url:URL,auth:PlatformAuthService|undefined):Promise<CodeBuildAuthorityOptions|undefined>{
 if(requestHasApplicationToken(request))throw new HttpRouteError("Sensitive Code metadata does not accept auxiliary application credentials",403);
 if(!auth?.captureModelAuthorityCredential)return undefined;
 const access=await nativeObjectSourceRouteAccessRequest(request,url,"read",{auth}),controller=new AbortController();request.once("aborted",()=>controller.abort());return{access,purpose:"read",signal:controller.signal};
}
