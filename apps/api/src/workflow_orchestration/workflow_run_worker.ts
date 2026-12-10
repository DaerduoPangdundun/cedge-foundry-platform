import {driveWorkflowNativeOperation} from "./workflow_native_operation_driver.js";
import type {NativeWorkflowOperationProvider} from "../platform/operations/platform_operation_native_workflow_provider.js";
import type {WorkflowNativeInvocationOptions} from "./workflow_native_authority.js";
import type {WorkflowRunCheckpoint,WorkflowInvocationCommand} from "./workflow_run_model.js";
import type { WorkflowCatalogService, WorkflowProjectScope } from "./workflow_catalog_service.js";
import type { WorkflowInvocationAdapter } from "./workflow_invocation_adapter.js";
import { WorkflowRunError, workflowActor, workflowRunDefinition, workflowTime } from "./workflow_run_model.js";
import type { WorkflowRunStore, WorkflowRunView } from "./workflow_run_store.js";
import type { WorkflowInvocationResult } from "./workflow_run_transitions.js";

interface WorkerServices {
  store: Pick<WorkflowRunStore, "get" | "claim" | "advance" | "complete" | "renew" | "interrupt" | "release"> & Partial<Pick<WorkflowRunStore,"beginNativeAdmission"|"waitNative">>;
  nativeOperations?:()=>NativeWorkflowOperationProvider|undefined;
  catalog: Pick<WorkflowCatalogService, "getVersion">;
  adapter: Pick<WorkflowInvocationAdapter, "execute">;
  /** Fresh project/requester authority, including for condition, approval and end nodes. */
  authorize: (scope:WorkflowProjectScope,checkpoint:WorkflowRunCheckpoint,phase?:"transition"|"dispatch"|"commit"|"control")=>Promise<WorkflowNativeInvocationOptions|void>;
  authorizeResult?:(scope:WorkflowProjectScope,checkpoint:WorkflowRunCheckpoint,command:WorkflowInvocationCommand,outcome:WorkflowInvocationResult)=>Promise<void>;
  now?: () => string;
}
export interface WorkflowWorkerResult {
  runId: string;
  stop: "unclaimed" | "terminal" | "approval" | "retry" | "yielded" | "lease_lost";
}

/** Internal driver. A durable, tenant-scoped scheduler must supply runs; HTTP reads never drive execution. */
export class WorkflowRunWorker {
  private readonly leaseMs: number;
  private readonly maxTransitions: number;
  constructor(private readonly services: WorkerServices, private readonly workerId: string, options: { leaseMs?: number; maxTransitions?: number } = {}) {
    workflowActor(workerId);
    if (typeof services.authorize !== "function") throw new WorkflowRunError("execution_authority_unavailable");
    this.leaseMs = options.leaseMs ?? 30_000;
    this.maxTransitions = options.maxTransitions ?? 256;
    if (!Number.isInteger(this.leaseMs) || this.leaseMs < 1000 || this.leaseMs > 120_000) throw new WorkflowRunError("invalid_lease");
    if (!Number.isInteger(this.maxTransitions) || this.maxTransitions < 1 || this.maxTransitions > 1000) throw new WorkflowRunError("invalid_transition_budget");
  }

