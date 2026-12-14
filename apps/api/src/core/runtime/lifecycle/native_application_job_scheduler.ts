import type {ResolvedPlatformTenantScope} from "../../../platform/tenancy/platform_tenant_scope.js";
import { WorkerTick } from "./worker_tick.js";
interface NativeApplicationBackgroundWorker {
  start(options:{tenants:readonly ResolvedPlatformTenantScope[];pollIntervalMs?:number}):void;
  stop():Promise<void>;
}

interface NativeApplicationJobSchedulerOptions {
  tenants:readonly ResolvedPlatformTenantScope[];
  enabled:boolean;
  intervalMs:number;
  maxJobsPerTick:number;
  workerId:string;
  ready():boolean;
  cad?:{runOnce(tenant:ResolvedPlatformTenantScope,workerId?:string):Promise<unknown|null>};
  media?:NativeApplicationBackgroundWorker;
  drawingDocuments?:NativeApplicationBackgroundWorker;
  onError?():void;
}
/** Runtime owns timers; native application owners retain queues, leases, dispatch and artifacts. */
export class NativeApplicationJobScheduler {
  private timer?:ReturnType<typeof setInterval>;
  private cadWake?:ReturnType<typeof setImmediate>;
  private readonly batch: WorkerTick<ResolvedPlatformTenantScope>;
  private closing?:Promise<void>;
  private closed=false;
  private mediaStarted=false;
  private drawingsStarted=false;
  private ticks=0;
  private failures=0;
  private lastStartedAt?: string;
  private lastFinishedAt?: string;
  private lastError?: string;
  constructor(private readonly options:NativeApplicationJobSchedulerOptions) {
    if(!Number.isSafeInteger(options.intervalMs)||options.intervalMs<100||options.intervalMs>60_000
      ||!Number.isSafeInteger(options.maxJobsPerTick)||options.maxJobsPerTick<1||options.maxJobsPerTick>10
      ||!options.tenants.length||options.tenants.length>100||!options.workerId.trim()
      ||options.tenants.some(tenant=>!tenant.organizationId?.trim()||!tenant.spaceId?.trim()))throw Error("Invalid native application worker configuration");
    this.batch = new WorkerTick(options.tenants);
  }
  start():void {
    if(this.timer||!this.options.enabled)return;
    if(this.closed)throw Error("The native application worker has been closed");
    this.timer=setInterval(()=>{void this.tick();},this.options.intervalMs);this.timer.unref();void this.tick();
  }
  stop():void {
    if(this.closed)return;
    this.closed=true;if(this.timer)clearInterval(this.timer);this.timer=undefined;
    if(this.cadWake)clearImmediate(this.cadWake);this.cadWake=undefined;
    // Media closes admission synchronously when stop is called, before awaiting in-flight work.
    // Its native stop must run in this stack, so no request can enter during the next microtask.
    const stopping=[this.options.media,this.options.drawingDocuments].filter((port):port is NativeApplicationBackgroundWorker=>Boolean(port))
      .map(port=>{try{return port.stop();}catch(error){return Promise.reject(error);}});
    this.closing=Promise.allSettled(stopping).then(results=>{
      const failures=results.filter((result):result is PromiseRejectedResult=>result.status==="rejected");
      if(failures.length){this.failed();throw new AggregateError(failures.map(result=>result.reason),"Native application workers failed to close");}
    });
    // stop() closes admission immediately; the canonical shutdown plan later
    // awaits close() and must observe any actual worker-close failure.
    void this.closing.catch(()=>undefined);
  }
  async close(): Promise<void> {
    this.stop();
    // A child stop can reject while CAD is still committing its result. Keep
    // persistence available until both paths have drained or the host times out.
    const outcomes = await Promise.allSettled([this.batch.active, this.closing]);
    const failure = outcomes.find(outcome => outcome.status === "rejected");
    if (failure) throw failure.reason;
  }
  accepting(): boolean {
    if (!this.timer || this.closed) return false;
    try {
      const ready = this.options.ready();
      if (!ready) this.lastError = "Native application worker is waiting for runtime dependencies";
      return ready && !this.closed;
    } catch {
      this.lastError = "Native application worker readiness probe failed";
      this.failed();
      return false;
    }
  }
  /** A committed scene can wake an idle worker through the usual claim path. */
  wakeCad():void {
    if(!this.options.cad||this.batch.active||this.cadWake||!this.accepting())return;
    this.cadWake=setImmediate(()=>{this.cadWake=undefined;void this.tick();});
    this.cadWake.unref();
  }
  tick():Promise<void> {
    return this.batch.run(() => this.run());
  }
  private failed():void{this.failures++;try{this.options.onError?.();}catch{/* Logging cannot change native task state. */}}
  private async run():Promise<void> {
    if (!this.accepting()) return;
    this.ticks++;
    this.lastStartedAt = new Date().toISOString();
    try{
      this.lastError = undefined;
      const { media, drawingDocuments, cad, intervalMs, maxJobsPerTick, workerId } = this.options;
      if (media && !this.mediaStarted) {
        media.start({ tenants: this.batch.tenants, pollIntervalMs: intervalMs });
        this.mediaStarted = true;
      }
      if (this.closed) return;
      if (drawingDocuments && !this.drawingsStarted) {
        drawingDocuments.start({ tenants: this.batch.tenants, pollIntervalMs: intervalMs });
        this.drawingsStarted = true;
      }
      if (cad && this.accepting()) {
        await this.batch.poll(maxJobsPerTick, () => this.accepting(), tenant => cad.runOnce(tenant, workerId));
      }
    } catch {
      this.lastError = "Native application worker tick failed";
      this.failed();
    } finally {
      this.lastFinishedAt = new Date().toISOString();
    }
  }
  status(){return {enabled:this.options.enabled,started:Boolean(this.timer),active:Boolean(this.batch.active),closed:this.closed,
    intervalMs:this.options.intervalMs,maxJobsPerTick:this.options.maxJobsPerTick,tenants:this.batch.tenants.length,
    cad:Boolean(this.options.cad),media: Boolean(this.options.media)&&this.mediaStarted&&!this.closed,
    drawingDocuments:Boolean(this.options.drawingDocuments)&&this.drawingsStarted&&!this.closed,ticks:this.ticks,processed:this.batch.processed,failures:this.failures,
    lastStartedAt: this.lastStartedAt, lastFinishedAt: this.lastFinishedAt, lastError: this.lastError };}
}
