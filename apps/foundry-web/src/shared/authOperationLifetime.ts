import {createContext, useContext} from 'react';
import type {PlatformAuthSessionResponse} from './types';

export type AuthOperationLease = {signal:AbortSignal;isCurrent:()=>boolean};
export type AuthOperationLifetime = {capture:()=>AuthOperationLease};

/** Local lifetime fence only. Server authorization remains authoritative. */
export function createAuthOperationLifetime(){
  let controller=new AbortController(),identity:string|null=null,generation=0;
  function invalidate(){
    generation++;
    identity=null;
    controller.abort();
    controller=new AbortController();
  }
  function accept(session:PlatformAuthSessionResponse,replace=false){
    const next=session.authenticated?JSON.stringify([
      session.session?.sessionId,session.session?.userId,session.session?.organizationId,session.session?.spaceId,
      session.session?.credentialSource,session.session?.assurance,session.session?.mfaEnrollmentRequired,
      session.principal,session.user?.userId,session.user?.organizationId,session.access
    ]):null;
    if(replace||next!==identity)invalidate();
    identity=next;
  }
  const lifetime:AuthOperationLifetime={capture(){
    const captured=generation,signal=controller.signal;
    const isCurrent=()=>identity!==null&&generation===captured&&!signal.aborted;
    if(identity===null)return {signal:AbortSignal.abort(),isCurrent:()=>false};
    return {signal,isCurrent};
  }};
  return {lifetime,accept,invalidate};
}

export const AuthOperationLifetimeContext=createContext<AuthOperationLifetime|null>(null);
export const useAuthOperationLifetime=()=>useContext(AuthOperationLifetimeContext);