  private async dispatch(scope:WorkflowProjectScope,checkpoint:WorkflowRunCheckpoint,command:WorkflowInvocationCommand,signal:AbortSignal,fence:()=>Promise<void>):Promise<WorkflowInvocationResult> {
    const options=await this.services.authorize(scope,checkpoint,"dispatch");
    await fence();signal.throwIfAborted();
    return this.services.adapter.execute(scope,structuredClone(checkpoint),structuredClone(command),signal,options||undefined);
  }
  async drain(projectScope: WorkflowProjectScope, runId: string, signal?: AbortSignal): Promise<WorkflowWorkerResult> {
    const scope = structuredClone(projectScope), now = this.services.now ?? (() => new Date().toISOString());
    const result = (stop: WorkflowWorkerResult["stop"]): WorkflowWorkerResult => ({ runId, stop });
    if (signal?.aborted) return result("unclaimed");
    const claimed = await this.services.store.claim(scope, runId, this.workerId, now(), this.leaseMs);
    if (!claimed) return result("unclaimed");
    let current: WorkflowRunView = claimed, stopped = false, leaseLost = false;
    const token = claimed.lease!.token, controller = new AbortController();
    const abort = () => controller.abort();
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
    let writes = Promise.resolve(), timer: ReturnType<typeof setTimeout> | undefined;
    // Renewal and completion share one revision owner. A heartbeat cannot make
    // a legitimate completion stale or overwrite its newer checkpoint.
    function serialize<T>(operation: () => Promise<T>): Promise<T> {
      const pending = writes.then(operation);
      writes = pending.then(() => undefined, () => undefined);
      return pending;
    }
    const loseLease = () => { leaseLost = true; controller.abort(); };
    const update = (operation: () => Promise<WorkflowRunView>) => serialize(async () => { current = await operation(); });
    const renew = () => {
      if (stopped || !current.lease) return;
      timer = setTimeout(() => {
        void update(async () => stopped || !current.lease ? current : this.services.store.renew(scope, runId, current.revision, token, now(), this.leaseMs))
          .then(renew, loseLease);
      }, Math.floor(this.leaseMs / 3));
    };
    const requireLiveLease=()=>{if(!current.lease||workflowTime(current.lease.until)<=workflowTime(now()))throw new WorkflowRunError("lease_conflict");};
    const releaseReady = async () => {
      await serialize(async () => {
        if (current.checkpoint.status === "ready" && current.lease && !leaseLost) current = await this.services.store.release(scope, runId, current.revision, token, now());
      });
    };
    try {
      renew();
      const publication = await abortable(this.services.catalog.getVersion(scope, current.checkpoint.workflowId, current.checkpoint.workflowVersion), controller.signal);
      if (!publication) {
        await update(() => this.services.store.interrupt(scope, runId, current.revision, token, "workflow_version_unavailable", now()));
        return result("terminal");
      }
      const version = structuredClone(publication);
      try { workflowRunDefinition(version, current.checkpoint); }
      catch (error) {
        if (!(error instanceof WorkflowRunError)) throw error;
        await update(() => this.services.store.interrupt(scope, runId, current.revision, token, error.code, now()));
        return result("terminal");
      }
      const nativeStep=async()=>{
        const provider=this.services.nativeOperations?.(),store=this.services.store;
        if(!provider||!store.beginNativeAdmission||!store.waitNative)throw new WorkflowRunError("native_operation_unavailable");
        try{return await driveWorkflowNativeOperation({scope,version,provider,store:{beginNativeAdmission:store.beginNativeAdmission.bind(store),waitNative:store.waitNative.bind(store),complete:store.complete.bind(store)},current:()=>current,token,signal:controller.signal,now,update,requireLease:requireLiveLease,
          authorize:phase=>this.services.authorize(scope,current.checkpoint,phase),authorizeResult:outcome=>this.services.authorizeResult?.(scope,current.checkpoint,current.checkpoint.pendingInvocation!,outcome)??Promise.resolve()});}
        catch(error){const status=(error as {status?:number})?.status;if(!(error instanceof WorkflowRunError)&&status&&[403,404,409,410].includes(status))throw new WorkflowRunError("native_authority_changed");throw error;}
      };
      for (let transitions = 0; transitions < this.maxTransitions && !controller.signal.aborted; transitions++) {
        try { await abortable(this.services.authorize(scope,current.checkpoint,current.checkpoint.cancellationRequestedAt&&current.checkpoint.nativeIntent?"control":"transition"), controller.signal); }
        catch (error) {
          if (!(error instanceof WorkflowRunError) || controller.signal.aborted) throw error;
          await update(() => this.services.store.interrupt(scope, runId, current.revision, token, error.code, now()));
          return result("terminal");
        }
        if(current.checkpoint.nativeIntent){const outcome=await nativeStep();if(outcome==="waiting")return result("yielded");if(outcome==="terminal")return result("terminal");continue;}
        const command = await serialize(async () => {
          if (controller.signal.aborted) return undefined;
          const advanced = await this.services.store.advance(scope, runId, current.revision, token,version,now(),async()=>{await this.services.authorize(scope,current.checkpoint,"transition");requireLiveLease();});
          current = advanced.run;
          return advanced.invocation;
        });
        if (command) {
          if(command.kind==="operation"){const outcome=await nativeStep();if(outcome==="waiting")return result("yielded");if(outcome==="terminal")return result("terminal");continue;}
          // The store has committed invoking before the adapter is called.
          // Abort/transport failure after that boundary is an uncertain effect.
          let outcome: WorkflowInvocationResult;
          if (!controller.signal.aborted) {
            // Re-fence immediately before dispatch, not just before resolving
            // bindings. A slow checkpoint write may have exhausted the lease.
            try { await update(() => this.services.store.renew(scope, runId, current.revision, token, now(), this.leaseMs)); }
            catch { loseLease(); return result("lease_lost"); }
          }
          if (current.checkpoint.status === "cancel_requested") {
            await update(() => this.services.store.complete(scope, runId, current.revision, token, version, command.id,
              { ok: false, code: "cancelled_before_dispatch", retryable: false, effect: "not_committed" }, now()));
            return result("terminal");
          }
          try { outcome = await abortable(Promise.resolve().then(() => {
            if (controller.signal.aborted) throw new WorkflowRunError("worker_cancelled");
            if (!current.lease || workflowTime(current.lease.until) <= workflowTime(now())) { loseLease(); throw new WorkflowRunError("lease_conflict"); }
            return this.dispatch(scope,current.checkpoint,command,controller.signal,async()=>{
              await serialize(async()=>{const fresh=await this.services.store.get(scope,runId);if(!fresh||fresh.lease?.token!==token||!["invoking","cancel_requested"].includes(fresh.checkpoint.status)){loseLease();throw new WorkflowRunError("lease_conflict");}current=fresh;});
              requireLiveLease();if(current.checkpoint.status==="cancel_requested")throw new WorkflowRunError("cancelled_before_dispatch");
            });
          }), controller.signal); }
          catch(error) {const beforeCancel=error instanceof WorkflowRunError&&error.code==="cancelled_before_dispatch";outcome = { ok: false, code:beforeCancel?"cancelled_before_dispatch":controller.signal.aborted ? "worker_cancelled" : "invocation_unavailable", retryable: false, effect:beforeCancel?"not_committed":"unknown" }; }
          if (leaseLost) return result("lease_lost");
          try {
            await this.services.authorize(scope,current.checkpoint,"commit");
            await this.services.authorizeResult?.(scope,current.checkpoint,command,outcome);
          } catch {
            // The external action may already have committed; never retain or retry an unauthorized payload.
            outcome={ok:false,code:"original_authority_changed_after_dispatch",retryable:false,effect:"unknown"};
          }
          await update(() => this.services.store.complete(scope, runId, current.revision, token,version,command.id,outcome,now(),outcome.ok?async()=>{await this.services.authorize(scope,current.checkpoint,"commit");await this.services.authorizeResult?.(scope,current.checkpoint,command,outcome);requireLiveLease();}:undefined));
        }
        if (current.checkpoint.status === "waiting_approval") return result("approval");
        if (current.checkpoint.status === "retry_wait") return result("retry");
        if (current.checkpoint.status !== "ready") return result("terminal");
      }
      if (leaseLost) return result("lease_lost");
      await releaseReady();
      return result("yielded");
    } catch (error) {
      if (leaseLost || (error instanceof WorkflowRunError && ["revision_conflict", "lease_conflict"].includes(error.code))) { loseLease(); return result("lease_lost"); }
      if (controller.signal.aborted) { await releaseReady(); return result("yielded"); }
      if(error instanceof WorkflowRunError) {
        try {await update(()=>this.services.store.interrupt(scope,runId,current.revision,token,error.code,now()));return result("terminal");}
        catch {loseLease();return result("lease_lost");}
      }
      // A failed infrastructure read before dispatch leaves a resumable ready
      // checkpoint. A failed completion keeps invoking for expiry/reconciliation.
      await releaseReady();
      throw error;
    } finally {
      stopped = true;
      if (timer) clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      await writes;
    }
  }
}

/** Observe late native failures without keeping a cancelled drain open. */
function abortable<T>(pending: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(new WorkflowRunError("worker_cancelled"));
    signal.addEventListener("abort", abort, { once: true });
    pending.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
    if (signal.aborted) abort();
  });
}
